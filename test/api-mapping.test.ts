import { describe, it } from 'node:test';
import * as assert from 'assert';
import type { ApiPoint, ApiSetting } from '../src/lib/api-device';
import { apiBindingForState, mapApiIdentity, mapApiStates, supportedApiStateIds } from '../src/lib/api-mapping';

const options = ['night', 'day', 'auto'].map(value => ({ value, label: value }));
const settings: ApiSetting[] = [
    { key: 'circulation.mode', value: 'auto', options, writable: true },
    { key: 'dhw.mode', value: 'night', options, writable: true },
    { key: 'dhw.target', value: 50, min: 30, max: 60, step: 1, writable: true },
    { key: 'hk0.mode', circuit_id: 'hk0', value: 'auto', options, writable: true },
    { key: 'hk0.room_day', circuit_id: 'hk0', value: 21.5, writable: true },
];

describe('HTTP compatibility states', () => {
    it('separates the selected circulation mode, pump output, tank setting and effective target', () => {
        const metrics: ApiPoint[] = [
            { key: 'pump', label: 'Zirkulationspumpe', value: 0 },
            { key: 'dhw_target', value: 10 },
            { key: 'dhw_mode', value: 2 },
            { key: 'dhw_charging_pump', value: 1 },
        ];
        const result = mapApiStates(metrics, settings, []);
        assert.strictEqual(result['hotWater.circulationMode'], 'AUTO');
        assert.strictEqual(result['hotWater.circulationPumpOn'], false);
        assert.strictEqual(result['hotWater.tempTarget'], 10);
        assert.strictEqual(result['hotWater.mode'], 2);
        assert.strictEqual(mapApiStates([], settings, [])['hotWater.tempTarget'], undefined);
        assert.strictEqual(apiBindingForState('hotWater.circulationMode', settings, [])?.encode('DAY'), 'day');
        assert.strictEqual(apiBindingForState('hotWater.enabled', settings, [])?.encode(false), 'night');
    });

    it('bridges hk0 to enabled HK5 only for the corresponding 4211 monitor', () => {
        const metrics = [{ key: 'heating_day_mode', circuit_id: 'hk0', value: 0 }];
        for (const [model, enabled] of [['4311', [5]], ['4211', [1]]] as const) {
            assert.strictEqual(mapApiStates(metrics, settings, [...enabled], model)['heating.5.dayMode'], undefined);
            assert.strictEqual(apiBindingForState('heating.5.dayMode', settings, [...enabled], model), undefined);
        }
        const result = mapApiStates(metrics, settings, [5], '4211');
        assert.strictEqual(result['heating.5.dayMode'], false);
        assert.strictEqual(result['heating.5.daySetpoint'], 21.5);
        const binding = apiBindingForState('heating.5.dayMode', settings, [5], '4211');
        assert.strictEqual(binding?.key, 'hk0.mode');
        assert.strictEqual(binding?.encode(true), 'day');
    });

    it('keeps independent circuit measurements separate and rejects unavailable or wrongly labelled readings', () => {
        const metrics: ApiPoint[] = [
            { key: 'flow_temperature', circuit_id: 'hk1', value: 44 },
            { key: 'flow_temperature', circuit_id: 'hk2', value: null },
            { key: 'pump', label: 'Speicherladepumpe', value: 1 },
        ];
        assert.deepStrictEqual(mapApiStates(metrics, [], [1, 2]), { 'heating.1.supplyTempActual': 44 });
        const supported = supportedApiStateIds(metrics, [], [1, 2]);
        assert.ok(supported.has('heating.2.supplyTempActual'));
        assert.ok(!supported.has('hotWater.circulationPumpOn'));
        assert.ok(!supported.has('boiler.returnTempActual'));
    });

    it('projects only source-supported status flags and preserves existing formats', () => {
        const result = mapApiStates([
            { key: 'boiler_status', value: 0xA2 }, { key: 'burner_status', value: 4 },
            { key: 'dhw_errors', value: 6 }, { key: 'dhw_warm', value: 1 },
            { key: 'heating_status', circuit_id: 'hk1', value: 3 },
        ], [], [1]);
        assert.strictEqual(result['boiler.status'], '0xA2');
        assert.strictEqual(result['boiler.activeHeatDemand'], true);
        assert.strictEqual(result['boiler.operationFlag5'], true);
        assert.strictEqual(result['boiler.burnerStatus'], '0x04');
        assert.strictEqual(result['hotWater.status1Flag5'], true);
        assert.strictEqual(result['hotWater.error'], 'Fehler Fuehler');
        assert.strictEqual(result['hotWater.status2Flag6'], true);
        assert.strictEqual(result['hotWater.status2Raw'], undefined);
        assert.strictEqual(result['heating.1.status'], 'Tag Sommer');
    });

    it('preserves legacy register 28 and pump flags only when all their inputs are observed', () => {
        const outputs = [{ key: 'dhw_charging_pump', value: 0 }, { key: 'pump', label: 'Zirkulationspumpe', value: 1 },
            { key: 'dhw_solar_reduction', value: 1 }];
        const registers = mapApiStates([...outputs, { key: 'boiler_flow_temperature_28', value: 44 }], [], []);
        assert.strictEqual(registers['hotWater.pumpSpeed'], 6);
        assert.strictEqual(registers['boiler.returnTempActual'], 44);
        assert.strictEqual(mapApiStates(outputs.slice(1), [], [])['hotWater.pumpSpeed'], undefined);
        assert.strictEqual(mapApiStates([{ ...outputs[0], value: null }, ...outputs.slice(1)], [], [])['hotWater.pumpSpeed'], undefined);
    });

    it('maps controller version and slots in order and leaves unavailable entries missing', () => {
        const identity = mapApiIdentity({ version: [5, 5], slots: [1, null, 0, 0, 6] });
        assert.strictEqual(identity['configuration.versionMajor'], 5);
        assert.strictEqual(identity['configuration.slot2Module'], undefined);
        assert.strictEqual(identity['configuration.slot3ModuleCode'], 0);
        assert.strictEqual(identity['configuration.slotAModuleCode'], 6);
        assert.ok(String(identity['configuration.slotAModule']).includes('4211'));
        assert.deepStrictEqual(mapApiIdentity(undefined), {});
    });

    it('validates writes against controller options and setpoint constraints', () => {
        const limited = [{ ...settings[0], options: options.slice(0, 2) }];
        const encodeMode = apiBindingForState('hotWater.circulationMode', limited, [])!.encode;
        assert.strictEqual(encodeMode('AUTO'), undefined);
        assert.strictEqual(encodeMode(1), undefined);
        const encodeTemp = apiBindingForState('hotWater.tempTarget', settings, [])!.encode;
        assert.strictEqual(encodeTemp(65), undefined);
        assert.strictEqual(encodeTemp(35.5), undefined);
        assert.strictEqual(encodeTemp('35'), undefined);
        assert.strictEqual(encodeTemp(35), 35);
        assert.strictEqual(apiBindingForState('hotWater.circulationMode', [{ ...settings[0], writable: false }], []), undefined);
    });
});

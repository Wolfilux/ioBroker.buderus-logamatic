import { describe, it } from 'node:test';
import * as assert from 'assert';
import { parseTelegrams } from '../src/lib/parser';

describe('parseTelegrams', () => {
    it('should return null for empty input', () => {
        assert.strictEqual(parseTelegrams([]), null);
        assert.strictEqual(parseTelegrams(null as any), null);
    });

    it('should parse outdoor temperature (signed byte)', () => {
        const line = 'ab008900' + '0f0e';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['outdoor.temperature'], 15);
        assert.strictEqual(result['outdoor.temperatureDamped'], 14);
    });

    it('should handle negative outdoor temperature', () => {
        const line = 'ab008900' + 'fbfa';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['outdoor.temperature'], -5);
        assert.strictEqual(result['outdoor.temperatureDamped'], -6);
        assert.strictEqual(result['configuration.outdoorTemperature'], -5);
        assert.strictEqual(result['configuration.outdoorTemperatureDamped'], -6);
    });

    it('should parse configuration version, modules, errors, and system flags', () => {
        const lines = [
            'ab008902' + '0102',
            'ab008906' + '0103050406',
            'ab00890c' + '0001020304',
            'ab008912' + '2d2b07c192',
            'ab008917' + '28',
        ];
        const result = parseTelegrams(lines);
        assert.ok(result);
        assert.strictEqual(result['configuration.versionMajor'], 1);
        assert.strictEqual(result['configuration.versionMinor'], 2);
        assert.strictEqual(result['configuration.slot1ModuleCode'], 1);
        assert.strictEqual(result['configuration.slot1Module'], 'frei');
        assert.strictEqual(result['configuration.slot2ModuleCode'], 3);
        assert.strictEqual(result['configuration.slot2Module'], 'FM442 (2x heating circuit)');
        assert.strictEqual(result['configuration.slot4Module'], 'FM441 (1x heating circuit + hot water)');
        assert.strictEqual(result['configuration.slotAModule'], 'ZM432 (4211 boiler + hot water + 1 unmixed heating circuit)');
        assert.strictEqual(result['configuration.slot1ErrorCode'], 0);
        assert.strictEqual(result['configuration.slot1Error'], 'no error');
        assert.strictEqual(result['configuration.slot2Error'], 'unknown module');
        assert.strictEqual(result['configuration.slot3Error'], 'CAN address error');
        assert.strictEqual(result['configuration.slot4Error'], 'setpoint/actual mismatch');
        assert.strictEqual(result['configuration.slotAError'], 'no response');
        assert.strictEqual(result['configuration.systemSupplyTarget'], 45);
        assert.strictEqual(result['configuration.systemSupplyActual'], 43);
        assert.strictEqual(result['configuration.systemFlagsRaw'], '0x07');
        assert.strictEqual(result['configuration.systemBufferTooCold'], true);
        assert.strictEqual(result['configuration.systemSensorFault'], true);
        assert.strictEqual(result['configuration.systemWaitTimeActive'], true);
        assert.strictEqual(result['configuration.maxHeatingPumpOutput'], 193);
        assert.strictEqual(result['configuration.maxActuatorOutput'], 146);
        assert.strictEqual(result['configuration.controllerSupplyActual'], 40);
    });

    it('should parse boiler temperatures', () => {
        const line = 'ab008800' + '3c3a3237';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['boiler.supplyTempTarget'], 60);
        assert.strictEqual(result['boiler.supplyTempActual'], 58);
        assert.strictEqual(result['boiler.burnerOnTemp'], 50);
        assert.strictEqual(result['boiler.burnerOffTemp'], 55);
    });

    it('should parse hot water temperatures', () => {
        const line = 'ab008402' + '3230';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['hotWater.tempTarget'], 50);
        assert.strictEqual(result['hotWater.tempActual'], 48);
    });

    it('should parse heating circuit 1 day mode bit', () => {
        // HK1 monitor ID = 0x80, byte[1] bit 1 = day mode
        const line = 'ab008000' + '0002';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.dayMode'], true);
    });

    it('should parse heating circuit 1 night mode', () => {
        const line = 'ab008000' + '0000';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.dayMode'], false);
    });

    it('should handle multiple telegram lines', () => {
        const lines = [
            'ab008900' + '0f0e',
            'ab008800' + '3c3a3237',
        ];
        const result = parseTelegrams(lines);
        assert.ok(result);
        assert.strictEqual(result['outdoor.temperature'], 15);
        assert.strictEqual(result['boiler.supplyTempTarget'], 60);
    });

    it('should skip lines that are too short', () => {
        const result = parseTelegrams(['ab00', 'ab008900' + '0f0e']);
        assert.ok(result);
        assert.strictEqual(result['outdoor.temperature'], 15);
    });

    it('should derive hotWater.mode = 2 (auto) when automatic bit is set', () => {
        const line = 'ab008400' + '0100';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['hotWater.mode'], 2);
    });

    it('should derive hotWater.mode = 1 (on) when automatic off but dayMode on', () => {
        const line = 'ab008400' + '0020';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['hotWater.mode'], 1);
    });

    it('should derive hotWater.mode = 0 (off) when both automatic and dayMode off', () => {
        const line = 'ab008400' + '0000';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['hotWater.mode'], 0);
    });

    // --- Multi-circuit tests ---

    it('should parse heating circuit 1 operating mode AUT (monitor 0x80)', () => {
        const line = 'ab008000' + '04020000000000000000';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.operatingMode'], 'AUT');
        assert.strictEqual(result['heating.1.mode'], 2);
    });

    it('should parse heating circuit 5 operating mode (monitor 0x8A)', () => {
        const line = 'ab008a00' + '80020000000000000000';
        const result = parseTelegrams([line], [5]);
        assert.ok(result);
        assert.strictEqual(result['heating.5.operatingMode'], 'MAN Ein');
        assert.strictEqual(result['heating.5.mode'], 1);
    });

    it('should parse multiple circuits simultaneously', () => {
        const lines = [
            'ab008000' + '04020000000000000000',  // HK1: AUT
            'ab008100' + '00020000000000000000',  // HK2: MAN Aus
        ];
        const result = parseTelegrams(lines, [1, 2]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.operatingMode'], 'AUT');
        assert.strictEqual(result['heating.1.mode'], 2);
        assert.strictEqual(result['heating.2.operatingMode'], 'MAN Aus');
        assert.strictEqual(result['heating.2.mode'], 0);
    });

    it('should parse heating circuit status Tag', () => {
        // HK1=0x80, byte[1]=0x02 -> bit0=0(no summer), bit1=1(day)
        const line = 'ab008000' + '00023c3a2c00000000ff';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.status'], 'Tag');
    });

    it('should parse heating circuit status Nacht Sommer', () => {
        const line = 'ab008000' + '00013c3a2c00000000ff';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.status'], 'Nacht Sommer');
    });

    it('should parse heating supply temp actual', () => {
        const line = 'ab008000' + '00023c3a2c00000000ff';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.supplyTempActual'], 58);
    });

    it('should parse heating room temp actual', () => {
        // byte[5] = 0x2A = 42 -> 42/2 = 21°C
        const line = 'ab008000' + '00023c3a2c2a000000ff';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.roomTempActual'], 21);
    });

    it('should skip invalid room temp actual (55°C marker)', () => {
        // byte[5] = 110 (0x6E) -> invalid
        const line = 'ab008000' + '00023c3a2c6e000000ff';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.roomTempActual'], undefined);
    });

    it('should ignore circuit data not in enabledCircuits', () => {
        // Send HK2 data (0x81) but only enable circuit 1
        const line = 'ab008100' + '04020000000000000000';
        const result = parseTelegrams([line], [1]);
        assert.ok(result);
        assert.strictEqual(result['heating.2.operatingMode'], undefined);
    });

    it('should default to circuit 1 when no enabledCircuits provided', () => {
        // HK1 = 0x80
        const line = 'ab008000' + '04020000000000000000';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['heating.1.operatingMode'], 'AUT');
    });

    // --- Other data types ---

    it('should parse hot water charging and warm flags', () => {
        const line = 'ab008400' + '0041';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['hotWater.charging'], true);
        assert.strictEqual(result['hotWater.warm'], true);
    });

    it('should parse raw hot water status bytes and flags', () => {
        const line = 'ab008400' + '0168';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['hotWater.status1Raw'], '0x01');
        assert.strictEqual(result['hotWater.status2Raw'], '0x68');
        assert.strictEqual(result['hotWater.status1Flag0'], true);
        assert.strictEqual(result['hotWater.status1Flag4'], false);
        assert.strictEqual(result['hotWater.status2Flag3'], true);
        assert.strictEqual(result['hotWater.status2Flag5'], true);
        assert.strictEqual(result['hotWater.status2Flag6'], true);
        assert.strictEqual(result['hotWater.status2Flag0'], false);
    });

    it('should parse remaining raw hot water bytes', () => {
        const lines = [
            'ab008402' + '0a2e1600',
            'ab008406' + '800003000000',
        ];
        const result = parseTelegrams(lines);
        assert.ok(result);
        assert.strictEqual(result['hotWater.tempTarget'], 10);
        assert.strictEqual(result['hotWater.tempActual'], 46);
        assert.strictEqual(result['hotWater.byte4'], 22);
        assert.strictEqual(result['hotWater.pumpSpeed'], 0);
        assert.strictEqual(result['hotWater.byte6'], 128);
        assert.strictEqual(result['hotWater.byte7'], 0);
        assert.strictEqual(result['hotWater.byte8'], 3);
        assert.strictEqual(result['hotWater.programCode'], 3);
        assert.strictEqual(result['hotWater.programMode'], 'day');
        assert.strictEqual(result['hotWater.byte9'], 0);
        assert.strictEqual(result['hotWater.byte10'], 0);
        assert.strictEqual(result['hotWater.byte11'], 0);
    });

    it('should parse charge-related warm water flags and reduced program mode', () => {
        const lines = [
            'ab008400' + '01e5',
            'ab008408' + '02000000',
        ];
        const result = parseTelegrams(lines);
        assert.ok(result);
        assert.strictEqual(result['hotWater.charging'], true);
        assert.strictEqual(result['hotWater.dayMode'], true);
        assert.strictEqual(result['hotWater.warm'], true);
        assert.strictEqual(result['hotWater.chargeRelatedFlag2'], true);
        assert.strictEqual(result['hotWater.chargeRelatedFlag7'], true);
        assert.strictEqual(result['hotWater.programCode'], 2);
        assert.strictEqual(result['hotWater.programMode'], 'reduced');
    });

    it('should report the circulation mode in both automatic phases and with override flags', () => {
        const cases = [
            ['00', 'NIGHT'], ['01', 'DAY'], ['02', 'AUTO'], ['03', 'AUTO'],
            ['0c', 'NIGHT'], ['0d', 'DAY'], ['0e', 'AUTO'], ['0f', 'AUTO'],
        ];
        for (const [flags, mode] of cases) {
            const result = parseTelegrams(['ab008408' + flags]);
            assert.ok(result);
            assert.strictEqual(result['hotWater.circulationMode'], mode, flags);
            assert.strictEqual(result['hotWater.circulationPumpOn'], undefined);
        }
    });

    it('should read the circulation output independently of the tank loading pump', () => {
        for (const [flags, on] of [['00', false], ['01', false], ['02', true], ['03', true]] as const) {
            const result = parseTelegrams(['ab008405' + flags]);
            assert.ok(result);
            assert.strictEqual(result['hotWater.circulationPumpOn'], on, flags);
            assert.strictEqual(result['hotWater.pumpSpeed'], parseInt(flags, 16));
            assert.strictEqual(result['hotWater.circulationMode'], undefined);
        }
    });

    it('should omit circulation feedback when its monitor bytes are missing or malformed', () => {
        const result = parseTelegrams(['ab0084000020', 'ab0084050', 'ab0084082x']);
        assert.ok(result);
        assert.strictEqual(result['hotWater.mode'], 1);
        assert.strictEqual(result['hotWater.circulationMode'], undefined);
        assert.strictEqual(result['hotWater.circulationPumpOn'], undefined);
    });

    it('should parse boiler status', () => {
        const line = 'ab008807' + 'ab';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['boiler.status'], '0xAB');
        assert.strictEqual(result['boiler.operationRaw'], '0xAB');
        assert.strictEqual(result['boiler.idleReady'], false);
        assert.strictEqual(result['boiler.activeHeatDemand'], false);
        assert.strictEqual(result['boiler.operationFlag0'], true);
        assert.strictEqual(result['boiler.operationFlag1'], true);
        assert.strictEqual(result['boiler.operationFlag2'], false);
        assert.strictEqual(result['boiler.operationFlag3'], true);
        assert.strictEqual(result['boiler.operationFlag4'], false);
        assert.strictEqual(result['boiler.operationFlag5'], true);
        assert.strictEqual(result['boiler.operationFlag6'], false);
        assert.strictEqual(result['boiler.operationFlag7'], true);
    });

    it('should parse boiler burner status at offset 34', () => {
        const line = 'ab008822' + '0f';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['boiler.burnerStatus'], '0x0F');
        assert.strictEqual(result['boiler.burnerStatusFlag0'], true);
        assert.strictEqual(result['boiler.burnerStatusFlag1'], true);
        assert.strictEqual(result['boiler.burnerStatusFlag2'], true);
        assert.strictEqual(result['boiler.burnerStatusFlag3'], true);
        assert.strictEqual(result['boiler.burnerStatusFlag4'], false);
    });

    it('should parse additional boiler temperatures and operation2 flags', () => {
        const lines = [
            'ab00881d' + '2b',
            'ab008824' + '81',
            'ab008825' + '37',
        ];
        const result = parseTelegrams(lines);
        assert.ok(result);
        assert.strictEqual(result['boiler.additionalSensorTempActual'], 43);
        assert.strictEqual(result['boiler.operation2Raw'], '0x81');
        assert.strictEqual(result['boiler.operation2Flag0'], true);
        assert.strictEqual(result['boiler.operation2Flag1'], false);
        assert.strictEqual(result['boiler.operation2Flag7'], true);
        assert.strictEqual(result['boiler.curveSupplyTemp'], 55);
    });

    it('should derive idle and active boiler aliases', () => {
        const idle = parseTelegrams([
            'ab00880720',
            'ab00880800',
        ]);
        assert.ok(idle);
        assert.strictEqual(idle['boiler.idleReady'], true);
        assert.strictEqual(idle['boiler.activeHeatDemand'], false);
        assert.strictEqual(idle['boiler.firingLikely'], false);

        const active = parseTelegrams([
            'ab008807a2',
            'ab00880801',
        ]);
        assert.ok(active);
        assert.strictEqual(active['boiler.idleReady'], false);
        assert.strictEqual(active['boiler.activeHeatDemand'], true);
        assert.strictEqual(active['boiler.firingLikely'], true);
    });

    it('should parse error protocol bytes and summaries', () => {
        const line = 'ab008700' + '00033400';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['errorProtocol.byte00'], 0);
        assert.strictEqual(result['errorProtocol.byte01'], 3);
        assert.strictEqual(result['errorProtocol.byte01Text'], 'Vorlauffuehler HK1 defekt');
        assert.strictEqual(result['errorProtocol.byte02'], 52);
        assert.strictEqual(result['errorProtocol.byte02Text'], 'Brennerstoerung');
        assert.strictEqual(result['errorProtocol.byte03'], 0);
        assert.strictEqual(result['errorProtocol.rawHex'], '000334000000000000000000000000000000000000000000000000000000000000000000000000000000');
        assert.strictEqual(result['errorProtocol.nonZeroCodes'], JSON.stringify([3, 52]));
        assert.strictEqual(result['errorProtocol.activeCount'], 2);
        assert.strictEqual(result['errorProtocol.activeMessages'], '3: Vorlauffuehler HK1 defekt; 52: Brennerstoerung');
    });

    it('should parse strategy block including heat meter input and pulse counter', () => {
        const lines = [
            'ab008f00' + '322d28240113',
            'ab008f06' + '1e000a030102',
            'ab008f0c' + '020102030102',
            'ab008f12' + '130e00651704',
            'ab008f18' + '0a000001',
        ];
        const result = parseTelegrams(lines);
        assert.ok(result);
        assert.strictEqual(result['strategy.systemDemand'], 50);
        assert.strictEqual(result['strategy.supplyTempActual'], 45);
        assert.strictEqual(result['strategy.returnTempTarget'], 40);
        assert.strictEqual(result['strategy.returnTempActual'], 36);
        assert.strictEqual(result['strategy.operationRaw'], '0x01');
        assert.strictEqual(result['strategy.stageAdd'], true);
        assert.strictEqual(result['strategy.stageRemove'], false);
        assert.strictEqual(result['strategy.errorRaw'], '0x13');
        assert.strictEqual(result['strategy.errorSupplySensor'], true);
        assert.strictEqual(result['strategy.errorReturnSensor'], true);
        assert.strictEqual(result['strategy.errorReturnControl'], false);
        assert.strictEqual(result['strategy.errorSupplyControl'], false);
        assert.strictEqual(result['strategy.linkBoiler1'], true);
        assert.strictEqual(result['strategy.integralSupplyTarget'], 30);
        assert.strictEqual(result['strategy.tempChangeRate'], 10);
        assert.strictEqual(result['strategy.integralActual'], 769);
        assert.strictEqual(result['strategy.inputRaw'], '0x02');
        assert.strictEqual(result['strategy.inputHeatMeterCounter'], false);
        assert.strictEqual(result['strategy.inputExternalLoadLimit'], true);
        assert.strictEqual(result['strategy.boilerSequenceCode'], 2);
        assert.strictEqual(result['strategy.boilerSequence'], '2-1-3');
        assert.strictEqual(result['strategy.leadBoilerRuntimeMinutes'], 258);
        assert.strictEqual(result['strategy.releasedStages'], 1);
        assert.strictEqual(result['strategy.availableStages'], 2);
        assert.strictEqual(result['strategy.boiler1CommandRaw'], '0x13');
        assert.strictEqual(result['strategy.boiler1IsMaster'], true);
        assert.strictEqual(result['strategy.boiler2LeadBoiler'], true);
        assert.strictEqual(result['strategy.boiler2CommandRaw'], '0x0E');
        assert.strictEqual(result['strategy.boiler2LeadBoiler'], true);
        assert.strictEqual(result['strategy.boiler3CommandRaw'], '0x00');
        assert.strictEqual(result['strategy.boiler3IsMaster'], false);
        assert.strictEqual(result['strategy.boiler3LeadBoiler'], false);
        assert.strictEqual(result['strategy.boiler3Stage2On'], false);
        assert.strictEqual(result['strategy.inputTemperature'], 101);
        assert.strictEqual(result['strategy.heatMeterStartYearRaw'], 4);
        assert.strictEqual(result['strategy.heatMeterStartYear'], 1904);
        assert.strictEqual(result['strategy.heatMeterStartMonth'], 10);
        assert.strictEqual(result['strategy.heatMeterStartDay'], 0);
        assert.strictEqual(result['strategy.heatMeterPulseCounter'], undefined);
    });

    it('should parse outdoor system supply temperatures', () => {
        const line = 'ab008912' + '2d2b';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['outdoor.systemSupplyTarget'], 45);
        assert.strictEqual(result['outdoor.systemSupplyActual'], 43);
        assert.strictEqual(result['configuration.systemSupplyTarget'], 45);
        assert.strictEqual(result['configuration.systemSupplyActual'], 43);
    });

    it('should parse outdoor controller supply actual', () => {
        const line = 'ab008917' + '28';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['outdoor.controllerSupplyActual'], 40);
        assert.strictEqual(result['configuration.controllerSupplyActual'], 40);
    });

    it('should parse energy total minutes', () => {
        const line = 'ab009b1e' + '00015180';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['energy.totalMinutes'], 86400);
    });

    it('should not include values for missing data types', () => {
        const line = 'ab008900' + '0f0e';
        const result = parseTelegrams([line]);
        assert.ok(result);
        assert.strictEqual(result['outdoor.temperature'], 15);
        assert.strictEqual(result['boiler.supplyTempTarget'], undefined);
        assert.strictEqual(result['heating.1.dayMode'], undefined);
        assert.strictEqual(result['hotWater.tempTarget'], undefined);
        assert.strictEqual(result['energy.today'], undefined);
    });
});

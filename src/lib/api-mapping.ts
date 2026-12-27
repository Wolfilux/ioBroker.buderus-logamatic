import type { ApiOverview, ApiPoint, ApiSetting } from './api-device';
import type { ParsedValues } from '../types';
import { moduleName, parseTelegrams } from './parser';

/** Reuse the direct parser for the bridge's optional, read-only monitor blocks. */
export function diagnosticValues(overview: ApiOverview): ParsedValues {
    const identity = overview.controller?.identity;
    const address = identity?.address;
    const stride = identity?.monitor_stride;
    const blocks = overview.monitor_frames;
    if (address === undefined || !Number.isInteger(address) || address < 0 || address > 15 ||
        (stride !== 6 && stride !== 7) || !Array.isArray(blocks) || !blocks.length || blocks.length > 258) return {};
    const offsets = new Set<number>();
    const lines: string[] = [];
    for (const raw of blocks) {
        if (typeof raw !== 'string' || raw.length !== 20 ||
            !/^ab[0-9a-f]{2}(?:84|87|88|89|8f|9b)[0-9a-f]{14}$/i.test(raw)) return {};
        const block = Buffer.from(raw, 'hex');
        if (block[1] !== address || block[3] % stride !== 0) return {};
        // The direct parser indexes contiguous bytes, including on seven-stride controllers.
        block[3] = block[3] / stride * 6;
        const offset = block.readUInt16BE(2);
        if (offsets.has(offset)) return {};
        offsets.add(offset);
        lines.push(block.toString('hex'));
    }
    const values = parseTelegrams(lines, []) ?? {};
    // Do not infer zero faults from an incomplete error log.
    if (![0, 6, 12, 18, 24, 30, 36].every(i => offsets.has(0x8700 + i))) {
        for (const field of ['rawHex', 'nonZeroCodes', 'activeCount', 'activeMessages']) {
            delete values['errorProtocol.' + field];
        }
    }
    return values;
}

type StateValue = ParsedValues[string];
type Convert = (value: unknown) => StateValue | undefined;
interface Mapping {
    state: string;
    point: ApiPoint;
    read?: Convert;
    write?: Convert;
}

const numeric: Convert = v => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const onOff: Convert = value => {
    if (value === true || value === 1) return true;
    if (value === false || value === 0) return false;
    return undefined;
};

// Only map quantities whose unit and physical meaning agree with the serial adapter.
const globalMeasurements: Record<string, string[]> = {
    outdoor_temperature: ['outdoor.temperature', 'configuration.outdoorTemperature'],
    outdoor_damped: ['outdoor.temperatureDamped', 'configuration.outdoorTemperatureDamped'],
    system_flow_target: ['outdoor.systemSupplyTarget', 'configuration.systemSupplyTarget'],
    system_flow_temperature: ['outdoor.systemSupplyActual', 'configuration.systemSupplyActual'],
    controller_flow_temperature: ['outdoor.controllerSupplyActual', 'configuration.controllerSupplyActual'],
    boiler_flow_temperature: ['boiler.supplyTempActual'],
    boiler_flow_target: ['boiler.supplyTempTarget'],
    // Historical ID for register 28. The gateway labels it boiler flow temperature.
    boiler_flow_temperature_28: ['boiler.returnTempActual'],
    boiler_return_target: ['boiler.returnTempTarget'],
    boiler_pump_speed: ['boiler.pumpSpeed'],
    burner_on_temperature: ['boiler.burnerOnTemp'],
    burner_off_temperature: ['boiler.burnerOffTemp'],
    burner_control: ['boiler.burnerControl'],
    dhw_optimization_minutes: ['hotWater.byte4'],
    dhw_temperature: ['hotWater.tempActual'],
    dhw_target: ['hotWater.tempTarget'],
};

const circuitMeasurements: Record<string, string> = {
    room_temperature: 'roomTempActual', room_target: 'roomTempTarget',
    flow_temperature: 'supplyTempActual', flow_target: 'supplyTempTarget', heating_pump: 'pumpSpeed',
};

function circuitNumber(id: string | null | undefined, enabled: number[], model?: string): number | undefined {
    const match = /^(?:hk|hc)([0-9])$/i.exec(id ?? '');
    if (!match) return undefined;
    // Logamatic 4211's HK0 appears at monitor 0x8A, which the serial adapter calls HK5.
    const number = model === '4211' && match[1] === '0' ? 5 : Number(match[1]);
    return number >= 1 && enabled.includes(number) ? number : undefined;
}

const modeWords: Record<string, number> = {
    night: 0, nacht: 0, off: 0, aus: 0,
    day: 1, tag: 1, on: 1, ein: 1,
    auto: 2, automatik: 2, automatic: 2,
};

function recognizedMode(value: unknown): number | undefined {
    if (typeof value !== 'string') return undefined;
    const word = value.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(modeWords, word) ? modeWords[word] : undefined;
}

function modeConverters(point: ApiPoint) {
    function decode(value: unknown): number | undefined {
        return recognizedMode(value) ?? recognizedMode(point.options?.find(option => option.value === value)?.label);
    }
    function encode(value: unknown): StateValue | undefined {
        if (value !== 0 && value !== 1 && value !== 2) return undefined;
        // Send the option's original type. Some controllers have only two modes.
        const option = point.options?.find(item => decode(item.value) === value);
        if (typeof option?.value === 'string' || typeof option?.value === 'number') return option.value;
        return undefined;
    }
    return { decode, encode };
}

function numberSetting(point: ApiSetting, state: string, min: number, max: number, step: number): Mapping {
    const write = (value: unknown) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
        if (value < min || value > max || !Number.isInteger((value - min) / step)) return undefined;
        if ((point.min != null && value < point.min) || (point.max != null && value > point.max)) return undefined;
        if (point.step != null && point.step > 0) {
            const steps = (value - (point.min ?? 0)) / point.step;
            if (Math.abs(steps - Math.round(steps)) > 1e-8) return undefined;
        }
        return value;
    };
    return { point, state, read: numeric, write };
}

function* settingsMappings(settings: ApiSetting[], enabled: number[], model?: string): Generator<Mapping> {
    for (const point of settings) {
        const { decode, encode } = modeConverters(point);
        if (point.key === 'circulation.mode') {
            const labels = ['NIGHT', 'DAY', 'AUTO'];
            yield { state: 'hotWater.circulationMode', point,
                read: v => labels[decode(v) ?? -1], write: v => typeof v === 'string' ? encode(labels.indexOf(v)) : undefined };
            continue;
        }
        if (point.key === 'dhw.mode') {
            yield { state: 'hotWater.mode', point, write: encode };
            yield { state: 'hotWater.enabled', point,
                write: v => typeof v === 'boolean' ? encode(v ? 1 : 0) : undefined };
            continue;
        }
        if (point.key === 'dhw.target') {
            // Legacy reads expose the effective DHW target (which may be reduced at night).
            yield { ...numberSetting(point, 'hotWater.tempTarget', 10, 80, 1), read: undefined };
            continue;
        }
        const [circuit, field] = point.key.split('.');
        if (point.key !== `${circuit}.${field}` || (point.circuit_id && point.circuit_id !== circuit)) continue;
        const n = circuitNumber(circuit, enabled, model);
        if (n === undefined) continue;
        const prefix = `heating.${n}.`;
        switch (field) {
            case 'mode':
                yield { state: prefix + 'mode', point, write: encode };
                // The selected mode does not reveal the active day/night phase in AUTO.
                yield { state: prefix + 'dayMode', point, write: v => typeof v === 'boolean' ? encode(v ? 1 : 0) : undefined };
                break;
            case 'room_day': yield numberSetting(point, prefix + 'daySetpoint', 11, 30, 0.5); break;
            case 'room_night': yield numberSetting(point, prefix + 'nightSetpoint', 10, 29, 0.5); break;
            case 'summer_threshold': yield numberSetting(point, prefix + 'summerThreshold', 8, 18, 1); break;
        }
    }
}

const waterFlags: Record<string, string[]> = {
    dhw_automatic: ['hotWater.automatic', 'hotWater.status1Flag0'],
    dhw_charging: ['hotWater.charging', 'hotWater.status2Flag0'],
    dhw_day_mode: ['hotWater.dayMode', 'hotWater.status2Flag5'],
    dhw_enabled: ['hotWater.enabled'],
    dhw_warm: ['hotWater.warm', 'hotWater.status2Flag6'],
};

function byteValue(v: unknown): v is number {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 255;
}

const hexByte: Convert = v => byteValue(v) ? `0x${v.toString(16).toUpperCase().padStart(2, '0')}` : undefined;
const modeNumber: Convert = v => v === 0 || v === 1 || v === 2 ? v : undefined;
const flag = (bit: number): Convert => v => byteValue(v) ? (v & (1 << bit)) !== 0 : undefined;
const errorNames = ['Fehler Desinfektion', 'Fehler Fuehler', 'Fehler WW bleibt kalt', 'Fehler Anode'];

function isCirculationOutput(point: ApiPoint): boolean {
    return point.key === 'pump' && !point.circuit_id && point.label?.toLowerCase() === 'zirkulationspumpe';
}

function* globalMetricMappings(point: ApiPoint): Generator<Mapping> {
    if (Object.prototype.hasOwnProperty.call(globalMeasurements, point.key)) {
        for (const state of globalMeasurements[point.key]) yield { point, state, read: numeric };
    }
    if (Object.prototype.hasOwnProperty.call(waterFlags, point.key)) {
        for (const state of waterFlags[point.key]) yield { point, state, read: onOff };
    }
    switch (point.key) {
        case 'dhw_mode': yield { point, state: 'hotWater.mode', read: modeNumber }; break;
        case 'pump':
            // The generic key may describe a different pump on another profile.
            if (isCirculationOutput(point)) {
                yield { point, state: 'hotWater.circulationPumpOn', read: onOff };
            }
            break;
        case 'dhw_errors':
            yield { point, state: 'hotWater.error', read: v => byteValue(v) && v <= 15
                ? errorNames.find((_, bit) => (v & (1 << bit)) !== 0) ?? '' : undefined };
            for (let bit = 0; bit < 4; bit++) {
                yield { point, state: `hotWater.status1Flag${bit + 4}`, read: flag(bit) };
            }
            break;
        case 'burner_control':
            yield { point, state: 'boiler.firingLikely', read: v => byteValue(v) ? v > 0 : undefined };
            break;
        case 'boiler_status':
        case 'burner_status': {
            const operation = point.key === 'boiler_status';
            const prefix = operation ? 'boiler.operationFlag' : 'boiler.burnerStatusFlag';
            for (let bit = 0; bit < 8; bit++) yield { point, state: prefix + bit, read: flag(bit) };
            yield { point, state: operation ? 'boiler.status' : 'boiler.burnerStatus', read: hexByte };
            if (operation) {
                yield { point, state: 'boiler.operationRaw', read: hexByte };
                yield { point, state: 'boiler.idleReady', read: v => byteValue(v) ? v === 0x20 : undefined };
                yield { point, state: 'boiler.activeHeatDemand', read: v => byteValue(v) ? v === 0xA2 : undefined };
            }
            break;
        }
    }
}

function* metricMappings(metrics: ApiPoint[], enabled: number[], model?: string): Generator<Mapping> {
    // Monitor 0x84 offset 5 has three defined output bits. Preserve the legacy
    // numeric flag value only when the gateway supplies all three inputs.
    const charging = metrics.find(p => p.key === 'dhw_charging_pump' && !p.circuit_id);
    const circulation = metrics.find(isCirculationOutput);
    const reduction = metrics.find(p => p.key === 'dhw_solar_reduction' && !p.circuit_id);
    if (charging && circulation && reduction) {
        yield { point: charging, state: 'hotWater.pumpSpeed', read: () => {
            const bits = [charging, circulation, reduction].map(p => onOff(p.value));
            if (bits.some(bit => bit === undefined)) return undefined;
            return Number(bits[0]) + Number(bits[1]) * 2 + Number(bits[2]) * 4;
        } };
    }
    for (const point of metrics) {
        if (!point.circuit_id) {
            yield* globalMetricMappings(point);
            continue;
        }
        const n = circuitNumber(point.circuit_id, enabled, model);
        if (n === undefined) continue;
        const prefix = `heating.${n}.`;
        if (Object.prototype.hasOwnProperty.call(circuitMeasurements, point.key)) {
            yield { point, state: prefix + circuitMeasurements[point.key], read: numeric };
        }
        switch (point.key) {
            case 'heating_day_mode': yield { point, state: prefix + 'dayMode', read: onOff }; break;
            case 'heating_mode': yield { point, state: prefix + 'mode', read: modeNumber }; break;
            case 'heating_mode_flags':
                yield { point, state: prefix + 'operatingMode', read: v => {
                    if (v === 0) return 'MAN Aus';
                    if (v === 0x80) return 'MAN Ein';
                    if (v === 4) return 'AUT';
                    return hexByte(v);
                } };
                break;
            case 'heating_status':
                yield { point, state: prefix + 'status', read: v => byteValue(v)
                    ? ['Nacht', 'Nacht Sommer', 'Tag', 'Tag Sommer'][v] : undefined };
                break;
        }
    }
}

export function mapApiIdentity(identity?: { model?: string; version?: unknown; slots?: unknown } | null): ParsedValues {
    const values: ParsedValues = {};
    if (Array.isArray(identity?.version)) {
        const [major, minor] = identity.version;
        if (byteValue(major)) values['configuration.versionMajor'] = major;
        if (byteValue(minor)) values['configuration.versionMinor'] = minor;
    }
    if (Array.isArray(identity?.slots)) {
        const slots = ['1', '2', '3', '4', 'A'];
        for (const [index, slot] of slots.entries()) {
            const code = identity.slots[index];
            if (!byteValue(code)) continue;
            values[`configuration.slot${slot}ModuleCode`] = code;
            values[`configuration.slot${slot}Module`] = moduleName(code);
        }
    }
    return values;
}

export function mapApiStates(metrics: ApiPoint[], settings: ApiSetting[], enabled: number[], model?: string): ParsedValues {
    const result: ParsedValues = {};
    for (const source of [settingsMappings(settings, enabled, model), metricMappings(metrics, enabled, model)]) {
        for (const mapping of source) {
            const value = mapping.read?.(mapping.point.value);
            if (value !== undefined) result[mapping.state] = value;
        }
    }
    return result;
}

export function supportedApiStateIds(metrics: ApiPoint[], settings: ApiSetting[], enabled: number[], model?: string): Set<string> {
    const states = new Set<string>();
    for (const mapping of settingsMappings(settings, enabled, model)) if (mapping.read) states.add(mapping.state);
    for (const mapping of metricMappings(metrics, enabled, model)) states.add(mapping.state);
    return states;
}

export function apiBindingForState(id: string, settings: ApiSetting[], enabled: number[], model?: string) {
    for (const mapping of settingsMappings(settings, enabled, model)) {
        if (mapping.state === id && mapping.point.writable === true && mapping.write) {
            return { key: mapping.point.key, encode: mapping.write };
        }
    }
    return undefined;
}

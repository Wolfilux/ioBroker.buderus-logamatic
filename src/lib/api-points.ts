import type {} from '@iobroker/adapter-core';
import { ApiPoint, ApiSetting, ApiSnapshot, canWriteApiSetting } from './api-device';

export interface GatewayPoint {
    id: string;
    common: ioBroker.StateCommon;
    value: string | number | boolean | null;
    settingKey?: string;
}

// Keep ordinary names readable. The reserved '~' prefix makes the encoding
// reversible, even for an empty segment or a literal name beginning with '~'.
function idSegment(segment: string): string {
    if (/^[A-Za-z0-9_-]+$/.test(segment)) return segment;
    return '~' + Buffer.from(segment, 'utf16le').toString('hex');
}

function keyPath(key: string): string {
    return key.split('.').map(idSegment).join('.');
}

function metricId(point: ApiPoint): string {
    const scope = point.circuit_id == null ? 'system' : 'circuits.' + idSegment(point.circuit_id);
    return 'api.metrics.' + scope + '.' + keyPath(point.key);
}

function stateType(point: ApiPoint, value: unknown): ioBroker.StateCommon['type'] {
    if (point.kind === 'schedule') return 'string';
    if (point.kind !== 'enum') return 'number';
    if (point.options?.length) {
        if (point.options.every(option => typeof option.value === 'number')) return 'number';
        if (point.options.every(option => typeof option.value === 'string')) return 'string';
        return 'mixed';
    }
    const type = typeof value;
    if (type === 'string' || type === 'boolean' || type === 'number') return type;
    return 'mixed';
}

function scheduleValue(value: unknown): string | null {
    if (!Array.isArray(value)) return null;
    const days = [];
    for (const point of value) {
        if (!point || typeof point.day !== 'number' || typeof point.time !== 'string' || typeof point.level !== 'string') {
            return null;
        }
        days.push({ day: point.day, time: point.time, level: point.level });
    }
    return JSON.stringify(days);
}

function gatewayPoint(id: string, point: ApiSetting, current: unknown, writable: boolean): GatewayPoint {
    const type = stateType(point, current);
    const common: ioBroker.StateCommon = {
        name: point.label ?? point.key,
        type,
        role: point.kind === 'schedule' ? 'json' : writable ? 'level' : 'value',
        read: true,
        write: writable,
    };
    if (point.unit) common.unit = point.unit;
    if (point.min != null) common.min = point.min;
    if (point.max != null) common.max = point.max;
    if (point.step != null) common.step = point.step;
    if (point.kind === 'enum' && point.options?.length) {
        const labels = Object.fromEntries(point.options.map(option => [option.value, option.label]));
        // A mixed enum may contain both 1 and '1', which ioBroker cannot label separately.
        if (Object.keys(labels).length === point.options.length) common.states = labels;
    }
    if (point.kind === 'bitmask' && point.options?.length) {
        common.desc = point.options.map(option => `${option.value}: ${option.label}`).join(', ');
    }
    let value: GatewayPoint['value'] = null;
    if (point.kind === 'schedule') {
        value = scheduleValue(current);
    } else if (type === 'mixed' || type === typeof current) {
        if (typeof current === 'number' && Number.isFinite(current)) value = current;
        if (typeof current === 'string' || typeof current === 'boolean') value = current;
    }
    return writable ? { id, common, value, settingKey: point.key } : { id, common, value };
}

/** Project only declared datapoints. Overview metadata is never copied into ioBroker. */
export function gatewayPoints(snapshot: ApiSnapshot): GatewayPoint[] {
    const metricValues = new Map(snapshot.overview.metrics.map(metric => [metricId(metric), metric.value]));
    const settingValues = new Map(snapshot.overview.settings.map(setting => [setting.key, setting.value]));
    const points = snapshot.catalog.metrics.map(metric => {
        const id = metricId(metric);
        return gatewayPoint(id, metric, metricValues.get(id), false);
    });
    for (const setting of snapshot.catalog.settings) {
        const id = 'api.settings.' + keyPath(setting.key);
        points.push(gatewayPoint(id, setting, settingValues.get(setting.key), canWriteApiSetting(snapshot, setting.key)));
    }
    return points;
}

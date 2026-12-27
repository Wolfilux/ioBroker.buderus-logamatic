import { describe, it } from 'node:test';
import * as assert from 'assert';
import { ApiPoint, ApiSnapshot } from '../src/lib/api-device';
import { gatewayPoints } from '../src/lib/api-points';

function snapshot(): ApiSnapshot {
    return {
        catalog: { connected: true, control_access: true, metrics: [], settings: [] },
        overview: { connected: true, metrics: [], settings: [] },
    };
}

describe('Gateway datapoints', () => {
    it('joins metrics by key and circuit and preserves zero, false and absent readings', () => {
        const data = snapshot();
        const point: ApiPoint = { key: 'output', label: 'Burner output', kind: 'number', unit: '%' };
        data.catalog.metrics = [
            point, { ...point, circuit_id: 'hk0' }, { ...point, circuit_id: 'hk1' },
            { key: 'active', kind: 'enum' },
        ];
        data.overview.metrics = [
            { key: 'output', value: 0, circuit_id: 'hk0' }, { key: 'output', value: null },
            { key: 'active', value: false }, { key: 'unlisted', value: 'extra' },
        ];
        const points = gatewayPoints(data);
        assert.deepStrictEqual(points.map(p => [p.id, p.value]), [
            ['api.metrics.system.output', null], ['api.metrics.circuits.hk0.output', 0],
            ['api.metrics.circuits.hk1.output', null], ['api.metrics.system.active', false],
        ]);
        assert.strictEqual(points[1].common.unit, '%');
        assert.strictEqual(points[3].common.type, 'boolean');
        assert.ok(points.every(p => p.common.write === false && !p.settingKey));
    });

    it('keeps dotted keys readable and encodes ambiguous or forbidden segments uniquely', () => {
        const data = snapshot();
        data.catalog.metrics = [
            { key: 'x.y', circuit_id: 'a' }, { key: 'y', circuit_id: 'a.x' },
            { key: 'bad*key' }, { key: 'bad?key' }, { key: '~' }, { key: 'a..b' }, { key: 'a.~.b' },
        ];
        const ids = gatewayPoints(data).map(p => p.id);
        assert.strictEqual(ids[0], 'api.metrics.circuits.a.x.y');
        assert.strictEqual(new Set(ids).size, ids.length);
        assert.ok(ids.every(id => /^[A-Za-z0-9._~-]+$/.test(id) && !id.includes('..')));
    });

    it('uses catalog types and enum labels and exposes permitted settings by key', () => {
        const data = snapshot();
        const key = 'hk0.mode';
        data.catalog.settings = [{
            key, label: 'Mode', kind: 'enum', options: [{ value: 0, label: 'Night' }, { value: 1, label: 'Day' }],
            writable: true, write: { method: 'PATCH', path: '/api/v1/settings/hk0.mode' },
        }];
        data.overview.settings = [{ key, value: 0, revision: 0, circuit_id: 'hk0' }];
        const [point] = gatewayPoints(data);
        assert.strictEqual(point.id, 'api.settings.hk0.mode');
        assert.strictEqual(point.settingKey, key);
        assert.strictEqual(point.common.write, true);
        assert.strictEqual(point.common.type, 'number');
        assert.strictEqual(point.value, 0);
        assert.deepStrictEqual(point.common.states, { '0': 'Night', '1': 'Day' });

        data.catalog.settings[0].options = [{ value: 'auto', label: 'Automatic' }];
        data.overview.settings[0].value = 'auto';
        assert.strictEqual(gatewayPoints(data)[0].common.type, 'string');
        assert.strictEqual(gatewayPoints(data)[0].value, 'auto');

        data.catalog.control_access = false;
        assert.strictEqual(gatewayPoints(data)[0].settingKey, undefined);
        assert.strictEqual(gatewayPoints(data)[0].common.write, false);
        data.catalog.control_access = true;
        delete data.overview.settings[0].revision;
        assert.strictEqual(gatewayPoints(data)[0].common.write, false);
    });

    it('exposes schedule switch points as JSON and grants writes only to the matching schedule endpoint', () => {
        const data = snapshot();
        const key = 'dhw.schedule';
        data.catalog.settings = [{
            key, kind: 'schedule', writable: true, write: { method: 'PUT', path: '/api/v1/schedules/dhw.schedule' },
        }];
        const days = [{ day: 1, time: '06:00', level: 'on' }];
        data.overview.settings = [{ key, value: [{ ...days[0], extra: 'internal' }], revision: 2 }];
        const [schedule] = gatewayPoints(data);
        assert.strictEqual(schedule.common.role, 'json');
        assert.strictEqual(schedule.common.type, 'string');
        assert.strictEqual(schedule.value, JSON.stringify(days));
        assert.strictEqual(schedule.settingKey, key);
        data.overview.settings[0].value = [];
        assert.strictEqual(gatewayPoints(data)[0].value, '[]');
        data.catalog.settings[0].write = { method: 'PATCH', path: '/api/v1/settings/dhw.schedule' };
        assert.strictEqual(gatewayPoints(data)[0].settingKey, undefined);
    });
});

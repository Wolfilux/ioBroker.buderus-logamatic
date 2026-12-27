import { beforeEach, describe, it } from 'node:test';
import * as assert from 'assert';
import type { AdapterInstance } from '@iobroker/adapter-core';
import type { ApiSnapshot } from '../src/lib/api-device';
import { API_MISSING_STATES, GatewayStates } from '../src/lib/gateway-states';
import { adapterStateDefinitions, STATE_DEFINITIONS } from '../src/lib/state-definitions';

const mode = 'hotWater.circulationMode';
const apiMode = 'api.settings.circulation.mode';
const pump = 'hotWater.circulationPumpOn';
const missingRaw = 'hotWater.byte8';
const unavailable = { val: null, ack: true, q: 0x40 };
const defs = STATE_DEFINITIONS.filter(def => [mode, pump, missingRaw].includes(def.id));

type State = { val: ioBroker.StateValue; ack: boolean; q?: number };
type StateObject = { type: 'state'; common: Partial<ioBroker.StateCommon>; native: Record<string, unknown> };

class MemoryAdapter {
    readonly namespace = 'buderus-logamatic.0';
    readonly values = new Map<string, State>();
    readonly objects = new Map<string, StateObject>();

    constructor() {
        for (const def of defs) this.objects.set(def.id, { type: 'state', common: { ...def.common, write: false }, native: {} });
    }

    async setStateAsync(id: string, value: State | boolean, ack = false): Promise<void> {
        this.values.set(id, typeof value === 'boolean' ? { val: value, ack } : { ...value });
    }

    setStateChangedAsync = this.setStateAsync;

    async getObjectAsync(id: string): Promise<StateObject | undefined> { return this.objects.get(id); }

    async setObjectAsync(id: string, object: StateObject): Promise<void> { this.objects.set(id, object); }

    async setObjectNotExistsAsync(id: string, object: StateObject): Promise<void> {
        if (!this.objects.has(id)) this.objects.set(id, object);
    }

    async extendObjectAsync(id: string, update: { common: Partial<ioBroker.StateCommon> }): Promise<void> {
        const object = this.objects.get(id);
        assert.ok(object, `Missing object ${id}`);
        const common = { ...object.common, ...update.common };
        // ioBroker recursively merges enum labels when extending an existing object.
        if (typeof object.common.states === 'object' && typeof update.common.states === 'object') {
            common.states = { ...object.common.states, ...update.common.states };
        }
        this.objects.set(id, { ...object, common });
    }
}

function snapshot(revision = 2): ApiSnapshot {
    return {
        catalog: { connected: true, control_access: true,
            metrics: [{ key: 'pump', label: 'Zirkulationspumpe', kind: 'number' }],
            settings: [{ key: 'circulation.mode', label: 'Betriebsart Zirkulation', kind: 'enum', writable: true,
                options: ['night', 'day', 'auto'].map(value => ({ value, label: value.toUpperCase() })),
                write: { method: 'PATCH', path: '/api/v1/settings/circulation.mode' } }],
        },
        overview: { connected: true, updated_at: '2000-01-01T00:00:00Z',
            metrics: [{ key: 'pump', value: 0 }], settings: [{ key: 'circulation.mode', value: 'auto', revision }],
        },
    };
}

describe('Gateway state publication', () => {
    let db: MemoryAdapter;
    let publisher: GatewayStates;
    beforeEach(async () => {
        db = new MemoryAdapter();
        publisher = new GatewayStates(db as unknown as AdapterInstance, [], defs);
        await publisher.initialize();
    });

    it('publishes diagnostic blocks for the identified address and clears them on an older gateway', async () => {
        const diagnostics = adapterStateDefinitions([5]).filter(d =>
            /^(errorProtocol|configuration|hotWater|boiler)\./.test(d.id));
        for (const d of diagnostics) db.objects.set(d.id, {
            type: 'state', common: { ...d.common, write: false }, native: {},
        });
        publisher = new GatewayStates(db as unknown as AdapterInstance, [5], diagnostics);
        await publisher.initialize();
        const s = snapshot();
        const identity = { model: '4211', address: 7, monitor_stride: 7 };
        s.overview.controller = { identity };
        Object.assign(s.overview, { monitor_frames: [
            'ab078407001101000000', 'ab07890e050000000000', 'ab07882a810000000000',
            ...['00', '07', '0e', '15', '1c', '23', '2a'].map(off =>
                'ab0787' + off + (off === '00' ? '040000000000' : '000000000000')),
        ] });
        await publisher.update(s);
        assert.strictEqual(db.values.get('hotWater.programCode')?.val, 1);
        assert.strictEqual(db.values.get('configuration.slot1ErrorCode')?.val, 5);
        assert.strictEqual(db.values.get('boiler.operation2Flag7')?.val, true);
        assert.strictEqual(db.values.get('errorProtocol.activeCount')?.val, 1);
        assert.strictEqual(db.values.get(mode)?.val, 'AUTO');
        assert.strictEqual(publisher.command('hotWater.programCode', 0), undefined);
        assert.ok(!JSON.parse(String(db.values.get(API_MISSING_STATES)?.val)).includes(missingRaw));
        s.overview.monitor_frames = ['ab078700040000000000'];
        await publisher.update(s);
        assert.strictEqual(db.values.get('errorProtocol.byte00')?.val, 4);
        assert.deepStrictEqual(db.values.get('errorProtocol.activeCount'), unavailable);
        assert.deepStrictEqual(db.values.get('errorProtocol.activeMessages'), unavailable);
        await publisher.update(snapshot());
        assert.deepStrictEqual(db.values.get('hotWater.programCode'), unavailable);
        assert.deepStrictEqual(db.values.get('errorProtocol.activeCount'), unavailable);
    });

    it('rejects malformed, duplicate, foreign and parameter blocks without losing API data', async () => {
        const identity = { model: '4211', address: 0, monitor_stride: 6 };
        const good = 'ab008406000201000000';
        for (const bad of [good, 'ab018406000200000000', 'a9008406000200000000', 'ab008407112233445566', 'ab00', null]) {
            const s = snapshot();
            s.overview.controller = { identity };
            Object.assign(s.overview, { monitor_frames: [good, bad] });
            await publisher.update(s);
            assert.deepStrictEqual(db.values.get(missingRaw), unavailable);
            assert.strictEqual(db.values.get(mode)?.val, 'AUTO');
        }
    });

    it('serves both state names and writes using the revision published to ioBroker', async () => {
        await publisher.update(snapshot());
        assert.strictEqual(db.values.get(pump)?.val, false);
        assert.strictEqual(db.values.get(apiMode)?.val, 'auto');
        assert.strictEqual(db.values.get(mode)?.val, 'AUTO');
        const edit = { key: 'circulation.mode', value: 'night', revision: 2 };
        assert.deepStrictEqual(publisher.command(apiMode, 'night'), edit);
        assert.deepStrictEqual(publisher.command(mode, 'NIGHT'), edit);
        const publishing = publisher.update(snapshot(3));
        assert.deepStrictEqual(publisher.command(mode, 'NIGHT'), edit);
        await publishing;
        assert.deepStrictEqual(publisher.command(mode, 'NIGHT'), { ...edit, revision: 3 });
        assert.strictEqual(publisher.command(pump, true), undefined);
    });

    it('distinguishes a missing reading from a missing capability and clears removed controls', async () => {
        const s = snapshot();
        await publisher.update(s);
        s.overview.metrics = [];
        s.catalog.settings = [];
        await publisher.update(s);
        for (const id of [pump, mode, apiMode, 'api.metrics.system.pump']) assert.deepStrictEqual(db.values.get(id), unavailable);
        const missing = JSON.parse(String(db.values.get(API_MISSING_STATES)?.val));
        assert.deepStrictEqual(missing, [missingRaw, mode].sort());
        for (const id of [mode, apiMode]) {
            assert.strictEqual(db.objects.get(id)?.common.write, false);
            assert.strictEqual(publisher.command(id, 'DAY'), undefined);
        }
        await db.setStateAsync(mode, { val: 'DAY', ack: false });
        await publisher.restoreRejectedWrite(mode);
        assert.deepStrictEqual(db.values.get(mode), unavailable);
    });

    it('revokes writes on disconnection and restores read-only observations after reconnecting', async () => {
        await publisher.update(snapshot());
        await publisher.disconnected();
        assert.strictEqual(db.values.get('info.connection')?.val, false);
        for (const id of [pump, mode, apiMode]) assert.deepStrictEqual(db.values.get(id), unavailable);
        for (const id of [mode, apiMode]) {
            assert.strictEqual(db.objects.get(id)?.common.write, false);
            assert.strictEqual(publisher.command(id, 'DAY'), undefined);
        }
        const readOnly = snapshot();
        readOnly.catalog.control_access = false;
        await publisher.update(readOnly);
        assert.strictEqual(db.values.get('info.connection')?.val, true);
        assert.strictEqual(db.values.get(mode)?.val, 'AUTO');
        assert.strictEqual(db.objects.get(apiMode)?.common.write, false);
        assert.strictEqual(publisher.command(mode, 'NIGHT'), undefined);
        await db.setStateAsync(mode, { val: 'DAY', ack: false });
        await publisher.restoreRejectedWrite(mode);
        assert.deepStrictEqual(db.values.get(mode), { val: 'AUTO', ack: true, q: 0 });
    });

    it('removes withdrawn enum options while preserving user metadata', async () => {
        const s = snapshot();
        await publisher.update(s);
        db.objects.get(apiMode)!.native = { userSetting: true };
        const onlyAuto = { value: 'auto', label: 'Schedule' };
        s.catalog.settings[0].options = [onlyAuto];
        await publisher.update(s);
        assert.deepStrictEqual(db.objects.get(apiMode)?.common.states, { auto: 'Schedule' });
        assert.deepStrictEqual(db.objects.get(apiMode)?.native, { userSetting: true });
        assert.strictEqual(publisher.command(mode, 'NIGHT'), undefined);
    });
});

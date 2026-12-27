import { afterEach, beforeEach, describe, it } from 'node:test';
import * as assert from 'assert';
import { once } from 'events';
import * as http from 'http';
import { AddressInfo } from 'net';
import { ApiCatalog, ApiDevice, ApiOverview, ApiSetting, ApiSnapshot } from '../src/lib/api-device';

const settingPath = '/api/v1/settings/circulation.mode';
const catalogPath = '/api/v1/datapoints';
const overviewPath = '/api/v1/overview';

function sendJson(res: http.ServerResponse, value: unknown, status = 200): void {
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
}

describe('ApiDevice', () => {
    let servers: http.Server[];
    let device: ApiDevice;
    let catalog: ApiCatalog;
    let overview: ApiOverview;
    let requests: { method?: string; url?: string; authorization?: string; body?: unknown }[];
    let messages: string[];
    let onWrite: (res: http.ServerResponse, value: unknown) => void;
    let gatewayUrl: string;

    async function server(handler: http.RequestListener): Promise<string> {
        const srv = http.createServer(handler);
        servers.push(srv);
        await new Promise<void>(resolve => srv.listen(0, '127.0.0.1', resolve));
        return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    }

    beforeEach(async () => {
        servers = [];
        messages = [];
        requests = [];
        const setting: ApiSetting = {
            key: 'circulation.mode', label: 'Circulation mode', kind: 'enum', writable: true,
            options: [{ value: 'auto', label: 'Automatic' }, { value: 'day', label: 'Day' }],
            write: { method: 'PATCH', path: settingPath },
        };
        catalog = { connected: true, control_access: true, metrics: [], settings: [setting] };
        overview = { connected: true, metrics: [], settings: [{ key: setting.key, value: 'auto', revision: 3, writable: true }] };
        onWrite = res => sendJson(res, { status: 'confirmed' });
        gatewayUrl = await server(async (req, res) => {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
            requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body });
            if (req.url === catalogPath) sendJson(res, catalog);
            else if (req.url === overviewPath) sendJson(res, overview);
            else onWrite(res, body);
        });
        device = new ApiDevice(gatewayUrl + '/api/v1/', 'fixture-token', 60, (_level, msg) => messages.push(msg));
    });

    afterEach(async () => {
        await device.stop();
        await Promise.all(servers.map(srv => new Promise<void>(resolve => {
            srv.close(() => resolve());
            srv.closeAllConnections();
        })));
    });

    async function write(key: string, value: unknown): Promise<ApiSnapshot> {
        const received = once(device, 'snapshot');
        device.writeSetting(key, value);
        return (await received)[0];
    }

    it('authenticates both GETs, sends one revision-checked PATCH and publishes its readback', async () => {
        const channels: string[] = [];
        device.on('connected', () => channels.push('connected'));
        device.on('disconnected', () => channels.push('disconnected'));
        onWrite = res => {
            overview.settings[0].value = 'day';
            overview.settings[0].revision = 4;
            sendJson(res, { status: 'confirmed' });
        };
        await device.start();
        const snapshot = await write('circulation.mode', 'day');
        assert.strictEqual(snapshot.overview.settings[0].value, 'day');
        assert.deepStrictEqual(requests.map(r => [r.method, r.url]), [
            ['GET', catalogPath], ['GET', overviewPath], ['PATCH', settingPath], ['GET', catalogPath], ['GET', overviewPath],
        ]);
        assert.deepStrictEqual(requests[2].body, { value: 'day', expected_revision: 3 });
        assert.ok(requests.every(r => r.authorization === 'Bearer fixture-token'));
        await device.stop();
        assert.deepStrictEqual(channels, ['connected', 'disconnected']);
    });

    it('tests both authenticated reads without a write, poll timer or change to the running device', async () => {
        catalog.control_access = false;
        const test = () => ApiDevice.testConnection(gatewayUrl, 'fixture-token');
        assert.deepStrictEqual(await test(), { result: 'readOnly' });
        assert.deepStrictEqual(requests.map(r => r.url), [catalogPath, overviewPath]);
        catalog.control_access = true;
        assert.deepStrictEqual(await test(), { result: 'control' });
        overview.connected = false;
        assert.deepStrictEqual(await test(), { error: 'offline' });
        assert.ok(requests.every(r => r.method === 'GET' && r.authorization === 'Bearer fixture-token'));
    });

    it('returns only safe connection test results for invalid URLs, tokens and incompatible gateways', async () => {
        const denied = await server((_req, res) => sendJson(res, { detail: 'private' }, 401));
        assert.deepStrictEqual(await ApiDevice.testConnection(denied, 'secret'), { error: 'unauthorized' });
        assert.deepStrictEqual(await ApiDevice.testConnection(gatewayUrl, ''), { error: 'invalidConfig' });
        assert.deepStrictEqual(await ApiDevice.testConnection('ftp://invalid', 'secret'), { error: 'invalidConfig' });
        const incompatible = await server((_req, res) => sendJson(res, { secret: 'private' }));
        assert.deepStrictEqual(await ApiDevice.testConnection(incompatible, 'secret'), { error: 'incompatible' });
    });

    it('waits for a slow controller readback past the GET deadline without repeating the write', async () => {
        onWrite = res => {
            setTimeout(() => {
                overview.settings[0].value = 'day';
                overview.settings[0].revision = 4;
                sendJson(res, { status: 'confirmed' });
            }, 10_300);
        };
        await device.start();
        const snapshot = await write('circulation.mode', 'day');
        assert.strictEqual(snapshot.overview.settings[0].value, 'day');
        assert.strictEqual(requests.filter(r => r.method === 'PATCH').length, 1);
        assert.deepStrictEqual(messages, []);
    });

    it('reads back without writing when the caller supplied a stale published revision', async () => {
        await device.start();
        const received = once(device, 'snapshot');
        device.writeSetting('circulation.mode', 'day', 2);
        const [snapshot] = await received;
        assert.strictEqual(snapshot.overview.settings[0].revision, 3);
        assert.ok(requests.every(r => r.method === 'GET'));
        assert.ok(messages.some(m => m.includes('revision')));
    });

    it('handles a conflict with reads only and rejects a queued edit based on the superseded revision', async () => {
        onWrite = res => {
            overview.settings[0].revision = 4;
            sendJson(res, { detail: 'private conflict detail' }, 409);
        };
        await device.start();
        const readbacks = new Promise<void>(resolve => {
            let count = 0;
            device.on('snapshot', () => { if (++count === 2) resolve(); });
        });
        device.writeSetting('circulation.mode', 'day');
        device.writeSetting('circulation.mode', 'auto');
        await readbacks;
        assert.deepStrictEqual(requests.slice(2).map(r => r.method), ['PATCH', 'GET', 'GET', 'GET', 'GET']);
        assert.deepStrictEqual(requests[2].body, { value: 'day', expected_revision: 3 });
        assert.ok(messages.some(m => m.includes('409')));
        assert.ok(messages.every(m => !m.includes('private conflict detail') && !m.includes('fixture-token')));
    });

    it('reports unconfirmed and failed writes and publishes only values read from the gateway', async () => {
        await device.start();
        for (const status of ['unconfirmed', 'failed']) {
            onWrite = res => sendJson(res, { status, detail: 'private response detail' });
            const snapshot = await write('circulation.mode', 'day');
            assert.strictEqual(snapshot.overview.settings[0].value, 'auto');
            assert.ok(messages.some(m => m.includes(`write ${status}`)));
        }
        assert.ok(messages.every(m => !m.includes('private response detail')));
    });

    it('rejects invalid options, read-only catalogs and off-origin descriptors', async () => {
        let externalCount = 0;
        const external = await server((_req, res) => { externalCount++; sendJson(res, {}); });
        await device.start();
        await write('circulation.mode', 'invalid');
        catalog.control_access = false;
        const freshCatalog = once(device, 'snapshot');
        device.triggerPoll();
        await freshCatalog;
        await write('circulation.mode', 'day');
        catalog.control_access = true;
        catalog.settings[0].write!.path = external + settingPath;
        const maliciousCatalog = once(device, 'snapshot');
        device.triggerPoll();
        await maliciousCatalog;
        await write('circulation.mode', 'day');
        assert.ok(requests.every(r => r.method === 'GET'));
        assert.strictEqual(externalCount, 0);
    });

    it('never sends the bearer token to a redirect target', async () => {
        let externalCount = 0;
        const external = await server((_req, res) => { externalCount++; sendJson(res, {}); });
        await device.start();
        onWrite = res => res.writeHead(307, { Location: external + '/receive' }).end();
        await write('circulation.mode', 'day');
        assert.strictEqual(externalCount, 0);
        assert.ok(messages.some(m => m.includes('Gateway write not confirmed')));
        assert.strictEqual(requests.filter(r => r.method === 'PATCH').length, 1);
        assert.ok(messages.every(m => !m.includes('fixture-token')));
    });

    it('validates number ranges, steps and schedule entries before sending changes', async () => {
        const scheduleKey = 'dhw.schedule';
        catalog.settings.push({ key: 'dhw.target', label: 'Target', kind: 'number', writable: true,
            min: 40, max: 60, step: 0.5, write: { method: 'PATCH', path: '/api/v1/settings/dhw.target' } },
        { key: scheduleKey, label: 'Schedule', kind: 'schedule', writable: true, minute_step: 10, max_per_day: 2,
            options: [{ value: 'on', label: 'On' }], write: { method: 'PUT', path: '/api/v1/schedules/dhw.schedule' } });
        overview.settings.push({ key: 'dhw.target', revision: 1 }, { key: scheduleKey, revision: 4 });
        await device.start();
        const point = { day: 1, time: '08:00', level: 'on' };
        await write('dhw.target', 61);
        await write('dhw.target', 50.1);
        await write(scheduleKey, 'invalid JSON');
        await write(scheduleKey, [{ ...point, time: '08:05' }]);
        await write(scheduleKey, [point, point]);
        await write(scheduleKey, [{ ...point, day: 8 }]);
        assert.ok(requests.every(r => r.method === 'GET'));
        await write(scheduleKey, JSON.stringify([point]));
        const writes = requests.filter(r => r.method !== 'GET');
        assert.deepStrictEqual(writes.map(r => [r.method, r.url, r.body]), [
            ['PUT', '/api/v1/schedules/dhw.schedule', { days: [point], expected_revision: 4 }],
        ]);
    });

    it('aborts an in-flight poll at stop and coalesces repeated refreshes', async () => {
        let count = 0;
        let received!: () => void;
        const firstRequest = new Promise<void>(resolve => { received = resolve; });
        // Leave the response pending to exercise abort rather than normal completion.
        const slow = await server(() => { count++; received(); });
        device = new ApiDevice(slow, 'fixture-token', 60, () => {});
        const start = device.start();
        await firstRequest;
        device.triggerPoll();
        device.triggerPoll();
        await device.stop();
        await start;
        device.triggerPoll();
        device.writeSetting('circulation.mode', 'day');
        assert.strictEqual(count, 1);
    });
});

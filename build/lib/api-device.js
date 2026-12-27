"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiDevice = void 0;
exports.canWriteApiSetting = canWriteApiSetting;
const events_1 = require("events");
const READ_TIMEOUT_MS = 10000;
// PATCH and PUT finish only after the bridge has compared and reread the controller.
const WRITE_TIMEOUT_MS = 120000;
class InvalidGatewayResponse extends Error {
}
class HttpError extends Error {
    constructor(status) {
        super(`HTTP ${status}`);
        this.status = status;
    }
}
function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isPoint(value, catalog) {
    if (!isObject(value) || typeof value.key !== 'string' || value.key.length === 0)
        return false;
    if ((catalog || value.label !== undefined) && typeof value.label !== 'string')
        return false;
    if ((catalog || value.kind !== undefined) && !['number', 'enum', 'bitmask', 'schedule'].includes(String(value.kind)))
        return false;
    if (value.writable !== undefined && typeof value.writable !== 'boolean')
        return false;
    if (value.circuit_id != null && typeof value.circuit_id !== 'string')
        return false;
    if (value.unit !== undefined && typeof value.unit !== 'string')
        return false;
    if (value.options != null && (!Array.isArray(value.options) || !value.options.every(option => isObject(option) && typeof option.label === 'string' &&
        (typeof option.value === 'string' || typeof option.value === 'number'))))
        return false;
    if (value.write != null && (!isObject(value.write) || typeof value.write.path !== 'string' ||
        !['PATCH', 'PUT'].includes(String(value.write.method))))
        return false;
    for (const key of ['min', 'max', 'step', 'minute_step', 'min_points', 'max_per_day', 'max_per_week']) {
        if (value[key] != null && !Number.isFinite(value[key]))
            return false;
    }
    return value.revision == null || (Number.isSafeInteger(value.revision) && Number(value.revision) >= 0);
}
function isOverview(value, catalog = false) {
    if (!isObject(value) || typeof value.connected !== 'boolean')
        return false;
    if (value.controller !== undefined) {
        if (!isObject(value.controller))
            return false;
        const identity = value.controller.identity;
        if (identity != null && (!isObject(identity) || (identity.model != null && typeof identity.model !== 'string')))
            return false;
    }
    return (value.updated_at == null || typeof value.updated_at === 'string') &&
        Array.isArray(value.metrics) && value.metrics.every(point => isPoint(point, catalog)) &&
        new Set(value.metrics.map(point => JSON.stringify([point.circuit_id ?? null, point.key]))).size === value.metrics.length &&
        Array.isArray(value.settings) && value.settings.every(point => isPoint(point, catalog)) &&
        new Set(value.settings.map(setting => setting.key)).size === value.settings.length;
}
function isCatalog(value) {
    return isObject(value) && typeof value.control_access === 'boolean' && isOverview(value, true);
}
function canWriteApiSetting(snapshot, key) {
    const setting = snapshot.catalog.settings.find(item => item.key === key);
    const current = snapshot.overview.settings.find(item => item.key === key);
    if (!snapshot.catalog.connected || !snapshot.overview.connected || !snapshot.catalog.control_access ||
        !setting?.writable || !current || current.writable === false || current.revision === undefined ||
        !Number.isSafeInteger(current.revision) || current.revision < 0 || key === '.' || key === '..')
        return false;
    const schedule = setting.kind === 'schedule';
    const path = `/api/v1/${schedule ? 'schedules' : 'settings'}/${encodeURIComponent(key)}`;
    return setting.write?.path === path && setting.write.method === (schedule ? 'PUT' : 'PATCH');
}
function scheduleDays(setting, value) {
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        }
        catch {
            throw new Error('Invalid schedule JSON');
        }
    }
    if (!Array.isArray(value) || value.length < (setting.min_points ?? 0) ||
        value.length > Math.min(256, setting.max_per_week ?? 256))
        throw new Error('Invalid number of schedule points');
    const times = new Set();
    const counts = new Map();
    for (const point of value) {
        if (!isObject(point) || Object.keys(point).length !== 3 || !Number.isInteger(point.day) ||
            typeof point.day !== 'number' || point.day < 1 || point.day > 7 || typeof point.time !== 'string' ||
            !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(point.time) || typeof point.level !== 'string' ||
            !point.level.length || point.level.length > 40)
            throw new Error('Invalid schedule point');
        if (setting.options?.length && !setting.options.some(opt => opt.value === point.level)) {
            throw new Error('Invalid schedule level');
        }
        const [hour, minute] = point.time.split(':').map(Number);
        if ((hour * 60 + minute) % (setting.minute_step ?? 1) !== 0)
            throw new Error('Invalid schedule time step');
        const slot = `${point.day}/${point.time}`;
        if (times.has(slot))
            throw new Error('Duplicate schedule time');
        times.add(slot);
        const count = (counts.get(point.day) ?? 0) + 1;
        if (setting.max_per_day != null && count > setting.max_per_day)
            throw new Error('Too many schedule points per day');
        counts.set(point.day, count);
    }
    return value;
}
function settingPayload(setting, value, revision) {
    if (setting.kind === 'schedule') {
        return { days: scheduleDays(setting, value), expected_revision: revision };
    }
    if (setting.kind === 'enum') {
        if (!setting.options?.some(option => option.value === value))
            throw new Error('Invalid enum option');
    }
    else if (setting.kind === 'number' || setting.kind === 'bitmask') {
        if (typeof value !== 'number' || !Number.isFinite(value) || (setting.min != null && value < setting.min) ||
            (setting.max != null && value > setting.max) || (setting.kind === 'bitmask' && !Number.isSafeInteger(value))) {
            throw new Error('Invalid numeric value');
        }
        if (setting.step != null) {
            const steps = (value - (setting.min ?? 0)) / setting.step;
            if (!(setting.step > 0) || Math.abs(steps - Math.round(steps)) > 1e-8)
                throw new Error('Invalid numeric step');
        }
    }
    else {
        throw new Error('Unknown setting kind');
    }
    return { value, expected_revision: revision };
}
class ApiDevice extends events_1.EventEmitter {
    constructor(apiUrl, apiToken, pollingInterval, log) {
        super();
        this.apiToken = apiToken;
        this.log = log;
        this.active = false;
        this.queue = Promise.resolve();
        this.pollQueued = false;
        let url;
        try {
            url = new URL(apiUrl);
        }
        catch {
            throw new Error('Invalid gateway API URL');
        }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
            !['', '/api/v1'].includes(url.pathname.replace(/\/$/, ''))) {
            throw new Error('Expected an HTTP(S) gateway origin or /api/v1 URL without credentials');
        }
        if (!apiToken || /\s/.test(apiToken))
            throw new Error('Missing or invalid gateway API token');
        this.origin = url.origin;
        this.intervalMs = Math.max(1000, (Number.isFinite(pollingInterval) ? pollingInterval : 60) * 1000);
    }
    /** One-shot Admin check. Isolate cancellation and leave the running poll/write queue untouched. */
    static async testConnection(url, token) {
        let probe;
        try {
            probe = new ApiDevice(url, token, 60, () => { });
        }
        catch {
            return { error: 'invalidConfig' };
        }
        try {
            const catalog = await probe.readCatalog();
            const overview = await probe.readOverview();
            if (!catalog.connected || !overview.connected)
                return { error: 'offline' };
            return { result: catalog.control_access ? 'control' : 'readOnly' };
        }
        catch (error) {
            if (error instanceof HttpError && [401, 403].includes(error.status))
                return { error: 'unauthorized' };
            if (error instanceof InvalidGatewayResponse)
                return { error: 'incompatible' };
            return { error: 'unreachable' };
        }
    }
    async start() {
        if (this.active)
            return;
        this.active = true;
        this.timer = setInterval(() => this.triggerPoll(), this.intervalMs);
        this.triggerPoll();
        await this.queue;
    }
    async stop() {
        this.active = false;
        clearInterval(this.timer);
        this.requestController?.abort();
        await this.queue;
        this.snapshot = undefined;
        this.setConnected(false);
    }
    triggerPoll() {
        if (!this.active || this.pollQueued)
            return;
        this.pollQueued = true;
        this.enqueue(async () => {
            try {
                await this.poll();
            }
            finally {
                this.pollQueued = false;
            }
        });
    }
    writeSetting(key, value, expectedRevision) {
        if (!this.active)
            return;
        // Use the revision the caller saw. A queued edit must not silently overwrite a newer revision.
        const revision = expectedRevision === undefined
            ? this.snapshot?.overview.settings.find(item => item.key === key)?.revision
            : expectedRevision;
        this.enqueue(async () => {
            if (!this.active)
                return;
            try {
                await this.write(key, value, revision);
            }
            catch (error) {
                if (this.active)
                    this.log('warn', `Gateway write not confirmed: ${this.message(error)}`);
            }
            // Even a timeout or 409 needs a readback, never a repeated write.
            if (this.active)
                await this.poll();
        });
    }
    enqueue(job) {
        this.queue = this.queue.then(job).catch(() => {
            if (this.active)
                this.log('error', 'Gateway operation could not be completed');
        });
    }
    async readCatalog() {
        const catalog = await this.request('/api/v1/datapoints');
        if (!isCatalog(catalog))
            throw new InvalidGatewayResponse('Invalid datapoints response');
        return catalog;
    }
    async readOverview() {
        const overview = await this.request('/api/v1/overview');
        if (!isOverview(overview))
            throw new InvalidGatewayResponse('Invalid overview response');
        return overview;
    }
    async poll() {
        if (!this.active)
            return;
        try {
            const catalog = await this.readCatalog();
            if (!this.active)
                return;
            const overview = await this.readOverview();
            if (!this.active)
                return;
            this.snapshot = { catalog, overview };
            this.setConnected(catalog.connected && overview.connected);
            this.emit('snapshot', this.snapshot);
        }
        catch (error) {
            if (!this.active)
                return;
            this.snapshot = undefined;
            this.setConnected(false);
            this.log('warn', `Gateway poll failed: ${this.message(error)}`);
        }
    }
    async write(key, value, revision) {
        const snapshot = this.snapshot;
        const setting = snapshot?.catalog.settings.find(item => item.key === key);
        const current = snapshot?.overview.settings.find(item => item.key === key);
        if (!snapshot || !setting?.write || !canWriteApiSetting(snapshot, key))
            throw new Error('Setting is not writable');
        if (revision === undefined || current?.revision !== revision) {
            throw new Error('Setting revision is missing or has changed');
        }
        const result = await this.request(setting.write.path, setting.write.method, settingPayload(setting, value, revision));
        if (isObject(result) && ['failed', 'unconfirmed'].includes(String(result.status))) {
            throw new Error(`Gateway reports write ${result.status}`);
        }
    }
    async request(path, method = 'GET', body) {
        const controller = new AbortController();
        this.requestController = controller;
        const timeout = setTimeout(() => controller.abort(), method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
        try {
            const headers = { Authorization: `Bearer ${this.apiToken}`, Accept: 'application/json' };
            if (body)
                headers['Content-Type'] = 'application/json';
            const response = await fetch(this.origin + path, {
                method, headers, body: body && JSON.stringify(body), signal: controller.signal, redirect: 'error',
            }).catch(() => { throw new Error('Gateway request failed or timed out'); });
            if (!response.ok) {
                void response.body?.cancel().catch(() => { });
                throw new HttpError(response.status);
            }
            if (response.status === 204)
                return null;
            try {
                return await response.json();
            }
            catch {
                throw new InvalidGatewayResponse('Invalid JSON response');
            }
        }
        finally {
            clearTimeout(timeout);
            this.requestController = undefined;
        }
    }
    setConnected(connected) {
        if (connected === this.connected)
            return;
        this.connected = connected;
        this.emit(connected ? 'connected' : 'disconnected');
    }
    message(error) {
        return error instanceof Error ? error.message : 'Gateway error';
    }
}
exports.ApiDevice = ApiDevice;

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GatewayStates = exports.API_MISSING_STATES = void 0;
const api_device_1 = require("./api-device");
const api_mapping_1 = require("./api-mapping");
const api_points_1 = require("./api-points");
exports.API_MISSING_STATES = 'info.apiMissingStates';
const unavailable = { val: null, ack: true, q: 0x40 };
/** Publishes a single gateway snapshot and keeps the original ioBroker IDs usable where supported. */
class GatewayStates {
    constructor(adapter, circuits, defs) {
        this.adapter = adapter;
        this.circuits = circuits;
        this.writes = new Map();
        this.lastValues = new Map();
        this.metadata = new Map();
        this.available = new Set();
        this.legacy = defs.filter(def => def.type === 'state' && !/^(info|commands)\./.test(def.id));
    }
    async resetPreviousApiPoints(objects) {
        for (const [fullId, obj] of Object.entries(objects)) {
            const id = fullId.slice(this.adapter.namespace.length + 1);
            const heating = /^heating\.(\d+)\./.exec(id);
            const disabledCircuit = heating && !this.circuits.includes(Number(heating[1]));
            if (obj.type !== 'state' || !(id.startsWith('api.') || id === exports.API_MISSING_STATES || disabledCircuit))
                continue;
            if (obj.common.write)
                await this.adapter.extendObjectAsync(id, { common: { write: false } });
            await this.adapter.setStateChangedAsync(id, unavailable);
        }
    }
    async invalidateLegacy() {
        for (const def of this.legacy)
            await this.adapter.setStateChangedAsync(def.id, unavailable);
        await this.adapter.setStateAsync('info.lastUpdate', unavailable);
    }
    async initialize() {
        await this.adapter.setObjectNotExistsAsync(exports.API_MISSING_STATES, { type: 'state', common: {
                name: 'Direct controller states without an API equivalent', role: 'json', type: 'string', read: true, write: false,
            }, native: {} });
        await this.invalidateLegacy();
    }
    async disconnected() {
        await this.adapter.setStateChangedAsync('info.connection', false, true);
        const writable = [...this.writes.keys()];
        this.writes.clear();
        for (const id of writable)
            await this.adapter.extendObjectAsync(id, { common: { write: false } });
        for (const id of this.available)
            await this.adapter.setStateChangedAsync(id, unavailable);
        this.available.clear();
        this.lastValues.clear();
        this.metadata.clear();
    }
    async restoreRejectedWrite(id) {
        const value = this.lastValues.get(id);
        await this.adapter.setStateChangedAsync(id, value == null ? unavailable : { val: value, ack: true, q: 0 });
    }
    command(id, value) {
        const binding = this.writes.get(id);
        if (!binding)
            return undefined;
        const encoded = binding.encode(value);
        if (encoded !== undefined)
            return { key: binding.key, value: encoded, revision: binding.revision };
    }
    async updatePointObject(id, common) {
        const previous = await this.adapter.getObjectAsync(id);
        if (previous?.type !== 'state') {
            await this.adapter.setObjectNotExistsAsync(id, { type: 'state', common, native: {} });
            return;
        }
        // extendObject merges option dictionaries, which would retain obsolete enum choices.
        const { states, min, max, step, unit, desc, ...retained } = previous.common;
        await this.adapter.setObjectAsync(id, { ...previous, common: { ...retained, ...common } });
    }
    async update(snapshot) {
        const { catalog, overview } = snapshot;
        if (!catalog.connected || !overview.connected) {
            await this.disconnected();
            return;
        }
        const identity = overview.controller?.identity;
        const caps = (0, api_mapping_1.supportedApiStateIds)(catalog.metrics, catalog.settings, this.circuits, identity?.model);
        const identityStates = (0, api_mapping_1.mapApiIdentity)(identity);
        for (const id of Object.keys(identityStates))
            caps.add(id);
        // Catalog entries supply labels/options; overview entries supply current values, timestamps and revisions.
        const metricsById = new Map(overview.metrics.map(p => [JSON.stringify([p.circuit_id ?? null, p.key]), p]));
        const settingsByKey = new Map(overview.settings.map(p => [p.key, p]));
        const metrics = catalog.metrics.map(p => ({ ...p, value: metricsById.get(JSON.stringify([p.circuit_id ?? null, p.key]))?.value }));
        const settings = catalog.settings.map(p => ({ ...p, value: settingsByKey.get(p.key)?.value }));
        const values = { ...(0, api_mapping_1.mapApiStates)(metrics, settings, this.circuits, identity?.model), ...identityStates };
        const diagnostics = (0, api_mapping_1.diagnosticValues)(overview);
        const writes = new Map();
        const ids = new Set();
        const metadata = new Map();
        for (const point of (0, api_points_1.gatewayPoints)(snapshot)) {
            ids.add(point.id);
            const signature = JSON.stringify(point.common);
            if (this.metadata.get(point.id) !== signature) {
                await this.updatePointObject(point.id, point.common);
            }
            metadata.set(point.id, signature);
            if (point.settingKey)
                writes.set(point.id, {
                    key: point.settingKey, revision: settingsByKey.get(point.settingKey).revision, encode: value => value,
                });
            this.lastValues.set(point.id, point.value);
            await this.adapter.setStateChangedAsync(point.id, { val: point.value, ack: true, q: point.value === null ? 0x40 : 0 });
        }
        for (const id of this.metadata.keys()) {
            if (!metadata.has(id) && this.writes.has(id))
                await this.adapter.extendObjectAsync(id, { common: { write: false } });
        }
        for (const def of this.legacy) {
            const { id } = def;
            if (def.common.write) {
                const binding = (0, api_mapping_1.apiBindingForState)(id, catalog.settings, this.circuits, identity?.model);
                if (binding && (0, api_device_1.canWriteApiSetting)(snapshot, binding.key)) {
                    writes.set(id, { ...binding, revision: settingsByKey.get(binding.key).revision });
                }
                if (writes.has(id) !== this.writes.has(id))
                    await this.adapter.extendObjectAsync(id, { common: { write: writes.has(id) } });
            }
            // Typed API values and missing readings take priority. Diagnostics
            // can fill only read-only IDs and never create a write permission.
            if (!caps.has(id) && !def.common.write && diagnostics[id] !== undefined) {
                values[id] = diagnostics[id];
                caps.add(id);
            }
            if (!caps.has(id))
                continue;
            ids.add(id);
            const value = values[id];
            this.lastValues.set(id, value ?? null);
            await this.adapter.setStateChangedAsync(id, value === undefined ? unavailable : { val: value, ack: true, q: 0 });
        }
        for (const id of this.available) {
            if (!ids.has(id)) {
                this.lastValues.delete(id);
                await this.adapter.setStateChangedAsync(id, unavailable);
            }
        }
        await this.adapter.setStateChangedAsync(exports.API_MISSING_STATES, { val: JSON.stringify(this.legacy.map(d => d.id).filter(id => !caps.has(id)).sort()), ack: true, q: 0 });
        this.metadata = metadata;
        this.available = ids;
        this.writes = writes;
        await this.adapter.setStateChangedAsync('info.lastUpdate', { val: overview.updated_at ?? null, ack: true, q: overview.updated_at ? 0 : 0x40 });
        await this.adapter.setStateChangedAsync('info.connection', true, true);
    }
}
exports.GatewayStates = GatewayStates;

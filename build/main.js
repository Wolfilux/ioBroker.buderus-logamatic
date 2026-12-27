"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const utils = __importStar(require("@iobroker/adapter-core"));
const connection_1 = require("./lib/connection");
const device_1 = require("./lib/device");
const api_device_1 = require("./lib/api-device");
const gateway_states_1 = require("./lib/gateway-states");
const commands_1 = require("./lib/commands");
const state_definitions_1 = require("./lib/state-definitions");
class BuderusLogamatic extends utils.Adapter {
    constructor(options = {}) {
        super({ ...options, name: 'buderus-logamatic' });
        this.device = null;
        this.publishing = Promise.resolve();
        /** States recently written by a command — suppress poll overwrites until expiry */
        this.commandedStates = new Map();
        this.enabledCircuits = [1];
        this.lastBoilerTrace = '';
        this.lastHotWaterTrace = '';
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }
    async onMessage(message) {
        if (message.command !== 'testGateway' || !message.callback)
            return;
        // Never send the saved token to an address supplied in a message.
        const config = this.config;
        const reply = config.connectionType === 'api'
            ? await api_device_1.ApiDevice.testConnection(config.apiUrl, config.apiToken)
            : { error: 'invalidConfig' };
        this.sendTo(message.from, message.command, reply, message.callback);
    }
    getEnabledCircuits(config) {
        const circuits = [];
        for (let i = 1; i <= 9; i++) {
            if (config[`hk${i}`]) {
                circuits.push(i);
            }
        }
        return circuits.length > 0 ? circuits : [1];
    }
    async onReady() {
        const config = this.config;
        this.enabledCircuits = this.getEnabledCircuits(config);
        this.log.info(`Enabled heating circuits: ${this.enabledCircuits.join(', ')}`);
        // Create channels and states
        const states = (0, state_definitions_1.adapterStateDefinitions)(this.enabledCircuits);
        const existing = await this.getAdapterObjectsAsync();
        await this.createStates(states, existing, config.connectionType === 'api');
        // Set initial connection state
        await this.setStateAsync('info.connection', false, true);
        // Subscribe to writable states for each heating circuit
        for (const n of this.enabledCircuits) {
            this.subscribeStates(`heating.${n}.mode`);
            this.subscribeStates(`heating.${n}.dayMode`);
            this.subscribeStates(`heating.${n}.daySetpoint`);
            this.subscribeStates(`heating.${n}.nightSetpoint`);
            this.subscribeStates(`heating.${n}.summerThreshold`);
        }
        this.subscribeStates('hotWater.enabled');
        this.subscribeStates('hotWater.mode');
        this.subscribeStates('hotWater.circulationMode');
        this.subscribeStates('hotWater.tempTarget');
        this.subscribeStates('commands.refresh');
        const gatewayStates = new gateway_states_1.GatewayStates(this, this.enabledCircuits, states);
        if (config.connectionType !== 'api' && existing[`${this.namespace}.${gateway_states_1.API_MISSING_STATES}`] &&
            (await this.getStateAsync(gateway_states_1.API_MISSING_STATES))?.val != null) {
            // Discard API readbacks on return to serial, including settings the direct poll cannot read.
            await gatewayStates.invalidateLegacy();
        }
        await gatewayStates.resetPreviousApiPoints(existing);
        if (config.connectionType === 'api') {
            this.gatewayStates = gatewayStates;
            await gatewayStates.initialize();
            try {
                this.apiDevice = new api_device_1.ApiDevice(config.apiUrl, config.apiToken, config.pollingInterval, this.logDevice.bind(this));
            }
            catch (error) {
                this.log.error(`API configuration error: ${error instanceof Error ? error.message : 'invalid settings'}`);
                return;
            }
            this.subscribeStates('api.settings.*');
            this.apiDevice.on('snapshot', (snapshot) => this.publish(() => gatewayStates.update(snapshot)));
            this.apiDevice.on('disconnected', () => this.publish(() => gatewayStates.disconnected()));
            await this.apiDevice.start();
            return;
        }
        const conn = config.connectionType === 'serial'
            ? new connection_1.SerialConnection(config.serialDevice, config.baudrate)
            : new connection_1.TcpConnection(config.tcpHost, config.tcpPort);
        this.device = new device_1.LogamaticDevice(conn, {
            pollingInterval: config.pollingInterval,
            enabledCircuits: this.enabledCircuits,
            qvz: config.qvz,
            zvz: config.zvz,
            bwz: config.bwz,
            cwz: config.cwz,
            spz: config.spz,
            slp: config.slp,
            maxSend: config.maxSendRetries,
            maxConnect: config.maxConnectRetries,
            priority: config.protocolPriority === 'high',
            mode: config.protocolMode === '3964r',
        }, this.logDevice.bind(this));
        this.device.on('connected', () => {
            this.log.info('Connected to Logamatic controller');
            this.setStateAsync('info.connection', true, true);
        });
        this.device.on('disconnected', () => {
            this.log.warn('Disconnected from Logamatic controller');
            this.setStateAsync('info.connection', false, true);
        });
        this.device.on('data', (values) => {
            if (values) {
                this.updateStates(values);
            }
        });
        await this.device.start();
    }
    logDevice(level, msg) {
        switch (level) {
            case 'error':
                this.log.error(msg);
                break;
            case 'warn':
                this.log.warn(msg);
                break;
            case 'info':
                this.log.info(msg);
                break;
            default: this.log.debug(msg);
        }
    }
    publish(action) {
        this.publishing = this.publishing.then(action).catch(() => this.log.error('Failed to publish gateway states'));
    }
    async createStates(states, existing, api) {
        for (const def of [...state_definitions_1.CHANNEL_DEFINITIONS, ...states]) {
            if (def.type === 'channel') {
                await this.setObjectNotExistsAsync(def.id, { type: 'channel', common: { name: def.common.name }, native: {} });
                continue;
            }
            const writable = !!def.common.write && (!api || def.id === 'commands.refresh');
            const previous = existing[`${this.namespace}.${def.id}`];
            if (previous?.type === 'state' && previous.common.write !== writable) {
                await this.extendObjectAsync(def.id, { common: { write: writable } });
            }
            await this.setObjectNotExistsAsync(def.id, {
                type: 'state', common: { ...def.common, write: writable }, native: {},
            });
        }
    }
    async updateStates(values) {
        const now = Date.now();
        for (const [key, val] of Object.entries(values)) {
            // Don't overwrite states that were recently set by a command
            const expiry = this.commandedStates.get(key);
            if (expiry !== undefined) {
                if (now < expiry) {
                    this.log.debug(`Suppressing poll update for ${key} (command pending)`);
                    continue;
                }
                this.commandedStates.delete(key);
            }
            try {
                await this.setStateAsync(key, { val, ack: true });
            }
            catch (e) {
                this.log.warn(`Failed to set state ${key}: ${e}`);
            }
        }
        this.logBoilerTrace(values);
        this.logHotWaterTrace(values);
        await this.setStateAsync('info.lastUpdate', new Date().toISOString(), true);
    }
    logBoilerTrace(values) {
        const traceKeys = [
            'boiler.operationRaw',
            'boiler.operation2Raw',
            'boiler.burnerStatus',
            'boiler.burnerControl',
            'boiler.pumpSpeed',
            'boiler.supplyTempActual',
            'boiler.supplyTempTarget',
            'boiler.returnTempActual',
            'boiler.returnTempTarget',
            'boiler.additionalSensorTempActual',
            'boiler.curveSupplyTemp',
        ];
        const present = traceKeys
            .filter((key) => values[key] !== undefined)
            .map((key) => `${key.replace('boiler.', '')}=${values[key]}`);
        if (present.length === 0)
            return;
        const trace = present.join(' ');
        if (trace === this.lastBoilerTrace)
            return;
        this.lastBoilerTrace = trace;
        this.log.debug(`Boiler 0x88 change: ${trace}`);
    }
    logHotWaterTrace(values) {
        const traceKeys = [
            'hotWater.status1Raw',
            'hotWater.status2Raw',
            'hotWater.mode',
            'hotWater.automatic',
            'hotWater.dayMode',
            'hotWater.charging',
            'hotWater.warm',
            'hotWater.error',
            'hotWater.tempTarget',
            'hotWater.tempActual',
            'hotWater.pumpSpeed',
            'hotWater.byte4',
            'hotWater.byte6',
            'hotWater.byte7',
            'hotWater.byte8',
            'hotWater.byte9',
            'hotWater.byte10',
            'hotWater.byte11',
        ];
        const present = traceKeys
            .filter((key) => values[key] !== undefined)
            .map((key) => `${key.replace('hotWater.', '')}=${values[key]}`);
        if (present.length === 0)
            return;
        const trace = present.join(' ');
        if (trace === this.lastHotWaterTrace)
            return;
        this.lastHotWaterTrace = trace;
        this.log.debug(`Hot water 0x84 change: ${trace}`);
    }
    onStateChange(id, state) {
        if (!state || state.ack)
            return;
        const stateId = id.replace(`${this.namespace}.`, '');
        if (this.apiDevice && this.gatewayStates) {
            if (stateId === 'commands.refresh') {
                if (state.val)
                    this.apiDevice.triggerPoll();
                void this.setStateAsync(stateId, false, true);
                return;
            }
            const write = this.gatewayStates.command(stateId, state.val);
            if (write)
                this.apiDevice.writeSetting(write.key, write.value, write.revision);
            else {
                this.log.warn(`Unsupported API write or invalid value for ${stateId}`);
                const states = this.gatewayStates;
                this.publish(() => states.restoreRejectedWrite(stateId));
                this.apiDevice.triggerPoll();
            }
            return;
        }
        if (!this.device)
            return;
        // Check for heating circuit state changes: heating.N.xxx
        const hkMatch = stateId.match(/^heating\.(\d+)\.(.+)$/);
        if (hkMatch) {
            const circuitNum = parseInt(hkMatch[1], 10);
            const field = hkMatch[2];
            const register = commands_1.CONFIG_REGISTERS[circuitNum];
            if (!register) {
                this.log.warn(`No config register for heating circuit ${circuitNum}`);
                return;
            }
            this.handleHeatingStateChange(circuitNum, field, register, stateId, state);
            return;
        }
        switch (stateId) {
            case 'hotWater.enabled': {
                const suppress = Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS;
                this.commandedStates.set('hotWater.enabled', suppress);
                this.commandedStates.set('hotWater.mode', suppress);
                this.commandedStates.set('hotWater.automatic', suppress);
                this.commandedStates.set('hotWater.dayMode', suppress);
                this.device.sendCommand(state.val ? 'water_on' : 'water_off');
                break;
            }
            case 'hotWater.mode': {
                const modeMap = {
                    0: 'water_off',
                    1: 'water_on',
                    2: 'water_auto',
                };
                const cmd = modeMap[state.val];
                if (cmd) {
                    this.commandedStates.set('hotWater.mode', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.commandedStates.set('hotWater.enabled', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.commandedStates.set('hotWater.automatic', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.commandedStates.set('hotWater.dayMode', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.device.sendCommand(cmd);
                }
                else {
                    this.log.warn(`Invalid hot water mode: ${state.val}`);
                }
                break;
            }
            case 'hotWater.circulationMode': {
                const command = (0, commands_1.buildCirculationModeCommand)(state.val);
                if (!command) {
                    this.log.warn(`Invalid circulation pump mode: ${state.val} (expected NIGHT, DAY or AUTO)`);
                    break;
                }
                this.log.info(`Setting circulation pump mode to ${state.val}`);
                this.device.sendRawCommand(command);
                break;
            }
            case 'hotWater.tempTarget': {
                const temp = state.val;
                if (temp < 10 || temp > 80) {
                    this.log.warn(`Invalid hot water target: ${temp}°C (must be 10-80)`);
                    break;
                }
                this.commandedStates.set('hotWater.tempTarget', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                this.log.info(`Setting hot water target to ${temp}°C`);
                this.device.sendRawCommand((0, commands_1.buildConfigCommand)(commands_1.REG_WARMWATER, 10, Math.round(temp)));
                break;
            }
            case 'commands.refresh':
                if (state.val) {
                    this.device.triggerPoll();
                    this.setStateAsync('commands.refresh', false, true);
                }
                break;
            default:
                this.log.debug(`Unhandled state change: ${stateId}`);
        }
    }
    handleHeatingStateChange(circuitNum, field, register, stateId, state) {
        if (!this.device)
            return;
        const suppress = Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS;
        const p = `heating.${circuitNum}`;
        switch (field) {
            case 'mode': {
                const mode = state.val;
                if (mode < 0 || mode > 2) {
                    this.log.warn(`Invalid heating mode: ${mode} (must be 0-2)`);
                    return;
                }
                this.commandedStates.set(`${p}.mode`, suppress);
                this.commandedStates.set(`${p}.operatingMode`, suppress);
                this.commandedStates.set(`${p}.dayMode`, suppress);
                this.commandedStates.set(`${p}.status`, suppress);
                this.log.info(`HK${circuitNum}: Setting mode to ${mode} (0=off, 1=on, 2=auto)`);
                this.device.sendRawCommand((0, commands_1.buildConfigCommand)(register, 4, mode));
                break;
            }
            case 'dayMode': {
                const mode = state.val ? 1 : 0;
                this.commandedStates.set(`${p}.dayMode`, suppress);
                this.commandedStates.set(`${p}.mode`, suppress);
                this.commandedStates.set(`${p}.operatingMode`, suppress);
                this.commandedStates.set(`${p}.status`, suppress);
                this.log.info(`HK${circuitNum}: Setting mode to ${mode === 1 ? 'on' : 'off'}`);
                this.device.sendRawCommand((0, commands_1.buildConfigCommand)(register, 4, mode));
                break;
            }
            case 'daySetpoint': {
                const temp = state.val;
                if (temp < 11 || temp > 30) {
                    this.log.warn(`Invalid day setpoint: ${temp}°C (must be 11-30)`);
                    return;
                }
                this.commandedStates.set(`${p}.daySetpoint`, suppress);
                this.log.info(`HK${circuitNum}: Setting day setpoint to ${temp}°C`);
                this.device.sendRawCommand((0, commands_1.buildConfigCommand)(register, 3, Math.round(temp * 2)));
                break;
            }
            case 'nightSetpoint': {
                const temp = state.val;
                if (temp < 10 || temp > 29) {
                    this.log.warn(`Invalid night setpoint: ${temp}°C (must be 10-29)`);
                    return;
                }
                this.commandedStates.set(`${p}.nightSetpoint`, suppress);
                this.log.info(`HK${circuitNum}: Setting night setpoint to ${temp}°C`);
                this.device.sendRawCommand((0, commands_1.buildConfigCommand)(register, 2, Math.round(temp * 2)));
                break;
            }
            case 'summerThreshold': {
                const temp = state.val;
                if (temp < 8 || temp > 18) {
                    this.log.warn(`Invalid summer threshold: ${temp}°C (must be 8-18)`);
                    return;
                }
                this.commandedStates.set(`${p}.summerThreshold`, suppress);
                this.log.info(`HK${circuitNum}: Setting summer/winter threshold to ${temp}°C`);
                this.device.sendRawCommand((0, commands_1.buildConfigCommand)(register, 1, temp));
                break;
            }
            default:
                this.log.debug(`Unhandled heating state: ${stateId}`);
        }
    }
    async onUnload(callback) {
        try {
            this.apiDevice?.removeAllListeners();
            await this.apiDevice?.stop();
            await this.publishing;
            await this.device?.stop();
            await this.setStateAsync('info.connection', false, true);
        }
        catch {
            // ignore cleanup errors
        }
        callback();
    }
}
BuderusLogamatic.COMMAND_SUPPRESS_MS = 30000;
if (require.main !== module) {
    module.exports = (options) => new BuderusLogamatic(options);
}
else {
    (() => new BuderusLogamatic())();
}

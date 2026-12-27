import * as utils from '@iobroker/adapter-core';
import { AdapterConfig, ParsedValues } from './types';
import { TcpConnection, SerialConnection } from './lib/connection';
import { LogamaticDevice } from './lib/device';
import { ApiDevice, ApiSnapshot } from './lib/api-device';
import { API_MISSING_STATES, GatewayStates } from './lib/gateway-states';
import { buildCirculationModeCommand, buildConfigCommand, CONFIG_REGISTERS, REG_WARMWATER } from './lib/commands';
import {
    CHANNEL_DEFINITIONS,
    adapterStateDefinitions,
} from './lib/state-definitions';

class BuderusLogamatic extends utils.Adapter {
    private device: LogamaticDevice | null = null;
    private apiDevice?: ApiDevice;
    private gatewayStates?: GatewayStates;
    private publishing: Promise<void> = Promise.resolve();
    /** States recently written by a command — suppress poll overwrites until expiry */
    private commandedStates = new Map<string, number>();
    private static readonly COMMAND_SUPPRESS_MS = 30_000;
    private enabledCircuits: number[] = [1];
    private lastBoilerTrace = '';
    private lastHotWaterTrace = '';

    constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({ ...options, name: 'buderus-logamatic' });
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    private async onMessage(message: ioBroker.Message): Promise<void> {
        if (message.command !== 'testGateway' || !message.callback) return;
        // Never send the saved token to an address supplied in a message.
        const config = this.config as unknown as AdapterConfig;
        const reply = config.connectionType === 'api'
            ? await ApiDevice.testConnection(config.apiUrl, config.apiToken)
            : { error: 'invalidConfig' };
        this.sendTo(message.from, message.command, reply, message.callback);
    }

    private getEnabledCircuits(config: AdapterConfig): number[] {
        const circuits: number[] = [];
        for (let i = 1; i <= 9; i++) {
            if ((config as any)[`hk${i}`]) {
                circuits.push(i);
            }
        }
        return circuits.length > 0 ? circuits : [1];
    }

    private async onReady(): Promise<void> {
        const config = this.config as unknown as AdapterConfig;
        this.enabledCircuits = this.getEnabledCircuits(config);
        this.log.info(`Enabled heating circuits: ${this.enabledCircuits.join(', ')}`);

        // Create channels and states
        const states = adapterStateDefinitions(this.enabledCircuits);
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

        const gatewayStates = new GatewayStates(this, this.enabledCircuits, states);
        if (config.connectionType !== 'api' && existing[`${this.namespace}.${API_MISSING_STATES}`] &&
            (await this.getStateAsync(API_MISSING_STATES))?.val != null) {
            // Discard API readbacks on return to serial, including settings the direct poll cannot read.
            await gatewayStates.invalidateLegacy();
        }
        await gatewayStates.resetPreviousApiPoints(existing);
        if (config.connectionType === 'api') {
            this.gatewayStates = gatewayStates;
            await gatewayStates.initialize();
            try {
                this.apiDevice = new ApiDevice(config.apiUrl, config.apiToken, config.pollingInterval, this.logDevice.bind(this));
            } catch (error) {
                this.log.error(`API configuration error: ${error instanceof Error ? error.message : 'invalid settings'}`);
                return;
            }
            this.subscribeStates('api.settings.*');
            this.apiDevice.on('snapshot', (snapshot: ApiSnapshot) => this.publish(() => gatewayStates.update(snapshot)));
            this.apiDevice.on('disconnected', () => this.publish(() => gatewayStates.disconnected()));
            await this.apiDevice.start();
            return;
        }

        const conn = config.connectionType === 'serial'
            ? new SerialConnection(config.serialDevice, config.baudrate)
            : new TcpConnection(config.tcpHost, config.tcpPort);

        this.device = new LogamaticDevice(
            conn,
            {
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
            },
            this.logDevice.bind(this),
        );

        this.device.on('connected', () => {
            this.log.info('Connected to Logamatic controller');
            this.setStateAsync('info.connection', true, true);
        });

        this.device.on('disconnected', () => {
            this.log.warn('Disconnected from Logamatic controller');
            this.setStateAsync('info.connection', false, true);
        });

        this.device.on('data', (values: ParsedValues | null) => {
            if (values) {
                this.updateStates(values);
            }
        });

        await this.device.start();
    }

    private logDevice(level: string, msg: string): void {
        switch (level) {
            case 'error': this.log.error(msg); break;
            case 'warn': this.log.warn(msg); break;
            case 'info': this.log.info(msg); break;
            default: this.log.debug(msg);
        }
    }

    private publish(action: () => Promise<void>): void {
        this.publishing = this.publishing.then(action).catch(() => this.log.error('Failed to publish gateway states'));
    }

    private async createStates(states: ReturnType<typeof adapterStateDefinitions>,
        existing: Record<string, ioBroker.AdapterScopedObject>, api: boolean): Promise<void> {
        for (const def of [...CHANNEL_DEFINITIONS, ...states]) {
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
                type: 'state', common: { ...def.common, write: writable } as ioBroker.StateCommon, native: {},
            });
        }
    }

    private async updateStates(values: ParsedValues): Promise<void> {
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
            } catch (e) {
                this.log.warn(`Failed to set state ${key}: ${e}`);
            }
        }
        this.logBoilerTrace(values);
        this.logHotWaterTrace(values);
        await this.setStateAsync('info.lastUpdate', new Date().toISOString(), true);
    }

    private logBoilerTrace(values: ParsedValues): void {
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
        ] as const;

        const present = traceKeys
            .filter((key) => values[key] !== undefined)
            .map((key) => `${key.replace('boiler.', '')}=${values[key]}`);

        if (present.length === 0) return;

        const trace = present.join(' ');
        if (trace === this.lastBoilerTrace) return;

        this.lastBoilerTrace = trace;
        this.log.debug(`Boiler 0x88 change: ${trace}`);
    }

    private logHotWaterTrace(values: ParsedValues): void {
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
        ] as const;

        const present = traceKeys
            .filter((key) => values[key] !== undefined)
            .map((key) => `${key.replace('hotWater.', '')}=${values[key]}`);

        if (present.length === 0) return;

        const trace = present.join(' ');
        if (trace === this.lastHotWaterTrace) return;

        this.lastHotWaterTrace = trace;
        this.log.debug(`Hot water 0x84 change: ${trace}`);
    }

    private onStateChange(id: string, state: ioBroker.State | null | undefined): void {
        if (!state || state.ack) return;

        const stateId = id.replace(`${this.namespace}.`, '');

        if (this.apiDevice && this.gatewayStates) {
            if (stateId === 'commands.refresh') {
                if (state.val) this.apiDevice.triggerPoll();
                void this.setStateAsync(stateId, false, true);
                return;
            }
            const write = this.gatewayStates.command(stateId, state.val);
            if (write) this.apiDevice.writeSetting(write.key, write.value, write.revision);
            else {
                this.log.warn(`Unsupported API write or invalid value for ${stateId}`);
                const states = this.gatewayStates;
                this.publish(() => states.restoreRejectedWrite(stateId));
                this.apiDevice.triggerPoll();
            }
            return;
        }
        if (!this.device) return;

        // Check for heating circuit state changes: heating.N.xxx
        const hkMatch = stateId.match(/^heating\.(\d+)\.(.+)$/);
        if (hkMatch) {
            const circuitNum = parseInt(hkMatch[1], 10);
            const field = hkMatch[2];
            const register = CONFIG_REGISTERS[circuitNum];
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
                const modeMap: Record<number, string> = {
                    0: 'water_off',
                    1: 'water_on',
                    2: 'water_auto',
                };
                const cmd = modeMap[state.val as number];
                if (cmd) {
                    this.commandedStates.set('hotWater.mode', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.commandedStates.set('hotWater.enabled', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.commandedStates.set('hotWater.automatic', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.commandedStates.set('hotWater.dayMode', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                    this.device.sendCommand(cmd);
                } else {
                    this.log.warn(`Invalid hot water mode: ${state.val}`);
                }
                break;
            }

            case 'hotWater.circulationMode': {
                const command = buildCirculationModeCommand(state.val);
                if (!command) {
                    this.log.warn(`Invalid circulation pump mode: ${state.val} (expected NIGHT, DAY or AUTO)`);
                    break;
                }
                this.log.info(`Setting circulation pump mode to ${state.val}`);
                this.device.sendRawCommand(command);
                break;
            }

            case 'hotWater.tempTarget': {
                const temp = state.val as number;
                if (temp < 10 || temp > 80) {
                    this.log.warn(`Invalid hot water target: ${temp}°C (must be 10-80)`);
                    break;
                }
                this.commandedStates.set('hotWater.tempTarget', Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS);
                this.log.info(`Setting hot water target to ${temp}°C`);
                this.device.sendRawCommand(buildConfigCommand(REG_WARMWATER, 10, Math.round(temp)));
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

    private handleHeatingStateChange(
        circuitNum: number, field: string, register: number,
        stateId: string, state: ioBroker.State,
    ): void {
        if (!this.device) return;
        const suppress = Date.now() + BuderusLogamatic.COMMAND_SUPPRESS_MS;
        const p = `heating.${circuitNum}`;

        switch (field) {
            case 'mode': {
                const mode = state.val as number;
                if (mode < 0 || mode > 2) {
                    this.log.warn(`Invalid heating mode: ${mode} (must be 0-2)`);
                    return;
                }
                this.commandedStates.set(`${p}.mode`, suppress);
                this.commandedStates.set(`${p}.operatingMode`, suppress);
                this.commandedStates.set(`${p}.dayMode`, suppress);
                this.commandedStates.set(`${p}.status`, suppress);
                this.log.info(`HK${circuitNum}: Setting mode to ${mode} (0=off, 1=on, 2=auto)`);
                this.device.sendRawCommand(buildConfigCommand(register, 4, mode));
                break;
            }

            case 'dayMode': {
                const mode = state.val ? 1 : 0;
                this.commandedStates.set(`${p}.dayMode`, suppress);
                this.commandedStates.set(`${p}.mode`, suppress);
                this.commandedStates.set(`${p}.operatingMode`, suppress);
                this.commandedStates.set(`${p}.status`, suppress);
                this.log.info(`HK${circuitNum}: Setting mode to ${mode === 1 ? 'on' : 'off'}`);
                this.device.sendRawCommand(buildConfigCommand(register, 4, mode));
                break;
            }

            case 'daySetpoint': {
                const temp = state.val as number;
                if (temp < 11 || temp > 30) {
                    this.log.warn(`Invalid day setpoint: ${temp}°C (must be 11-30)`);
                    return;
                }
                this.commandedStates.set(`${p}.daySetpoint`, suppress);
                this.log.info(`HK${circuitNum}: Setting day setpoint to ${temp}°C`);
                this.device.sendRawCommand(buildConfigCommand(register, 3, Math.round(temp * 2)));
                break;
            }

            case 'nightSetpoint': {
                const temp = state.val as number;
                if (temp < 10 || temp > 29) {
                    this.log.warn(`Invalid night setpoint: ${temp}°C (must be 10-29)`);
                    return;
                }
                this.commandedStates.set(`${p}.nightSetpoint`, suppress);
                this.log.info(`HK${circuitNum}: Setting night setpoint to ${temp}°C`);
                this.device.sendRawCommand(buildConfigCommand(register, 2, Math.round(temp * 2)));
                break;
            }

            case 'summerThreshold': {
                const temp = state.val as number;
                if (temp < 8 || temp > 18) {
                    this.log.warn(`Invalid summer threshold: ${temp}°C (must be 8-18)`);
                    return;
                }
                this.commandedStates.set(`${p}.summerThreshold`, suppress);
                this.log.info(`HK${circuitNum}: Setting summer/winter threshold to ${temp}°C`);
                this.device.sendRawCommand(buildConfigCommand(register, 1, temp));
                break;
            }

            default:
                this.log.debug(`Unhandled heating state: ${stateId}`);
        }
    }

    private async onUnload(callback: () => void): Promise<void> {
        try {
            this.apiDevice?.removeAllListeners();
            await this.apiDevice?.stop();
            await this.publishing;
            await this.device?.stop();
            await this.setStateAsync('info.connection', false, true);
        } catch {
            // ignore cleanup errors
        }
        callback();
    }
}

if (require.main !== module) {
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) =>
        new BuderusLogamatic(options);
} else {
    (() => new BuderusLogamatic())();
}

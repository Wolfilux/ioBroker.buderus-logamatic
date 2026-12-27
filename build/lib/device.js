"use strict";
/**
 * Logamatic device manager.
 * Ties together the connection, protocol, and polling logic.
 * Port of logamatic/device.py + logamatic/__main__.py (collect_data, poll_and_push)
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LogamaticDevice = void 0;
const events_1 = require("events");
const protocol_1 = require("./protocol");
const commands_1 = require("./commands");
const parser_1 = require("./parser");
class LogamaticDevice extends events_1.EventEmitter {
    constructor(conn, config, log) {
        super();
        this.pollTimer = null;
        this.collectTimeout = null;
        this.collectedLines = [];
        this.collecting = false;
        this.reconnectTimer = null;
        this.reconnectDelay = 1000;
        this.maxReconnectDelay = 60000;
        this.commandInProgress = false;
        this.commandTimeout = null;
        this.conn = conn;
        this.pollingInterval = (config.pollingInterval ?? 60) * 1000;
        this.enabledCircuits = config.enabledCircuits ?? [1];
        this.log = log ?? (() => { });
        const callbacks = {
            onReadSuccess: (telegram) => this.onReadSuccess(telegram),
            onWriteSuccess: (telegram) => this.onWriteSuccess(telegram),
            onWriteFail: (telegram) => this.onWriteFail(telegram),
        };
        this.protocol = new protocol_1.Protocol3964r(conn, callbacks, config, (msg) => this.log('debug', msg));
        this.conn.onError((err) => {
            this.log('error', `Connection error: ${err.message}`);
            this.emit('disconnected');
            this.scheduleReconnect();
        });
        this.conn.onClose(() => {
            this.log('warn', 'Connection closed');
            this.emit('disconnected');
            this.scheduleReconnect();
        });
    }
    async start() {
        try {
            await this.conn.open();
            this.log('info', 'Connection established');
            this.reconnectDelay = 1000;
            this.emit('connected');
            this.protocol.start();
            this.startPolling();
        }
        catch (err) {
            this.log('error', `Failed to connect: ${err.message}`);
            this.emit('disconnected');
            this.scheduleReconnect();
        }
    }
    async stop() {
        this.stopPolling();
        this.protocol.stop();
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.collectTimeout) {
            clearTimeout(this.collectTimeout);
            this.collectTimeout = null;
        }
        if (this.commandTimeout) {
            clearTimeout(this.commandTimeout);
            this.commandTimeout = null;
            this.commandInProgress = false;
        }
        await this.conn.close();
    }
    sendCommand(name) {
        const cmd = commands_1.COMMANDS[name];
        if (!cmd) {
            this.log('warn', `Unknown command: ${name}`);
            return;
        }
        this.log('info', `Sending command: ${name} (${cmd.description})`);
        this.sendRawCommand(cmd.bytes);
    }
    sendRawCommand(bytes) {
        // Block regular polling while command is in flight
        this.commandInProgress = true;
        if (this.commandTimeout)
            clearTimeout(this.commandTimeout);
        this.protocol.newJob(commands_1.INIT_CMD);
        // Delay before actual command (same as Python: time.sleep(0.5))
        setTimeout(() => {
            this.protocol.newJob(bytes);
            // Wait 5s for device to apply the change, then verify with a poll
            this.commandTimeout = setTimeout(() => {
                this.commandInProgress = false;
                this.commandTimeout = null;
                this.triggerPoll();
            }, 5000);
        }, 500);
    }
    triggerPoll() {
        if (this.collecting) {
            this.log('debug', 'Poll already in progress, skipping');
            return;
        }
        if (this.commandInProgress) {
            this.log('debug', 'Command in progress, skipping poll');
            return;
        }
        this.startCollection();
    }
    // --- Private ---
    startPolling() {
        // Initial poll after 5s
        setTimeout(() => {
            this.triggerPoll();
        }, 5000);
        this.pollTimer = setInterval(() => {
            this.triggerPoll();
        }, this.pollingInterval);
    }
    stopPolling() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }
    startCollection() {
        this.collecting = true;
        this.collectedLines = [];
        this.protocol.newJob(commands_1.INIT_CMD);
        setTimeout(() => {
            this.protocol.newJob(commands_1.READ_CMD);
        }, 500);
        // Timeout after 30s
        this.collectTimeout = setTimeout(() => {
            this.finishCollection();
        }, 30000);
    }
    finishCollection() {
        if (this.collectTimeout) {
            clearTimeout(this.collectTimeout);
            this.collectTimeout = null;
        }
        this.collecting = false;
        if (this.collectedLines.length === 0) {
            this.log('warn', 'No data received from device');
            this.emit('data', null);
            return;
        }
        const energyLines = this.collectedLines.filter((line) => line.startsWith(LogamaticDevice.ENERGY_TELEGRAM_PREFIX));
        this.log('info', `Received ${this.collectedLines.length} telegram lines, parsing...`);
        this.log('debug', `Poll telegram trace: ${this.collectedLines.map((line) => this.describeTelegram(line)).join(' | ')}`);
        if (energyLines.length === 0) {
            this.log('debug', 'No energy telegrams (datatype 0x9B) received in this poll cycle');
        }
        else {
            this.log('debug', `Received ${energyLines.length} energy telegram(s): ${energyLines.join(', ')}`);
        }
        const values = (0, parser_1.parseTelegrams)(this.collectedLines, this.enabledCircuits);
        if (values) {
            const errors = values['_errors'];
            if (errors) {
                this.log('warn', `Parse errors: ${errors}`);
                delete values['_errors'];
            }
            this.emit('data', values);
        }
        else {
            this.log('error', 'Failed to parse telegram data');
            this.emit('data', null);
        }
    }
    onReadSuccess(telegram) {
        const hex = telegram.toString('hex');
        if (this.collecting) {
            if (hex === 'ac00') {
                // End-of-transmission
                this.finishCollection();
            }
            else if (hex.startsWith('ab')) {
                this.collectedLines.push(hex);
                if (hex.startsWith(LogamaticDevice.ENERGY_TELEGRAM_PREFIX)) {
                    this.log('debug', `Energy telegram received: ${hex}`);
                }
            }
        }
    }
    describeTelegram(hex) {
        if (!hex.startsWith('ab') || hex.length < 8) {
            return hex;
        }
        const datatypeHex = hex.substring(4, 6);
        const offsetHex = hex.substring(6, 8);
        const payloadBytes = Math.floor((hex.length - 8) / 2);
        return `dt=0x${datatypeHex.toUpperCase()} off=0x${offsetHex.toUpperCase()} bytes=${payloadBytes} hex=${hex}`;
    }
    onWriteSuccess(telegram) {
        this.log('debug', `Write success: ${telegram.toString('hex')}`);
    }
    onWriteFail(telegram) {
        this.log('error', `Write failed after max retries: ${telegram.toString('hex')}`);
    }
    scheduleReconnect() {
        this.protocol.stop();
        this.stopPolling();
        if (this.reconnectTimer)
            return;
        this.log('info', `Reconnecting in ${this.reconnectDelay / 1000}s...`);
        this.reconnectTimer = setTimeout(async () => {
            this.reconnectTimer = null;
            this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
            try {
                await this.conn.close();
            }
            catch {
                // ignore
            }
            await this.start();
        }, this.reconnectDelay);
    }
}
exports.LogamaticDevice = LogamaticDevice;
LogamaticDevice.ENERGY_TELEGRAM_PREFIX = 'ab009b';

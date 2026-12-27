/**
 * Logamatic device manager.
 * Ties together the connection, protocol, and polling logic.
 * Port of logamatic/device.py + logamatic/__main__.py (collect_data, poll_and_push)
 */

import { EventEmitter } from 'events';
import { ISerialConnection, ProtocolCallbacks, ParsedValues } from '../types';
import { Protocol3964r } from './protocol';
import { INIT_CMD, READ_CMD, COMMANDS } from './commands';
import { parseTelegrams } from './parser';

export class LogamaticDevice extends EventEmitter {
    private static readonly ENERGY_TELEGRAM_PREFIX = 'ab009b';
    private conn: ISerialConnection;
    private protocol: Protocol3964r;
    private pollTimer: ReturnType<typeof setInterval> | null = null;
    private pollingInterval: number;
    private enabledCircuits: number[];
    private collectTimeout: ReturnType<typeof setTimeout> | null = null;
    private collectedLines: string[] = [];
    private collecting = false;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private reconnectDelay = 1000;
    private maxReconnectDelay = 60000;
    private commandInProgress = false;
    private commandTimeout: ReturnType<typeof setTimeout> | null = null;
    private log: (level: string, msg: string) => void;

    constructor(
        conn: ISerialConnection,
        config: {
            pollingInterval?: number;
            enabledCircuits?: number[];
            qvz?: number; zvz?: number; bwz?: number; cwz?: number;
            spz?: number; slp?: number; maxSend?: number; maxConnect?: number;
            priority?: boolean; mode?: boolean; debug?: boolean;
        },
        log?: (level: string, msg: string) => void,
    ) {
        super();
        this.conn = conn;
        this.pollingInterval = (config.pollingInterval ?? 60) * 1000;
        this.enabledCircuits = config.enabledCircuits ?? [1];
        this.log = log ?? (() => {});

        const callbacks: ProtocolCallbacks = {
            onReadSuccess: (telegram) => this.onReadSuccess(telegram),
            onWriteSuccess: (telegram) => this.onWriteSuccess(telegram),
            onWriteFail: (telegram) => this.onWriteFail(telegram),
        };

        this.protocol = new Protocol3964r(
            conn,
            callbacks,
            config,
            (msg) => this.log('debug', msg),
        );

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

    async start(): Promise<void> {
        try {
            await this.conn.open();
            this.log('info', 'Connection established');
            this.reconnectDelay = 1000;
            this.emit('connected');
            this.protocol.start();
            this.startPolling();
        } catch (err: any) {
            this.log('error', `Failed to connect: ${err.message}`);
            this.emit('disconnected');
            this.scheduleReconnect();
        }
    }

    async stop(): Promise<void> {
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

    sendCommand(name: string): void {
        const cmd = COMMANDS[name];
        if (!cmd) {
            this.log('warn', `Unknown command: ${name}`);
            return;
        }
        this.log('info', `Sending command: ${name} (${cmd.description})`);
        this.sendRawCommand(cmd.bytes);
    }

    sendRawCommand(bytes: Buffer): void {
        // Block regular polling while command is in flight
        this.commandInProgress = true;
        if (this.commandTimeout) clearTimeout(this.commandTimeout);

        this.protocol.newJob(INIT_CMD);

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

    triggerPoll(): void {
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

    private startPolling(): void {
        // Initial poll after 5s
        setTimeout(() => {
            this.triggerPoll();
        }, 5000);

        this.pollTimer = setInterval(() => {
            this.triggerPoll();
        }, this.pollingInterval);
    }

    private stopPolling(): void {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
    }

    private startCollection(): void {
        this.collecting = true;
        this.collectedLines = [];

        this.protocol.newJob(INIT_CMD);
        setTimeout(() => {
            this.protocol.newJob(READ_CMD);
        }, 500);

        // Timeout after 30s
        this.collectTimeout = setTimeout(() => {
            this.finishCollection();
        }, 30000);
    }

    private finishCollection(): void {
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

        const energyLines = this.collectedLines.filter((line) =>
            line.startsWith(LogamaticDevice.ENERGY_TELEGRAM_PREFIX));
        this.log('info', `Received ${this.collectedLines.length} telegram lines, parsing...`);
        this.log('debug', `Poll telegram trace: ${this.collectedLines.map((line) => this.describeTelegram(line)).join(' | ')}`);
        if (energyLines.length === 0) {
            this.log('debug', 'No energy telegrams (datatype 0x9B) received in this poll cycle');
        } else {
            this.log('debug', `Received ${energyLines.length} energy telegram(s): ${energyLines.join(', ')}`);
        }
        const values = parseTelegrams(this.collectedLines, this.enabledCircuits);

        if (values) {
            const errors = values['_errors'];
            if (errors) {
                this.log('warn', `Parse errors: ${errors}`);
                delete values['_errors'];
            }
            this.emit('data', values);
        } else {
            this.log('error', 'Failed to parse telegram data');
            this.emit('data', null);
        }
    }

    private onReadSuccess(telegram: Buffer): void {
        const hex = telegram.toString('hex');

        if (this.collecting) {
            if (hex === 'ac00') {
                // End-of-transmission
                this.finishCollection();
            } else if (hex.startsWith('ab')) {
                this.collectedLines.push(hex);
                if (hex.startsWith(LogamaticDevice.ENERGY_TELEGRAM_PREFIX)) {
                    this.log('debug', `Energy telegram received: ${hex}`);
                }
            }
        }
    }

    private describeTelegram(hex: string): string {
        if (!hex.startsWith('ab') || hex.length < 8) {
            return hex;
        }

        const datatypeHex = hex.substring(4, 6);
        const offsetHex = hex.substring(6, 8);
        const payloadBytes = Math.floor((hex.length - 8) / 2);

        return `dt=0x${datatypeHex.toUpperCase()} off=0x${offsetHex.toUpperCase()} bytes=${payloadBytes} hex=${hex}`;
    }

    private onWriteSuccess(telegram: Buffer): void {
        this.log('debug', `Write success: ${telegram.toString('hex')}`);
    }

    private onWriteFail(telegram: Buffer): void {
        this.log('error', `Write failed after max retries: ${telegram.toString('hex')}`);
    }

    private scheduleReconnect(): void {
        this.protocol.stop();
        this.stopPolling();

        if (this.reconnectTimer) return;

        this.log('info', `Reconnecting in ${this.reconnectDelay / 1000}s...`);
        this.reconnectTimer = setTimeout(async () => {
            this.reconnectTimer = null;
            this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
            try {
                await this.conn.close();
            } catch {
                // ignore
            }
            await this.start();
        }, this.reconnectDelay);
    }
}

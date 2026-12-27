import * as net from 'net';
import { ISerialConnection } from '../types';

/**
 * TCP socket connection implementing ISerialConnection.
 * Buffers incoming data for synchronous read access from the protocol tick loop.
 */
export class TcpConnection implements ISerialConnection {
    private socket: net.Socket | null = null;
    private rxBuffer: number[] = [];
    private _isOpen = false;
    private host: string;
    private port: number;

    private dataHandler: ((data: Buffer) => void) | null = null;
    private errorHandler: ((err: Error) => void) | null = null;
    private closeHandler: (() => void) | null = null;

    constructor(host: string, port: number) {
        this.host = host;
        this.port = port;
    }

    get isOpen(): boolean {
        return this._isOpen;
    }

    open(): Promise<void> {
        return new Promise((resolve, reject) => {
            this.socket = new net.Socket();
            this.socket.setNoDelay(true);

            this.socket.on('connect', () => {
                this._isOpen = true;
                resolve();
            });

            this.socket.on('data', (data: Buffer) => {
                for (let i = 0; i < data.length; i++) {
                    this.rxBuffer.push(data[i]);
                }
                if (this.dataHandler) this.dataHandler(data);
            });

            this.socket.on('error', (err: Error) => {
                if (!this._isOpen) {
                    reject(err);
                }
                if (this.errorHandler) this.errorHandler(err);
            });

            this.socket.on('close', () => {
                this._isOpen = false;
                if (this.closeHandler) this.closeHandler();
            });

            this.socket.connect(this.port, this.host);
        });
    }

    async close(): Promise<void> {
        if (this.socket) {
            this.socket.destroy();
            this.socket = null;
            this._isOpen = false;
        }
    }

    write(data: Buffer): void {
        if (this.socket && this._isOpen) {
            this.socket.write(data);
        }
    }

    read(_count: number): Buffer | null {
        if (this.rxBuffer.length === 0) return null;
        const byte = this.rxBuffer.shift()!;
        return Buffer.from([byte]);
    }

    hasData(): boolean {
        return this.rxBuffer.length > 0;
    }

    resetInputBuffer(): void {
        this.rxBuffer = [];
    }

    resetOutputBuffer(): void {
        // No-op for TCP -- cannot flush kernel send buffer
    }

    onData(handler: (data: Buffer) => void): void {
        this.dataHandler = handler;
    }

    onError(handler: (err: Error) => void): void {
        this.errorHandler = handler;
    }

    onClose(handler: () => void): void {
        this.closeHandler = handler;
    }
}

/**
 * Physical serial port connection implementing ISerialConnection.
 * Uses the 'serialport' npm package (optional dependency).
 */
export class SerialConnection implements ISerialConnection {
    private port: any = null; // SerialPort instance
    private rxBuffer: number[] = [];
    private _isOpen = false;
    private device: string;
    private baudrate: number;

    private dataHandler: ((data: Buffer) => void) | null = null;
    private errorHandler: ((err: Error) => void) | null = null;
    private closeHandler: (() => void) | null = null;

    constructor(device: string, baudrate: number) {
        this.device = device;
        this.baudrate = baudrate;
    }

    get isOpen(): boolean {
        return this._isOpen;
    }

    async open(): Promise<void> {
        try {
            const { SerialPort } = await import('serialport');
            return new Promise((resolve, reject) => {
                this.port = new SerialPort({
                    path: this.device,
                    baudRate: this.baudrate,
                    dataBits: 8,
                    parity: 'none',
                    stopBits: 1,
                    autoOpen: false,
                });

                this.port.on('data', (data: Buffer) => {
                    for (let i = 0; i < data.length; i++) {
                        this.rxBuffer.push(data[i]);
                    }
                    if (this.dataHandler) this.dataHandler(data);
                });

                this.port.on('error', (err: Error) => {
                    if (this.errorHandler) this.errorHandler(err);
                });

                this.port.on('close', () => {
                    this._isOpen = false;
                    if (this.closeHandler) this.closeHandler();
                });

                this.port.open((err: Error | null) => {
                    if (err) {
                        reject(err);
                    } else {
                        this._isOpen = true;
                        resolve();
                    }
                });
            });
        } catch {
            throw new Error(
                'serialport package not installed. Install with: npm install serialport'
            );
        }
    }

    async close(): Promise<void> {
        if (this.port && this._isOpen) {
            return new Promise((resolve) => {
                this.port.close(() => {
                    this._isOpen = false;
                    resolve();
                });
            });
        }
    }

    write(data: Buffer): void {
        if (this.port && this._isOpen) {
            this.port.write(data);
        }
    }

    read(_count: number): Buffer | null {
        if (this.rxBuffer.length === 0) return null;
        const byte = this.rxBuffer.shift()!;
        return Buffer.from([byte]);
    }

    hasData(): boolean {
        return this.rxBuffer.length > 0;
    }

    resetInputBuffer(): void {
        this.rxBuffer = [];
        if (this.port && this._isOpen) {
            this.port.flush();
        }
    }

    resetOutputBuffer(): void {
        if (this.port && this._isOpen) {
            this.port.drain();
        }
    }

    onData(handler: (data: Buffer) => void): void {
        this.dataHandler = handler;
    }

    onError(handler: (err: Error) => void): void {
        this.errorHandler = handler;
    }

    onClose(handler: () => void): void {
        this.closeHandler = handler;
    }
}

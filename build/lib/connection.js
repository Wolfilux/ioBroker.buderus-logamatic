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
exports.SerialConnection = exports.TcpConnection = void 0;
const net = __importStar(require("net"));
/**
 * TCP socket connection implementing ISerialConnection.
 * Buffers incoming data for synchronous read access from the protocol tick loop.
 */
class TcpConnection {
    constructor(host, port) {
        this.socket = null;
        this.rxBuffer = [];
        this._isOpen = false;
        this.dataHandler = null;
        this.errorHandler = null;
        this.closeHandler = null;
        this.host = host;
        this.port = port;
    }
    get isOpen() {
        return this._isOpen;
    }
    open() {
        return new Promise((resolve, reject) => {
            this.socket = new net.Socket();
            this.socket.setNoDelay(true);
            this.socket.on('connect', () => {
                this._isOpen = true;
                resolve();
            });
            this.socket.on('data', (data) => {
                for (let i = 0; i < data.length; i++) {
                    this.rxBuffer.push(data[i]);
                }
                if (this.dataHandler)
                    this.dataHandler(data);
            });
            this.socket.on('error', (err) => {
                if (!this._isOpen) {
                    reject(err);
                }
                if (this.errorHandler)
                    this.errorHandler(err);
            });
            this.socket.on('close', () => {
                this._isOpen = false;
                if (this.closeHandler)
                    this.closeHandler();
            });
            this.socket.connect(this.port, this.host);
        });
    }
    async close() {
        if (this.socket) {
            this.socket.destroy();
            this.socket = null;
            this._isOpen = false;
        }
    }
    write(data) {
        if (this.socket && this._isOpen) {
            this.socket.write(data);
        }
    }
    read(_count) {
        if (this.rxBuffer.length === 0)
            return null;
        const byte = this.rxBuffer.shift();
        return Buffer.from([byte]);
    }
    hasData() {
        return this.rxBuffer.length > 0;
    }
    resetInputBuffer() {
        this.rxBuffer = [];
    }
    resetOutputBuffer() {
        // No-op for TCP -- cannot flush kernel send buffer
    }
    onData(handler) {
        this.dataHandler = handler;
    }
    onError(handler) {
        this.errorHandler = handler;
    }
    onClose(handler) {
        this.closeHandler = handler;
    }
}
exports.TcpConnection = TcpConnection;
/**
 * Physical serial port connection implementing ISerialConnection.
 * Uses the 'serialport' npm package (optional dependency).
 */
class SerialConnection {
    constructor(device, baudrate) {
        this.port = null; // SerialPort instance
        this.rxBuffer = [];
        this._isOpen = false;
        this.dataHandler = null;
        this.errorHandler = null;
        this.closeHandler = null;
        this.device = device;
        this.baudrate = baudrate;
    }
    get isOpen() {
        return this._isOpen;
    }
    async open() {
        try {
            const { SerialPort } = await Promise.resolve().then(() => __importStar(require('serialport')));
            return new Promise((resolve, reject) => {
                this.port = new SerialPort({
                    path: this.device,
                    baudRate: this.baudrate,
                    dataBits: 8,
                    parity: 'none',
                    stopBits: 1,
                    autoOpen: false,
                });
                this.port.on('data', (data) => {
                    for (let i = 0; i < data.length; i++) {
                        this.rxBuffer.push(data[i]);
                    }
                    if (this.dataHandler)
                        this.dataHandler(data);
                });
                this.port.on('error', (err) => {
                    if (this.errorHandler)
                        this.errorHandler(err);
                });
                this.port.on('close', () => {
                    this._isOpen = false;
                    if (this.closeHandler)
                        this.closeHandler();
                });
                this.port.open((err) => {
                    if (err) {
                        reject(err);
                    }
                    else {
                        this._isOpen = true;
                        resolve();
                    }
                });
            });
        }
        catch {
            throw new Error('serialport package not installed. Install with: npm install serialport');
        }
    }
    async close() {
        if (this.port && this._isOpen) {
            return new Promise((resolve) => {
                this.port.close(() => {
                    this._isOpen = false;
                    resolve();
                });
            });
        }
    }
    write(data) {
        if (this.port && this._isOpen) {
            this.port.write(data);
        }
    }
    read(_count) {
        if (this.rxBuffer.length === 0)
            return null;
        const byte = this.rxBuffer.shift();
        return Buffer.from([byte]);
    }
    hasData() {
        return this.rxBuffer.length > 0;
    }
    resetInputBuffer() {
        this.rxBuffer = [];
        if (this.port && this._isOpen) {
            this.port.flush();
        }
    }
    resetOutputBuffer() {
        if (this.port && this._isOpen) {
            this.port.drain();
        }
    }
    onData(handler) {
        this.dataHandler = handler;
    }
    onError(handler) {
        this.errorHandler = handler;
    }
    onClose(handler) {
        this.closeHandler = handler;
    }
}
exports.SerialConnection = SerialConnection;

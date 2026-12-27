/**
 * 3964r Protocol Driver for RS232
 * Port of logamatic/protocol/c3964r.py
 *
 * Implements DIN 66003 3964r asynchronous serial protocol with:
 * - STX/DLE/ETX/NAK handshaking
 * - BCC (XOR) block check character
 * - DLE escaping in data
 * - Configurable timeouts and retry limits
 * - Priority-based initialization conflict resolution
 */

import { Stepchain } from './stepchain';
import { ISerialConnection, ProtocolCallbacks } from '../types';

// Protocol constants
const STX = 0x02;
const ETX = 0x03;
const DLE = 0x10;
const NAK = 0x15;

const STX_BUF = Buffer.from([STX]);
const DLE_BUF = Buffer.from([DLE]);
const NAK_BUF = Buffer.from([NAK, NAK, NAK]);

export class Protocol3964r extends Stepchain {
    private conn: ISerialConnection;
    private callbacks: ProtocolCallbacks;

    // Protocol timing (seconds)
    private QVZ: number;
    private ZVZ: number;
    private BWZ: number;
    private CWZ: number;
    private SPZ: number;
    private SLP: number;
    private MAXSEND: number;
    private MAXCONNECT: number;

    // State
    private MODE: boolean; // true = 3964r (with BCC), false = 3964
    private CFG_PRIO: boolean; // true = high priority
    private sendERR = 0;
    private connectERR = 0;
    private sendbuff = Buffer.alloc(0);
    private readbuff = Buffer.alloc(0);
    private txQueue: Buffer[] = [];
    private SEND_EN = false;
    private STX_EN = false;
    private BCC_EN = false;
    private SendAtTime = 0;
    private debug = false;

    // Deferred DLE pattern: handles the non-blocking equivalent of time.sleep(SLP)
    private dleDeadline = 0;
    private dlePending = false;
    private dleNextStep = 0;

    // Tick timer
    private tickTimer: ReturnType<typeof setInterval> | null = null;
    private log: (msg: string) => void;

    constructor(
        conn: ISerialConnection,
        callbacks: ProtocolCallbacks,
        config: {
            qvz?: number; zvz?: number; bwz?: number; cwz?: number;
            spz?: number; slp?: number; maxSend?: number; maxConnect?: number;
            priority?: boolean; mode?: boolean; debug?: boolean;
        },
        log?: (msg: string) => void,
    ) {
        super();
        this.conn = conn;
        this.callbacks = callbacks;
        this.QVZ = config.qvz ?? 2.0;
        this.ZVZ = config.zvz ?? 0.22;
        this.BWZ = config.bwz ?? 4.0;
        this.CWZ = config.cwz ?? 3.0;
        this.SPZ = config.spz ?? 0.5;
        this.SLP = config.slp ?? 0.1;
        this.MAXSEND = config.maxSend ?? 6;
        this.MAXCONNECT = config.maxConnect ?? 6;
        this.CFG_PRIO = config.priority ?? true;
        this.MODE = config.mode ?? true;
        this.debug = config.debug ?? false;
        this.log = log ?? (() => {});

        // Initial NAK on the line
        this.conn.write(NAK_BUF);
    }

    start(): void {
        if (this.tickTimer) return;
        this.tickTimer = setInterval(() => this.tick(), 20);
    }

    stop(): void {
        if (this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
    }

    newJob(data: Buffer): void {
        this.txQueue.push(data);
        if (this.debug) this.log(`New job queued: ${data.toString('hex')}`);
    }

    private isJob(): boolean {
        return this.txQueue.length > 0;
    }

    private getJob(): Buffer | null {
        if (this.txQueue.length === 0) return null;
        const job = this.txQueue.shift()!;
        if (this.debug) this.log(`Processing job: ${job.toString('hex')}`);
        return job;
    }

    // --- Framing ---

    static crc(buf: Buffer): number {
        let bcc = 0x00;
        for (let i = 0; i < buf.length; i++) {
            bcc ^= buf[i];
        }
        return bcc;
    }

    private outframe(data: Buffer): Buffer {
        // Escape DLE bytes in data (DLE -> DLE DLE)
        const parts: Buffer[] = [];
        for (let i = 0; i < data.length; i++) {
            if (data[i] === DLE) {
                parts.push(Buffer.from([DLE, DLE]));
            } else {
                parts.push(Buffer.from([data[i]]));
            }
        }
        parts.push(Buffer.from([DLE, ETX]));
        const frame = Buffer.concat(parts);

        if (this.MODE) {
            return Buffer.concat([frame, Buffer.from([Protocol3964r.crc(frame)])]);
        }
        return frame;
    }

    private inframe(buf: Buffer): Buffer | null {
        let stream = buf;

        if (this.MODE) {
            if (stream.length < 3) return null; // DLE + ETX + BCC minimum
            const bcc = stream[stream.length - 1];
            stream = stream.subarray(0, stream.length - 1);
            if (bcc !== Protocol3964r.crc(stream)) return null;
        }

        if (stream.length < 2) return null;
        if (stream[stream.length - 2] !== DLE || stream[stream.length - 1] !== ETX) return null;

        // Remove DLE+ETX and unescape DLE DLE -> DLE
        const payload = stream.subarray(0, stream.length - 2);
        const result: number[] = [];
        for (let i = 0; i < payload.length; i++) {
            result.push(payload[i]);
            if (payload[i] === DLE && i + 1 < payload.length && payload[i + 1] === DLE) {
                i++; // skip escaped DLE
            }
        }
        return Buffer.from(result);
    }

    // --- I/O helpers ---

    private readByte(): Buffer | null {
        return this.conn.read(1);
    }

    private hasData(): boolean {
        return this.conn.hasData();
    }

    private sendStream(data: Buffer): void {
        const frame = this.outframe(data);
        this.conn.write(frame);
        if (this.debug) this.log(`TX: ${frame.toString('hex')}`);
    }

    private errNAK(): void {
        this.conn.resetOutputBuffer();
        this.conn.resetInputBuffer();
        this.conn.write(NAK_BUF);
        this.setnewstep(0);
    }

    private setSendDelay(sec: number): void {
        this.SendAtTime = Date.now() / 1000 + sec;
    }

    // --- Tick loop ---

    private tick(): void {
        // Handle deferred DLE sends (non-blocking replacement for time.sleep)
        if (this.dlePending) {
            if (Date.now() >= this.dleDeadline) {
                this.dlePending = false;
                this.conn.resetOutputBuffer();
                this.conn.resetInputBuffer();
                this.conn.write(DLE_BUF);
                this.setnewstep(this.dleNextStep);
            }
            return; // Don't run state machine while waiting for DLE
        }

        this.running();
    }

    private scheduleDLE(nextStep: number): void {
        this.dlePending = true;
        this.dleDeadline = Date.now() + this.SLP * 1000;
        this.dleNextStep = nextStep;
    }

    // --- State machine steps ---

    override schritt(): void {
        const steps: Record<number, () => void> = {
            0: () => this.schritt_0(),
            1: () => this.schritt_1(),
            2: () => this.schritt_2(),
            3: () => this.schritt_3(),
            4: () => this.schritt_4(),
            5: () => this.schritt_5(),
        };
        const handler = steps[this.step];
        if (handler) handler();
    }

    // Step 0: Idle / base step
    private schritt_0(): void {
        if (this.newstep) {
            if (this.sendERR >= this.MAXSEND || this.connectERR >= this.MAXCONNECT) {
                this.callbacks.onWriteFail(this.sendbuff);
                this.sendbuff = Buffer.alloc(0);
                if (this.debug) this.log(`Telegram discarded after max retries`);
                this.sendERR = 0;
                this.connectERR = 0;
            }
        }

        if (this.sendbuff.length === 0 && this.isJob()) {
            const job = this.getJob();
            if (job) this.sendbuff = Buffer.from(job);
        }

        this.SEND_EN = this.sendbuff.length > 0 && Date.now() / 1000 > this.SendAtTime;

        if (this.hasData()) {
            const char = this.readByte();
            if (!char) return;
            const c = char[0];

            if (c !== STX) {
                if (this.debug) this.log(`[RX] ${c.toString(16)} NAK: STX-START`);
                this.errNAK();
            } else {
                // STX received
                if (!this.CFG_PRIO || !this.SEND_EN) {
                    if (this.debug) this.log(`[RX] STX -> receive mode`);
                    // Deferred DLE: schedule DLE send after SLP delay, then go to step 4 (receive)
                    this.scheduleDLE(4);
                } else if (this.SEND_EN) {
                    if (this.debug) this.log(`[TX] STX conflict -> send STX`);
                    this.conn.resetOutputBuffer();
                    this.conn.write(STX_BUF);
                    this.setnewstep(1);
                }
            }
        } else {
            if (this.SEND_EN) {
                if (this.debug) this.log(`[TX] STX`);
                this.conn.resetInputBuffer();
                this.conn.resetOutputBuffer();
                this.conn.write(STX_BUF);
                this.setnewstep(3);
            }
        }
    }

    // Step 1: We sent STX during conflict, wait for DLE
    private schritt_1(): void {
        if (this.stepdauer > this.QVZ) {
            if (this.debug) this.log(`NAK: QVZ-START`);
            this.connectERR++;
            this.setSendDelay(this.CWZ);
            this.errNAK();
        } else if (this.hasData()) {
            const c = this.readByte();
            if (!c) return;
            if (c[0] !== DLE) {
                if (this.debug) this.log(`${c[0].toString(16)} NAK: DLE-START`);
                this.connectERR++;
                this.setSendDelay(this.CWZ);
                this.errNAK();
            } else {
                this.sendStream(this.sendbuff);
                this.setnewstep(2);
            }
        }
    }

    // Step 2: Data sent, waiting for DLE acknowledgment
    private schritt_2(): void {
        if (this.stepdauer > this.QVZ) {
            if (this.debug) this.log(`NAK: QVZ-BCC`);
            this.sendERR++;
            this.setSendDelay(this.BWZ);
            this.errNAK();
        } else if (this.hasData()) {
            const c = this.readByte();
            if (!c) return;
            if (c[0] !== DLE) {
                if (this.debug) this.log(`${c[0].toString(16)} NAK: DLE-BCC`);
                this.sendERR++;
                this.setSendDelay(this.BWZ);
                this.errNAK();
            } else {
                if (this.debug) this.log(`DLE OK - send success`);
                this.callbacks.onWriteSuccess(this.sendbuff);
                this.sendbuff = Buffer.alloc(0);
                this.setSendDelay(this.SPZ);
                this.setnewstep(0);
            }
        }
    }

    // Step 3: We initiated connection, waiting for DLE or STX (conflict)
    private schritt_3(): void {
        if (this.stepdauer > this.QVZ) {
            if (this.debug) this.log(`NAK: QVZ-DLE START`);
            this.sendERR++;
            this.setSendDelay(this.CWZ);
            this.errNAK();
        } else if (this.hasData()) {
            const c = this.readByte();
            if (!c) return;
            if (c[0] === DLE) {
                this.sendStream(this.sendbuff);
                this.setnewstep(2);
            } else if (c[0] === STX) {
                // Initialization conflict
                if (!this.CFG_PRIO) {
                    // Low priority: yield and receive
                    if (this.debug) this.log(`STX conflict -> yield, receive`);
                    this.scheduleDLE(4);
                } else {
                    // High priority conflict
                    if (this.debug) this.log(`NAK: STX-STX PRIO conflict`);
                    this.connectERR++;
                    this.setSendDelay(0);
                    this.errNAK();
                }
            } else {
                if (this.debug) this.log(`${c[0].toString(16)} NAK: DLE-START`);
                this.connectERR++;
                this.setSendDelay(this.CWZ);
                this.errNAK();
            }
        }
    }

    // Step 4: Receive setup -- send DLE, wait for data stream
    private schritt_4(): void {
        if (this.newstep) {
            if (this.debug) this.log(`[TX] DLE -> ready to receive`);
            // Note: DLE was already sent by the deferred DLE handler
            // or we need to send it if we entered step 4 directly
        }
        if (this.stepdauer > this.ZVZ) {
            if (this.debug) this.log(`NAK: ZVZ-START`);
            this.errNAK();
        } else if (this.hasData()) {
            this.setnewstep(5);
        }
    }

    // Step 5: Receive data stream until DLE+ETX+BCC
    private schritt_5(): void {
        if (this.newstep) {
            this.STX_EN = false;
            this.BCC_EN = false;
            this.readbuff = Buffer.alloc(0);
        }

        if (Date.now() / 1000 - this.starttime > this.ZVZ) {
            if (this.debug) this.log(`NAK: ERR-ZVZ`);
            this.errNAK();
        } else {
            while (this.hasData()) {
                const c = this.readByte();
                if (!c) break;
                const byte = c[0];
                this.starttime = Date.now() / 1000;
                if (this.debug) this.log(`[RX] ${byte.toString(16)}`);
                this.readbuff = Buffer.concat([this.readbuff, c]);

                if (this.BCC_EN) {
                    const rec = this.inframe(this.readbuff);
                    if (rec === null) {
                        if (this.debug) this.log(`NAK: ERR-BCC`);
                        this.errNAK();
                    } else {
                        if (this.debug) this.log(`DLE OK - receive success`);
                        this.callbacks.onReadSuccess(rec);
                        this.conn.resetInputBuffer();
                        this.conn.resetOutputBuffer();
                        // Schedule deferred DLE ack after SLP delay
                        this.dlePending = true;
                        this.dleDeadline = Date.now() + this.SLP * 1000;
                        this.dleNextStep = 0;
                    }
                    this.setnewstep(0);
                    break;
                } else if (byte === DLE) {
                    this.STX_EN = !this.STX_EN;
                } else if (byte === ETX && this.STX_EN) {
                    this.BCC_EN = true;
                } else {
                    this.STX_EN = false;
                    this.BCC_EN = false;
                }
            }
        }
    }
}

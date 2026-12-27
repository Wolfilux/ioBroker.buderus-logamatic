export interface AdapterConfig {
    connectionType: 'tcp' | 'serial' | 'api';
    apiUrl: string;
    apiToken: string;
    tcpHost: string;
    tcpPort: number;
    serialDevice: string;
    baudrate: number;
    pollingInterval: number;
    protocolMode: '3964r' | '3964';
    protocolPriority: 'high' | 'low';
    qvz: number;
    zvz: number;
    bwz: number;
    cwz: number;
    spz: number;
    slp: number;
    maxSendRetries: number;
    maxConnectRetries: number;
    // Heating circuits (HK1-HK9)
    hk1: boolean;
    hk2: boolean;
    hk3: boolean;
    hk4: boolean;
    hk5: boolean;
    hk6: boolean;
    hk7: boolean;
    hk8: boolean;
    hk9: boolean;
}

export interface ISerialConnection {
    write(data: Buffer): void;
    read(count: number): Buffer | null;
    hasData(): boolean;
    resetInputBuffer(): void;
    resetOutputBuffer(): void;
    open(): Promise<void>;
    close(): Promise<void>;
    isOpen: boolean;
    onData(handler: (data: Buffer) => void): void;
    onError(handler: (err: Error) => void): void;
    onClose(handler: () => void): void;
}

export interface ProtocolCallbacks {
    onReadSuccess(telegram: Buffer): void;
    onWriteSuccess(telegram: Buffer): void;
    onWriteFail(telegram: Buffer): void;
}

export type ParsedValues = Record<string, number | boolean | string>;

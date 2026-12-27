export const INIT_CMD = Buffer.from([0xDD]);
export const READ_CMD = Buffer.from([0xA2, 0x00]);

export interface CommandDef {
    bytes: Buffer;
    description: string;
}

// Monitor IDs by circuit number (from monitor_types in the Python reference)
export const MONITOR_IDS: Record<number, number> = {
    1: 0x80, 2: 0x81, 3: 0x82, 4: 0x83,
    5: 0x8A, 6: 0x8B, 7: 0x8C, 8: 0x8D, 9: 0x8E,
};

// Config register IDs by circuit number (from conf_types in the Python reference)
export const CONFIG_REGISTERS: Record<number, number> = {
    1: 0x07, 2: 0x08, 3: 0x09, 4: 0x0A,
    5: 0x16, 6: 0x18, 7: 0x1A, 8: 0x1C,
};

export const REG_WARMWATER = 0x0C;  // Warmwasser

// Config offsets within registers (from Python ConfHeizkreis / ConfWarmwasser)
// Heating circuit: offset 1=T_Sommer, 2=T_Nacht, 3=T_Tag, 4=Modus
// Hot water:       offset 10=T_s (target temp), 14=Modus, 22=circulation mode

/**
 * Build a config write command for the Logamatic controller.
 *
 * Config blocks are 7-byte aligned. The 7th byte is never sent.
 * 0x65 = "keep current value" placeholder.
 *
 * Format: [0xB0, 0x00, register, block_offset, data[0..5]]
 */
export function buildConfigCommand(register: number, offset: number, value: number): Buffer {
    const blockStart = Math.floor(offset / 7) * 7;
    const position = offset % 7;
    const data = [0x65, 0x65, 0x65, 0x65, 0x65, 0x65];
    data[position] = value & 0xFF;
    return Buffer.from([0xB0, 0x00, register, blockStart, ...data]);
}

const CIRCULATION_MODE_CODES = new Map<string, number>([
    ['NIGHT', 0x00],
    ['DAY', 0x01],
    ['AUTO', 0x02],
]);

export function buildCirculationModeCommand(mode: unknown): Buffer | undefined {
    const code = typeof mode === 'string' ? CIRCULATION_MODE_CODES.get(mode) : undefined;
    if (code === undefined) return undefined;
    return buildConfigCommand(REG_WARMWATER, 22, code);
}

// Hot water mode values at register 0x0C offset 0x0E:
//   0x00 = AUS (off), 0x01 = EIN (on), 0x02 = AUT (auto)
// Bytes after mode: 0x65 = "keep current value" placeholder
export const COMMANDS: Record<string, CommandDef> = {
    day: {
        bytes: Buffer.from([0xB0, 0x00, 0x16, 0x00, 0x3D, 0x11, 0x22, 0x30, 0x01, 0x1E]),
        description: 'Day mode',
    },
    night: {
        bytes: Buffer.from([0xB0, 0x00, 0x16, 0x00, 0x3D, 0x11, 0x22, 0x30, 0x00, 0x1E]),
        description: 'Night mode',
    },
    water_off: {
        bytes: Buffer.from([0xB0, 0x00, 0x0C, 0x0E, 0x00, 0x01, 0x65, 0x01, 0x04, 0x03]),
        description: 'Hot water off',
    },
    water_on: {
        bytes: Buffer.from([0xB0, 0x00, 0x0C, 0x0E, 0x01, 0x01, 0x65, 0x01, 0x04, 0x03]),
        description: 'Hot water on',
    },
    water_auto: {
        bytes: Buffer.from([0xB0, 0x00, 0x0C, 0x0E, 0x02, 0x01, 0x65, 0x01, 0x04, 0x03]),
        description: 'Hot water auto',
    },
};

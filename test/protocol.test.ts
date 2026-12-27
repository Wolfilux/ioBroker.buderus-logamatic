import { describe, it } from 'node:test';
import * as assert from 'assert';
import { Protocol3964r } from '../src/lib/protocol';
import { buildCirculationModeCommand, buildConfigCommand, CONFIG_REGISTERS, REG_WARMWATER } from '../src/lib/commands';

describe('buildConfigCommand', () => {
    it('should build heating mode command (offset 4, block 0)', () => {
        const cmd = buildConfigCommand(CONFIG_REGISTERS[1], 4, 2); // AUT
        assert.deepStrictEqual(cmd, Buffer.from([0xB0, 0x00, 0x07, 0x00, 0x65, 0x65, 0x65, 0x65, 0x02, 0x65]));
    });

    it('should build heating day setpoint command (offset 3, block 0)', () => {
        const cmd = buildConfigCommand(CONFIG_REGISTERS[1], 3, 48); // 24°C * 2
        assert.deepStrictEqual(cmd, Buffer.from([0xB0, 0x00, 0x07, 0x00, 0x65, 0x65, 0x65, 0x30, 0x65, 0x65]));
    });

    it('should build hot water target temp command (offset 10, block 7)', () => {
        const cmd = buildConfigCommand(REG_WARMWATER, 10, 55); // 55°C
        // offset 10: block = floor(10/7)*7 = 7, position = 10%7 = 3
        assert.deepStrictEqual(cmd, Buffer.from([0xB0, 0x00, 0x0C, 0x07, 0x65, 0x65, 0x65, 0x37, 0x65, 0x65]));
    });

    it('should build hot water mode command (offset 14, block 14)', () => {
        const cmd = buildConfigCommand(REG_WARMWATER, 14, 1); // EIN
        // offset 14: block = floor(14/7)*7 = 14, position = 14%7 = 0
        assert.deepStrictEqual(cmd, Buffer.from([0xB0, 0x00, 0x0C, 0x0E, 0x01, 0x65, 0x65, 0x65, 0x65, 0x65]));
    });

    it('should set only the target position and keep rest as 0x65', () => {
        const cmd = buildConfigCommand(CONFIG_REGISTERS[1], 1, 15); // summer threshold 15°C
        assert.deepStrictEqual(cmd, Buffer.from([0xB0, 0x00, 0x07, 0x00, 0x65, 0x0F, 0x65, 0x65, 0x65, 0x65]));
    });
});

describe('buildCirculationModeCommand', () => {
    it('sets only the circulation mode byte for NIGHT, DAY and AUTO', () => {
        const commands = {
            NIGHT: 'b0000c15650065656565',
            DAY: 'b0000c15650165656565',
            AUTO: 'b0000c15650265656565',
        };
        for (const [mode, hex] of Object.entries(commands)) {
            assert.deepStrictEqual(buildCirculationModeCommand(mode), Buffer.from(hex, 'hex'));
        }
    });

    it('rejects unknown mode names and non-string state values', () => {
        for (const value of ['ON', 'day', '', 0, true, null]) {
            assert.strictEqual(buildCirculationModeCommand(value), undefined);
        }
    });
});

describe('Protocol3964r', () => {
    describe('CRC', () => {
        it('should calculate XOR checksum', () => {
            assert.strictEqual(Protocol3964r.crc(Buffer.from([0x10, 0x03])), 0x13);
            assert.strictEqual(Protocol3964r.crc(Buffer.from([0xFF])), 0xFF);
            assert.strictEqual(Protocol3964r.crc(Buffer.from([0xAA, 0xAA])), 0x00);
            assert.strictEqual(Protocol3964r.crc(Buffer.from([0x01, 0x02, 0x03])), 0x00);
        });

        it('should return 0 for empty buffer', () => {
            assert.strictEqual(Protocol3964r.crc(Buffer.alloc(0)), 0x00);
        });
    });
});

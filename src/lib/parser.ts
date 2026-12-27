/**
 * Telegram data parser.
 * Port of logamatic/parser.py
 *
 * Parses hex-encoded telegram lines from the Logamatic controller
 * into named state values for ioBroker.
 */

import { ParsedValues } from '../types';
import { MONITOR_IDS } from './commands';

// Data type identifiers from the Logamatic protocol
const DT_WARMWATER = 132; // Warmwasser (WW)
const DT_ERROR_PROTOCOL = 135; // Fehlerprotokoll
const DT_BOILER = 136;    // Kessel (KS)
const DT_CONFIG = 137;    // Configuration / outdoor / system block (KO)
const DT_STRATEGY = 143;  // Bodenstehende Strategie
const DT_ENERGY = 155;    // Wärmemengenzähler (WM)

const ENERGY_FACTOR = 0.3471;

const MODULE_NAMES: Record<number, string> = {
    0: 'defekt',
    1: 'frei',
    2: 'ZM432 (4311 boiler)',
    3: 'FM442 (2x heating circuit)',
    4: 'FM441 (1x heating circuit + hot water)',
    5: 'FM447 (strategy)',
    6: 'ZM432 (4211 boiler + hot water + 1 unmixed heating circuit)',
    7: 'FM445 (LAP module)',
    8: 'FM451 (KSE1)',
    9: 'FM454 (KSE4)',
    10: 'ZM424 (4111 boiler, heating circuits, hot water)',
    11: 'UBA',
    12: 'FM452 (KSE2)',
    13: 'FM448 (alarm module)',
    14: 'ZM433 (substation with pump + 1 mixed heating circuit)',
    15: 'FM446 (EIB module)',
    16: 'FM443 (solar module)',
};

const SLOT_ERROR_NAMES: Record<number, string> = {
    0: 'no error',
    1: 'unknown module',
    2: 'CAN address error',
    3: 'setpoint/actual mismatch',
    4: 'no response',
    5: 'manual operation',
};

const ERROR_CODE_NAMES: Record<number, string> = {
    0: 'kein Fehler',
    1: 'Strategievorlauffuehler defekt',
    2: 'Aussenfuehler defekt',
    3: 'Vorlauffuehler HK1 defekt',
    4: 'Vorlauffuehler HK2 defekt',
    5: 'Vorlauffuehler HK3 defekt',
    6: 'Vorlauffuehler HK4 defekt',
    8: 'Warmwasserfuehler defekt',
    9: 'Warmwasser bleibt kalt',
    10: 'Stoerung thermische Desinfektion',
    20: 'Stoerung Brenner 1',
    21: 'Stoerung Brenner 2',
    22: 'Stoerung Brenner 3',
    23: 'Stoerung Brenner 4',
    24: 'keine Verbindung mit Kessel 1',
    25: 'keine Verbindung mit Kessel 2',
    26: 'keine Verbindung mit Kessel 3',
    34: 'Vorlauffuehler HK5 defekt',
    35: 'Vorlauffuehler HK6 defekt',
    36: 'Vorlauffuehler HK7 defekt',
    37: 'Vorlauffuehler HK8 defekt',
    44: 'keine Kommunikation mit Fernbedienung HK5',
    45: 'keine Kommunikation mit Fernbedienung HK6',
    46: 'keine Kommunikation mit Fernbedienung HK7',
    47: 'keine Kommunikation mit Fernbedienung HK8',
    49: 'Kesselvorlauffuehler defekt',
    50: 'Kesselzusatzfuehler defekt',
    51: 'Kessel bleibt kalt',
    52: 'Brennerstoerung',
    53: 'Stoerung Sicherheitskette',
    54: 'Externe Stoerung Kessel',
    55: 'Abgasfuehler defekt',
    56: 'Abgasgrenze ueberschritten',
    57: 'Externer Stoereingang Pumpe HK1',
    58: 'Externer Stoereingang Pumpe HK2',
    59: 'Externer Stoereingang Pumpe HK3',
    60: 'Externer Stoereingang Pumpe HK4',
    61: 'Externer Stoereingang Pumpe HK5',
    62: 'Externer Stoereingang Pumpe HK6',
    63: 'Externer Stoereingang Pumpe HK7',
    64: 'Externer Stoereingang Pumpe HK8',
    70: 'Kein Master Adresse 1 vorhanden',
    71: 'Adresskonflikt auf CAN-Bus',
    72: 'Adresskonflikt auf Steckplatz 1',
    73: 'Adresskonflikt auf Steckplatz 2',
    74: 'Adresskonflikt auf Steckplatz 3',
    75: 'Adresskonflikt auf Steckplatz 4',
    76: 'Adresskonflikt auf Steckplatz A',
    77: 'Falsches Modul auf Steckplatz 1',
    78: 'Falsches Modul auf Steckplatz 2',
    79: 'Falsches Modul auf Steckplatz 3',
    80: 'Falsches Modul auf Steckplatz 4',
    81: 'Falsches Modul auf Steckplatz A',
    82: 'Unbekanntes Modul auf Steckplatz 1',
    83: 'Unbekanntes Modul auf Steckplatz 2',
    84: 'Unbekanntes Modul auf Steckplatz 3',
    85: 'Unbekanntes Modul auf Steckplatz 4',
    86: 'Unbekanntes Modul auf Steckplatz A',
    87: 'Ruecklauffuehler defekt',
    88: 'Externer Stoereingang Inertanode Warmwasser',
    89: 'Externer Stoereingang Pumpe Warmwasser',
    90: 'Konfiguration Ruecklauf bei Strategie',
    91: 'Konfiguration Vorlauf bei Strategie',
    92: 'Reset',
    93: 'Handschalter Heizkreis 1',
    94: 'Handschalter Heizkreis 2',
    95: 'Handschalter Heizkreis 3',
    96: 'Handschalter Heizkreis 4',
    97: 'Handschalter Heizkreis 5',
    98: 'Handschalter Heizkreis 6',
    99: 'Handschalter Heizkreis 7',
    100: 'Handschalter Heizkreis 8',
    101: 'Handschalter Warmwasser',
    102: 'Handschalter Brenner',
    103: 'Handschalter Kesselkreis',
    104: 'Strategiemodul fehlt',
    105: 'Handschalter LAP Primaerpumpe',
    106: 'Handschalter LAP Sekundaerpumpe',
    107: 'Waermetauscherfuehler LAP defekt',
    108: 'Speicher unten Fuehler LAP defekt',
    109: 'Warmwasser Solarfuehler defekt',
    110: 'Kollektorfuehler defekt',
    111: 'Stoerung Brenner 5',
    112: 'Stoerung Brenner 6',
    113: 'Stoerung Brenner 7',
    114: 'Stoerung Brenner 8',
    115: 'keine Verbindung mit Brennerautomat 1',
    116: 'keine Verbindung mit Brennerautomat 2',
    117: 'keine Verbindung mit Brennerautomat 3',
    118: 'keine Verbindung mit Brennerautomat 4',
    119: 'keine Verbindung mit Brennerautomat 5',
    120: 'keine Verbindung mit Brennerautomat 6',
    121: 'keine Verbindung mit Brennerautomat 7',
    122: 'keine Verbindung mit Brennerautomat 8',
    123: 'Flaschenvorlauffuehler defekt',
    124: '3-Wege-Umschaltventil defekt',
    125: 'Fuellstand Grenze unterschritten',
    126: 'Unterstation Waerme Unterversorgung',
    127: 'Unterstation Vorlauffuehler defekt',
    128: 'Kollektorfuehler defekt',
    129: 'Bypass Ruecklauffuehler defekt',
    130: 'Bypass Vorlauffuehler defekt',
    131: 'Waermemengenzaehler Vorlauf defekt',
    132: 'Waermemengenzaehler Ruecklauf defekt',
    133: 'Speicher 1 Fuehler unten defekt',
    134: 'Speicher 2 Fuehler unten defekt',
    135: 'Waermemengenzaehler Volumenstrommesser',
    136: 'Fehlerhafte Einstellung Solarmodul',
    137: 'Heizkreis 1 EIB-Fehler',
    138: 'Heizkreis 2 EIB-Fehler',
    139: 'Heizkreis 3 EIB-Fehler',
    140: 'Heizkreis 4 EIB-Fehler',
    141: 'Heizkreis 5 EIB-Fehler',
    142: 'Heizkreis 6 EIB-Fehler',
    143: 'Heizkreis 7 EIB-Fehler',
    144: 'Heizkreis 8 EIB-Fehler',
    145: 'Heizkreis 9 EIB-Fehler',
    146: 'allgemeiner EIB-Fehler',
    147: 'Blockierender Fehler UBA',
    148: 'Verriegelnder Fehler UBA',
};

function signedByte(val: number): number {
    return val > 127 ? val - 256 : val;
}

function getBit(byte: number, index: number): boolean {
    return ((byte >> index) & 1) === 1;
}

export function moduleName(code: number): string {
    return MODULE_NAMES[code] ?? `unknown (${code})`;
}

function slotErrorName(code: number): string {
    return SLOT_ERROR_NAMES[code] ?? `unknown (${code})`;
}

function errorCodeName(code: number): string {
    return ERROR_CODE_NAMES[code] ?? `unknown error (${code})`;
}

function rawHex(value: number): string {
    return `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;
}

function setBitFlags(values: ParsedValues, prefix: string, raw: number): void {
    for (let i = 0; i < 8; i++) {
        values[`${prefix}${i}`] = getBit(raw, i);
    }
}

function hotWaterProgramMode(code: number): string {
    const mapping: Record<number, string> = {
        2: 'reduced',
        3: 'day',
    };
    return mapping[code] ?? `unknown (${code})`;
}

function boilerSequenceName(code: number): string {
    const mapping: Record<number, string> = {
        1: '1-2-3',
        2: '2-1-3',
        3: '3-2-1',
        4: '1-3-2',
        5: '2-3-1',
        6: '3-1-2',
    };
    return mapping[code] ?? `unknown (${code})`;
}

function normalizeTwoDigitYear(raw: number): number {
    if (raw < 100) return 1900 + raw;
    return 2000 + (raw - 100);
}

export function parseTelegrams(hexLines: string[], enabledCircuits: number[] = [1]): ParsedValues | null {
    if (!hexLines || hexLines.length === 0) return null;

    // Build sparse matrix from telegrams
    const matrix = new Map<string, number>();

    for (const line of hexLines) {
        // Monitor telegrams have a four-byte header followed by complete data bytes.
        if (line.length < 10 || line.length % 2 !== 0 || !/^ab[0-9a-f]+$/i.test(line)) continue;
        const datatype = parseInt(line.substring(4, 6), 16);
        const offset = parseInt(line.substring(6, 8), 16);
        const dataHex = line.substring(8);
        for (let i = 0; i < dataHex.length; i += 2) {
            const val = parseInt(dataHex.substring(i, i + 2), 16);
            matrix.set(`${datatype},${offset + i / 2}`, val);
        }
    }

    if (matrix.size === 0) return null;

    const values: ParsedValues = {};
    const errors: string[] = [];

    function get(dt: number, off: number): number {
        const val = matrix.get(`${dt},${off}`);
        if (val === undefined) throw new Error(`missing ${dt},${off}`);
        return val;
    }

    function has(dt: number, off: number): boolean {
        return matrix.has(`${dt},${off}`);
    }

    // --- Heating circuits ---
    for (const circuitNum of enabledCircuits) {
        const monId = MONITOR_IDS[circuitNum];
        if (monId === undefined) continue;
        const p = `heating.${circuitNum}`;

        try {
            const bw1 = get(monId, 0);
            if (bw1 === 0x04) {
                values[`${p}.operatingMode`] = 'AUT';
                values[`${p}.mode`] = 2;
            } else if (bw1 === 0x00) {
                values[`${p}.operatingMode`] = 'MAN Aus';
                values[`${p}.mode`] = 0;
            } else if (bw1 === 0x80) {
                values[`${p}.operatingMode`] = 'MAN Ein';
                values[`${p}.mode`] = 1;
            } else {
                values[`${p}.operatingMode`] = `0x${bw1.toString(16).toUpperCase().padStart(2, '0')}`;
            }

            const bw2 = get(monId, 1);
            values[`${p}.dayMode`] = getBit(bw2, 1);
            const isSummer = getBit(bw2, 0);
            const isDay = getBit(bw2, 1);
            if (isSummer && isDay) {
                values[`${p}.status`] = 'Tag Sommer';
            } else if (isSummer) {
                values[`${p}.status`] = 'Nacht Sommer';
            } else if (isDay) {
                values[`${p}.status`] = 'Tag';
            } else {
                values[`${p}.status`] = 'Nacht';
            }

            values[`${p}.supplyTempTarget`] = get(monId, 2);
            const supplyActual = get(monId, 3);
            if (supplyActual !== 110) { // 110 = invalid/no-data marker
                values[`${p}.supplyTempActual`] = supplyActual;
            }
            values[`${p}.roomTempTarget`] = get(monId, 4) / 2;
            const roomTempRaw = get(monId, 5);
            if (roomTempRaw !== 110) { // 110 = 55°C encoded (55*2) = invalid marker
                values[`${p}.roomTempActual`] = roomTempRaw / 2;
            }
            values[`${p}.pumpSpeed`] = get(monId, 8);
        } catch (e) {
            errors.push(`HK${circuitNum}: ${e}`);
        }
    }

    // --- Hot water (WW) ---
    try {
        values['hotWater.tempTarget'] = get(DT_WARMWATER, 2);
        values['hotWater.tempActual'] = get(DT_WARMWATER, 3);
    } catch (e) {
        errors.push(`WW temps: ${e}`);
    }
    try {
        if (has(DT_WARMWATER, 4)) values['hotWater.byte4'] = get(DT_WARMWATER, 4);
        if (has(DT_WARMWATER, 5)) {
            const pumpFlags = get(DT_WARMWATER, 5);
            values['hotWater.pumpSpeed'] = pumpFlags; // Keep the legacy raw value.
            values['hotWater.circulationPumpOn'] = getBit(pumpFlags, 1);
        }
        if (has(DT_WARMWATER, 6)) values['hotWater.byte6'] = get(DT_WARMWATER, 6);
        if (has(DT_WARMWATER, 7)) values['hotWater.byte7'] = get(DT_WARMWATER, 7);
        if (has(DT_WARMWATER, 8)) {
            const programCode = get(DT_WARMWATER, 8);
            const manualMode = getBit(programCode, 0) ? 'DAY' : 'NIGHT';
            values['hotWater.circulationMode'] = getBit(programCode, 1) ? 'AUTO' : manualMode;
            values['hotWater.byte8'] = programCode;
            values['hotWater.programCode'] = programCode;
            values['hotWater.programMode'] = hotWaterProgramMode(programCode);
        }
        if (has(DT_WARMWATER, 9)) values['hotWater.byte9'] = get(DT_WARMWATER, 9);
        if (has(DT_WARMWATER, 10)) values['hotWater.byte10'] = get(DT_WARMWATER, 10);
        if (has(DT_WARMWATER, 11)) values['hotWater.byte11'] = get(DT_WARMWATER, 11);
    } catch (e) {
        errors.push(`WW extra bytes: ${e}`);
    }

    try {
        const wwBw1 = get(DT_WARMWATER, 0);
        values['hotWater.status1Raw'] = rawHex(wwBw1);
        setBitFlags(values, 'hotWater.status1Flag', wwBw1);
        values['hotWater.automatic'] = getBit(wwBw1, 0);

        if (getBit(wwBw1, 4)) {
            values['hotWater.error'] = 'Fehler Desinfektion';
        } else if (getBit(wwBw1, 5)) {
            values['hotWater.error'] = 'Fehler Fuehler';
        } else if (getBit(wwBw1, 6)) {
            values['hotWater.error'] = 'Fehler WW bleibt kalt';
        } else if (getBit(wwBw1, 7)) {
            values['hotWater.error'] = 'Fehler Anode';
        } else {
            values['hotWater.error'] = '';
        }
    } catch (e) {
        errors.push(`WW status: ${e}`);
    }

    try {
        const wwBw2 = get(DT_WARMWATER, 1);
        values['hotWater.status2Raw'] = rawHex(wwBw2);
        setBitFlags(values, 'hotWater.status2Flag', wwBw2);
        values['hotWater.dayMode'] = getBit(wwBw2, 5);
        values['hotWater.charging'] = getBit(wwBw2, 0);
        values['hotWater.warm'] = getBit(wwBw2, 6);
        values['hotWater.chargeRelatedFlag2'] = getBit(wwBw2, 2);
        values['hotWater.chargeRelatedFlag7'] = getBit(wwBw2, 7);
    } catch (e) {
        errors.push(`WW Betriebswert 2: ${e}`);
    }

    // Derive hot water mode from status bits:
    //   automatic (byte 0 bit 0) + dayMode (byte 1 bit 5)
    //   auto=1 → mode 2 (auto), auto=0 + day=1 → mode 1 (on/manual), else → mode 0 (off)
    try {
        const wwBw1 = get(DT_WARMWATER, 0);
        const wwBw2 = get(DT_WARMWATER, 1);
        const automatic = getBit(wwBw1, 0);
        const dayMode = getBit(wwBw2, 5);
        if (automatic) {
            values['hotWater.mode'] = 2; // auto
            values['hotWater.enabled'] = true;
        } else if (dayMode) {
            values['hotWater.mode'] = 1; // on (manual/forced)
            values['hotWater.enabled'] = true;
        } else {
            values['hotWater.mode'] = 0; // off
            values['hotWater.enabled'] = false;
        }
    } catch {
        // ignore
    }

    // --- Boiler (KS) ---
    try {
        values['boiler.supplyTempTarget'] = get(DT_BOILER, 0);
        values['boiler.supplyTempActual'] = get(DT_BOILER, 1);
        values['boiler.burnerOnTemp'] = get(DT_BOILER, 2);
        values['boiler.burnerOffTemp'] = get(DT_BOILER, 3);
        values['boiler.burnerControl'] = get(DT_BOILER, 8);
        values['boiler.pumpSpeed'] = get(DT_BOILER, 24);
        values['boiler.returnTempTarget'] = get(DT_BOILER, 27);
        values['boiler.returnTempActual'] = get(DT_BOILER, 28);
    } catch (e) {
        errors.push(`KS: ${e}`);
    }
    try {
        if (has(DT_BOILER, 29)) values['boiler.additionalSensorTempActual'] = get(DT_BOILER, 29);
        if (has(DT_BOILER, 37)) values['boiler.curveSupplyTemp'] = get(DT_BOILER, 37);
    } catch (e) {
        errors.push(`KS extra temps: ${e}`);
    }
    try {
        if (has(DT_BOILER, 7)) {
            const operation = get(DT_BOILER, 7);
            const operationRaw = rawHex(operation);
            values['boiler.status'] = operationRaw;
            values['boiler.operationRaw'] = operationRaw;
            setBitFlags(values, 'boiler.operationFlag', operation);
            values['boiler.idleReady'] = operation === 0x20;
            values['boiler.activeHeatDemand'] = operation === 0xA2;
        }
    } catch (e) {
        errors.push(`KS status: ${e}`);
    }
    try {
        if (has(DT_BOILER, 34)) {
            const burnerStatus = get(DT_BOILER, 34);
            values['boiler.burnerStatus'] = rawHex(burnerStatus);
            setBitFlags(values, 'boiler.burnerStatusFlag', burnerStatus);
        }
    } catch (e) {
        errors.push(`KS burnerStatus: ${e}`);
    }
    try {
        if (has(DT_BOILER, 36)) {
            const operation2 = get(DT_BOILER, 36);
            values['boiler.operation2Raw'] = rawHex(operation2);
            setBitFlags(values, 'boiler.operation2Flag', operation2);
        }
    } catch (e) {
        errors.push(`KS operation2: ${e}`);
    }
    try {
        if (has(DT_BOILER, 8)) {
            const burnerControl = get(DT_BOILER, 8);
            values['boiler.firingLikely'] = burnerControl > 0;
        }
    } catch (e) {
        errors.push(`KS firingLikely: ${e}`);
    }

    // --- Error protocol (0x87) ---
    try {
        const bytes: number[] = [];
        for (let off = 0; off < 42; off++) {
            if (!has(DT_ERROR_PROTOCOL, off)) continue;
            const value = get(DT_ERROR_PROTOCOL, off);
            bytes[off] = value;
            const index = off.toString().padStart(2, '0');
            values[`errorProtocol.byte${index}`] = value;
            values[`errorProtocol.byte${index}Text`] = value === 0 ? '' : errorCodeName(value);
        }
        if (bytes.length > 0) {
            const normalized = Array.from({ length: 42 }, (_, idx) => bytes[idx] ?? 0);
            values['errorProtocol.rawHex'] = normalized
                .map((value) => value.toString(16).toUpperCase().padStart(2, '0'))
                .join('');

            const nonZeroCodes = normalized.filter((value) => value !== 0);
            const distinctCodes = [...new Set(nonZeroCodes)];
            values['errorProtocol.nonZeroCodes'] = JSON.stringify(distinctCodes);
            values['errorProtocol.activeCount'] = nonZeroCodes.length;
            values['errorProtocol.activeMessages'] = distinctCodes
                .map((code) => `${code}: ${errorCodeName(code)}`)
                .join('; ');
        }
    } catch (e) {
        errors.push(`Error protocol: ${e}`);
    }

    // --- Strategy (0x8F) ---
    try {
        if (has(DT_STRATEGY, 0)) values['strategy.systemDemand'] = get(DT_STRATEGY, 0);
        if (has(DT_STRATEGY, 1)) values['strategy.supplyTempActual'] = get(DT_STRATEGY, 1);
        if (has(DT_STRATEGY, 2)) values['strategy.returnTempTarget'] = get(DT_STRATEGY, 2);
        if (has(DT_STRATEGY, 3)) values['strategy.returnTempActual'] = get(DT_STRATEGY, 3);

        if (has(DT_STRATEGY, 4)) {
            const operation = get(DT_STRATEGY, 4);
            values['strategy.operationRaw'] = rawHex(operation);
            values['strategy.stageAdd'] = getBit(operation, 0);
            values['strategy.stageRemove'] = getBit(operation, 1);
        }

        if (has(DT_STRATEGY, 5)) {
            const errorFlags = get(DT_STRATEGY, 5);
            values['strategy.errorRaw'] = rawHex(errorFlags);
            values['strategy.errorSupplySensor'] = getBit(errorFlags, 0);
            values['strategy.errorReturnSensor'] = getBit(errorFlags, 1);
            values['strategy.errorReturnControl'] = getBit(errorFlags, 2);
            values['strategy.errorSupplyControl'] = getBit(errorFlags, 3);
            values['strategy.linkBoiler1'] = getBit(errorFlags, 4);
            values['strategy.linkBoiler2'] = getBit(errorFlags, 5);
            values['strategy.linkBoiler3'] = getBit(errorFlags, 6);
        }

        if (has(DT_STRATEGY, 6)) values['strategy.integralSupplyTarget'] = get(DT_STRATEGY, 6);
        if (has(DT_STRATEGY, 7) && has(DT_STRATEGY, 8)) {
            values['strategy.tempChangeRate'] = get(DT_STRATEGY, 7) * 256 + get(DT_STRATEGY, 8);
        }
        if (has(DT_STRATEGY, 9) && has(DT_STRATEGY, 10)) {
            values['strategy.integralActual'] = get(DT_STRATEGY, 9) * 256 + get(DT_STRATEGY, 10);
        }

        if (has(DT_STRATEGY, 11)) {
            const inputFlags = get(DT_STRATEGY, 11);
            values['strategy.inputRaw'] = rawHex(inputFlags);
            values['strategy.inputHeatMeterCounter'] = getBit(inputFlags, 0);
            values['strategy.inputExternalLoadLimit'] = getBit(inputFlags, 1);
        }

        if (has(DT_STRATEGY, 12)) {
            const sequenceCode = get(DT_STRATEGY, 12);
            values['strategy.boilerSequenceCode'] = sequenceCode;
            values['strategy.boilerSequence'] = boilerSequenceName(sequenceCode);
        }
        if (has(DT_STRATEGY, 13) && has(DT_STRATEGY, 14)) {
            values['strategy.leadBoilerRuntimeMinutes'] = get(DT_STRATEGY, 13) * 256 + get(DT_STRATEGY, 14);
        }
        if (has(DT_STRATEGY, 16)) values['strategy.releasedStages'] = get(DT_STRATEGY, 16);
        if (has(DT_STRATEGY, 17)) values['strategy.availableStages'] = get(DT_STRATEGY, 17);

        const boilerCommandFields: Array<{ offset: number; prefix: string }> = [
            { offset: 18, prefix: 'strategy.boiler1' },
            { offset: 19, prefix: 'strategy.boiler2' },
            { offset: 20, prefix: 'strategy.boiler3' },
        ];
        for (const field of boilerCommandFields) {
            if (!has(DT_STRATEGY, field.offset)) continue;
            const cmd = get(DT_STRATEGY, field.offset);
            values[`${field.prefix}CommandRaw`] = rawHex(cmd);
            values[`${field.prefix}IsMaster`] = getBit(cmd, 0);
            values[`${field.prefix}LeadBoiler`] = getBit(cmd, 1);
            values[`${field.prefix}Modulating`] = getBit(cmd, 2);
            values[`${field.prefix}Stage1On`] = getBit(cmd, 3);
            values[`${field.prefix}Stage2On`] = getBit(cmd, 4);
        }

        if (has(DT_STRATEGY, 21)) values['strategy.inputTemperature'] = get(DT_STRATEGY, 21);

        if (has(DT_STRATEGY, 23)) {
            const startYearRaw = get(DT_STRATEGY, 23);
            values['strategy.heatMeterStartYearRaw'] = startYearRaw;
            values['strategy.heatMeterStartYear'] = normalizeTwoDigitYear(startYearRaw);
        }
        if (has(DT_STRATEGY, 24)) values['strategy.heatMeterStartMonth'] = get(DT_STRATEGY, 24);
        if (has(DT_STRATEGY, 25)) values['strategy.heatMeterStartDay'] = get(DT_STRATEGY, 25);
        if (has(DT_STRATEGY, 26) && has(DT_STRATEGY, 27) && has(DT_STRATEGY, 28) && has(DT_STRATEGY, 29)) {
            values['strategy.heatMeterPulseCounter'] =
                get(DT_STRATEGY, 26) * 16777216 +
                get(DT_STRATEGY, 27) * 65536 +
                get(DT_STRATEGY, 28) * 256 +
                get(DT_STRATEGY, 29);
        }
    } catch (e) {
        errors.push(`Strategy: ${e}`);
    }

    // --- Outdoor temperature (KO) ---
    try {
        const outdoorTemp = signedByte(get(DT_CONFIG, 0));
        const outdoorTempDamped = signedByte(get(DT_CONFIG, 1));
        values['outdoor.temperature'] = outdoorTemp;
        values['outdoor.temperatureDamped'] = outdoorTempDamped;
        values['configuration.outdoorTemperature'] = outdoorTemp;
        values['configuration.outdoorTemperatureDamped'] = outdoorTempDamped;
    } catch (e) {
        errors.push(`KO: ${e}`);
    }
    try {
        if (has(DT_CONFIG, 2)) {
            values['configuration.versionMajor'] = get(DT_CONFIG, 2);
        }
        if (has(DT_CONFIG, 3)) {
            values['configuration.versionMinor'] = get(DT_CONFIG, 3);
        }

        const slotFields: Array<{ offset: number; codeKey: string; nameKey: string }> = [
            { offset: 6, codeKey: 'configuration.slot1ModuleCode', nameKey: 'configuration.slot1Module' },
            { offset: 7, codeKey: 'configuration.slot2ModuleCode', nameKey: 'configuration.slot2Module' },
            { offset: 8, codeKey: 'configuration.slot3ModuleCode', nameKey: 'configuration.slot3Module' },
            { offset: 9, codeKey: 'configuration.slot4ModuleCode', nameKey: 'configuration.slot4Module' },
            { offset: 10, codeKey: 'configuration.slotAModuleCode', nameKey: 'configuration.slotAModule' },
        ];
        for (const field of slotFields) {
            if (!has(DT_CONFIG, field.offset)) continue;
            const code = get(DT_CONFIG, field.offset);
            values[field.codeKey] = code;
            values[field.nameKey] = moduleName(code);
        }

        const slotErrorFields: Array<{ offset: number; codeKey: string; nameKey: string }> = [
            { offset: 12, codeKey: 'configuration.slot1ErrorCode', nameKey: 'configuration.slot1Error' },
            { offset: 13, codeKey: 'configuration.slot2ErrorCode', nameKey: 'configuration.slot2Error' },
            { offset: 14, codeKey: 'configuration.slot3ErrorCode', nameKey: 'configuration.slot3Error' },
            { offset: 15, codeKey: 'configuration.slot4ErrorCode', nameKey: 'configuration.slot4Error' },
            { offset: 16, codeKey: 'configuration.slotAErrorCode', nameKey: 'configuration.slotAError' },
        ];
        for (const field of slotErrorFields) {
            if (!has(DT_CONFIG, field.offset)) continue;
            const code = get(DT_CONFIG, field.offset);
            values[field.codeKey] = code;
            values[field.nameKey] = slotErrorName(code);
        }

        if (has(DT_CONFIG, 18)) {
            const systemSupplyTarget = get(DT_CONFIG, 18);
            values['outdoor.systemSupplyTarget'] = systemSupplyTarget;
            values['configuration.systemSupplyTarget'] = systemSupplyTarget;
        }
        if (has(DT_CONFIG, 19)) {
            const systemSupplyActual = get(DT_CONFIG, 19);
            values['outdoor.systemSupplyActual'] = systemSupplyActual;
            values['configuration.systemSupplyActual'] = systemSupplyActual;
        }
        if (has(DT_CONFIG, 20)) {
            const flags = get(DT_CONFIG, 20);
            values['configuration.systemFlagsRaw'] = `0x${flags.toString(16).toUpperCase().padStart(2, '0')}`;
            values['configuration.systemBufferTooCold'] = getBit(flags, 0);
            values['configuration.systemSensorFault'] = getBit(flags, 1);
            values['configuration.systemWaitTimeActive'] = getBit(flags, 2);
        }
        if (has(DT_CONFIG, 21)) {
            values['configuration.maxHeatingPumpOutput'] = get(DT_CONFIG, 21);
        }
        if (has(DT_CONFIG, 22)) {
            values['configuration.maxActuatorOutput'] = get(DT_CONFIG, 22);
        }
        if (has(DT_CONFIG, 23)) {
            const controllerSupplyActual = get(DT_CONFIG, 23);
            values['outdoor.controllerSupplyActual'] = controllerSupplyActual;
            values['configuration.controllerSupplyActual'] = controllerSupplyActual;
        }
    } catch (e) {
        errors.push(`KO/config: ${e}`);
    }

    // --- Energy consumption (WM) ---
    try {
        if (has(DT_ENERGY, 6) && has(DT_ENERGY, 7)) {
            values['energy.today'] = Math.round(
                (get(DT_ENERGY, 6) * 256 + get(DT_ENERGY, 7)) * ENERGY_FACTOR * 100
            ) / 100;
        }
        if (has(DT_ENERGY, 8) && has(DT_ENERGY, 9)) {
            values['energy.yesterday'] = Math.round(
                (get(DT_ENERGY, 8) * 256 + get(DT_ENERGY, 9)) * ENERGY_FACTOR * 100
            ) / 100;
        }
        if (has(DT_ENERGY, 18) && has(DT_ENERGY, 19) && has(DT_ENERGY, 20)) {
            values['energy.currentYear'] =
                (get(DT_ENERGY, 18) * 65536 + get(DT_ENERGY, 19) * 256 + get(DT_ENERGY, 20)) * ENERGY_FACTOR;
        }
        if (has(DT_ENERGY, 21) && has(DT_ENERGY, 22) && has(DT_ENERGY, 23)) {
            values['energy.lastYear'] =
                (get(DT_ENERGY, 21) * 65536 + get(DT_ENERGY, 22) * 256 + get(DT_ENERGY, 23)) * ENERGY_FACTOR;
        }
        if (has(DT_ENERGY, 24) && has(DT_ENERGY, 25) && has(DT_ENERGY, 26)) {
            values['energy.yearBeforeLast'] =
                (get(DT_ENERGY, 24) * 65536 + get(DT_ENERGY, 25) * 256 + get(DT_ENERGY, 26)) * ENERGY_FACTOR;
        }
    } catch (e) {
        errors.push(`WM: ${e}`);
    }

    // --- Energy: total runtime (WM) ---
    try {
        if (has(DT_ENERGY, 30) && has(DT_ENERGY, 31) && has(DT_ENERGY, 32) && has(DT_ENERGY, 33)) {
            values['energy.totalMinutes'] =
                get(DT_ENERGY, 30) * 16777216 + get(DT_ENERGY, 31) * 65536 +
                get(DT_ENERGY, 32) * 256 + get(DT_ENERGY, 33);
        }
    } catch (e) {
        errors.push(`WM total: ${e}`);
    }

    if (errors.length > 0) {
        values['_errors'] = errors.join('; ');
    }

    return values;
}

export interface StateDefinition {
    id: string;
    type: 'state' | 'channel';
    common: Partial<ioBroker.StateCommon> & { name: string };
}

export const CHANNEL_DEFINITIONS: StateDefinition[] = [
    { id: 'info', type: 'channel', common: { name: 'Adapter information' } },
    { id: 'hotWater', type: 'channel', common: { name: 'Hot water' } },
    { id: 'boiler', type: 'channel', common: { name: 'Boiler' } },
    { id: 'outdoor', type: 'channel', common: { name: 'Outdoor sensor' } },
    { id: 'configuration', type: 'channel', common: { name: 'Configuration and module layout' } },
    { id: 'strategy', type: 'channel', common: { name: 'Strategy module' } },
    { id: 'errorProtocol', type: 'channel', common: { name: 'Error protocol' } },
    { id: 'energy', type: 'channel', common: { name: 'Energy consumption' } },
    { id: 'commands', type: 'channel', common: { name: 'Commands' } },
];

export const STATE_DEFINITIONS: StateDefinition[] = [
    // --- Info ---
    {
        id: 'info.connection',
        type: 'state',
        common: { name: 'Connection status', type: 'boolean', role: 'indicator.connected', read: true, write: false, def: false },
    },
    {
        id: 'info.lastUpdate',
        type: 'state',
        common: { name: 'Last data update', type: 'string', role: 'date', read: true, write: false, def: '' },
    },

    // --- Hot water ---
    {
        id: 'hotWater.enabled',
        type: 'state',
        common: { name: 'Hot water on/off', type: 'boolean', role: 'switch', read: true, write: true, def: false },
    },
    {
        id: 'hotWater.mode',
        type: 'state',
        common: {
            name: 'Hot water mode', type: 'number', role: 'level.mode',
            read: true, write: true, def: 2,
            states: { 0: 'off', 1: 'on', 2: 'auto' },
        },
    },
    {
        id: 'hotWater.circulationMode',
        type: 'state',
        common: {
            name: 'Circulation pump operating mode', type: 'string', role: 'level.mode',
            read: true, write: true, states: { NIGHT: 'NIGHT', DAY: 'DAY', AUTO: 'AUTO' },
        },
    },
    {
        id: 'hotWater.circulationPumpOn',
        type: 'state',
        common: { name: 'Circulation pump output on', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'hotWater.tempTarget',
        type: 'state',
        common: { name: 'Temperature target', type: 'number', role: 'level.temperature', unit: '°C', read: true, write: true, min: 10, max: 80, step: 1 },
    },
    {
        id: 'hotWater.tempActual',
        type: 'state',
        common: { name: 'Temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'hotWater.pumpSpeed',
        type: 'state',
        common: { name: 'Pump speed', type: 'number', role: 'value', unit: '%', read: true, write: false },
    },
    {
        id: 'hotWater.automatic',
        type: 'state',
        common: { name: 'Automatic mode active', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'hotWater.dayMode',
        type: 'state',
        common: { name: 'Day mode active', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'hotWater.charging',
        type: 'state',
        common: { name: 'Charging active', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'hotWater.warm',
        type: 'state',
        common: { name: 'Water is warm', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'hotWater.error',
        type: 'state',
        common: { name: 'Error message', type: 'string', role: 'value', read: true, write: false, def: '' },
    },
    {
        id: 'hotWater.status1Raw',
        type: 'state',
        common: { name: 'Status byte 1 raw', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'hotWater.status2Raw',
        type: 'state',
        common: { name: 'Status byte 2 raw', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'hotWater.byte4',
        type: 'state',
        common: { name: 'Raw hot water byte 4', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.byte6',
        type: 'state',
        common: { name: 'Raw hot water byte 6', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.byte7',
        type: 'state',
        common: { name: 'Raw hot water byte 7', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.byte8',
        type: 'state',
        common: { name: 'Raw hot water byte 8', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.programCode',
        type: 'state',
        common: { name: 'Hot water program code (byte 8)', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.programMode',
        type: 'state',
        common: { name: 'Hot water program mode (observed)', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'hotWater.byte9',
        type: 'state',
        common: { name: 'Raw hot water byte 9', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.byte10',
        type: 'state',
        common: { name: 'Raw hot water byte 10', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.byte11',
        type: 'state',
        common: { name: 'Raw hot water byte 11', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'hotWater.chargeRelatedFlag2',
        type: 'state',
        common: { name: 'Charge-related status flag 2', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'hotWater.chargeRelatedFlag7',
        type: 'state',
        common: { name: 'Charge-related status flag 7', type: 'boolean', role: 'indicator', read: true, write: false },
    },

    // --- Boiler ---
    {
        id: 'boiler.supplyTempTarget',
        type: 'state',
        common: { name: 'Supply temperature target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.supplyTempActual',
        type: 'state',
        common: { name: 'Supply temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.burnerOnTemp',
        type: 'state',
        common: { name: 'Burner ignition temperature', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.burnerOffTemp',
        type: 'state',
        common: { name: 'Burner cutoff temperature', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.status',
        type: 'state',
        common: { name: 'Boiler status', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'boiler.burnerControl',
        type: 'state',
        common: { name: 'Burner control', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'boiler.burnerStatus',
        type: 'state',
        common: { name: 'Burner status', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'boiler.pumpSpeed',
        type: 'state',
        common: { name: 'Pump speed', type: 'number', role: 'value', unit: '%', read: true, write: false },
    },
    {
        id: 'boiler.returnTempTarget',
        type: 'state',
        common: { name: 'Return temperature target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.returnTempActual',
        type: 'state',
        common: { name: 'Return temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.additionalSensorTempActual',
        type: 'state',
        common: { name: 'Additional sensor temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.curveSupplyTemp',
        type: 'state',
        common: { name: 'Boiler curve supply temperature', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'boiler.operationRaw',
        type: 'state',
        common: { name: 'Operation flags raw (offset 7)', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'boiler.operation2Raw',
        type: 'state',
        common: { name: 'Operation flags raw (offset 36)', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'boiler.idleReady',
        type: 'state',
        common: { name: 'Boiler idle-ready state', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'boiler.activeHeatDemand',
        type: 'state',
        common: { name: 'Boiler active heat demand', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'boiler.firingLikely',
        type: 'state',
        common: { name: 'Boiler firing likely', type: 'boolean', role: 'indicator', read: true, write: false },
    },

    // --- Outdoor ---
    {
        id: 'outdoor.temperature',
        type: 'state',
        common: { name: 'Outdoor temperature', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'outdoor.temperatureDamped',
        type: 'state',
        common: { name: 'Outdoor temperature (damped)', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'outdoor.systemSupplyTarget',
        type: 'state',
        common: { name: 'System supply temperature target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'outdoor.systemSupplyActual',
        type: 'state',
        common: { name: 'System supply temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'outdoor.controllerSupplyActual',
        type: 'state',
        common: { name: 'Controller supply temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },

    // --- Configuration (0x89) ---
    {
        id: 'configuration.outdoorTemperature',
        type: 'state',
        common: { name: 'Outdoor temperature (config block)', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'configuration.outdoorTemperatureDamped',
        type: 'state',
        common: { name: 'Outdoor temperature damped (config block)', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'configuration.versionMajor',
        type: 'state',
        common: { name: 'Controller version major', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.versionMinor',
        type: 'state',
        common: { name: 'Controller version minor', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot1ModuleCode',
        type: 'state',
        common: { name: 'Slot 1 module code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot1Module',
        type: 'state',
        common: { name: 'Slot 1 module', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slot2ModuleCode',
        type: 'state',
        common: { name: 'Slot 2 module code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot2Module',
        type: 'state',
        common: { name: 'Slot 2 module', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slot3ModuleCode',
        type: 'state',
        common: { name: 'Slot 3 module code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot3Module',
        type: 'state',
        common: { name: 'Slot 3 module', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slot4ModuleCode',
        type: 'state',
        common: { name: 'Slot 4 module code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot4Module',
        type: 'state',
        common: { name: 'Slot 4 module', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slotAModuleCode',
        type: 'state',
        common: { name: 'Slot A module code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slotAModule',
        type: 'state',
        common: { name: 'Slot A module', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slot1ErrorCode',
        type: 'state',
        common: { name: 'Slot 1 error code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot1Error',
        type: 'state',
        common: { name: 'Slot 1 error', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slot2ErrorCode',
        type: 'state',
        common: { name: 'Slot 2 error code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot2Error',
        type: 'state',
        common: { name: 'Slot 2 error', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slot3ErrorCode',
        type: 'state',
        common: { name: 'Slot 3 error code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot3Error',
        type: 'state',
        common: { name: 'Slot 3 error', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slot4ErrorCode',
        type: 'state',
        common: { name: 'Slot 4 error code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slot4Error',
        type: 'state',
        common: { name: 'Slot 4 error', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.slotAErrorCode',
        type: 'state',
        common: { name: 'Slot A error code', type: 'number', role: 'value', read: true, write: false },
    },
    {
        id: 'configuration.slotAError',
        type: 'state',
        common: { name: 'Slot A error', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.systemSupplyTarget',
        type: 'state',
        common: { name: 'System supply target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'configuration.systemSupplyActual',
        type: 'state',
        common: { name: 'System supply actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },
    {
        id: 'configuration.systemFlagsRaw',
        type: 'state',
        common: { name: 'System flags raw', type: 'string', role: 'text', read: true, write: false },
    },
    {
        id: 'configuration.systemBufferTooCold',
        type: 'state',
        common: { name: 'Buffer too cold', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'configuration.systemSensorFault',
        type: 'state',
        common: { name: 'UST-FK sensor fault', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'configuration.systemWaitTimeActive',
        type: 'state',
        common: { name: 'System wait time active', type: 'boolean', role: 'indicator', read: true, write: false },
    },
    {
        id: 'configuration.maxHeatingPumpOutput',
        type: 'state',
        common: { name: 'Max heating pump output', type: 'number', role: 'value', unit: '%', read: true, write: false },
    },
    {
        id: 'configuration.maxActuatorOutput',
        type: 'state',
        common: { name: 'Max actuator output', type: 'number', role: 'value', unit: '%', read: true, write: false },
    },
    {
        id: 'configuration.controllerSupplyActual',
        type: 'state',
        common: { name: 'Controller supply actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false },
    },

    // --- Energy ---
    {
        id: 'energy.today',
        type: 'state',
        common: { name: 'Consumption today', type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false },
    },
    {
        id: 'energy.yesterday',
        type: 'state',
        common: { name: 'Consumption yesterday', type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false },
    },
    {
        id: 'energy.currentYear',
        type: 'state',
        common: { name: 'Consumption current year', type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false },
    },
    {
        id: 'energy.lastYear',
        type: 'state',
        common: { name: 'Consumption last year', type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false },
    },
    {
        id: 'energy.yearBeforeLast',
        type: 'state',
        common: { name: 'Consumption year before last', type: 'number', role: 'value.energy', unit: 'kWh', read: true, write: false },
    },
    {
        id: 'energy.totalMinutes',
        type: 'state',
        common: { name: 'Total runtime', type: 'number', role: 'value', unit: 'min', read: true, write: false },
    },

    // --- Commands ---
    {
        id: 'commands.refresh',
        type: 'state',
        common: { name: 'Trigger data refresh', type: 'boolean', role: 'button', read: false, write: true, def: false },
    },
];

export function buildErrorProtocolDefinitions(): StateDefinition[] {
    const defs: StateDefinition[] = [
        {
            id: 'errorProtocol.rawHex',
            type: 'state',
            common: { name: 'Raw 0x87 payload', type: 'string', role: 'text', read: true, write: false },
        },
        {
            id: 'errorProtocol.nonZeroCodes',
            type: 'state',
            common: { name: 'Distinct non-zero error codes', type: 'string', role: 'json', read: true, write: false },
        },
        {
            id: 'errorProtocol.activeCount',
            type: 'state',
            common: { name: 'Non-zero byte count', type: 'number', role: 'value', read: true, write: false },
        },
        {
            id: 'errorProtocol.activeMessages',
            type: 'state',
            common: { name: 'Decoded active messages', type: 'string', role: 'text', read: true, write: false },
        },
    ];

    for (let i = 0; i < 42; i++) {
        const index = i.toString().padStart(2, '0');
        defs.push(
            {
                id: `errorProtocol.byte${index}`,
                type: 'state',
                common: { name: `Error protocol byte ${index}`, type: 'number', role: 'value', read: true, write: false },
            },
            {
                id: `errorProtocol.byte${index}Text`,
                type: 'state',
                common: { name: `Error protocol byte ${index} text`, type: 'string', role: 'text', read: true, write: false },
            },
        );
    }

    return defs;
}

export function buildStrategyDefinitions(): StateDefinition[] {
    return [
        { id: 'strategy.systemDemand', type: 'state', common: { name: 'System demand', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
        { id: 'strategy.supplyTempActual', type: 'state', common: { name: 'Supply temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
        { id: 'strategy.returnTempTarget', type: 'state', common: { name: 'Return temperature target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
        { id: 'strategy.returnTempActual', type: 'state', common: { name: 'Return temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
        { id: 'strategy.operationRaw', type: 'state', common: { name: 'Operation flags raw', type: 'string', role: 'text', read: true, write: false } },
        { id: 'strategy.stageAdd', type: 'state', common: { name: 'Stage add active', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.stageRemove', type: 'state', common: { name: 'Stage remove active', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.errorRaw', type: 'state', common: { name: 'Error flags raw', type: 'string', role: 'text', read: true, write: false } },
        { id: 'strategy.errorSupplySensor', type: 'state', common: { name: 'Supply sensor fault', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.errorReturnSensor', type: 'state', common: { name: 'Return sensor fault', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.errorReturnControl', type: 'state', common: { name: 'Return control error', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.errorSupplyControl', type: 'state', common: { name: 'Supply control error', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.linkBoiler1', type: 'state', common: { name: 'Link to boiler 1', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.linkBoiler2', type: 'state', common: { name: 'Link to boiler 2', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.linkBoiler3', type: 'state', common: { name: 'Link to boiler 3', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.integralSupplyTarget', type: 'state', common: { name: 'Integral supply target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
        { id: 'strategy.tempChangeRate', type: 'state', common: { name: 'Supply temperature change rate', type: 'number', role: 'value', read: true, write: false } },
        { id: 'strategy.integralActual', type: 'state', common: { name: 'Integral actual value', type: 'number', role: 'value', read: true, write: false } },
        { id: 'strategy.inputRaw', type: 'state', common: { name: 'Input flags raw', type: 'string', role: 'text', read: true, write: false } },
        { id: 'strategy.inputHeatMeterCounter', type: 'state', common: { name: 'Heat meter counter input active', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.inputExternalLoadLimit', type: 'state', common: { name: 'External load limit active', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boilerSequenceCode', type: 'state', common: { name: 'Boiler sequence code', type: 'number', role: 'value', read: true, write: false } },
        { id: 'strategy.boilerSequence', type: 'state', common: { name: 'Boiler sequence', type: 'string', role: 'text', read: true, write: false } },
        { id: 'strategy.leadBoilerRuntimeMinutes', type: 'state', common: { name: 'Lead boiler runtime', type: 'number', role: 'value', unit: 'min', read: true, write: false } },
        { id: 'strategy.releasedStages', type: 'state', common: { name: 'Released strategy stages', type: 'number', role: 'value', read: true, write: false } },
        { id: 'strategy.availableStages', type: 'state', common: { name: 'Available strategy stages', type: 'number', role: 'value', read: true, write: false } },
        { id: 'strategy.boiler1CommandRaw', type: 'state', common: { name: 'Boiler 1 command raw', type: 'string', role: 'text', read: true, write: false } },
        { id: 'strategy.boiler1IsMaster', type: 'state', common: { name: 'Boiler 1 strategy is master', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler1LeadBoiler', type: 'state', common: { name: 'Boiler 1 is lead boiler', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler1Modulating', type: 'state', common: { name: 'Boiler 1 modulating', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler1Stage1On', type: 'state', common: { name: 'Boiler 1 stage 1 on', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler1Stage2On', type: 'state', common: { name: 'Boiler 1 stage 2 on', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler2CommandRaw', type: 'state', common: { name: 'Boiler 2 command raw', type: 'string', role: 'text', read: true, write: false } },
        { id: 'strategy.boiler2IsMaster', type: 'state', common: { name: 'Boiler 2 strategy is master', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler2LeadBoiler', type: 'state', common: { name: 'Boiler 2 is lead boiler', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler2Modulating', type: 'state', common: { name: 'Boiler 2 modulating', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler2Stage1On', type: 'state', common: { name: 'Boiler 2 stage 1 on', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler2Stage2On', type: 'state', common: { name: 'Boiler 2 stage 2 on', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler3CommandRaw', type: 'state', common: { name: 'Boiler 3 command raw', type: 'string', role: 'text', read: true, write: false } },
        { id: 'strategy.boiler3IsMaster', type: 'state', common: { name: 'Boiler 3 strategy is master', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler3LeadBoiler', type: 'state', common: { name: 'Boiler 3 is lead boiler', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler3Modulating', type: 'state', common: { name: 'Boiler 3 modulating', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler3Stage1On', type: 'state', common: { name: 'Boiler 3 stage 1 on', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.boiler3Stage2On', type: 'state', common: { name: 'Boiler 3 stage 2 on', type: 'boolean', role: 'indicator', read: true, write: false } },
        { id: 'strategy.inputTemperature', type: 'state', common: { name: 'Strategy input temperature', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
        { id: 'strategy.heatMeterStartYearRaw', type: 'state', common: { name: 'Heat meter start year raw', type: 'number', role: 'value', read: true, write: false } },
        { id: 'strategy.heatMeterStartYear', type: 'state', common: { name: 'Heat meter start year', type: 'number', role: 'date.year', read: true, write: false } },
        { id: 'strategy.heatMeterStartMonth', type: 'state', common: { name: 'Heat meter start month', type: 'number', role: 'date.month', read: true, write: false } },
        { id: 'strategy.heatMeterStartDay', type: 'state', common: { name: 'Heat meter start day', type: 'number', role: 'date.day', read: true, write: false } },
        { id: 'strategy.heatMeterPulseCounter', type: 'state', common: { name: 'Heat meter pulse counter', type: 'number', role: 'value', read: true, write: false } },
    ];
}

export function buildBoilerFlagDefinitions(): StateDefinition[] {
    const defs: StateDefinition[] = [];
    for (let i = 0; i < 8; i++) {
        defs.push(
            {
                id: `boiler.operationFlag${i}`,
                type: 'state',
                common: { name: `Boiler operation flag ${i}`, type: 'boolean', role: 'indicator', read: true, write: false },
            },
            {
                id: `boiler.burnerStatusFlag${i}`,
                type: 'state',
                common: { name: `Boiler burner status flag ${i}`, type: 'boolean', role: 'indicator', read: true, write: false },
            },
            {
                id: `boiler.operation2Flag${i}`,
                type: 'state',
                common: { name: `Boiler operation 2 flag ${i}`, type: 'boolean', role: 'indicator', read: true, write: false },
            },
        );
    }
    return defs;
}

export function buildHotWaterFlagDefinitions(): StateDefinition[] {
    const defs: StateDefinition[] = [];
    for (let i = 0; i < 8; i++) {
        defs.push(
            {
                id: `hotWater.status1Flag${i}`,
                type: 'state',
                common: { name: `Hot water status 1 flag ${i}`, type: 'boolean', role: 'indicator', read: true, write: false },
            },
            {
                id: `hotWater.status2Flag${i}`,
                type: 'state',
                common: { name: `Hot water status 2 flag ${i}`, type: 'boolean', role: 'indicator', read: true, write: false },
            },
        );
    }
    return defs;
}

/** Build channel + state definitions for a set of heating circuits. */
export function buildHeatingDefinitions(circuits: number[]): StateDefinition[] {
    const defs: StateDefinition[] = [];
    for (const n of circuits) {
        const p = `heating.${n}`;
        defs.push(
            { id: p, type: 'channel', common: { name: `Heating circuit ${n}` } },
            { id: `${p}.operatingMode`, type: 'state', common: { name: 'Operating mode', type: 'string', role: 'text', read: true, write: false } },
            { id: `${p}.status`, type: 'state', common: { name: 'Operating status', type: 'string', role: 'text', read: true, write: false } },
            { id: `${p}.mode`, type: 'state', common: { name: 'Heating mode', type: 'number', role: 'level.mode', read: true, write: true, def: 2, states: { 0: 'off', 1: 'on', 2: 'auto' } } },
            { id: `${p}.dayMode`, type: 'state', common: { name: 'Day mode', type: 'boolean', role: 'switch', read: true, write: true, def: false } },
            { id: `${p}.daySetpoint`, type: 'state', common: { name: 'Day temperature setpoint', type: 'number', role: 'level.temperature', unit: '°C', read: true, write: true, min: 11, max: 30, step: 0.5 } },
            { id: `${p}.nightSetpoint`, type: 'state', common: { name: 'Night temperature setpoint', type: 'number', role: 'level.temperature', unit: '°C', read: true, write: true, min: 10, max: 29, step: 0.5 } },
            { id: `${p}.summerThreshold`, type: 'state', common: { name: 'Summer/winter threshold', type: 'number', role: 'level.temperature', unit: '°C', read: true, write: true, min: 8, max: 18, step: 1 } },
            { id: `${p}.supplyTempTarget`, type: 'state', common: { name: 'Supply temperature target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
            { id: `${p}.supplyTempActual`, type: 'state', common: { name: 'Supply temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
            { id: `${p}.roomTempTarget`, type: 'state', common: { name: 'Room temperature target', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
            { id: `${p}.roomTempActual`, type: 'state', common: { name: 'Room temperature actual', type: 'number', role: 'value.temperature', unit: '°C', read: true, write: false } },
            { id: `${p}.pumpSpeed`, type: 'state', common: { name: 'Pump speed', type: 'number', role: 'value', unit: '%', read: true, write: false } },
        );
    }
    return defs;
}

/** State objects provided by the direct controller interface for the configured heating circuits. */
export function adapterStateDefinitions(circuits: number[]): StateDefinition[] {
    return [...STATE_DEFINITIONS, ...buildHeatingDefinitions(circuits), ...buildErrorProtocolDefinitions(),
        ...buildStrategyDefinitions(), ...buildBoilerFlagDefinitions(), ...buildHotWaterFlagDefinitions()];
}

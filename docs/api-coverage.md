# Gateway API and ioBroker states

The gateway publishes its capabilities at `GET /api/v1/datapoints` and the latest values at `GET /api/v1/overview`. The available fields depend on the controller, gateway firmware and token permissions.

## Finding a value

- Look under `api.metrics` for measurements and `api.settings` for settings.
- Use `info.apiMissingStates` to see which direct controller states have no equivalent in the current gateway catalog.
- A missing measurement is unavailable. A missing value does not indicate zero or an inactive pump.

Where the two protocols describe the same measurement, the adapter also updates the corresponding direct state. For a Logamatic 4211, gateway circuit `hk0` corresponds to monitor `0x8A`. Enable HK5 to populate its `heating.5` states. Other models can use different circuit numbers.

| Direct state | Gateway source |
| --- | --- |
| `outdoor.temperature` | `outdoor_temperature` |
| `boiler.supplyTempActual` | `boiler_flow_temperature` |
| `hotWater.tempActual` | `dhw_temperature` |
| `hotWater.circulationMode` | `circulation.mode` |
| `hotWater.circulationPumpOn` | System metric `pump` labelled `Zirkulationspumpe` |

## Changing settings

Start with read access. Writes require control access and a writable setting in the gateway catalog. A mode setting selects a program. The pump output reports whether the relay is active.

The adapter includes the revision associated with the displayed value in each write. It reads back the gateway state after a write attempt. If the gateway reports a conflict, review the new value before submitting another change. The adapter does not replay a conflicting write.

Weekly schedules use JSON arrays. Follow the day, time and option constraints advertised for each schedule. A target temperature may differ from the effective target during a reduced heating period.

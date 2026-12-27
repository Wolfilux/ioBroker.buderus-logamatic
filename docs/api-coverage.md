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

## Additional diagnostics since 0.3.3

When `GET /api/v1/overview` includes `monitor_frames`, the adapter decodes the available read-only blocks for hot water, fault history, boiler, module configuration, cascade strategy and heat meter with the direct protocol parser. This restores IDs such as `hotWater.programCode`, `configuration.slot1ErrorCode` and `errorProtocol.activeMessages`. Aggregated error counts and messages require all seven error blocks. The controller's bus address and block stride come from `controller.identity`.

The adapter prefers the gateway's typed data and permissions. If a block disappears, the affected readings become unavailable. Older bridge versions can serve the API without these blocks. The **Test saved API connection** button checks the saved token and the current controller connection with GET requests. It does not require the optional blocks. Polling reads the gateway's most recent observations without starting a controller sweep.

## Changing settings

Start with read access. Writes require control access and a writable setting in the gateway catalog. A mode setting selects a program. The pump output reports whether the relay is active.

The adapter includes the revision associated with the displayed value in each write. Each PATCH or PUT waits up to 120 seconds for the gateway to compare, write and reread the controller. Each GET has a 10-second limit. After a conflict or timeout the adapter reads back the state without repeating the command. A timeout can occur after the controller accepted the change. Verify the current value before submitting another change.

Weekly schedules use JSON arrays. Follow the day, time and option constraints advertised for each schedule. A target temperature may differ from the effective target during a reduced heating period.

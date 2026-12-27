# <img src="admin/buderus-logamatic.png" width="56" height="56" alt="" valign="middle"> ioBroker.buderus-logamatic

Native ioBroker adapter for **Buderus Logamatic** heating controllers. Connect through a gateway's HTTP API or speak the 3964r serial protocol (DIN 66003) over a TCP socket or physical serial port.

## Install or update in ioBroker Admin

1. Open **Adapters** and enable **Expert mode**.
2. Select **Install from custom URL** → **Custom**.
3. Paste the following URL and click **Install**.

```text
https://github.com/Wolfilux/ioBroker.buderus-logamatic/tree/main
```

For an update, keep the existing instance and leave instance creation unchecked. Restart that instance after installation if needed. Check its version and confirm that `info.connection` is true and `info.lastUpdate` advances after a poll. For a first installation, create one instance and configure the connection.

**Deutsch** · Unter **Adapter** den **Expertenmodus** einschalten. **Installieren aus eigener URL** → **Benutzerdefiniert** öffnen, die URL oben einfügen und **Installieren** wählen. Bei einem Update die bestehende Instanz behalten und bei Bedarf neu starten. Für weitere Updates dieselbe URL erneut installieren.

## Features

- Full 3964r protocol implementation with BCC checksums, handshaking, DLE escaping, and retry logic
- Gateway API polling and control with a bearer token
- Direct RS232 access via a TCP serial server or physical serial port
- **Up to 9 heating circuits** (HK1-HK9), configurable in the admin UI
- Writable states for heating and hot water control
- Periodic data polling with configurable interval
- Admin UI for connection, circuits, polling, and protocol settings
- Automatic reconnection with exponential backoff

## State Tree

Heating circuit states are created dynamically based on configuration. For each enabled circuit N, a `heating.N` channel is created:

```
buderus-logamatic.0
├── info
│   ├── connection              (boolean)     Connected to device?
│   └── lastUpdate              (string)      Last successful data read
├── heating.N                   (per enabled circuit, N = 1-9)
│   ├── operatingMode           (string)      AUT / MAN Ein / MAN Aus
│   ├── status                  (string)      Tag / Nacht / Tag Sommer / Nacht Sommer
│   ├── mode                    (number)  R/W 0=off, 1=on, 2=auto
│   ├── dayMode                 (boolean) R/W Day mode on/off
│   ├── daySetpoint             (number)  R/W Day temperature setpoint (11-30°C)
│   ├── nightSetpoint           (number)  R/W Night temperature setpoint (10-29°C)
│   ├── summerThreshold         (number)  R/W Summer/winter threshold (8-18°C)
│   ├── supplyTempTarget        (number)  °C  Supply temperature target
│   ├── supplyTempActual        (number)  °C  Supply temperature actual
│   ├── roomTempTarget          (number)  °C  Room temperature target
│   ├── roomTempActual          (number)  °C  Room temperature actual
│   └── pumpSpeed               (number)  %   Pump speed
├── hotWater
│   ├── mode                    (number)  R/W 0=off, 1=on, 2=auto
│   ├── tempTarget              (number)  R/W Temperature target (10-80°C)
│   ├── tempActual              (number)  °C  Temperature actual
│   ├── pumpSpeed               (number)      Legacy raw pump flags
│   ├── circulationMode         (string)  R/W NIGHT, DAY or AUTO
│   ├── circulationPumpOn       (boolean)     Circulation pump output active
│   ├── automatic               (boolean)     Automatic mode active
│   ├── dayMode                 (boolean)     Day mode active
│   ├── charging                (boolean)     Charging active
│   ├── warm                    (boolean)     Water is warm
│   └── error                   (string)      Error message
├── boiler
│   ├── supplyTempTarget        (number)  °C  Supply temperature target
│   ├── supplyTempActual        (number)  °C  Supply temperature actual
│   ├── status                  (string)      Boiler status bits
│   ├── burnerOnTemp            (number)  °C  Burner ignition temperature
│   ├── burnerOffTemp           (number)  °C  Burner cutoff temperature
│   ├── burnerControl           (number)      Burner control status
│   ├── burnerStatus            (string)      Burner status bits
│   ├── pumpSpeed               (number)  %   Pump speed
│   ├── returnTempTarget        (number)  °C  Return temperature target
│   └── returnTempActual        (number)  °C  Return temperature actual
├── outdoor
│   ├── temperature             (number)  °C  Outdoor temperature
│   ├── temperatureDamped       (number)  °C  Outdoor temperature (damped)
│   ├── systemSupplyTarget      (number)  °C  System supply temperature target
│   ├── systemSupplyActual      (number)  °C  System supply temperature actual
│   └── controllerSupplyActual  (number)  °C  Controller supply temperature actual
├── energy
│   ├── today                   (number)  kWh Consumption today
│   ├── yesterday               (number)  kWh Consumption yesterday
│   ├── currentYear             (number)  kWh Consumption current year
│   ├── lastYear                (number)  kWh Consumption last year
│   ├── yearBeforeLast          (number)  kWh Consumption year before last
│   └── totalMinutes            (number)  min Total runtime
└── commands
    └── refresh                 (button)  R/W Trigger immediate data read
```

The tree above describes the direct 3964r connection. States marked **R/W** accept commands. In API mode, available measurements and controls depend on the datapoints exported by the gateway and the token's permissions. See [API coverage](docs/api-coverage.md).

## Requirements

- ioBroker >= 5.0.0
- Node.js >= 18
- A Logamatic gateway with the v1 HTTP API, an RS232 server, or a physical serial connection to the controller

## Configuration

Configure the instance in ioBroker Admin. Prefer HTTPS when using a gateway token.

### Connection Tab

| Setting | Description |
|---------|-------------|
| Connection type | **Gateway HTTP API**, **RS232 server (TCP socket)**, or **Serial port**. Existing TCP and serial instances keep their selected connection. |
| Gateway API URL | HTTP(S) origin of the API, such as `https://gateway.example.org`. The `/api/v1` suffix is optional. |
| Gateway API token | Enter the token issued by the gateway. The adapter adds the `Bearer` prefix. ioBroker stores the token as an encrypted native setting. |
| Host / IP and port | For an RS232 server, enter its TCP socket address (e.g. `192.0.2.10`, port `100`). |
| Serial device and baud rate | For a physical serial connection, enter the device path (e.g. `/dev/ttyS1`) and baud rate (default `9600`). |

In API mode the gateway owns the serial link. If your gateway also offers a legacy TCP port, **RS232 server (TCP socket)** uses that port to exchange 3964r telegrams.

### Gateway API access and controls

Save the URL and token, start the instance, then click **Test saved API connection** in **Connection**. The test checks both authenticated read endpoints and reports the token scope or a connection error. It uses the running instance's saved settings. It never writes to the controller.

To try HTTPS alongside a working TCP instance, create a second instance with its own read-only token. Select **Gateway HTTP API** and use the gateway's HTTPS origin. On a 4211, enable **HK5** for HK0. Compare readings under the two separate instance numbers and inspect `info.apiMissingStates` before migrating scripts. Keep automations attached to one instance during the trial.

Create a gateway token with scope `read` for monitoring or `control` for writes. The gateway lists its supported measurements and settings in `GET /api/v1/datapoints` and returns their current values in `GET /api/v1/overview`. A write requires both `control_access` and a `writable` setting. Each setting update carries the current setting revision as `expected_revision`. A `409 Conflict` means the gateway has a newer value. Read it again before submitting another change.

The adapter publishes all advertised fields under `api.metrics` and `api.settings`. Weekly schedules use JSON arrays. Existing ioBroker state IDs also receive values where the gateway supplies the same reading. In API mode `info.apiMissingStates` lists direct controller state IDs without an equivalent. Those states have a null value and unavailable quality. [API coverage](docs/api-coverage.md)

### Heating Circuits Tab

Select which heating circuits (HK1-HK9) are present in your Logamatic controller. Each enabled circuit creates a set of monitor and control states under `heating.N`.

| Circuit | Monitor ID | Config Register |
|---------|-----------|-----------------|
| HK1 | 0x80 | 0x07 |
| HK2 | 0x81 | 0x08 |
| HK3 | 0x82 | 0x09 |
| HK4 | 0x83 | 0x0A |
| HK5 | 0x8A | 0x16 |
| HK6 | 0x8B | 0x18 |
| HK7 | 0x8C | 0x1A |
| HK8 | 0x8D | 0x1C |
| HK9 | 0x8E | Monitoring only |

By default, only HK1 is enabled.

### Polling Tab

| Setting | Description |
|---------|-------------|
| Polling interval | How often to read data, in seconds (default: `60`) |

### Protocol Tab (Advanced)

This tab controls 3964r timing for a direct TCP or serial connection. In API mode the gateway manages the serial protocol.

| Setting | Default | Description |
|---------|---------|-------------|
| Protocol mode | 3964r | With BCC checksum (recommended) |
| Priority | High | Assert on initialization conflict |
| QVZ | 2.0s | Acknowledgment delay |
| ZVZ | 0.22s | Character delay |
| BWZ | 4.0s | Block wait time |
| Max send retries | 6 | Retries before discarding telegram |

## Controlling the Heating from ioBroker

### Heating Circuit Mode

Use `buderus-logamatic.0.heating.N.mode` for the selected heating circuit N.
- `0` = Off
- `1` = On
- `2` = Auto

### Heating Setpoints

- `heating.N.daySetpoint` — Day temperature (11-30°C, 0.5°C steps)
- `heating.N.nightSetpoint` — Night temperature (10-29°C, 0.5°C steps)
- `heating.N.summerThreshold` — Summer/winter switch threshold (8-18°C)

### Hot Water

Set `buderus-logamatic.0.hotWater.mode`:
- `0` = Off
- `1` = On
- `2` = Auto

Set `buderus-logamatic.0.hotWater.tempTarget` to change the target temperature (10-80°C).

### Hot Water Circulation Pump (Zirkulationspumpe)

Read the selected mode and the pump output from the latest poll.

```bash
iobroker state get buderus-logamatic.0.hotWater.circulationMode
iobroker state get buderus-logamatic.0.hotWater.circulationPumpOn
```

| Mode | Circulation behavior |
|------|----------------------|
| `AUTO` | Follows the circulation schedule. The selected mode reads `AUTO` in both the day and night phases. |
| `NIGHT` | Disables normal circulation. A one-time hot-water charge can still activate the pump. |
| `DAY` | Enables circulation all day at the configured interval. The output can switch off between runs. |

To select a mode, write its uppercase name. This example resumes the schedule.

```bash
iobroker state set buderus-logamatic.0.hotWater.circulationMode AUTO
```

`circulationPumpOn` is true when the controller reports its circulation pump output is on. Over a direct TCP or serial connection, the adapter reads the output and mode from warm-water monitor `0x84` at offsets 5 and 8. The controller supplies offset 8 during a direct-mode poll. [Buderus monitor data, §2.3.2, pp. 12–13](https://community.symcon.de/uploads/short-url/9aEaOCdRB5gVGh6SCi6rBlgsWm3.pdf#page=12)

Direct mode writes use parameter type `0x0C`, block `0x15`, second data byte (`0` NIGHT, `1` DAY, `2` AUTO). The tank heating mode has its own setting in block `0x0E`. [Buderus adjustable parameters, §2.1.2.3–4, pp. 15–16](https://community.symcon.de/uploads/short-url/5FWvKCVCdifVyXEBzRzC04OfTeB.pdf#page=16)

### Trigger Manual Refresh

Set `buderus-logamatic.0.commands.refresh` to `true` to trigger an immediate data read.

## Development

```sh
npm ci
npm test
npm run compile
```

The TypeScript sources live in `src/`. Commit the matching JavaScript in `build/` whenever you change them. This lets ioBroker install the adapter directly from GitHub without running a compiler. To check a clean checkout, run `npm run compile` and confirm that `git status --short -- build` is empty.

## Changelog

### 0.3.3

- Allow up to 120 seconds for controller writes and 10 seconds for each read. A failed or uncertain write triggers a readback without repeating the command.
- Test the saved gateway connection in ioBroker Admin and distinguish read-only access, control access and an offline controller.
- Restore legacy diagnostic states from optional gateway monitor blocks. Older gateways continue to work with their existing state coverage.

## License

[MIT](LICENSE)

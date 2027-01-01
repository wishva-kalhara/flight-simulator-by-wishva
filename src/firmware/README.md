# Tilt controller firmware (ESP32 + MPU6050)

This folder holds the program that runs on the ESP32. It reads the gyroscope, works out how far the controller is tilted, and sends that to the game over the USB cable.

- Sketch: [`flight_controller/flight_controller.ino`](flight_controller/flight_controller.ino)
- Parts list and wiring: [PRD §7.2–7.4](../../PRD.md) and [`docs/schematic.svg`](../../docs/schematic.svg)

## 1. Install the tools (once)

1. Install **Arduino IDE 2.x** from arduino.cc.
2. **File → Preferences → Additional boards manager URLs**, add:
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
3. **Tools → Board → Boards Manager**, search **esp32**, install **esp32 by Espressif Systems**.
4. **Tools → Manage Libraries**, install **Adafruit MPU6050**. When it asks, also install its dependencies (**Adafruit Unified Sensor**, **Adafruit BusIO**).
5. Windows only: if the board doesn't show up as a COM port, install the USB driver for the chip on your board: **CP210x** (Silicon Labs) or **CH340** (WCH). The chip name is printed on the small black square next to the USB socket.

## 2. Wire it up

Follow the table in PRD §7.3. In short:

| Part | ESP32 pin |
|---|---|
| MPU6050 VCC / GND | 3V3 / GND |
| MPU6050 SDA / SCL | GPIO 21 / GPIO 22 |
| MPU6050 AD0 | GND |
| Start button | GPIO 18 and GND |
| Boost button | GPIO 19 and GND |
| LED | GPIO 23 → 220 Ω → LED long leg; LED short leg → GND |

Mount the sensor flat, components facing up, with the **X arrow printed on the board pointing to the front** of your controller (where the plane's nose would be).

## 3. Upload the sketch

1. Open `flight_controller/flight_controller.ino` in the Arduino IDE.
2. **Tools → Board → esp32 → ESP32 Dev Module**.
3. **Tools → Port**: pick the COM port that appears when you plug the board in.
4. Click **Upload** (the → arrow). If it stalls at `Connecting.....`, hold the board's **BOOT** button until the upload starts.

## 4. Check it works (milestone M2.1 / M2.2)

1. Open **Tools → Serial Monitor**, set it to **115200 baud**.
2. Keep the controller still. You should see:
   ```
   # Flight Simulator by Wishva controller, firmware 0.1.0
   # Calibrating the gyro: keep the controller still for 2 seconds
   # Gyro bias 0.53, -1.20 deg/s. Streaming.
   $O,0.4,-0.8,0
   $O,0.4,-0.8,0
   ```
3. Tilt it right: the first number (roll) goes **positive**. Tilt the front up: the second number (pitch) goes **positive**. If one goes the wrong way, change `ROLL_SIGN` or `PITCH_SIGN` to `-1.0f` at the top of the sketch and upload again.
4. Press Start: the last number becomes `1`. Press Boost: `2`. Both: `3`.
5. Type `PING` in the Serial Monitor's box and press Enter: it answers `$PONG,0.1.0`.
6. **Close the Serial Monitor** before opening the game. Only one program can use the port at a time.

## 5. Play

1. Open the game in **Chrome or Edge** on a computer (Firefox and Safari don't have Web Serial).
2. On the title screen press **Connect controller**, pick the port (it's usually named after the USB chip, e.g. "CP2102" or "USB-SERIAL CH340"), hold the controller the way you like to hold it, and press **Calibrate**.
3. Press **Fly with controller**. Next time the game reconnects on its own.

In game: tilt to bank and pitch · **Start** tap = play / confirm · **Start** held for 1 s = "this pose is level" · **Boost** held = boost.

## LED

| LED | Meaning |
|---|---|
| Fast blink | Measuring the gyro: keep still for 2 s |
| Solid on | Working, sending data |
| Slow blink | Sensor not found: check the four MPU6050 wires |
| Off | No power, or the sketch isn't uploaded |

## Troubleshooting

| Problem | Try |
|---|---|
| No COM port appears | Another USB cable (many are charge-only), then the CP210x / CH340 driver |
| Upload fails at `Connecting...` | Hold **BOOT** during the upload; close the Serial Monitor and the game first |
| Slow blink, "MPU6050 not found" | SDA/SCL swapped, VCC on 5V instead of 3V3, loose breadboard wire, or unsoldered header pins |
| Game says "port is busy" | Close the Arduino Serial Monitor (or any other tab that has the port open) |
| Plane slowly drifts | Keep still and press **Re-zero the gyro** on the Connect screen, or unplug and replug while holding still |
| Plane banks the wrong way | Set `ROLL_SIGN` / `PITCH_SIGN` to `-1.0f`, or use **Invert pitch** in Settings |
| Too twitchy / too sluggish | Settings → Sensitivity, Dead zone and Max tilt |

## Protocol (v1)

Device → browser, one line about every 16 ms at 115200 baud:

```
$O,<roll_deg>,<pitch_deg>,<buttons>     buttons: bit 0 = Start, bit 1 = Boost
$PONG,<firmware_version>                answer to PING
# any text                              notes for people; the game ignores lines without "$"
```

Browser → device: `PING` (who are you?) and `CAL` (measure the gyro bias again, keep still for 2 s).

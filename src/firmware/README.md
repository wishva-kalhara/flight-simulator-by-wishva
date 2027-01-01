# Tilt controller firmware (ESP8266 NodeMCU or ESP32, + MPU6050)

This folder holds the program that runs on the controller board. The same sketch works on a **LoLin / NodeMCU V3 (ESP8266)** and on an **ESP32 dev board**. It reads the gyroscope, works out how far the controller is tilted, and sends that to the game. It also opens its own Wi-Fi hotspot and serves the game itself, so a player only has to **switch it on, join its Wi-Fi and play**: no app, no internet, no computer needed. The USB cable still works, for development.

- Sketch: [`flight_controller/flight_controller.ino`](flight_controller/flight_controller.ino)
- Parts list and wiring: [PRD §7.2–7.4](../../PRD.md) and [`docs/schematic.svg`](../../docs/schematic.svg)

## NodeMCU V3 (ESP8266): step by step from PowerShell

Run these in PowerShell, in the project folder (`D:\Projects\omni`). Replace `COM9` with your board's port.

**Wiring** (4 wires): GY-521 **VCC → 3V**, **GND → G**, **SDA → D2**, **SCL → D1**. Leave XDA, XCL, AD0 and INT unconnected.

1. Find the board's port. Plug it in with a **data** USB cable (many cables only charge), then:
   ```powershell
   Get-PnpDevice -PresentOnly | Where-Object { $_.FriendlyName -match 'CH340|CP210|USB-SERIAL' } | Select-Object Status, FriendlyName
   ```
   You want a line like `OK  USB-SERIAL CH340 (COM9)`. Nothing listed: try another cable or USB socket. Listed but not OK, or an unknown device in Device Manager: install the **CH340 driver** from wch-ic.com (most NodeMCU V3 boards use that chip), then unplug and replug.
2. Install the Arduino command-line tool, then **close and reopen PowerShell** so it is found:
   ```powershell
   winget install ArduinoSA.CLI
   ```
3. Add the ESP8266 boards and the three libraries (once):
   ```powershell
   arduino-cli config init
   arduino-cli config add board_manager.additional_urls https://arduino.esp8266.com/stable/package_esp8266com_index.json
   arduino-cli core update-index
   arduino-cli core install esp8266:esp8266
   arduino-cli lib install "Adafruit MPU6050" "Adafruit Unified Sensor" "WebSockets"
   ```
4. Build the game's files (run it again whenever you change the game):
   ```powershell
   npm run pack:controller
   ```
5. Compile and upload the sketch:
   ```powershell
   arduino-cli compile --fqbn esp8266:esp8266:nodemcuv2:eesz=4M2M src/firmware/flight_controller
   arduino-cli upload -p COM9 --fqbn esp8266:esp8266:nodemcuv2:eesz=4M2M src/firmware/flight_controller
   ```
   `eesz=4M2M` is the flash layout "4MB (FS:2MB)": it leaves 2 MB of file storage for the game.
6. Put the game's files on the board (a second upload, into its file storage):
   ```powershell
   $mk = (Get-ChildItem "$env:LOCALAPPDATA\Arduino15\packages\esp8266\tools\mklittlefs" -Recurse -Filter mklittlefs.exe | Select-Object -First 1).FullName
   & $mk -c src/firmware/flight_controller/data -p 256 -b 8192 -s 2072576 src/firmware/build/littlefs.bin
   $py = (Get-ChildItem "$env:LOCALAPPDATA\Arduino15\packages\esp8266\tools\python3" -Recurse -Filter python3.exe | Select-Object -First 1).FullName
   $up = (Get-ChildItem "$env:LOCALAPPDATA\Arduino15\packages\esp8266\hardware\esp8266" -Recurse -Filter upload.py | Select-Object -First 1).FullName
   & $py $up --chip esp8266 --port COM9 --baud 460800 write_flash 0x200000 src/firmware/build/littlefs.bin
   ```
   The sketch upload (step 5) does not touch these files, so you only redo step 6 after a change to the game.
7. Watch it start (press the board's **RST** button to see it from the top; Ctrl+C to quit):
   ```powershell
   arduino-cli monitor -p COM9 -c baudrate=115200
   ```
   You should see `The game's files: 32 found`, the hotspot's name, then `$O,…` lines. Then play as in section 5.

The rest of this page describes the Arduino IDE and the ESP32; the LED, the checks and playing are the same on both boards (the NodeMCU's blue LED is the one on the metal ESP-12 module).

## 1. Install the tools (once)

1. Install **Arduino IDE 2.x** from arduino.cc.
2. **File → Preferences → Additional boards manager URLs**, add:
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
3. **Tools → Board → Boards Manager**, search **esp32**, install **esp32 by Espressif Systems**.
4. **Tools → Manage Libraries**, install **Adafruit MPU6050**. When it asks, also install its dependencies (**Adafruit Unified Sensor**, **Adafruit BusIO**).
5. Still in **Manage Libraries**, install **WebSockets** by *Markus Sattler* (the tilt stream over Wi-Fi). The hotspot, the web server and the DNS server come with the esp32 board package.
6. Install **Node.js** (nodejs.org, the LTS version) and run `npm install` once in the project folder. It is needed to pack the game into the firmware.
7. Windows only: if the board doesn't show up as a COM port, install the USB driver for the chip on your board: **CP210x** (Silicon Labs) or **CH340** (WCH). The chip name is printed on the small black square next to the USB socket.

## 2. Wire it up

You need only two parts: the **ESP32 dev board** and the **GY-521** (MPU6050) board, joined by **4 wires** (PRD §7.3):

| GY-521 pin | ESP32 pin |
|---|---|
| VCC | 3V3 |
| GND | GND |
| SCL | GPIO 22 |
| SDA | GPIO 21 |

Leave the GY-521's other pins (XDA, XCL, AD0, INT) unconnected. AD0 has a pull-down on the board, so the sensor answers at address 0x68.

There are no buttons to wire: you start, resume and recalibrate with the game's on-screen buttons. The status light is the **blue LED built into the ESP32 board** (GPIO 2), so there is no LED to wire either.

Mount the sensor flat, components facing up, with the **X arrow printed on the board pointing to the front** of your controller (where the plane's nose would be).

## 3. Pack the game and upload

The game's files go inside the firmware, so one upload puts both on the board.

1. In the project folder run:
   ```
   npm run pack:controller
   ```
   It builds the game and writes `flight_controller/src/web_assets.h` (about 750 KB of game, gzipped). That file is made again each time, so it is not in git. **Run it again whenever you change the game**, then upload again.
2. Open `flight_controller/flight_controller.ino` in the Arduino IDE.
3. **Tools → Board → esp32 → ESP32 Dev Module**.
4. **Tools → Partition Scheme → Huge APP (3MB No OTA/1MB SPIFFS)**. The default scheme has room for the controller code but not the game: the upload would stop with "Sketch too big".
5. **Tools → Port**: pick the COM port that appears when you plug the board in.
6. Click **Upload** (the → arrow). If it stalls at `Connecting.....`, hold the board's **BOOT** button until the upload starts. The first upload takes about a minute, because of the game.

If you skip step 1, the controller still works over USB, and its Wi-Fi page says the game is missing.

## 4. Check it works (milestone M2.1 / M2.2)

1. Open **Tools → Serial Monitor**, set it to **115200 baud**.
2. Keep the controller still. You should see:
   ```
   # Flight Simulator by Wishva controller, firmware 0.5.0
   # Calibrating the gyro: keep the controller still for 2 seconds
   # Wi-Fi hotspot "Wishva's Flight Simulator" is on (no password). Join it, and the game opens at http://192.168.4.1
   # Gyro bias 0.53, -1.20 deg/s. Streaming.
   $O,0.4,-0.8
   $O,0.4,-0.8
   ```
3. Tilt it right: the first number (roll) goes **positive**. Tilt the front up: the second number (pitch) goes **positive**. If one goes the wrong way, change `ROLL_SIGN` or `PITCH_SIGN` to `-1.0f` at the top of the sketch and upload again.
4. Type `PING` in the Serial Monitor's box and press Enter: it answers `$PONG,0.5.0`.
5. **Close the Serial Monitor** before opening the game. Only one program can use the port at a time.

## 5. Play: switch on, connect, play

The board only needs power: a USB phone charger or a power bank is fine. No computer, no router, no internet.

1. **Switch the controller on.** Keep it still for 2 seconds while the board's blue LED blinks fast; solid means ready.
2. On a phone, tablet or laptop, open the **Wi-Fi settings** and join **Wishva's Flight Simulator**. It has no password.
3. A page opens by itself, saying you are connected to the controller. Tap **Play**.
4. The game finds the controller on its own. Hold it the way you like, press **Calibrate**, then **Fly with controller**.

If no page opens (some laptops don't show one), open a browser and go to **`http://192.168.4.1`**.

**Tips**

- The page that opens by itself is a small sign-in window. It plays the game, but for **full screen and saved best scores**, open `http://192.168.4.1` in the normal browser (Safari, Chrome or Edge) while still on the controller's Wi-Fi.
- The device will say this Wi-Fi has **no internet**. That is expected. If it asks, choose **stay connected** (Android: "Keep Wi-Fi connection"; Windows: stay connected). Some devices switch to mobile data or another Wi-Fi by themselves: turn off mobile data or "switch to better network" if the game keeps losing the controller.
- Up to 4 devices can join; all of them see the same controller.
- To put a password on the hotspot, set `HOTSPOT_PASSWORD` at the top of the sketch (8 characters or more) and upload again.

## 6. Play over USB (development)

For working on the game on a computer, the cable is the quickest way:

1. Run `npm run dev` and open `http://localhost:3000` in **Chrome or Edge** (Firefox and Safari don't have Web Serial).
2. **Connect controller** → **USB** → pick the port (it's usually named after the USB chip, e.g. "CP2102" or "USB-SERIAL CH340") → **Calibrate** → **Fly with controller**. Next time the game reconnects on its own.

The computer can also use the Wi-Fi link: join the controller's Wi-Fi and choose **Wi-Fi** on the Connect screen. The game on `localhost` then talks to the board at `192.168.4.1`.

## In game

Tilt to bank and pitch. Everything else is on screen: tap **Play**, **Resume** or **Play again** (or press Enter on a keyboard). To make the pose you are holding "level" again, pause and tap **Recalibrate controller** (or press C).

The plane speeds up by itself as you pass rings; there is no boost.

## LED

The light is the small blue LED on the ESP32 board (GPIO 2). The red LED next to it is the power light and is always on.

| Blue LED | Meaning |
|---|---|
| Fast blink | Measuring the gyro: keep still for 2 s |
| Solid on | Ready: the hotspot is on and tilt data is going out |
| Slow blink | Sensor not found: check the four GY-521 wires |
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
| NodeMCU: page says the game is missing | Do step 6 of the NodeMCU steps; `eesz=4M2M` must be in both the upload and the compile |
| Upload stops with "Sketch too big" | Tools → Partition Scheme → **Huge APP (3MB No OTA/1MB SPIFFS)** |
| `web_assets.h` not found, or the page says the game is missing | Run `npm run pack:controller` in the project folder, then upload again |
| The game on the controller is an old version | Run `npm run pack:controller` again and upload: the game is copied in at upload time |
| "Wishva's Flight Simulator" doesn't show in the Wi-Fi list | Wait 5 seconds after switching on, and check the LED is on. Turn the device's Wi-Fi off and on to refresh the list |
| Joined, but no page opens | Open `http://192.168.4.1` in a browser. Type `http://`, not `https://` |
| "No controller found at 192.168.4.1" | The device left the controller's Wi-Fi (it often jumps back to a Wi-Fi with internet). Join **Wishva's Flight Simulator** again and choose to stay connected |
| Game says browsers block `ws://` | The game page is on `https://`. Open `http://192.168.4.1`, or use `http://localhost:3000` with USB |
| Wi-Fi play feels laggy | Keep within a few metres of the controller; turn off mobile data so the device stays on its Wi-Fi. USB is always the fastest |

## Protocol (v2)

Device → browser, one line about every 16 ms, at 115200 baud over USB and as one WebSocket text message per line over Wi-Fi (`ws://192.168.4.1:81/`):

```
$O,<roll_deg>,<pitch_deg>               e.g. $O,-12.5,4.0
$PONG,<firmware_version>                answer to PING
# any text                              notes for people; the game ignores lines without "$"
```

Firmware 0.3.0 and older added a `,<buttons>` field; the game still accepts it and ignores it.

Browser → device: `PING` (who are you?) and `CAL` (measure the gyro bias again, keep still for 2 s), over either link.

The board also serves the game on port 80 (`http://192.168.4.1/`) and answers every web name with 192.168.4.1 on its own Wi-Fi, so joining devices find the game by themselves.

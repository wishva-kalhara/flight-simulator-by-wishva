# PRD — Flight Simulator by Wishva

| | |
|---|---|
| **Status** | Draft v1 — approved direction, not yet implemented |
| **Date** | 2027-01-01 |
| **Owner** | Project owner (solo, learning project) |
| **Phases** | **Phase 1:** Web game + keyboard input · **Phase 2:** ESP32 + gyroscope controller |

---

## 1. Summary

Flight Simulator by Wishva is a small arcade flight game that runs in the browser. The plane always flies forward. The player steers it through glowing rings placed at random ahead of it. Each ring you pass through scores points, and three missed rings end the run.

The project is also a learning vehicle for hardware. In Phase 2 the keyboard is joined by a **handheld motion controller** built from an **ESP32** microcontroller and an **MPU6050 gyroscope/accelerometer**. You tilt the controller to bank and climb the plane.

Phase 1 produces a complete, fun game you can play on a keyboard. Phase 2 adds the physical controller without rewriting the game, because the game reads every input through one shared *input interface* (see §6).

## 2. Goals and non-goals

### Goals
1. A playable, polished browser game with a simple arcade flight model and endless ring generation.
2. A clean input abstraction, so keyboard and hardware controller are interchangeable.
3. A cheap, beginner-friendly controller (under about US $25, no soldering needed beyond the sensor's header pins) that streams tilt data to the browser over USB.
4. Learning outcomes: 3D rendering on the web (three.js), serial communication, I²C sensors, basic sensor fusion, and calibration.

### Non-goals (v1)
- Realistic flight physics (lift, drag, stalls).
- Multiplayer, accounts, online leaderboards or any backend.
- Touch controls. (Phones and tablets can open the game from the controller's hotspot, §7.9, but they fly it with the controller.)
- Bluetooth controller (planned as a **v2 upgrade**, see §12). A **Wi-Fi link** was added to Phase 2 (§7.9): the controller opens its own hotspot and serves the game. It still uses USB power or a power bank.
- Yaw (twisting the controller) as a control input.
- A custom PCB, battery power or a polished enclosure (Phase 2 ends with a simple handheld build).

## 3. Target user and platform

- **User:** the project owner and friends playing on a laptop or desktop.
- **Phase 1 browsers:** any modern desktop browser (Chrome, Edge, Firefox, Safari).
- **Phase 2 browsers:** over **USB**, **Chrome or Edge on desktop only** (the Web Serial API does not exist in Firefox or Safari; the page must be served over `https://` or `http://localhost`). Over **Wi-Fi** (§7.9), any modern browser on any device (laptop, tablet or phone), with the game opened from the controller itself at `http://192.168.4.1`, or from `http://localhost:3000` during development. Browsers block the controller's plain `ws://` link on `https://` pages.
- **Performance target:** a steady 60 fps on a mid-range laptop with integrated graphics.

## 4. Game design

### 4.1 Core loop
```
Title → (Connect / calibrate controller, Phase 2 only) → Fly → Pass rings, build streak
      → 3 misses or ground hit → Results → Play again
```

### 4.2 Controls (arcade mapping)

| Action | Keyboard (Phase 1) | Controller (Phase 2) |
|---|---|---|
| Bank / turn left & right | `A` / `D` or `←` / `→` | Roll the controller left or right |
| Nose up / down (climb / dive) | `W` / `S` or `↑` / `↓` | Pitch the controller forward or back |
| Start / confirm | `Enter` | On-screen **Play** / **Resume** / **Play again** buttons (or `Enter`) |
| Recalibrate (set neutral) | `C` | On-screen **Recalibrate controller** in the Pause menu (or `C`) |
| Pause | `Esc` / `P` | Browser key (`Esc`), v1 |

- **The controller has no buttons.** It is only the ESP32 and the GY-521, so it only tilts. Everything else is done with the on-screen buttons (tap or click) or the keyboard. Hardware buttons may come back later on free GPIOs (§12).

- **Arcade steering:** rolling banks the plane, and the bank angle makes it turn. There is no separate yaw control.
- **Invert pitch** is a setting (default: pulling back / `S` = nose up, like a real plane; invert makes `W` = up).
- **Keyboard is analog-smoothed:** holding a key ramps the control from 0 to full over about 150 ms and releasing it eases back, so the keyboard feels similar to tilting.

### 4.3 Flight model (arcade, not realistic)
- The plane always moves forward along its nose direction at `speed`.
- **Bank:** target bank angle = `roll × 60°`. The plane eases toward the target (it does not snap). Turn rate is proportional to `sin(bank)`.
- **Pitch:** pitch rate = `pitch × 50°/s`, with the nose angle clamped to ±40° so the plane can't loop.
- **Auto-level:** with no input, bank eases back to 0 and pitch drifts gently back toward level.
- **Altitude limits:** touching the ground ends the run. A soft ceiling gently pushes the nose down above the maximum altitude.
- **Camera:** third-person chase camera behind and slightly above the plane, smoothed.

### 4.4 Speed
- **Base speed** starts at S₀ and rises 2% per ring passed, capped at 1.8 × S₀ (the difficulty ramp).
- There is **no boost**: speed only changes with the ramp, so the player never needs a button mid-flight.

### 4.5 Rings
- There are always **6 rings ahead** of the plane. When one is passed or missed, a new one is added at the far end.
- **Placement:** each new ring is placed forward from the previous one (distance D), with a random sideways and vertical offset that stays inside a *reachable cone*. The player can always make it at the current speed with full input. Rings also stay inside the allowed altitude band.
- **Ring orientation:** each ring faces the line from the previous ring, so it is "in the path".
- **Pass / miss detection:** when the plane crosses a ring's plane, check the distance from the ring's center:
  - inside the radius → **pass**
  - outside → **miss**
- **Visuals:** the next ring glows brighter, later rings are dimmer, and a passed ring gives a short burst effect.
- **Difficulty:** ring radius shrinks slightly as the score rises (down to a minimum).

### 4.6 Scoring and game over
- **+100 × multiplier** per ring passed.
- **Perfect bonus:** +50 if you pass within the inner 30% of the radius.
- **Streak multiplier:** `1 + floor(streak / 3)`, capped at ×5. A miss resets the streak.
- **Game over:** on the 3rd miss **or** on hitting the ground.
- **High score:** the top 5 scores are stored in the browser (`localStorage`).

### 4.7 World and art style
- Low-poly, stylized, bright: gradient sky, flat or gently rolling ground, simple floating clouds, and a low-poly plane model.
- Rings are glowing torus shapes, emissive with a soft bloom effect.
- The ground is never empty: scattered low-poly trees and hills give a sense of speed and height.

## 5. Web UI screens

Six screens are designed as clickable HTML mockups (see §10):

1. **Title / Home** — game logo, *Play*, *Settings*, and high score. It shows the current input source ("Keyboard" or "Controller: connected / not connected"). The plane idles in the background.
2. **Controller connect and calibrate** *(Phase 2)* — a *Connect controller* button (opens the browser's serial-port picker), connection status, a live 3D preview of the controller's tilt, live roll and pitch readouts, and a "hold it level and press Calibrate" step.
3. **In-game HUD** — score, multiplier and streak, misses (3 icons), speed, a direction arrow to the next ring, and an input and connection badge (warns if the controller disconnects mid-run).
4. **Pause** — Resume, Recalibrate (Phase 2), Settings, Quit to title. The game freezes behind a blurred overlay.
5. **Game over / Results** — final score, rings passed, best streak, accuracy %, "New high score!" banner, *Play again* and *Home* buttons.
6. **Settings** — input source (Keyboard / Controller), sensitivity, dead zone, invert pitch, maximum tilt angle (controller), graphics quality (low / medium / high), and volume (if sound is added).

## 6. Technical architecture (web)

### 6.1 Stack
- **Next.js** (App Router, TypeScript). The game is a **static site** with no backend.
- **React Three Fiber** (`@react-three/fiber`) for three.js in React, **`@react-three/drei`** for helpers, and **`@react-three/postprocessing`** for bloom.
- **Zustand** for game state (score, phase, settings).
- The 3D canvas and all browser-only APIs (Web Serial, `localStorage`) live in **client components**, loaded with `ssr: false`.

### 6.2 Input abstraction (the key design decision)
Every input source produces the same normalized **control state** on every frame:

```ts
interface ControlState {
  roll: number;     // -1 (full left) .. +1 (full right)
  pitch: number;    // -1 (nose down) .. +1 (nose up)
  start: boolean;   // edge-triggered (pressed this frame)
}

interface InputSource {
  id: 'keyboard' | 'serial' | 'wifi' /* | 'ble' in v2 */;
  connect(): Promise<void>;
  disconnect(): void;
  read(): ControlState;          // called once per frame
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
}
```

The flight model reads **only** `ControlState`. Phase 1 ships `KeyboardInput`, and Phase 2 adds `TiltInput` (`src/input/tilt.ts`), which reads the controller over USB (Web Serial) or Wi-Fi (a WebSocket wrapped to look like a serial port, `src/input/wifi.ts`). Nothing else in the game changes.

### 6.3 Suggested folder layout
```
src/app/             Next.js routes (single page app-shell), globals.css
src/game/            flight model, ring spawner, scoring (pure TS, unit-testable)
src/presentation/scene/   R3F components: Plane, Rings, World, Camera, Effects
src/input/           ControlState, KeyboardInput, SerialInput (Phase 2)
src/presentation/ui/      HUD and screens (React + CSS)
src/presentation/store/   Zustand stores (UI and settings state)
src/firmware/        ESP32 Arduino sketch (Phase 2)
docs/                schematic.svg, wiring, mockups
(root)               PRD.md, AGENTS.md, .claude/, package.json and tool configs only
```

### 6.4 Testing
- Game logic (ring placement reachability, pass/miss detection, scoring, multiplier) is pure TypeScript with unit tests (Vitest).
- The serial line parser is unit-tested with recorded sample lines.
- Manual play-test checklist per milestone.

## 7. Phase 2 — hardware controller

### 7.1 How it works (beginner overview)
```
 [MPU6050 sensor] --I²C (2 wires)--> [ESP32] --USB cable (serial)----> [Browser: Web Serial] --> game
   measures tilt                    filters, adds   \--Wi-Fi (WebSocket)--> [Browser: WebSocket]
   & rotation speed                 roll & pitch              reads lines of text,
                                                              turns them into ControlState
```
- The **MPU6050** contains an accelerometer (it senses gravity, so it knows which way is down) and a gyroscope (it senses rotation speed).
- The **ESP32** reads both about 200 times a second and combines them with a **complementary filter**. The gyro gives smooth, fast response and the accelerometer corrects drift. The result is stable **roll** and **pitch** angles.
- It sends those two angles as a short line of text, about 60 times a second, over USB and over its own Wi-Fi hotspot at the same time.
- The browser converts angles to the −1..+1 control range using the dead zone, maximum tilt and sensitivity settings.

### 7.2 Bill of materials (BOM)

Prices are rough USD ranges from AliExpress/Amazon-type sellers and vary by region.

| # | Part | Qty | Purpose | Approx. price |
|---|---|---|---|---|
| 1 | **ESP32 DevKit V1** (ESP32-WROOM-32, 30-pin, CP2102 or CH340 USB chip) | 1 | The microcontroller ("brain") | $4–8 |
| 2 | **MPU6050 module, "GY-521"** | 1 | 6-axis gyroscope + accelerometer | $1.5–3 |
| 3 | **Breadboard, 830-point** | 2 | Solderless prototyping (see note A) | $2–4 each |
| 4 | **Jumper wires**, male-male set (~40 pcs) | 1 set | Connections on the breadboard | $1–3 |
| 5 | **USB data cable** matching the board (Micro-USB or USB-C) | 1 | Power + data to the PC (see note B) | $2–3 |
| | **Core total** | | | **≈ $10–20** |

That is all: **no buttons, no LED and no resistors**. The status light is the blue LED already on the ESP32 board (GPIO 2), and the controls that would have been buttons are on screen (§4.2). Breadboards and jumper wires are optional too: four female-female jumper wires from the GY-521 straight to the ESP32's pins work just as well.

**Optional / recommended**

| Part | Why |
|---|---|
| Soldering iron kit + solder | The GY-521 usually ships with **unsoldered header pins** (see note C) |
| Multimeter | Checking voltages and connections, a very useful beginner tool |
| ESP32 30-pin breakout / expansion board | Alternative to two breadboards, with screw terminals or pin headers for every pin |
| Cardboard / 3D-printed handle | For the Phase 2 handheld build (M2.4) |

**Beginner notes**
- **A. Breadboard width:** an ESP32 DevKit is wide and covers almost all the holes on a single breadboard. Put **two breadboards side by side** with the ESP32 bridging the gap, or use a breakout board.
- **B. Cable:** many cheap USB cables are **charge-only** and carry no data. If the PC doesn't detect the board, try another cable first.
- **C. Soldering:** if you don't want to solder yet, buy a GY-521 with **pre-soldered headers**, or ask a local shop or makerspace to solder the 8 pins (a 2-minute job).
- **D. Drivers (Windows):** boards with a **CH340** chip may need the CH340 driver. CP2102 boards may need the Silicon Labs CP210x driver. Check **Device Manager → Ports (COM & LPT)**.

### 7.3 Wiring table

| From (module pin) | To (ESP32 DevKit V1 pin) | Wire colour (suggested) | Notes |
|---|---|---|---|
| GY-521 **VCC** | **3V3** | Red | Module runs fine on 3.3 V |
| GY-521 **GND** | **GND** | Black | Common ground |
| GY-521 **SDA** | **GPIO 21** | Blue | I²C data (ESP32 default SDA) |
| GY-521 **SCL** | **GPIO 22** | Yellow | I²C clock (ESP32 default SCL) |
| GY-521 AD0, XDA, XCL, INT | — | — | Not connected. The GY-521 pulls AD0 low itself, so the address is `0x68` |
| *(on the board)* blue LED | **GPIO 2** | — | Already wired on the DevKit; the firmware uses it as the status light |

**Four wires, nothing else.** GPIO 21/22 are the ESP32's default I²C pins, and the GY-521 has its own I²C pull-up resistors. GPIO 2 is a *strapping* pin (it matters at boot), but the board's own LED is already on it and driving it after boot is safe.

### 7.4 Schematic (text version)

The drawn schematic is [`docs/schematic.svg`](docs/schematic.svg): colour-coded wires, the pin map, and build notes. The text version below shows the same circuit:

```
                         ESP32 DevKit V1
                     ┌─────────────────────┐
   GY-521 (MPU6050)  │                     │
   ┌──────────┐      │                     │
   │ VCC ─────┼──────┤ 3V3                 │
   │ GND ─────┼──────┤ GND                 │
   │ SCL ─────┼──────┤ GPIO22 (SCL)        │
   │ SDA ─────┼──────┤ GPIO21 (SDA)        │
   │ AD0 (nc) │      │                     │
   │ XDA  XCL │      │  on the board:      │
   │ INT (nc) │      │  GPIO2 ─[R]─►|─ GND │  [blue status LED, no wiring]
   └──────────┘      │                     │
                     │   USB ══════════════► 5 V power (charger, power bank or PC)
                     │   Wi-Fi ))) hotspot ─► laptop / tablet / phone (game + controls)
                     └─────────────────────┘
```

### 7.5 Firmware (ESP32, Arduino framework)
- **Code:** [`src/firmware/flight_controller/flight_controller.ino`](src/firmware/flight_controller/flight_controller.ino). Setup, upload and troubleshooting steps are in [`src/firmware/README.md`](src/firmware/README.md).
- **Toolchain:** Arduino IDE 2.x with the *esp32 by Espressif* board package (or PlatformIO). Board: "ESP32 Dev Module".
- **Libraries:** `Adafruit MPU6050` + `Adafruit Unified Sensor` (simplest), or the Electronic Cats `MPU6050` library if we later use the sensor's built-in DMP fusion. For Wi-Fi: `WebSockets` (Markus Sattler); `WiFi` (hotspot), `WebServer` and `DNSServer` come with the board package.
- **Partition scheme:** **Huge APP (3MB No OTA/1MB SPIFFS)**, because the game is stored inside the firmware (§7.9). The default 1.2 MB app space is too small.
- **Startup:** the board's blue LED (GPIO 2) blinks fast. The device averages the gyro for 2 s while held still to remove its *bias* (zero offset), then the LED turns solid on.
- **Loop:** read the sensor at about 200 Hz, then apply the complementary filter (α ≈ 0.98):
  `angle = α·(angle + gyroRate·dt) + (1−α)·accelAngle`
- **No buttons:** the firmware only reads the sensor; starting, pausing and recalibrating are on screen.
- **Output:** one line every ~16 ms (≈60 Hz) at **115200 baud**.
- **LED states:** fast blink = calibrating · solid = hotspot on and streaming · slow blink = sensor not found (check wiring).
- **Version:** firmware 0.2.0 added Wi-Fi through a home network; **0.3.0** replaces that with the controller's own hotspot, which also serves the game (§7.9); **0.4.0** drops the Start and Boost buttons and the external LED (ESP32 + GY-521 only, protocol v2).

### 7.6 Serial protocol v2 (ESP32 → browser)
Plain text, one message per line, easy to read in the Arduino Serial Monitor:

```
$O,<roll_deg>,<pitch_deg>\n
```
- `roll_deg`, `pitch_deg`: angles in degrees with 1 decimal, e.g. `-12.5`
- Example: `$O,-12.5,4.0`
- v1 (firmware 0.3.0 and older) added a `,<buttons>` bit field. The game still accepts it and ignores it.

**Browser → ESP32 commands**

| Command | Effect |
|---|---|
| `CAL\n` | Redo the gyro bias calibration (hold still) |
| `PING\n` | Device replies `$PONG,<firmware_version>` (used to confirm it's our controller) |

- Lines that don't start with `$` are ignored, so debug prints can't break the game.
- **Neutral calibration** (which pose counts as "level") is done **in the browser**. On *Calibrate* it stores the current roll and pitch as offsets, saved in `localStorage`.

### 7.7 Tilt → control mapping (browser)
```
a = angle − neutralOffset
if |a| < deadZone (default 3°)        → 0
else value = (|a| − deadZone) / (maxTilt (default 35°) − deadZone), clamped 0..1
value = value ^ expo (default 1.5)    → finer control near center
control = sign(a) × value × sensitivity, clamped −1..1
```
Optional light smoothing (exponential, about 50 ms) removes hand jitter.

### 7.8 Connection behaviour
- Connecting uses the browser's built-in port picker and requires a click (a browser security rule).
- The last-used port is remembered, so the game can auto-reconnect to a previously approved port.
- If the controller disconnects mid-run, the game **auto-pauses** and shows "Controller disconnected — reconnect or switch to keyboard".

### 7.9 Wi-Fi link: switch on, connect, play (added to Phase 2)
The ESP32 has 2.4 GHz Wi-Fi built in, so no extra parts are needed. The controller does not join any other network: it **is** the network, and it serves the game too. A player needs no app, no internet and no computer, and there is no Wi-Fi name or password to type into the board.

**What the player does**
1. Switch the controller on.
2. On a phone, tablet or laptop, join the Wi-Fi **`Wishva's Flight Simulator`** (the last 4 characters come from the board's MAC address, so two controllers in one room have different names). Open by default.
3. The device's "sign in to this network" window opens a welcome page with a **Play** button. Tap it; the game opens and connects to the controller by itself.

**How the board does it**
- **Hotspot:** `WiFi.softAP`, address **192.168.4.1**, channel 6, up to 4 devices. `HOTSPOT_PASSWORD` in the sketch can lock it (8+ characters); it stays in the sketch the owner uploads, never in the game.
- **Captive portal:** a DNS server answers **every** name with 192.168.4.1, so the checks phones and laptops make when they join a network ("am I online?") reach the board. A device that hasn't seen the welcome page yet is redirected to `http://192.168.4.1/welcome`, which makes the device show its sign-in window. Once a device has opened `/welcome` or the game, its checks get the "online" answer (Android/Chrome `generate_204`, Apple `hotspot-detect.html`, Windows `connecttest.txt` / `ncsi.txt`, Firefox `success.txt`), so it stops asking and stays on the Wi-Fi. Windows' own browser link (`msftconnecttest.com/redirect`) goes straight to the game. The list of such devices is cleared when the last one leaves.
- **Game server:** a web server on **port 80** serves the game from flash. `npm run pack:controller` runs `next build` (static export to `out/`) and then `src/firmware/tools/pack-web.mjs`, which gzips every file and writes them as byte arrays into `src/firmware/flight_controller/src/web_assets.h` (generated, not in git). One upload puts the controller code and the game on the board. About **750 KB** gzipped today; the script warns past ~1.9 MB. Files under `/_next/static/` have hashed names, so they are sent with a one-year cache; pages are sent with `no-cache`. Without the header the sketch still builds, and its page tells you to run the pack step.
- **Tilt stream:** a WebSocket server on **port 81** (`ws://192.168.4.1:81/`). Each message is one protocol-v1 line without the newline; the browser sends `PING` and `CAL` the same way.
- **Browser side:** `WifiLink` / `WifiPort` (`src/input/wifi.ts`) give `TiltInput` a serial-port-shaped object, so parsing, smoothing, calibration and the auto-pause all work unchanged. The address is always `192.168.4.1`. When the page itself came from the controller (`location.hostname` is `192.168.4.1`), the game picks the Wi-Fi controller as its input on first start and connects by itself; while Wi-Fi is the chosen input it retries every 3 s.
- **USB stays** for development: `npm run dev` on a computer, Chrome or Edge, USB cable. The same lines go out over both links at once.

**Limits**
- The device has no internet while it is on the controller's Wi-Fi, and it says so. Some devices move back to a Wi-Fi with internet or to mobile data by themselves; the player may need to choose "stay connected" or turn mobile data off.
- The sign-in window is a small browser: the game runs in it, but full screen and saved best scores (`localStorage`) need the normal browser at `http://192.168.4.1`. The welcome page says so.
- Sending the game's largest file (about 300 KB gzipped) holds up the board's loop for a moment. This only happens while the page loads, not during a run, and the filter clamps the time step so the angles don't jump.
- `https://` pages can't open `ws://` (mixed content), so the hosted game is `http://` only.
- Wi-Fi uses more power than USB alone (about 100 mA more), which matters once a battery is added.
- **Choosing it by hand:** Settings → Input source → **Wi-Fi controller**, or the **USB cable / Wi-Fi** choice at the top of the Connect screen.

## 8. Milestones

### Phase 1 — Web game + keyboard
| # | Milestone | Done when |
|---|---|---|
| M1.1 | Project setup | Next.js + R3F app runs locally and shows a 3D scene with sky and ground |
| M1.2 | Plane + flight model | Plane flies forward, banks, turns and climbs with the keyboard; chase camera follows smoothly |
| M1.3 | Rings | Endless reachable rings spawn ahead; pass and miss are detected correctly (unit-tested) |
| M1.4 | Game rules | Score, streak multiplier, perfect bonus, 3-miss and ground game over, speed ramp |
| M1.5 | Screens + HUD | All Phase 1 screens (Title, HUD, Pause, Results, Settings) working; high scores saved |
| M1.6 | Polish | Bloom, ring burst effect, scenery, stable 60 fps target, input abstraction in place |

### Phase 2 — Hardware controller
| # | Milestone | Done when |
|---|---|---|
| M2.1 | Breadboard + sensor test | Circuit wired per §7.3; Arduino Serial Monitor shows changing raw sensor values |
| M2.2 | Firmware | Filtered roll and pitch and the on-board LED states work; outputs protocol v2 at ~60 Hz |
| M2.3 | Web Serial integration | `SerialInput` connects, parses and maps tilt; Connect & Calibrate screen working; disconnect auto-pauses |
| M2.3b | Wi-Fi link | After `npm run pack:controller` and one upload: switch on, join `Wishva's Flight Simulator` from a phone, tablet and laptop, the welcome page opens by itself, Play loads the game from the board, it connects and flies, auto-pauses when the link drops and reconnects by itself |
| M2.4 | Handheld build | Breadboard or parts mounted in a simple handle (cardboard or 3D-printed); comfortable to hold for a full run |

## 9. Acceptance criteria

**Phase 1**
- A new player can start a run from the title screen and play with only the keyboard, without reading instructions (key hints are shown on screen).
- Every generated ring is reachable at the current speed (checked by unit tests).
- Passing or missing a ring is never misjudged in play-testing (20 deliberate passes and misses).
- Runs at ≥ 55 fps average on the owner's laptop.
- High scores survive a page reload.

**Phase 2**
- Tilting the controller 35° gives full bank or pitch. Holding it level keeps the plane level with no drift over a 3-minute run.
- The delay from tilting to the plane reacting feels instant (target < 50 ms end-to-end).
- Unplugging the USB mid-run auto-pauses within 1 s. Plugging back in and reconnecting resumes play.
- The whole controller can be rebuilt by someone else using only §7.2–7.4.

## 10. Design deliverables (done, before implementation)

| Deliverable | Format | Location |
|---|---|---|
| UI mockups for the 6 screens (§5) | Clickable design canvas (one artboard per screen, linked in the screen flow) | [Flight Simulator by Wishva — UI mockups](https://claude.ai/artifact/MVcqe6sXbSjoJHTT3gEat1) (private until shared). Source copies are in `docs/mockups/*.dc.html`; the background scene is `docs/mockups/assets/scene.svg`. |
| Circuit schematic | SVG | [`docs/schematic.svg`](docs/schematic.svg) |
| Wiring table | Markdown (this document, §7.3) | `PRD.md` |

The `.dc.html` copies are kept as a reference. They need the canvas runtime, so open the artifact link to click through them.

## 11. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Gyro drift or jittery angles | Complementary filter + startup bias calibration + browser dead zone and smoothing. Yaw (the axis that drifts most) isn't used. |
| Web Serial only works in Chrome/Edge | Documented; the keyboard always works as a fallback; the Wi-Fi link works in any browser |
| A device doesn't open the sign-in window, or leaves the controller's Wi-Fi because it has no internet | The address is always `http://192.168.4.1`; the Connect screen and welcome page say to stay connected; USB for development |
| The game outgrows the firmware's space | Huge APP partition (3 MB); the pack script reports the size and warns before it is too big; fonts and chunks are the bulk and can be trimmed |
| An `https://` page blocks `ws://` | The controller serves the game over `http://`; in development use `http://localhost:3000` |
| Board not detected on Windows | Check for a charge-only cable and the CH340/CP210x driver (§7.2 note D) |
| Headers on the GY-521 need soldering | Buy pre-soldered or get help (§7.2 note C) |
| Loose breadboard wires causing random dropouts | LED status + "sensor not found" state; PING handshake; press wires in firmly; move to the handheld build in M2.4 |
| Motion sickness from the camera | Smoothed camera, limited bank and pitch, optional reduced-motion setting later |


### NodeMCU V3 (ESP8266) instead of the ESP32

Firmware 0.5.0 also builds for a LoLin / NodeMCU V3 (board "NodeMCU 1.0 (ESP-12E Module)", flash layout "4MB (FS:2MB OTA:~1019KB)"). Wiring: GY-521 VCC→3V, GND→G, SDA→D2 (GPIO4), SCL→D1 (GPIO5); status LED is the module's blue LED on GPIO2 (lit when LOW). The ESP8266's sketch limit (~1 MB) is too small for the game, so `npm run pack:controller` also writes `src/firmware/flight_controller/data/` (files `w0…`, plus `manifest.txt`), which is uploaded as a LittleFS image at 0x200000 and served from there. Everything else (hotspot, captive portal, protocol v2, WebSocket on port 81) is unchanged. Steps: `src/firmware/README.md`.

## 12. Future (v2+ ideas, out of scope now)
- **Wireless controller over Bluetooth LE** (Web Bluetooth): add a LiPo battery + TP4056 charger module + power switch; the same `ControlState` interface means the game doesn't change.
- Vibration motor feedback on ring pass or miss; buzzer.
- Hardware Start and Recalibrate buttons on free GPIOs (e.g. 18 and 19, to GND with the internal pull-ups); the protocol would get a buttons field again.
- Throttle knob (potentiometer) for manual speed.
- Sensor upgrade to **BNO085/BNO055** (built-in sensor fusion, usable yaw).
- Sound effects and music; daily seeded courses; ghost replays.

## 13. Glossary
- **ESP32** — a small, cheap microcontroller board with Wi-Fi and Bluetooth built in. You program it from your PC over USB.
- **IMU / MPU6050** — *inertial measurement unit*: a chip that measures acceleration and rotation speed.
- **I²C** — a 2-wire communication bus (SDA = data, SCL = clock) the ESP32 uses to talk to the sensor.
- **Roll / Pitch / Yaw** — rotation around the front-to-back axis (banking), the side-to-side axis (nose up or down) and the vertical axis (nose left or right).
- **Complementary filter** — a simple way to combine a fast but drifting gyro with a slow but stable accelerometer to get a good angle.
- **Pull-up resistor** — keeps a line reading HIGH unless something pulls it to GND. The GY-521 has them on its I²C lines, and the ESP32 has them built in for buttons.
- **Web Serial API** — a browser feature (Chrome/Edge) that lets a web page read and write a USB serial device after the user approves it.
- **Dead zone** — a small range around center where input is ignored, so tiny hand shakes don't move the plane.

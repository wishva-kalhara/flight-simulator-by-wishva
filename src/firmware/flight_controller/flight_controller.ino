// Flight Simulator by Wishva: ESP32 or ESP8266 (NodeMCU) + MPU6050 tilt controller, firmware 0.6.0
//
// Switch on, connect, play. The controller opens its own Wi-Fi hotspot "Wishva's Flight Simulator"
// (every controller has this same name). A phone, tablet or laptop that joins it is sent straight to the game, which this board serves itself:
//
//   http://192.168.4.1/        the game (made by `npm run pack:controller`: inside the firmware on
//                              an ESP32, in the board's file storage (LittleFS) on an ESP8266)
//   ws://192.168.4.1:81/       the tilt stream, one line per message
//
// Every web address goes to the controller while a device is on its Wi-Fi (a small DNS server answers
// every name with 192.168.4.1). So the device's "sign in to this network" check finds this board,
// and the device opens a welcome page with a Play button by itself.
//
// The same lines go out over USB too (115200 baud), for development with `npm run dev`:
//
//   $O,<roll>,<pitch>,<ux>,<uy>,<uz>      e.g.  $O,-12.5,4.0,0.070,-0.216,0.974
//
// roll  > 0 : right side down          pitch > 0 : nose (front) up   (for a flat sensor, X to the front)
// ux, uy, uz: which way is up, as a unit vector in the sensor's own axes. The game uses it to learn
// how the sensor sits in the case (Connect screen -> Set up axes), so it can be mounted any way round.
// There are no buttons: the player starts, pauses and recalibrates with the game's on-screen buttons.
//
// The game may send (over USB or Wi-Fi):
//   PING        -> the board answers "$PONG,0.6.0"
//   CAL         -> the board measures the gyro bias again (keep it still for 2 s)
//
// Lines starting with "#" are notes for you in the Serial Monitor; the game ignores them.
//
// Libraries: Adafruit MPU6050, Adafruit Unified Sensor, WebSockets (by Markus Sattler).
// Parts: one dev board and a GY-521 (MPU6050) board, 4 wires. Leave AD0 unconnected (it reads as 0x68).
// The status light is the board's own blue LED on GPIO2. Setup steps: src/firmware/README.md.
//
// ESP8266, LoLin / NodeMCU V3 (esp8266 by ESP8266 Community), board "NodeMCU 1.0 (ESP-12E Module)",
//   Flash Size "4MB (FS:2MB OTA:~1019KB)". The game goes into the file storage as a second upload.
//   GY-521 VCC -> 3V, GND -> G, SDA -> D2 (GPIO4), SCL -> D1 (GPIO5).
// ESP32 DevKit (esp32 by Espressif), board "ESP32 Dev Module",
//   Partition Scheme "Huge APP (3MB No OTA/1MB SPIFFS)", or the game does not fit.
//   GY-521 VCC -> 3V3, GND -> GND, SDA -> GPIO21, SCL -> GPIO22.

#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <DNSServer.h>
#include <WebSocketsServer.h>
#include <Wire.h>
#if defined(ESP8266)
#include <ESP8266WebServer.h>
#include <ESP8266WiFi.h>
#include <LittleFS.h>
typedef ESP8266WebServer GameWebServer;
#else
#include <WebServer.h>
#include <WiFi.h>
typedef WebServer GameWebServer;
#endif
#include <math.h>

// ---------- settings you may need to change ----------

// How the board is mounted. The default: the chip's printed X arrow points to the front
// (the "nose") and the components face up. If tilting right makes the plane bank left,
// change ROLL_SIGN to -1. If tilting the front up makes it dive, change PITCH_SIGN to -1.
// Easier: mount it any way round and use "Set up axes" on the game's Connect screen.
const float ROLL_SIGN = 1.0f;
const float PITCH_SIGN = 1.0f;

// The hotspot is open (no password) so anyone can join and play. To lock it, put a password of
// 8 characters or more here, and tell your players. Leave it "" for an open hotspot.
const char *HOTSPOT_PASSWORD = "";
const char *HOTSPOT_NAME = "Wishva's Flight Simulator";  // at most 32 characters
const int HOTSPOT_CHANNEL = 6;
const int HOTSPOT_MAX_DEVICES = 4;

const char *FIRMWARE_VERSION = "0.6.0";
const long BAUD_RATE = 115200;

#if defined(ESP8266)
const int PIN_SDA = 4;          // D2 on a NodeMCU
const int PIN_SCL = 5;          // D1
const int PIN_LED = 2;          // D4: the blue LED on the board's ESP-12 module
const uint8_t LED_ON = LOW;     // this LED lights when the pin is LOW
const char *WIRING_HINT = "VCC->3V, GND->G, SDA->D2, SCL->D1";
#else
const int PIN_SDA = 21;
const int PIN_SCL = 22;
const int PIN_LED = 2;          // the blue LED built into most ESP32 dev boards
const uint8_t LED_ON = HIGH;
const char *WIRING_HINT = "VCC->3V3, GND->GND, SDA->GPIO21, SCL->GPIO22";
#endif

const uint16_t WEB_PORT = 80;   // the game's pages
const uint16_t WS_PORT = 81;    // the tilt stream
const uint16_t DNS_PORT = 53;

const float ALPHA = 0.98f;                    // complementary filter: how much to trust the gyro
const unsigned long SAMPLE_US = 5000;         // 200 Hz sensor reads
const unsigned long SEND_MS = 16;             // about 60 lines per second
const unsigned long CALIBRATION_MS = 2000;    // gyro bias averaging time
const unsigned long SENSOR_RETRY_MS = 1000;

// ---------- the game's files ----------
// `npm run pack:controller` makes both forms from the built game. Neither is kept in git.

#if defined(ESP8266)
// ESP8266: the firmware can be at most about 1 MB, too small to hold the game as well. So the game's
// files sit in the board's file storage (LittleFS), uploaded separately from the sketch's data/ folder:
// manifest.txt lists one file per line as  path <tab> type <tab> gzip 0/1 <tab> immutable 0/1 <tab> name
struct GameFile {
  String path;            // e.g. "/index.html"
  String type;            // e.g. "text/html; charset=utf-8"
  String name;            // its short name in the file storage, e.g. "w3"
  bool gzip;              // false for fonts and pictures, which are compressed already
  bool immutable;         // the name holds a content hash, so the browser may keep it for good
};
const int MAX_GAME_FILES = 96;
GameFile gameFiles[MAX_GAME_FILES];
int gameFileCount = 0;
bool hasGame = false;
#else
// ESP32: one file of the game, gzipped, kept inside the firmware.
struct WebAsset {
  const char *path;
  const char *type;
  const uint8_t *data;
  size_t length;
  bool gzip;
  bool immutable;
};

// src/web_assets.h is made by `npm run pack:controller` from the built game.
#if __has_include("src/web_assets.h")
#include "src/web_assets.h"
bool hasGame = true;
#else
const WebAsset WEB_ASSETS[] = {{"", "", nullptr, 0, false, false}};
const size_t WEB_ASSET_COUNT = 0;
bool hasGame = false;
#endif
#endif

// ---------- state ----------

Adafruit_MPU6050 mpu;
GameWebServer server(WEB_PORT);
WebSocketsServer webSocket(WS_PORT);
DNSServer dnsServer;
const IPAddress AP_IP(192, 168, 4, 1);
const char *AP_IP_TEXT = "192.168.4.1";
char hotspotSsid[33];

enum Mode { SENSOR_MISSING, CALIBRATING, STREAMING };
Mode mode = SENSOR_MISSING;

float ux = 0, uy = 0, uz = 1;       // filtered "up" direction in the sensor's axes (unit vector)
float biasX = 0, biasY = 0, biasZ = 0;  // gyro zero offsets, deg/s
bool anglesReady = false;           // false until the first accelerometer reading seeds the direction

// Calibration running totals
unsigned long calStart = 0;
double calSumX = 0, calSumY = 0, calSumZ = 0;
long calCount = 0;

unsigned long lastSampleUs = 0;
unsigned long lastSendMs = 0;
unsigned long lastRetryMs = 0;
unsigned long lastStationCheckMs = 0;
int stationCount = 0;

// Devices that have opened the welcome page or the game. Their "am I online?" checks get a yes, so
// they stop showing the sign-in page and stay on this Wi-Fi. Everyone else is sent to the welcome page.
const int MAX_ACCEPTED = 8;
IPAddress accepted[MAX_ACCEPTED];
int acceptedCount = 0;
int acceptedNext = 0;

String command = "";

// ---------- pages kept in this file ----------

// Shown by the phone's or laptop's "sign in to this network" window, right after joining.
const char WELCOME_PAGE[] PROGMEM = R"HTML(<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Flight Simulator by Wishva</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a1422;color:#fff;
font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center}
main{padding:32px 24px;max-width:420px}
.ok{color:#3ddc84;font-weight:600;letter-spacing:.04em;text-transform:uppercase;font-size:13px}
h1{font-size:30px;line-height:1.15;margin:12px 0 28px}
a.play{display:block;background:#ffb627;color:#1a1300;font-weight:700;font-size:22px;text-decoration:none;
padding:18px 24px;border-radius:14px}
a.play:active{background:#ffc94d}
p{color:#c9d4e2;font-size:15px;line-height:1.5;margin:24px 0 0}
b{color:#fff}
</style></head><body><main>
<div class="ok">Connected to the controller</div>
<h1>Flight Simulator<br>by Wishva</h1>
<a class="play" href="/">Play</a>
<p>For full screen and saved best scores, open <b>http://192.168.4.1</b> in Safari, Chrome or Edge on this device.</p>
<p>Stay on this Wi-Fi while you play. If the device says it has no internet, choose to stay connected.</p>
</main></body></html>)HTML";

// Shown in place of the game when this firmware was uploaded without it.
const char NO_GAME_PAGE[] PROGMEM = R"HTML(<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wishva's Flight Simulator</title>
<style>body{margin:0;padding:32px 24px;background:#0a1422;color:#fff;font-family:system-ui,sans-serif;line-height:1.5}
code{background:#1c2a3d;padding:2px 6px;border-radius:4px}</style></head><body>
<h1>The game is not in this firmware yet</h1>
<p>The controller works, but it was uploaded without the game's files. On the computer with the project:</p>
<ol><li>Run <code>npm run pack:controller</code>.</li>
<li>ESP8266 (NodeMCU): upload the game files to the board's file storage (LittleFS), as
<code>src/firmware/README.md</code> shows.</li>
<li>ESP32: upload the sketch again, with Partition Scheme <b>Huge APP (3MB No OTA/1MB SPIFFS)</b>.</li></ol>
</body></html>)HTML";

// ---------- helpers ----------

const float RAD_TO_DEGREES = 57.2957795f;

float wrap180(float a) {
  while (a > 180.0f) a -= 360.0f;
  while (a < -180.0f) a += 360.0f;
  return a;
}

void setLed(bool on) {
  digitalWrite(PIN_LED, on ? LED_ON : (LED_ON == HIGH ? LOW : HIGH));
}

void updateLed(unsigned long now) {
  switch (mode) {
    case STREAMING:
      setLed(true);  // solid: ready to play
      break;
    case CALIBRATING:
      setLed((now / 100) % 2);  // fast blink
      break;
    case SENSOR_MISSING:
      setLed((now / 500) % 2);  // slow blink: check the wiring
      break;
  }
}

bool startSensor() {
  if (!mpu.begin(0x68, &Wire)) return false;
  mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);
  mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);  // the chip's own low-pass filter smooths hand shake
  return true;
}

void startCalibration() {
  mode = CALIBRATING;
  calStart = millis();
  calSumX = calSumY = calSumZ = 0;
  calCount = 0;
  Serial.println("# Calibrating the gyro: keep the controller still for 2 seconds");
}

// A command from the game. client is the WebSocket client number, or -1 for USB.
void handleCommand(const String &cmd, int client) {
  if (cmd == "PING") {
    String pong = String("$PONG,") + FIRMWARE_VERSION;
    if (client < 0) Serial.println(pong);
    else webSocket.sendTXT((uint8_t)client, pong);
  } else if (cmd == "CAL") {
    if (mode != SENSOR_MISSING) startCalibration();
  }
}

void onWebSocketEvent(uint8_t client, WStype_t type, uint8_t *payload, size_t length) {
  switch (type) {
    case WStype_CONNECTED:
      Serial.printf("# Game connected over Wi-Fi (client %u)\n", client);
      break;
    case WStype_DISCONNECTED:
      Serial.printf("# Game disconnected from Wi-Fi (client %u)\n", client);
      break;
    case WStype_TEXT: {
      String cmd = String((const char *)payload).substring(0, min((size_t)32, length));
      cmd.trim();
      if (cmd.length() > 0) handleCommand(cmd, client);
      break;
    }
    default:
      break;
  }
}

// ---------- web server ----------

bool isAccepted(const IPAddress &ip) {
  for (int i = 0; i < acceptedCount; i++) {
    if (accepted[i] == ip) return true;
  }
  return false;
}

void accept(const IPAddress &ip) {
  if (isAccepted(ip)) return;
  accepted[acceptedNext] = ip;
  acceptedNext = (acceptedNext + 1) % MAX_ACCEPTED;
  if (acceptedCount < MAX_ACCEPTED) acceptedCount++;
}

// True when the browser asked for this board by its address, not for some other web name.
bool isOurHost(const String &host) {
  return host.length() == 0 || host == AP_IP_TEXT || host.startsWith(String(AP_IP_TEXT) + ":");
}

#if defined(ESP8266)
int gameFileIndex(const String &path) {
  for (int i = 0; i < gameFileCount; i++) {
    if (gameFiles[i].path == path) return i;
  }
  return -1;
}

// Reads manifest.txt from the file storage. False when the game's files were not uploaded.
bool loadGameFiles() {
  if (!LittleFS.begin()) {
    Serial.println("# The board's file storage (LittleFS) did not start.");
    return false;
  }
  File list = LittleFS.open("/manifest.txt", "r");
  if (!list) return false;
  while (list.available() && gameFileCount < MAX_GAME_FILES) {
    String line = list.readStringUntil('\n');
    int a = line.indexOf('\t');
    int b = line.indexOf('\t', a + 1);
    int c = line.indexOf('\t', b + 1);
    int d = line.indexOf('\t', c + 1);
    if (a < 0 || b < 0 || c < 0 || d < 0) continue;
    GameFile &f = gameFiles[gameFileCount++];
    f.path = line.substring(0, a);
    f.type = line.substring(a + 1, b);
    f.gzip = line.substring(b + 1, c) == "1";
    f.immutable = line.substring(c + 1, d) == "1";
    f.name = line.substring(d + 1);
    f.name.trim();
  }
  list.close();
  Serial.printf("# The game's files: %d found in the file storage.\n", gameFileCount);
  return gameFileCount > 0;
}

void sendGameFile(int i, int code) {
  const GameFile &g = gameFiles[i];
  File f = LittleFS.open(String("/") + g.name, "r");
  if (!f) {
    server.send(500, "text/plain", "A file of the game is missing. Upload the game files again.");
    return;
  }
  server.sendHeader("Cache-Control", g.immutable ? "public, max-age=31536000, immutable" : "no-cache");
  if (g.gzip) server.sendHeader("Content-Encoding", "gzip");
  server.setContentLength(f.size());
  server.send(code, g.type, "");
  // A big file holds up the loop for a moment; that only happens while the page loads, not in flight.
  WiFiClient client = server.client();
  static uint8_t buffer[1024];
  size_t n;
  while ((n = f.read(buffer, sizeof(buffer))) > 0) {
    client.write(buffer, n);
    yield();
  }
  f.close();
}
#else
int gameFileIndex(const String &path) {
  for (size_t i = 0; i < WEB_ASSET_COUNT; i++) {
    if (path == WEB_ASSETS[i].path) return (int)i;
  }
  return -1;
}

void sendGameFile(int i, int code) {
  const WebAsset &a = WEB_ASSETS[i];
  server.sendHeader("Cache-Control", a.immutable ? "public, max-age=31536000, immutable" : "no-cache");
  if (a.gzip) server.sendHeader("Content-Encoding", "gzip");
  server.setContentLength(a.length);
  server.send(code, a.type, "");
  // The data is in flash, which the ESP32 can read like memory. A big file holds up the loop for a
  // moment; that only happens while the page loads, not while you fly.
  server.client().write(a.data, a.length);
}
#endif

// "/" -> "/index.html", "/settings" -> "/settings.html" or "/settings/index.html". -1 if none.
int findGameFile(String path) {
  if (path.endsWith("/")) path += "index.html";
  int i = gameFileIndex(path);
  if (i < 0) i = gameFileIndex(path + ".html");
  if (i < 0) i = gameFileIndex(path + "/index.html");
  return i;
}

void sendPage(int code, const char *page) {
  server.sendHeader("Cache-Control", "no-store");
  server.send_P(code, "text/html; charset=utf-8", page);
}

void redirectTo(const char *path) {
  server.sendHeader("Location", String("http://") + AP_IP_TEXT + path);
  server.sendHeader("Cache-Control", "no-store");
  server.send(302, "text/plain", "");
}

// The checks phones and laptops make to see whether they are online. Answered only for devices that
// have already seen the welcome page, so the rest get the sign-in window.
bool answerConnectivityCheck(const String &path) {
  server.sendHeader("Cache-Control", "no-store");
  if (path == "/generate_204" || path == "/gen_204") {  // Android, Chrome
    server.send(204, "text/plain", "");
  } else if (path == "/hotspot-detect.html" || path == "/library/test/success.html") {  // Apple
    server.send(200, "text/html", "<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>");
  } else if (path == "/connecttest.txt") {  // Windows 10 and 11
    server.send(200, "text/plain", "Microsoft Connect Test");
  } else if (path == "/ncsi.txt") {  // older Windows
    server.send(200, "text/plain", "Microsoft NCSI");
  } else if (path == "/success.txt") {  // Firefox
    server.send(200, "text/plain", "success\n");
  } else {
    return false;
  }
  return true;
}

void handleRequest() {
  String host = server.hostHeader();
  String path = server.uri();
  IPAddress ip = server.client().remoteIP();

  if (!isOurHost(host)) {
    // Some other web name, which our DNS pointed here.
    if (isAccepted(ip) && answerConnectivityCheck(path)) return;
    if (path == "/redirect" && host.endsWith("msftconnecttest.com")) {
      redirectTo("/");  // Windows opens this in the normal browser: go straight to the game
      return;
    }
    redirectTo(isAccepted(ip) ? "/" : "/welcome");
    return;
  }

  if (path == "/welcome") {
    accept(ip);
    sendPage(200, WELCOME_PAGE);
    return;
  }
  if (path == "/" || path == "/index.html") accept(ip);

  int file = findGameFile(path);
  if (file >= 0) {
    sendGameFile(file, 200);
  } else if (!hasGame) {
    sendPage(200, NO_GAME_PAGE);
  } else if ((file = gameFileIndex("/404.html")) >= 0) {
    sendGameFile(file, 404);
  } else {
    server.send(404, "text/plain", "Not found");
  }
}

// ---------- Wi-Fi ----------

void startHotspot() {
  WiFi.mode(WIFI_AP);
  // Lower delay for the tilt stream, at the cost of some battery.
#if defined(ESP8266)
  WiFi.setSleepMode(WIFI_NONE_SLEEP);
#else
  WiFi.setSleep(false);
#endif

  snprintf(hotspotSsid, sizeof(hotspotSsid), "%s", HOTSPOT_NAME);

  bool locked = strlen(HOTSPOT_PASSWORD) >= 8;
  WiFi.softAPConfig(AP_IP, AP_IP, IPAddress(255, 255, 255, 0));
  if (!WiFi.softAP(hotspotSsid, locked ? HOTSPOT_PASSWORD : nullptr, HOTSPOT_CHANNEL, 0, HOTSPOT_MAX_DEVICES)) {
    Serial.println("# Could not start the Wi-Fi hotspot. USB still works.");
  }

  // Answer every web name with this board, so joining devices find the welcome page by themselves.
  dnsServer.setErrorReplyCode(DNSReplyCode::NoError);
  dnsServer.start(DNS_PORT, "*", AP_IP);

  server.onNotFound(handleRequest);  // every request goes through handleRequest
  server.begin();

  webSocket.begin();
  webSocket.onEvent(onWebSocketEvent);

  Serial.printf("# Wi-Fi hotspot \"%s\" is on (%s). Join it, and the game opens at http://%s\n", hotspotSsid,
                locked ? "with a password" : "no password", AP_IP_TEXT);
  if (!hasGame) {
#if defined(ESP8266)
    Serial.println("# The game's files are not on the board. Upload them (src/firmware/README.md).");
#else
    Serial.println("# The game is not packed into this firmware. Run: npm run pack:controller");
#endif
  }
}

// Runs every loop: answers names, pages and the tilt stream.
void serviceWifi(unsigned long now) {
  dnsServer.processNextRequest();
  server.handleClient();
  webSocket.loop();

  if (now - lastStationCheckMs >= 1000) {
    lastStationCheckMs = now;
    int count = WiFi.softAPgetStationNum();
    if (count != stationCount) {
      Serial.printf("# %d device(s) on the controller's Wi-Fi\n", count);
      stationCount = count;
    }
    // Everyone left: a device that joins next gets the welcome page again, even on a reused address.
    if (count == 0) acceptedCount = acceptedNext = 0;
  }
}

void readCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      command.trim();
      if (command.length() > 0) handleCommand(command, -1);
      command = "";
    } else if (command.length() < 32) {
      command += c;
    }
  }
}

// Sets (x, y, z) to length 1. Returns false for a zero vector (free fall, or no reading).
bool normalize(float &x, float &y, float &z) {
  float n = sqrtf(x * x + y * y + z * z);
  if (n < 1e-6f) return false;
  x /= n;
  y /= n;
  z /= n;
  return true;
}

// One sensor reading: update the calibration or the filtered "up" direction.
void sample(float dt) {
  sensors_event_t a, g, temp;
  if (!mpu.getEvent(&a, &g, &temp)) return;

  // Adafruit gives acceleration in m/s^2 and rotation speed in rad/s.
  float gx = g.gyro.x * RAD_TO_DEGREES;
  float gy = g.gyro.y * RAD_TO_DEGREES;
  float gz = g.gyro.z * RAD_TO_DEGREES;

  // Up from gravity alone: correct on average, but shaky when the hand moves.
  // (At rest the accelerometer reads +1 g pointing up.)
  float ax = a.acceleration.x, ay = a.acceleration.y, az = a.acceleration.z;
  bool accelOk = normalize(ax, ay, az);

  if (mode == CALIBRATING) {
    calSumX += gx;
    calSumY += gy;
    calSumZ += gz;
    calCount++;
    if (millis() - calStart >= CALIBRATION_MS && calCount > 0) {
      biasX = calSumX / calCount;
      biasY = calSumY / calCount;
      biasZ = calSumZ / calCount;
      if (accelOk) {
        ux = ax;
        uy = ay;
        uz = az;
        anglesReady = true;
      }
      mode = STREAMING;
      Serial.printf("# Gyro bias %.2f, %.2f, %.2f deg/s. Streaming.\n", biasX, biasY, biasZ);
    }
    return;
  }

  if (!anglesReady && accelOk) {
    ux = ax;
    uy = ay;
    uz = az;
    anglesReady = true;
  }

  // Turn "up" by the gyro: seen from the sensor, a fixed direction turns the opposite way (u' = u x w).
  const float k = dt / RAD_TO_DEGREES;
  float wx = (gx - biasX) * k, wy = (gy - biasY) * k, wz = (gz - biasZ) * k;
  float nx = ux + (uy * wz - uz * wy);
  float ny = uy + (uz * wx - ux * wz);
  float nz = uz + (ux * wy - uy * wx);

  // Complementary filter: follow the gyro from moment to moment, let gravity pull out the drift.
  if (accelOk) {
    nx = ALPHA * nx + (1.0f - ALPHA) * ax;
    ny = ALPHA * ny + (1.0f - ALPHA) * ay;
    nz = ALPHA * nz + (1.0f - ALPHA) * az;
  }
  if (normalize(nx, ny, nz)) {
    ux = nx;
    uy = ny;
    uz = nz;
  }
}

void sendOrientation() {
  // Roll and pitch for a flat sensor with X to the front; the game works them out again from
  // (ux, uy, uz) for however the player set the axes up. While re-calibrating, the last values go out
  // so the game keeps its connection.
  float roll = atan2f(uy, uz) * RAD_TO_DEGREES;
  float pitch = atan2f(ux, sqrtf(uy * uy + uz * uz)) * RAD_TO_DEGREES;
  char line[64];
  int n = snprintf(line, sizeof(line), "$O,%.1f,%.1f,%.3f,%.3f,%.3f", wrap180(roll * ROLL_SIGN), wrap180(pitch * PITCH_SIGN), ux,
                   uy, uz);
  Serial.println(line);
  if (webSocket.connectedClients() > 0) webSocket.broadcastTXT((uint8_t *)line, n);
}

// ---------- Arduino entry points ----------

void setup() {
  Serial.begin(BAUD_RATE);
  pinMode(PIN_LED, OUTPUT);
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(400000);

  delay(50);
  Serial.println();
  Serial.printf("# Flight Simulator by Wishva controller, firmware %s\n", FIRMWARE_VERSION);
  if (startSensor()) {
    startCalibration();
  } else {
    mode = SENSOR_MISSING;
    Serial.printf("# MPU6050 not found. Check %s.\n", WIRING_HINT);
  }
#if defined(ESP8266)
  hasGame = loadGameFiles();
#endif
  startHotspot();
  lastSampleUs = micros();
}

void loop() {
  unsigned long nowMs = millis();
  serviceWifi(nowMs);
  readCommands();
  updateLed(nowMs);

  if (mode == SENSOR_MISSING) {
    if (nowMs - lastRetryMs >= SENSOR_RETRY_MS) {
      lastRetryMs = nowMs;
      if (startSensor()) {
        Serial.println("# MPU6050 found.");
        startCalibration();
      } else {
        Serial.println("# MPU6050 not found. Check the wiring.");
      }
    }
    return;
  }

  unsigned long nowUs = micros();
  if (nowUs - lastSampleUs >= SAMPLE_US) {
    float dt = (nowUs - lastSampleUs) / 1000000.0f;
    lastSampleUs = nowUs;
    if (dt > 0.05f) dt = 0.05f;  // after a pause (for example while a page is sent), don't jump
    sample(dt);
  }

  if (anglesReady && nowMs - lastSendMs >= SEND_MS) {
    lastSendMs = nowMs;
    sendOrientation();
  }
}

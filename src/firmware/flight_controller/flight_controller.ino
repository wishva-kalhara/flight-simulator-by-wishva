// Flight Simulator by Wishva: ESP32 + MPU6050 tilt controller, firmware 0.3.0
//
// Switch on, connect, play. The controller opens its own Wi-Fi hotspot "Flight Controller XXXX"
// (the last 4 characters come from the board, so two controllers never share a name). A phone,
// tablet or laptop that joins it is sent straight to the game, which this board serves itself:
//
//   http://192.168.4.1/        the game (packed into this firmware by `npm run pack:controller`)
//   ws://192.168.4.1:81/       the tilt stream, one line per message
//
// Every web address goes to the controller while a device is on its Wi-Fi (a small DNS server answers
// every name with 192.168.4.1). So the device's "sign in to this network" check finds this board,
// and the device opens a welcome page with a Play button by itself.
//
// The same lines go out over USB too (115200 baud), for development with `npm run dev`:
//
//   $O,<roll>,<pitch>,<buttons>      e.g.  $O,-12.5,4.0,0
//
// roll  > 0 : right side down          pitch > 0 : nose (front) up
// buttons   : bit 0 = Start, bit 1 = Boost
//
// The game may send (over USB or Wi-Fi):
//   PING        -> the board answers "$PONG,0.3.0"
//   CAL         -> the board measures the gyro bias again (keep it still for 2 s)
//
// Lines starting with "#" are notes for you in the Serial Monitor; the game ignores them.
//
// Board: "ESP32 Dev Module" (esp32 by Espressif). Tools > Partition Scheme:
// "Huge APP (3MB No OTA/1MB SPIFFS)", or the game does not fit.
// Libraries: Adafruit MPU6050, Adafruit Unified Sensor, WebSockets (by Markus Sattler).
// WiFi, WebServer and DNSServer come with the ESP32 board package.
// Wiring (PRD section 7.3): SDA -> GPIO21, SCL -> GPIO22, VCC -> 3V3, GND -> GND, AD0 -> GND,
// Start button GPIO18 -> GND, Boost button GPIO19 -> GND, LED GPIO23 -> 220 ohm -> LED -> GND.

#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <DNSServer.h>
#include <WebServer.h>
#include <WebSocketsServer.h>
#include <WiFi.h>
#include <Wire.h>
#include <math.h>

// ---------- settings you may need to change ----------

// How the board is mounted. The default: the chip's printed X arrow points to the front
// (the "nose") and the components face up. If tilting right makes the plane bank left,
// change ROLL_SIGN to -1. If tilting the front up makes it dive, change PITCH_SIGN to -1.
const float ROLL_SIGN = 1.0f;
const float PITCH_SIGN = 1.0f;

// The hotspot is open (no password) so anyone can join and play. To lock it, put a password of
// 8 characters or more here, and tell your players. Leave it "" for an open hotspot.
const char *HOTSPOT_PASSWORD = "";
const char *HOTSPOT_NAME = "Flight Controller";  // the board adds 4 characters of its own
const int HOTSPOT_CHANNEL = 6;
const int HOTSPOT_MAX_DEVICES = 4;

const char *FIRMWARE_VERSION = "0.3.0";
const long BAUD_RATE = 115200;

const int PIN_SDA = 21;
const int PIN_SCL = 22;
const int PIN_START = 18;
const int PIN_BOOST = 19;
const int PIN_LED = 23;

const uint16_t WEB_PORT = 80;   // the game's pages
const uint16_t WS_PORT = 81;    // the tilt stream
const uint16_t DNS_PORT = 53;

const float ALPHA = 0.98f;                    // complementary filter: how much to trust the gyro
const unsigned long SAMPLE_US = 5000;         // 200 Hz sensor reads
const unsigned long SEND_MS = 16;             // about 60 lines per second
const unsigned long DEBOUNCE_MS = 20;
const unsigned long CALIBRATION_MS = 2000;    // gyro bias averaging time
const unsigned long SENSOR_RETRY_MS = 1000;

// ---------- the game's files ----------

// One file of the game, gzipped, kept in the board's flash.
struct WebAsset {
  const char *path;       // e.g. "/index.html"
  const char *type;       // e.g. "text/html; charset=utf-8"
  const uint8_t *data;
  size_t length;
  bool gzip;              // false for fonts and pictures, which are compressed already
  bool immutable;         // the name holds a content hash, so the browser may keep it for good
};

// src/web_assets.h is made by `npm run pack:controller` from the built game. It is not in git.
#if __has_include("src/web_assets.h")
#include "src/web_assets.h"
const bool HAS_GAME = true;
#else
const WebAsset WEB_ASSETS[] = {{"", "", nullptr, 0, false, false}};
const size_t WEB_ASSET_COUNT = 0;
const bool HAS_GAME = false;
#endif

// ---------- state ----------

Adafruit_MPU6050 mpu;
WebServer server(WEB_PORT);
WebSocketsServer webSocket(WS_PORT);
DNSServer dnsServer;
const IPAddress AP_IP(192, 168, 4, 1);
const char *AP_IP_TEXT = "192.168.4.1";
char hotspotSsid[33];

enum Mode { SENSOR_MISSING, CALIBRATING, STREAMING };
Mode mode = SENSOR_MISSING;

float roll = 0, pitch = 0;          // filtered angles, degrees
float biasX = 0, biasY = 0;         // gyro zero offsets, deg/s
bool anglesReady = false;           // false until the first accelerometer reading seeds the angles

// Calibration running totals
unsigned long calStart = 0;
double calSumX = 0, calSumY = 0;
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

struct Button {
  int pin;
  bool stable;          // debounced state, true = pressed
  bool lastRaw;
  unsigned long changedAt;
};
Button startButton = {PIN_START, false, false, 0};
Button boostButton = {PIN_BOOST, false, false, 0};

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
<title>Flight Controller</title>
<style>body{margin:0;padding:32px 24px;background:#0a1422;color:#fff;font-family:system-ui,sans-serif;line-height:1.5}
code{background:#1c2a3d;padding:2px 6px;border-radius:4px}</style></head><body>
<h1>The game is not in this firmware yet</h1>
<p>The controller works, but it was uploaded without the game's files. On the computer with the project:</p>
<ol><li>Run <code>npm run pack:controller</code>.</li>
<li>In the Arduino IDE, choose Tools &gt; Partition Scheme &gt; <b>Huge APP (3MB No OTA/1MB SPIFFS)</b>.</li>
<li>Upload the sketch again.</li></ol>
</body></html>)HTML";

// ---------- helpers ----------

const float RAD_TO_DEGREES = 57.2957795f;

float wrap180(float a) {
  while (a > 180.0f) a -= 360.0f;
  while (a < -180.0f) a += 360.0f;
  return a;
}

void updateButton(Button &b, unsigned long now) {
  bool raw = digitalRead(b.pin) == LOW;  // pull-up: pressed reads LOW
  if (raw != b.lastRaw) {
    b.lastRaw = raw;
    b.changedAt = now;
  }
  if (now - b.changedAt >= DEBOUNCE_MS) b.stable = raw;
}

void updateLed(unsigned long now) {
  switch (mode) {
    case STREAMING:
      digitalWrite(PIN_LED, HIGH);  // solid: ready to play
      break;
    case CALIBRATING:
      digitalWrite(PIN_LED, (now / 100) % 2);  // fast blink
      break;
    case SENSOR_MISSING:
      digitalWrite(PIN_LED, (now / 500) % 2);  // slow blink: check the wiring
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
  calSumX = calSumY = 0;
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

const WebAsset *lookupAsset(const String &path) {
  for (size_t i = 0; i < WEB_ASSET_COUNT; i++) {
    if (path == WEB_ASSETS[i].path) return &WEB_ASSETS[i];
  }
  return nullptr;
}

// "/" -> "/index.html", "/settings" -> "/settings.html" or "/settings/index.html".
const WebAsset *findAsset(String path) {
  if (path.endsWith("/")) path += "index.html";
  const WebAsset *a = lookupAsset(path);
  if (!a) a = lookupAsset(path + ".html");
  if (!a) a = lookupAsset(path + "/index.html");
  return a;
}

void sendAsset(const WebAsset &a, int code) {
  server.sendHeader("Cache-Control", a.immutable ? "public, max-age=31536000, immutable" : "no-cache");
  if (a.gzip) server.sendHeader("Content-Encoding", "gzip");
  server.setContentLength(a.length);
  server.send(code, a.type, "");
  // The data is in flash, which the ESP32 can read like memory. A big file holds up the loop for a
  // moment; that only happens while the page loads, not while you fly.
  server.client().write(a.data, a.length);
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

  const WebAsset *asset = findAsset(path);
  if (asset) {
    sendAsset(*asset, 200);
  } else if (!HAS_GAME) {
    sendPage(200, NO_GAME_PAGE);
  } else if ((asset = lookupAsset("/404.html")) != nullptr) {
    sendAsset(*asset, 404);
  } else {
    server.send(404, "text/plain", "Not found");
  }
}

// ---------- Wi-Fi ----------

void startHotspot() {
  WiFi.mode(WIFI_AP);
  WiFi.setSleep(false);  // lower delay for the tilt stream, at the cost of some battery

  uint8_t mac[6];
  WiFi.softAPmacAddress(mac);
  snprintf(hotspotSsid, sizeof(hotspotSsid), "%s %02X%02X", HOTSPOT_NAME, mac[4], mac[5]);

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
  if (!HAS_GAME) Serial.println("# The game is not packed into this firmware. Run: npm run pack:controller");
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

// One sensor reading: update the calibration or the filtered angles.
void sample(float dt) {
  sensors_event_t a, g, temp;
  if (!mpu.getEvent(&a, &g, &temp)) return;

  // Adafruit gives acceleration in m/s^2 and rotation speed in rad/s.
  float gx = g.gyro.x * RAD_TO_DEGREES;
  float gy = g.gyro.y * RAD_TO_DEGREES;

  // Angles from gravity alone: correct on average, but shaky when the hand moves.
  float rollAccel = atan2f(a.acceleration.y, a.acceleration.z) * RAD_TO_DEGREES;
  float pitchAccel =
      atan2f(a.acceleration.x, sqrtf(a.acceleration.y * a.acceleration.y + a.acceleration.z * a.acceleration.z)) * RAD_TO_DEGREES;

  if (mode == CALIBRATING) {
    calSumX += gx;
    calSumY += gy;
    calCount++;
    if (millis() - calStart >= CALIBRATION_MS && calCount > 0) {
      biasX = calSumX / calCount;
      biasY = calSumY / calCount;
      roll = rollAccel;
      pitch = pitchAccel;
      anglesReady = true;
      mode = STREAMING;
      Serial.printf("# Gyro bias %.2f, %.2f deg/s. Streaming.\n", biasX, biasY);
    }
    return;
  }

  if (!anglesReady) {
    roll = rollAccel;
    pitch = pitchAccel;
    anglesReady = true;
  }

  // Rotation about X tilts the right side down; rotation about Y lifts the nose when negative.
  float rollRate = gx - biasX;
  float pitchRate = -(gy - biasY);

  // Complementary filter: follow the gyro from moment to moment, let gravity pull out the drift.
  roll = ALPHA * (roll + rollRate * dt) + (1.0f - ALPHA) * rollAccel;
  pitch = ALPHA * (pitch + pitchRate * dt) + (1.0f - ALPHA) * pitchAccel;
  roll = wrap180(roll);
  pitch = wrap180(pitch);
}

void sendOrientation() {
  int buttons = (startButton.stable ? 1 : 0) | (boostButton.stable ? 2 : 0);
  // While re-calibrating, keep sending the last angles so the game keeps its connection.
  char line[40];
  int n = snprintf(line, sizeof(line), "$O,%.1f,%.1f,%d", wrap180(roll * ROLL_SIGN), wrap180(pitch * PITCH_SIGN), buttons);
  Serial.println(line);
  if (webSocket.connectedClients() > 0) webSocket.broadcastTXT((uint8_t *)line, n);
}

// ---------- Arduino entry points ----------

void setup() {
  Serial.begin(BAUD_RATE);
  pinMode(PIN_START, INPUT_PULLUP);
  pinMode(PIN_BOOST, INPUT_PULLUP);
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
    Serial.println("# MPU6050 not found. Check VCC->3V3, GND, SDA->GPIO21, SCL->GPIO22, AD0->GND.");
  }
  startHotspot();
  lastSampleUs = micros();
}

void loop() {
  unsigned long nowMs = millis();
  serviceWifi(nowMs);
  readCommands();
  updateButton(startButton, nowMs);
  updateButton(boostButton, nowMs);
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

// Flight Simulator by Wishva: ESP32 + MPU6050 tilt controller, firmware 0.1.0
//
// Reads the MPU6050 about 200 times a second, turns it into roll and pitch angles with a
// complementary filter, and sends them to the browser over USB about 60 times a second:
//
//   $O,<roll>,<pitch>,<buttons>      e.g.  $O,-12.5,4.0,0
//
// roll  > 0 : right side down          pitch > 0 : nose (front) up
// buttons   : bit 0 = Start, bit 1 = Boost
//
// The browser may send:
//   PING  -> the board answers "$PONG,0.1.0"
//   CAL   -> the board measures the gyro bias again (keep it still for 2 s)
//
// Lines starting with "#" are notes for you in the Serial Monitor; the game ignores them.
//
// Board: "ESP32 Dev Module" (esp32 by Espressif). Libraries: Adafruit MPU6050, Adafruit Unified Sensor.
// Wiring (PRD section 7.3): SDA -> GPIO21, SCL -> GPIO22, VCC -> 3V3, GND -> GND, AD0 -> GND,
// Start button GPIO18 -> GND, Boost button GPIO19 -> GND, LED GPIO23 -> 220 ohm -> LED -> GND.

#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <Wire.h>
#include <math.h>

// ---------- settings you may need to change ----------

// How the board is mounted. The default: the chip's printed X arrow points to the front
// (the "nose") and the components face up. If tilting right makes the plane bank left,
// change ROLL_SIGN to -1. If tilting the front up makes it dive, change PITCH_SIGN to -1.
const float ROLL_SIGN = 1.0f;
const float PITCH_SIGN = 1.0f;

const char *FIRMWARE_VERSION = "0.1.0";
const long BAUD_RATE = 115200;

const int PIN_SDA = 21;
const int PIN_SCL = 22;
const int PIN_START = 18;
const int PIN_BOOST = 19;
const int PIN_LED = 23;

const float ALPHA = 0.98f;                    // complementary filter: how much to trust the gyro
const unsigned long SAMPLE_US = 5000;         // 200 Hz sensor reads
const unsigned long SEND_MS = 16;             // about 60 lines per second
const unsigned long DEBOUNCE_MS = 20;
const unsigned long CALIBRATION_MS = 2000;    // gyro bias averaging time
const unsigned long SENSOR_RETRY_MS = 1000;

// ---------- state ----------

Adafruit_MPU6050 mpu;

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

struct Button {
  int pin;
  bool stable;          // debounced state, true = pressed
  bool lastRaw;
  unsigned long changedAt;
};
Button startButton = {PIN_START, false, false, 0};
Button boostButton = {PIN_BOOST, false, false, 0};

String command = "";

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
      digitalWrite(PIN_LED, HIGH);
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

void handleCommand(const String &cmd) {
  if (cmd == "PING") {
    Serial.print("$PONG,");
    Serial.println(FIRMWARE_VERSION);
  } else if (cmd == "CAL") {
    if (mode != SENSOR_MISSING) startCalibration();
  }
}

void readCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      command.trim();
      if (command.length() > 0) handleCommand(command);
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
  Serial.printf("$O,%.1f,%.1f,%d\n", wrap180(roll * ROLL_SIGN), wrap180(pitch * PITCH_SIGN), buttons);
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
  lastSampleUs = micros();
}

void loop() {
  unsigned long nowMs = millis();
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
    if (dt > 0.05f) dt = 0.05f;  // after a pause (for example a slow serial write), don't jump
    sample(dt);
  }

  if (anglesReady && nowMs - lastSendMs >= SEND_MS) {
    lastSendMs = nowMs;
    sendOrientation();
  }
}

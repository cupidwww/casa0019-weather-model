#include <WiFiS3.h>
#include <ArduinoMqttClient.h>
#include <Adafruit_NeoPixel.h>
#include <FspTimer.h>
#include <Arduino_LED_Matrix.h>
#include "arduino_secrets.h"

const char WIFI_SSID[] = SECRET_SSID;
const char WIFI_PASS[] = SECRET_PASS;

const char MQTT_BROKER[] = "mqtt.cetools.org";
const int  MQTT_PORT     = 1883;

#define TOPIC_BASE "UCL/N10/Allotment/WST/dvp2"
const char TOPIC_TEMP[]      = TOPIC_BASE "/outTemp_C";
const char TOPIC_RAIN[]      = TOPIC_BASE "/rainRate_cm_per_hour";
const char TOPIC_WIND_SPD[]  = TOPIC_BASE "/windSpeed_kph";
const char TOPIC_WIND_DIR[]  = TOPIC_BASE "/windDir";
const char TOPIC_RADIATION[] = TOPIC_BASE "/radiation_Wpm2";
const char TOPIC_MAX_SOLAR[] = TOPIC_BASE "/maxSolarRad_Wpm2";
const char TOPIC_FORECAST[]  = TOPIC_BASE "/forecastIcon";

const unsigned long UPDATE_MS = 2000;

WiFiClient wifiClient;
MqttClient mqttClient(wifiClient);

const uint8_t  STRIP1_PIN   = 6;    // temperature
const uint8_t  STRIP2_PIN   = 11;   // rain
const uint8_t  BRIGHTNESS   = 100;

const float    TEMP_MIN     = -5.0;    // also full blue
const float    TEMP_MAX     = 30.0;    // also full red
const float    TEMP_STEP    = 5.0;
const uint16_t STRIP1_COUNT = (uint16_t)((TEMP_MAX - TEMP_MIN) / TEMP_STEP);

const float RAIN_STEPS[] = {
  0.001,   // any rain
  0.1,     // light
  0.25,    // moderate
  0.5,
  0.76,    // heavy
  1.6,     // very heavy
  5.0      // violent
};
const uint16_t STRIP2_COUNT = sizeof(RAIN_STEPS) / sizeof(RAIN_STEPS[0]);

Adafruit_NeoPixel tempStrip(STRIP1_COUNT, STRIP1_PIN, NEO_GRB + NEO_KHZ800);
Adafruit_NeoPixel rainStrip(STRIP2_COUNT, STRIP2_PIN, NEO_GRB + NEO_KHZ800);

const uint8_t RAIN_R = 0, RAIN_G = 120, RAIN_B = 255;

const uint8_t N20_AIN1     = 9;
const uint8_t N20_AIN2     = 10;
const float   WIND_MIN_KPH = 0.5;
const float   WIND_MAX_KPH = 30.0;
const uint8_t FAN_MIN_PWM  = 120;
const uint8_t FAN_MAX_PWM  = 255;

const uint8_t      STEPPER_A[4]  = {2, 3, 4, 5};
const uint8_t      STEPPER_B[4]  = {7, 8, 12, 13};
const long         STEPS_PER_REV = 4096;
const unsigned int STEP_DELAY_US = 1200;

const bool WEATHER_REVERSE = true;
const bool WINDDIR_REVERSE = false;

const float WIND_DIR_DEADBAND = 5.0;

const float HOME_WIND_DEG = 0.0;   // north

const uint8_t HALF_STEP[8][4] = {
  {1, 0, 0, 0},
  {1, 1, 0, 0},
  {0, 1, 0, 0},
  {0, 1, 1, 0},
  {0, 0, 1, 0},
  {0, 0, 1, 1},
  {0, 0, 0, 1},
  {1, 0, 0, 1}
};

struct Stepper {
  const uint8_t *pins;
  bool           reverse;
  volatile long  pos;
  volatile long  target;
  volatile bool  energized;
};

enum Weather { SUNNY = 0, CLOUDY = 1, RAINY = 2 };
const char *WEATHER_NAMES[] = {"sunny", "cloudy", "rainy"};

// Debug
ArduinoLEDMatrix matrix;
const uint8_t WEATHER_LETTERS[3][7] = {
  {0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110},  // S
  {0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110},  // C
  {0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001},  // R
};

const float SUN_DAYTIME_WPM2 = 50.0;
const float SUN_RATIO_SUNNY  = 0.6;
const int   FORECAST_CLEAR   = 8;

float latestTemp      = NAN;
float latestRain      = NAN;
float latestWindSpeed = NAN;
float latestWindDir   = NAN;
float latestRadiation = NAN;
float latestMaxSolar  = NAN;
float latestForecast  = NAN;

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.print("[WiFi] Connecting to ");
  Serial.println(WIFI_SSID);
  while (WiFi.begin(WIFI_SSID, WIFI_PASS) != WL_CONNECTED) {
    Serial.println("[WiFi] Failed, retrying in 5 s");
    delay(5000);
  }
  Serial.print("[WiFi] Connected, IP: ");
  Serial.println(WiFi.localIP());
}

void connectMqtt() {
  if (mqttClient.connected()) return;

  char clientId[32];
  snprintf(clientId, sizeof(clientId), "city-model-%lu", (unsigned long)random(0xFFFFFF));
  mqttClient.setId(clientId);

  Serial.print("[MQTT] Connecting to ");
  Serial.println(MQTT_BROKER);
  while (!mqttClient.connect(MQTT_BROKER, MQTT_PORT)) {
    Serial.print("[MQTT] Failed, error ");
    Serial.print(mqttClient.connectError());
    Serial.println(", retrying in 5 s");
    delay(5000);
    connectWiFi();
  }
  Serial.println("[MQTT] Connected");

  mqttClient.subscribe(TOPIC_TEMP);
  mqttClient.subscribe(TOPIC_RAIN);
  mqttClient.subscribe(TOPIC_WIND_SPD);
  mqttClient.subscribe(TOPIC_WIND_DIR);
  mqttClient.subscribe(TOPIC_RADIATION);
  mqttClient.subscribe(TOPIC_MAX_SOLAR);
  mqttClient.subscribe(TOPIC_FORECAST);
  Serial.println("[MQTT] Subscribed to temperature, rain, wind and solar topics");
}

void onMqttMessage(int) {
  String topic = mqttClient.messageTopic();

  char buf[32];
  int len = 0;
  while (mqttClient.available() && len < (int)sizeof(buf) - 1) {
    buf[len++] = (char)mqttClient.read();
  }
  buf[len] = '\0';
  while (mqttClient.available()) mqttClient.read();

  float value = atof(buf);
  if (topic == TOPIC_TEMP) latestTemp = value;
  else if (topic == TOPIC_RAIN) latestRain= value;
  else if (topic == TOPIC_WIND_SPD) latestWindSpeed = value;
  else if (topic == TOPIC_WIND_DIR) latestWindDir = value;
  else if (topic == TOPIC_RADIATION) latestRadiation = value;
  else if (topic == TOPIC_MAX_SOLAR) latestMaxSolar = value;
  else if (topic == TOPIC_FORECAST) latestForecast = value;
}

void showTemperature(float t) {
  tempStrip.clear();
  if (!isnan(t)) {
    float k = constrain((t - TEMP_MIN) / (TEMP_MAX - TEMP_MIN), 0.0, 1.0);
    uint32_t color = tempStrip.Color((uint8_t)(255 * k), 0, (uint8_t)(255 * (1.0 - k)));
    for (uint16_t i = 0; i < STRIP1_COUNT; i++) {
      if (t >= TEMP_MIN + i * TEMP_STEP) tempStrip.setPixelColor(i, color);
    }
  }
  tempStrip.show();
}

void showRain(float rate) {
  rainStrip.clear();
  if (!isnan(rate)) {
    for (uint16_t i = 0; i < STRIP2_COUNT; i++) {
      if (rate >= RAIN_STEPS[i]) rainStrip.setPixelColor(i, rainStrip.Color(RAIN_R, RAIN_G, RAIN_B));
    }
  }
  rainStrip.show();
}

uint8_t windSpeedToPwm(float kph) {
  if (isnan(kph) || kph < WIND_MIN_KPH) return 0;
  float k = constrain((kph - WIND_MIN_KPH) / (WIND_MAX_KPH - WIND_MIN_KPH), 0.0, 1.0);
  return (uint8_t)(FAN_MIN_PWM + k * (FAN_MAX_PWM - FAN_MIN_PWM));
}

void showWindSpeed(float kph) {
  analogWrite(N20_AIN1, windSpeedToPwm(kph));   // swap AIN1/AIN2 to reverse
  analogWrite(N20_AIN2, 0);
}

Stepper weatherStepper = {STEPPER_A, WEATHER_REVERSE, 0, 0, false};
Stepper windStepper = {STEPPER_B, WINDDIR_REVERSE, 0, 0, false};

FspTimer stepTimer;

void stepperRelease(Stepper &s) {
  for (int i = 0; i < 4; i++) digitalWrite(s.pins[i], LOW);
  s.energized = false;
}

void stepperTick(Stepper &s) {
  if (s.pos == s.target) {
    if (s.energized) stepperRelease(s);   // de-energize when idle to avoid heat
    return;
  }
  s.pos += (s.target > s.pos) ? 1 : -1;
  long p = s.reverse ? -s.pos : s.pos;
  int  idx = ((p % 8) + 8) % 8;
  for (int i = 0; i < 4; i++) digitalWrite(s.pins[i], HALF_STEP[idx][i]);
  s.energized = true;
}

void onStepTimer(timer_callback_args_t *) {
  stepperTick(weatherStepper);
  stepperTick(windStepper);
}

bool startStepTimer() {
  uint8_t type;
  int8_t  ch = FspTimer::get_available_timer(type);
  if (ch < 0) return false;
  if (!stepTimer.begin(TIMER_MODE_PERIODIC, type, ch, 1000000.0f / STEP_DELAY_US, 0.0f, onStepTimer)) return false;
  if (!stepTimer.setup_overflow_irq()) return false;
  if (!stepTimer.open()) return false;
  return stepTimer.start();
}

long degreesToSteps(float deg) {
  return lroundf(deg / 360.0f * STEPS_PER_REV);
}

// Sunny 0 deg, cloudy 120 deg, rainy 240 deg
void moveWeatherIndicator(Weather w) {
  weatherStepper.target = degreesToSteps(w * 120.0f);
}

// Stays within 0..360 deg of north, so the base never turns more than one full circle
void moveWindDirection(float deg) {
  static float lastDeg = NAN;
  if (isnan(deg)) return;
  if (!isnan(lastDeg)) {
    float diff = fabsf(deg - lastDeg);
    if (diff > 180.0f) diff = 360.0f - diff;
    if (diff < WIND_DIR_DEADBAND) return;
  }
  lastDeg = deg;

  float wrapped = fmodf(deg, 360.0f);
  if (wrapped < 0) wrapped += 360.0f;
  windStepper.target = degreesToSteps(wrapped) % STEPS_PER_REV;
}

// Treat the manually aligned power-on position as home: north and sunny
void homeSteppers() {
  windStepper.pos = windStepper.target = degreesToSteps(HOME_WIND_DEG);
  weatherStepper.pos = weatherStepper.target = degreesToSteps(SUNNY * 120.0f);
  stepperRelease(windStepper);
  stepperRelease(weatherStepper);
}

// Blank when weather is unknown
void showWeatherLetter(int w) {
  static int shown = -2;
  if (w == shown) return;
  shown = w;

  uint8_t frame[8][12] = {0};
  if (w >= 0) {
    for (uint8_t row = 0; row < 7; row++) {
      for (uint8_t col = 0; col < 5; col++) {
        if (WEATHER_LETTERS[w][row] & (0b10000 >> col)) frame[row + 1][col + 3] = 1;
      }
    }
  }
  matrix.renderBitmap(frame, 8, 12);
}

// Rain > 0 -> rainy; daytime -> radiation ratio; night -> forecast icon; -1 if unknown
int currentWeather() {
  if (!isnan(latestRain) && latestRain > 0) return RAINY;

  if (!isnan(latestMaxSolar) && !isnan(latestRadiation) && latestMaxSolar >= SUN_DAYTIME_WPM2) {
    return (latestRadiation / latestMaxSolar >= SUN_RATIO_SUNNY) ? SUNNY : CLOUDY;
  }
  if (!isnan(latestForecast)) {
    return ((int)latestForecast == FORECAST_CLEAR) ? SUNNY : CLOUDY;
  }
  if (!isnan(latestRain)) return CLOUDY;
  return -1;
}

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("City weather model starting");

  for (int i = 0; i < 4; i++) {
    pinMode(STEPPER_A[i], OUTPUT);
    pinMode(STEPPER_B[i], OUTPUT);
  }
  homeSteppers();

  // Init PWM before the step timer so they don't claim the same hardware timer
  pinMode(N20_AIN1, OUTPUT);
  pinMode(N20_AIN2, OUTPUT);
  analogWrite(N20_AIN1, 0);
  analogWrite(N20_AIN2, 0);

  tempStrip.begin();
  rainStrip.begin();
  tempStrip.setBrightness(BRIGHTNESS);
  rainStrip.setBrightness(BRIGHTNESS);
  matrix.begin();
  showWeatherLetter(-1);

  tempStrip.clear();
  tempStrip.show();
  rainStrip.clear();
  rainStrip.show();

  randomSeed(analogRead(A0) ^ micros());

  mqttClient.onMessage(onMqttMessage);
  connectWiFi();
  connectMqtt();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWiFi();
  if (!mqttClient.connected()) connectMqtt();

  mqttClient.poll();

  static unsigned long last = 0;
  if (millis() - last >= UPDATE_MS) {
    last = millis();

    showTemperature(latestTemp);
    showRain(latestRain);

    showWindSpeed(latestWindSpeed);
    moveWindDirection(latestWindDir);
    int w = currentWeather();
    if (w >= 0) moveWeatherIndicator((Weather)w);
    showWeatherLetter(w);

  }
}

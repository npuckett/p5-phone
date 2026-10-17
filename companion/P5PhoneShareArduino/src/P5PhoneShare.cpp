#include "P5PhoneShare.h"

// ESP32 core 3 and later checks the server against a list of trusted certificate
// authorities that comes with the core. Older cores (the Nano ESP32's own core 2)
// connect without checking.
#if defined(ESP32) && defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
#define P5PHONE_SHARE_USE_BUNDLE
extern const uint8_t rootca_crt_bundle_start[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t rootca_crt_bundle_end[] asm("_binary_x509_crt_bundle_end");
#endif

// ---------------------------------------------------------------------------
// The network part
// ---------------------------------------------------------------------------

P5PhoneShareArduinoTransport::P5PhoneShareArduinoTransport() : _tls(0), _plain(0), _active(0) {}

// The client objects live as long as the sketch does, so nothing deletes them.
P5PhoneShareArduinoTransport::~P5PhoneShareArduinoTransport() {
  close();
}

bool P5PhoneShareArduinoTransport::open(const char* host, uint16_t port, bool secure) {
  close();
  if (WiFi.status() != WL_CONNECTED) return false;
  if (secure) {
    // The client objects are made when they are first needed and then kept.
    if (!_tls) _tls = new P5PHONE_SHARE_TLS_CLIENT();
    if (!_tls) return false;
#if defined(ESP32) && defined(P5PHONE_SHARE_INSECURE)
    // Skips the check that the server is who it says it is. Only for testing.
    _tls->setInsecure();
#elif defined(P5PHONE_SHARE_USE_BUNDLE)
    _tls->setCACertBundle(rootca_crt_bundle_start, rootca_crt_bundle_end - rootca_crt_bundle_start);
#endif
    _active = _tls;
  } else {
    if (!_plain) _plain = new WiFiClient();
    if (!_plain) return false;
    _active = _plain;
  }
  if (!_active->connect(host, port)) {
    _active = 0;
    return false;
  }
  return true;
}

size_t P5PhoneShareArduinoTransport::write(const uint8_t* data, size_t len) {
  if (!_active) return 0;
  return _active->write(data, len);
}

int P5PhoneShareArduinoTransport::read(uint8_t* buf, size_t len) {
  if (!_active) return 0;
  // Ask first, the way Arduino's own examples do. It never waits for data.
  if (_active->available() <= 0) return 0;
  int n = _active->read(buf, len);
  return n > 0 ? n : 0;
}

bool P5PhoneShareArduinoTransport::isOpen() {
  return _active && _active->connected();
}

void P5PhoneShareArduinoTransport::close() {
  if (_active) {
    _active->stop();
    _active = 0;
  }
}

unsigned long P5PhoneShareArduinoTransport::now() { return millis(); }

void P5PhoneShareArduinoTransport::idle() { delay(1); }

// ---------------------------------------------------------------------------
// P5PhoneShare
// ---------------------------------------------------------------------------

static void serialLogger(const char* line) {
  Serial.print("[share] ");
  Serial.println(line);
}

P5PhoneShare::P5PhoneShare() : _lastWifiCheck(0), _lastWifiTry(0) {
  _ssid[0] = 0;
  _pass[0] = 0;
  setTransport(&_transport);
}

bool P5PhoneShare::joinWiFi(const char* ssid, const char* pass, unsigned long timeoutMs) {
  if (!ssid) return false;
  strncpy(_ssid, ssid, sizeof(_ssid) - 1);
  _ssid[sizeof(_ssid) - 1] = 0;
  strncpy(_pass, pass ? pass : "", sizeof(_pass) - 1);
  _pass[sizeof(_pass) - 1] = 0;

#if defined(ARDUINO_ARCH_RENESAS_UNO)
  if (WiFi.status() == WL_NO_MODULE) return false;  // the Wi-Fi chip did not answer
#endif

  unsigned long started = millis();
  if (_pass[0]) WiFi.begin(_ssid, _pass);
  else WiFi.begin(_ssid);
  while (WiFi.status() != WL_CONNECTED && millis() - started < timeoutMs) {
    delay(250);
  }
  if (WiFi.status() != WL_CONNECTED) return false;
  // The address can arrive a moment after the join.
  while (WiFi.localIP() == IPAddress(0, 0, 0, 0) && millis() - started < timeoutMs) {
    delay(100);
  }
  return WiFi.localIP() != IPAddress(0, 0, 0, 0);
}

bool P5PhoneShare::wifiConnected() { return WiFi.status() == WL_CONNECTED; }

bool P5PhoneShare::begin(const char* host, const char* room, const char* app) {
  setTransport(&_transport);
  return configure(host, room, app);
}

void P5PhoneShare::setDebug(bool on) { setLogger(on ? serialLogger : 0); }

// If the Wi-Fi drops, join again every 15 seconds.
void P5PhoneShare::keepWiFi() {
  if (!_ssid[0]) return;
  unsigned long now = millis();
  if (now - _lastWifiCheck < 2000) return;
  _lastWifiCheck = now;
  if (WiFi.status() == WL_CONNECTED) return;
  if (now - _lastWifiTry < 15000) return;
  _lastWifiTry = now;
  if (_pass[0]) WiFi.begin(_ssid, _pass);
  else WiFi.begin(_ssid);
}

void P5PhoneShare::loop() {
  keepWiFi();
  P5PhoneShareCore::loop();
}

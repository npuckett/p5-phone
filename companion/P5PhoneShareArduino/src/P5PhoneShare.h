#ifndef P5_PHONE_SHARE_H
#define P5_PHONE_SHARE_H

// P5PhoneShare: join a p5-phone Share room from an Arduino.
//
// The board connects OUT to your Share server over wss:// (a secure WebSocket),
// the same way a phone does. It then reads the room and writes its own values.
//
//   #include <P5PhoneShare.h>
//   P5PhoneShare share;
//
//   void setup() {
//     share.joinWiFi("network", "password");
//     share.begin("https://your-share-server.workers.dev", "my-room");
//   }
//   void loop() {
//     share.loop();                          // always call this
//     share.setMe("value", analogRead(A0));  // the board's own value
//     float tilt = share.sharedNumber("average.x");   // read the room
//   }
//
// Boards: Arduino UNO R4 WiFi (the one tested for), and ESP32 boards.

#include <Arduino.h>
#include "P5PhoneShareCore.h"

#if defined(ARDUINO_ARCH_RENESAS_UNO)
#include <WiFiS3.h>
#define P5PHONE_SHARE_TLS_CLIENT WiFiSSLClient
#elif defined(ESP32)
#include <WiFi.h>
#include <WiFiClientSecure.h>
#define P5PHONE_SHARE_TLS_CLIENT WiFiClientSecure
#else
#error "P5PhoneShare supports the Arduino UNO R4 WiFi and ESP32 boards."
#endif

// The network part, for a board. It opens a TLS connection (or a plain one for http://).
class P5PhoneShareArduinoTransport : public P5PhoneShareTransport {
 public:
  P5PhoneShareArduinoTransport();
  ~P5PhoneShareArduinoTransport();
  bool open(const char* host, uint16_t port, bool secure);
  size_t write(const uint8_t* data, size_t len);
  int read(uint8_t* buf, size_t len);
  bool isOpen();
  void close();
  unsigned long now();
  void idle();

 private:
  P5PHONE_SHARE_TLS_CLIENT* _tls;
  WiFiClient* _plain;
  Client* _active;
};

class P5PhoneShare : public P5PhoneShareCore {
 public:
  P5PhoneShare();

  // Join your Wi-Fi network. It waits until the board has an address, or until
  // timeoutMs has passed. Returns true when the board is on the network. Leave
  // pass as "" for an open network. If Wi-Fi drops later, loop() joins again.
  bool joinWiFi(const char* ssid, const char* pass = "", unsigned long timeoutMs = 20000);

  // Set up the room. host is the address that "npx wrangler deploy" printed, such
  // as https://p5-phone-share.your-name.workers.dev. room is the room name your
  // phones use. app is the app name if your phone sketches set one (the default is
  // "default"). The board joins when loop() runs.
  bool begin(const char* host, const char* room, const char* app = "default");

  // Call this every time round loop().
  void loop();
  void update() { loop(); }

  // Print what the library is doing to Serial. Call Serial.begin() first.
  void setDebug(bool on);

  bool wifiConnected();

 private:
  void keepWiFi();
  P5PhoneShareArduinoTransport _transport;
  char _ssid[33];
  char _pass[64];
  unsigned long _lastWifiCheck;
  unsigned long _lastWifiTry;
};

#endif

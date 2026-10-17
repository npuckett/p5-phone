/*
 * 03_ShareSensor: send a sensor to a room, so phones and a projector can read it.
 *
 * The board reads analog pin A0 and writes it to its own me object as
 * me.value, from 0 to 1023. Every page in the room sees it, about ten times a
 * second, and only when it changes.
 *
 * Wiring:
 *   - A potentiometer. The outer legs go to 3V3 and GND. The middle leg goes to A0.
 *     Or use any analog sensor, like a light sensor.
 *   - Optional: a button between D2 and GND. A press sends an event.
 *
 * On a phone or projector page (p5-phone), in the same room:
 *
 *   shareSetup({ host: 'https://your-share-server.workers.dev', room: 'sensor' });
 *
 *   function draw() {
 *     for (const g of guests) {
 *       if (g.role === 'board') {
 *         background(g.value / 4);          // 0 to 255
 *         circle(width / 2, height / 2, g.value);
 *       }
 *     }
 *   }
 *
 *   function shareEvent(name) {
 *     if (name === 'press') { // the button was pressed
 *     }
 *   }
 *
 * Start a page in the room before you start the board. The first one into an
 * empty room sets up the shared object.
 *
 * What to try:
 *   - Add a second value. share.setMe("tilt", ...) shows up as g.tilt.
 *   - Change the room name here and in the page.
 */

#include <P5PhoneShare.h>
#include "arduino_secrets.h"

const char* ROOM = "sensor";
const int SENSOR_PIN = A0;
const int BUTTON_PIN = 2;

P5PhoneShare share;
bool wasDown = false;

void setup() {
  Serial.begin(115200);
  delay(1500);
  pinMode(BUTTON_PIN, INPUT_PULLUP);

  Serial.print("Joining Wi-Fi ");
  Serial.println(SECRET_SSID);
  if (!share.joinWiFi(SECRET_SSID, SECRET_PASS)) {
    Serial.println("Could not join Wi-Fi yet. The board will keep trying.");
  }
  share.setDebug(true);
  share.setMe("name", "sensor");  // shows up as g.name on the pages
  if (!share.begin(SECRET_SHARE_HOST, ROOM)) {
    Serial.print("begin() failed: ");
    Serial.println(share.lastError());
  }
}

void loop() {
  share.loop();  // always call this

  // setMe sends at most ten times a second, and only when the value changes.
  // It is safe to call it every time round loop().
  share.setMe("value", analogRead(SENSOR_PIN));

  // A button press goes to the room as an event.
  bool down = digitalRead(BUTTON_PIN) == LOW;
  if (down && !wasDown) {
    share.emit("press");
  }
  wasDown = down;
}

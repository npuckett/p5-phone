/*
 * 01_ShareJoin: join a Share room and print what is in it.
 *
 * The board joins the same room as your phones and your projector page. It
 * prints a line every second. Open the Serial Monitor at 115200 to read it.
 *
 * What you need:
 *   - A Share server (see "Your Own Share Server"). Its address goes in
 *     arduino_secrets.h, with your Wi-Fi name and password.
 *   - A page that has joined the same room. Any p5-phone sketch that calls
 *     shareSetup() with the same room name will do.
 *
 * What to try:
 *   - Open a phone page in the room. The phone count goes up by one.
 *   - Close it. The count goes down.
 *   - Unplug your router, or turn off your hotspot. The board says it left the
 *     room and tries again by itself.
 *
 * The board shows up in everyone else's guests list. Its me.role is "board".
 * A phone sketch can leave it out with: guests.filter(g => g.role !== 'board')
 */

#include <P5PhoneShare.h>
#include "arduino_secrets.h"

// The room your phones join. This must match the room name in their sketch.
const char* ROOM = "crowd-tilt";

P5PhoneShare share;

// These run inside share.loop() when something happens.
void joined() {
  Serial.println("Joined the room.");
}

void left() {
  Serial.println("Left the room. Trying again.");
}

void gotEvent(const char* name, float value) {
  Serial.print("Event ");
  Serial.print(name);
  Serial.print(" with value ");
  Serial.println(value);
}

void setup() {
  Serial.begin(115200);
  delay(1500);

  Serial.print("Joining Wi-Fi ");
  Serial.println(SECRET_SSID);
  if (share.joinWiFi(SECRET_SSID, SECRET_PASS)) {
    Serial.println("Wi-Fi is on.");
  } else {
    Serial.println("Could not join Wi-Fi yet. The board will keep trying.");
  }

  share.setDebug(true);  // print what the library is doing
  share.onConnect(joined);
  share.onDisconnect(left);
  share.onEvent(gotEvent);
  if (!share.begin(SECRET_SHARE_HOST, ROOM)) {
    Serial.print("begin() failed: ");
    Serial.println(share.lastError());
  }
}

void loop() {
  share.loop();  // always call this

  static unsigned long last = 0;
  if (millis() - last >= 1000) {
    last = millis();
    Serial.print("status: ");
    Serial.print(share.status());
    Serial.print("   guests: ");
    Serial.print(share.guestCount());
    Serial.print("   phones: ");
    Serial.print(share.phoneCount());
    Serial.print("   host: ");
    Serial.print(share.isHost() ? "yes" : "no");
    Serial.print("   messages in: ");
    Serial.println(share.messagesReceived());
  }
}

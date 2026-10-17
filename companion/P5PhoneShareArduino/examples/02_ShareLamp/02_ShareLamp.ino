/*
 * 02_ShareLamp: The Class Lamp, with the board on the network itself.
 *
 * The whole class tilts their phones. The lamp follows the average. Tilt right
 * together and the lamp gets brighter. Tilt left together and it dims. If half
 * the class tilts each way, the lamp stays in the middle.
 *
 * This is Level 3 of Talking to Things. The board joins the room by itself over
 * Wi-Fi. No laptop and no Bluetooth are needed.
 *
 * Wiring:
 *   - An LED and a 220 ohm resistor on pin D9.
 *     Long leg to D9. Short leg through the resistor to GND.
 *
 * The room is the Crowd Tilt example from Class 11 (class-11/01-crowd-tilt).
 *   - Each phone writes me.x and me.y, from -1 to 1, about ten times a second.
 *     Its me.role is "phone".
 *   - The projector page adds them up and writes shared.average = { x, y, n }
 *     about five times a second. n is the number of phones.
 * The lamp reads shared.average. If the projector page is not open, the lamp
 * averages the phones itself.
 *
 * Start the projector page before you start the board. The first one into an
 * empty room sets up the shared object.
 *
 * What to try:
 *   - Change which way the lamp follows. Use (1 - x) to flip it.
 *   - Use y for something too. Add a second LED on D10 and give it y.
 *   - Change EASE. A smaller number makes the lamp slower to move.
 */

#include <P5PhoneShare.h>
#include "arduino_secrets.h"

const char* ROOM = "crowd-tilt";  // the Crowd Tilt room
const int LAMP_PIN = 9;           // any pin that can do PWM
const float EASE = 0.15f;         // how much of the way to go each 50 ms

P5PhoneShare share;
float lamp = 0;  // what the lamp shows now, from 0 to 1

void setup() {
  Serial.begin(115200);
  delay(1500);
  pinMode(LAMP_PIN, OUTPUT);

  Serial.print("Joining Wi-Fi ");
  Serial.println(SECRET_SSID);
  if (!share.joinWiFi(SECRET_SSID, SECRET_PASS)) {
    Serial.println("Could not join Wi-Fi yet. The board will keep trying.");
  }
  share.setDebug(true);
  if (!share.begin(SECRET_SHARE_HOST, ROOM)) {
    Serial.print("begin() failed: ");
    Serial.println(share.lastError());
  }
}

void loop() {
  share.loop();  // always call this

  // 1. Read the class. x is tilt left to right, from -1 to 1.
  float x = 0;
  int phones = 0;
  if (share.hasShared("average.n")) {
    // The projector page has added the phones up for us.
    x = share.sharedNumber("average.x");
    phones = (int)share.sharedNumber("average.n");
  } else {
    // No projector page. Add them up here.
    x = share.averageGuests("x", 0, "phone");
    phones = share.phoneCount("phone");
  }

  // 2. Turn it into a brightness. -1 is dark and 1 is full. Nobody there: dark.
  float target = 0;
  if (share.connected() && phones > 0) {
    target = (x + 1.0f) / 2.0f;
  }

  // 3. Ease towards it, so the lamp glides.
  static unsigned long last = 0;
  unsigned long now = millis();
  float steps = (now - last) / 50.0f;
  last = now;
  float amount = EASE * steps;
  if (amount > 1) amount = 1;
  lamp += (target - lamp) * amount;
  analogWrite(LAMP_PIN, (int)(lamp * 255));

  // Print once a second.
  static unsigned long lastPrint = 0;
  if (now - lastPrint >= 1000) {
    lastPrint = now;
    Serial.print(share.status());
    Serial.print("   phones ");
    Serial.print(phones);
    Serial.print("   average x ");
    Serial.print(x);
    Serial.print("   lamp ");
    Serial.println(lamp);
  }
}

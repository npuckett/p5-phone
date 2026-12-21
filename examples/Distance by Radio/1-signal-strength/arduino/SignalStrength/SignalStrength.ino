/*
 * Example 1: Signal Strength (the board side)
 *
 * One board for each person, up to five in a group. Every board sends a short
 * radio message five times a second, over ESP-NOW. Every board in the group hears
 * the others and measures how strong each one is. That strength is called RSSI.
 * The closer two boards are, the stronger it is.
 * Each board tells its own phone the strength of every other board in the group.
 *
 * Why not Bluetooth signal strength? Bluetooth has to scan the
 * whole room, and in a full room the scan can hang. ESP-NOW does not scan. A board only
 * gets messages on its channel, and this sketch keeps only the ones from its group.
 *
 * RSSI is a negative number, in dBm:
 *   about -30   the boards are touching
 *   about -50   an arm's length apart
 *   about -70   across a room
 * It jumps around. Hands, bodies and walls all change it. A body between two boards
 * can make them look metres further apart. So the sketch smooths it.
 *
 * The p5 sketch that goes with it:
 *   https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/1-signal-strength/
 *
 * BEFORE YOU UPLOAD
 *   BOARD_NUMBER  your own number, three digits. The same number goes in your p5 sketch.
 *   GROUP         your group's number, from 1 to 99. Every board in the group uses the same one.
 *   CHANNEL       the radio channel. Every board in the group uses the same one.
 *   POWER         leave it at full, unless the board keeps losing its partner.
 *
 * WIRING: nothing. The board's own radio does the work.
 *
 * Board: ESP32-C3 SuperMini. In the Arduino IDE: Tools > Board > esp32 > Nologo ESP32C3 Super Mini.
 * (Install "esp32 by Espressif Systems" in the Boards Manager first, version 3.3 or later.)
 * Libraries: none to install. WiFi, ESP-NOW and BLE come with the esp32 boards.
 * Serial Monitor: 115200 baud. It prints what this board hears once a second.
 */

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <BLEServer.h>
#include <BLEDevice.h>

// 1. YOUR NUMBER, YOUR GROUP, THE CHANNEL AND THE POWER
#define BOARD_NUMBER "910"
const int GROUP = 1;
const int CHANNEL = 1;              // 1, 6 or 11. Board Check (example 0) shows which is quietest
// How loud the radio is. Every board uses the same, so their signal strengths compare.
// Full power. At 8.5 dBm, two boards a metre apart lost half their messages.
// Some SuperMinis lose Wi-Fi at full power. If this board keeps losing its partner, try WIFI_POWER_8_5dBm
const wifi_power_t POWER = WIFI_POWER_19_5dBm;

// 2. THE FEEL
const float SMOOTHING = 0.2;        // 0.1 is slow and steady. 0.5 is fast and jumpy
const int SEND_EVERY_MS = 200;      // send this board's message five times a second
const int LOST_AFTER_MS = 3000;     // no message for this long means that board is gone
const bool TELL_MY_PHONE = true;    // false: no Bluetooth. Use this with the laptop (example 3)

// 3. THE MESSAGE
// Every board sends the same message: who it is, and what it hears.
// Example 2 (Time of Flight) sends the same message, so the gateway in example 3 reads both.
// Only the first part is used here. Don't change it, or the boards can't read each other.
const int MAX_PARTNERS = 4;         // a group of five: you and four others
const uint16_t NO_DISTANCE = 0xFFFF;

struct Heard {
  uint16_t board;   // the board this one hears
  int8_t rssi;      // how strong, in dBm, smoothed
  uint16_t cm;      // how far, in cm. Example 2 measures it. Here it is always NO_DISTANCE
} __attribute__((packed));

struct Message {
  char tag[2];      // 'D' '1': a message from this set of examples. Anything else is ignored
  uint8_t group;
  uint16_t board;
  uint32_t clock;   // used by example 2
  uint8_t ap[6];    // used by example 2
  uint8_t count;    // how many of heard[] are filled in
  Heard heard[MAX_PARTNERS];
} __attribute__((packed));

// what this board knows about each partner
struct Partner {
  uint16_t board;   // 0 means this place is empty
  float rssi;       // smoothed
  unsigned long lastHeard;
};
Partner partners[MAX_PARTNERS];

// the radio hands messages over in a queue. loop() takes them out
struct Arrival {
  Message message;
  int rssi;
};
QueueHandle_t arrivals;

const uint8_t EVERYONE[6] = { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF };
const int MY_NUMBER = atoi(BOARD_NUMBER);

unsigned long lastSend = 0;
unsigned long lastPhone = 0;
unsigned long lastPrint = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  light(false);

  // 4. START THE RADIO ON THE CLASS CHANNEL
  arrivals = xQueueCreate(16, sizeof(Arrival));
  WiFi.mode(WIFI_STA);
  WiFi.setTxPower(POWER);   // the same strength on every board, so their RSSI compares
  WiFi.setChannel(CHANNEL);

  // 5. START ESP-NOW. onMessage() runs each time a message arrives
  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW did not start. Press RESET.");
    while (true) delay(1000);
  }
  esp_now_register_recv_cb(onMessage);
  esp_now_peer_info_t everyone = {};
  memcpy(everyone.peer_addr, EVERYONE, 6);
  everyone.channel = 0;             // 0 means the channel the radio is on
  everyone.ifidx = WIFI_IF_STA;
  esp_now_add_peer(&everyone);

  // 6. START BLUETOOTH, so your phone can connect
  if (TELL_MY_PHONE) startBluetooth();

  Serial.println("Board-" BOARD_NUMBER " in group " + String(GROUP) + " on channel " + String(CHANNEL));
}

void loop() {
  // 7. TAKE OUT EVERY MESSAGE THAT ARRIVED
  Arrival a;
  while (xQueueReceive(arrivals, &a, 0) == pdTRUE) {
    if (a.message.group != GROUP || a.message.board == MY_NUMBER) continue;
    Partner *p = findPartner(a.message.board);
    if (p == NULL) continue;        // the group is full
    if (p->lastHeard == 0 || millis() - p->lastHeard > LOST_AFTER_MS) {
      p->rssi = a.rssi;             // the first message, or the first after a gap: start from it
    } else {
      p->rssi = p->rssi + (a.rssi - p->rssi) * SMOOTHING;
    }
    p->lastHeard = millis();
  }

  // a board that has gone quiet is forgotten
  bool hearsSomeone = false;
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == 0) continue;
    if (millis() - partners[i].lastHeard > LOST_AFTER_MS) {
      partners[i].board = 0;
    } else {
      hearsSomeone = true;
    }
  }
  light(hearsSomeone);   // the light is on while this board hears its group

  // 8. SEND THIS BOARD'S MESSAGE: who it is and what it hears. A little early or late each time,
  // so the boards in a group don't all send at the same moment
  if (millis() - lastSend >= SEND_EVERY_MS) {
    lastSend = millis() - random(0, 40);
    Message m = makeMessage();
    esp_now_send(EVERYONE, (uint8_t *)&m, sizeof(m));
  }

  // 9. TELL THE PHONE, five times a second
  if (TELL_MY_PHONE && millis() - lastPhone >= 200) {
    lastPhone = millis();
    tellThePhone();
  }

  // and print it once a second
  if (millis() - lastPrint >= 1000) {
    lastPrint = millis();
    printWhatIHear();
  }
}

// The radio calls this for every ESP-NOW message on the channel, from any group.
// It runs in the radio's own task, so it only checks the message and queues it
void onMessage(const esp_now_recv_info_t *info, const uint8_t *data, int length) {
  if (length != sizeof(Message) || data[0] != 'D' || data[1] != '1') return;
  Arrival a;
  memcpy(&a.message, data, sizeof(Message));
  a.rssi = info->rx_ctrl->rssi;     // how strong this message was when it arrived
  xQueueSend(arrivals, &a, 0);
}

// the place for this board, or a free place for a new one
Partner *findPartner(uint16_t board) {
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == board) return &partners[i];
  }
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == 0) {
      partners[i].board = board;
      partners[i].lastHeard = 0;
      return &partners[i];
    }
  }
  return NULL;
}

Message makeMessage() {
  Message m = {};
  m.tag[0] = 'D';
  m.tag[1] = '1';
  m.group = GROUP;
  m.board = MY_NUMBER;
  m.clock = millis();
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == 0) continue;
    Heard &h = m.heard[m.count];
    h.board = partners[i].board;
    h.rssi = (int8_t)round(partners[i].rssi);
    h.cm = NO_DISTANCE;
    m.count++;
  }
  return m;
}

void printWhatIHear() {
  Serial.print("Board-" BOARD_NUMBER " hears");
  int heard = 0;
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == 0) continue;
    Serial.printf("   %03d: %d dBm", partners[i].board, (int)round(partners[i].rssi));
    heard++;
  }
  if (heard == 0) Serial.print(" nobody in group " + String(GROUP) + " yet");
  if (TELL_MY_PHONE) Serial.print(phoneConnected() ? "   (phone connected)" : "   (no phone)");
  Serial.println();
}

// You don't need to change anything below.

// The SuperMini's blue light is on when its pin is LOW
void light(bool on) {
  digitalWrite(LED_BUILTIN, on ? LOW : HIGH);
}

// Bluetooth: the service is 19b10000-...-d104768a1 and your number.
// One characteristic, 19b10005-...-d104768a1 and your number, holds the partners:
// five bytes for each one. Two for its number, one for its RSSI, two for its distance in cm.
// Four partners make 20 bytes, which is what one Bluetooth message can carry.
BLEServer *phone = NULL;
BLECharacteristic *partnersCharacteristic;
bool phoneWasConnected = false;

void startBluetooth() {
  BLEDevice::init("Board-" BOARD_NUMBER);
  phone = BLEDevice::createServer();
  BLEService *service = phone->createService("19b10000-e8f2-537e-4f6c-d104768a1" BOARD_NUMBER);
  partnersCharacteristic = service->createCharacteristic("19b10005-e8f2-537e-4f6c-d104768a1" BOARD_NUMBER,
                                                         BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  service->start();
  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID("19b10000-e8f2-537e-4f6c-d104768a1" BOARD_NUMBER);
  advertising->setScanResponse(true);   // the name goes in the scan response. The address fills the advert
  BLEDevice::startAdvertising();
}

void tellThePhone() {
  uint8_t bytes[MAX_PARTNERS * 5];
  int length = 0;
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == 0) continue;
    int8_t rssi = (int8_t)round(partners[i].rssi);
    bytes[length++] = partners[i].board & 0xFF;
    bytes[length++] = partners[i].board >> 8;
    bytes[length++] = (uint8_t)rssi;
    bytes[length++] = NO_DISTANCE & 0xFF;
    bytes[length++] = NO_DISTANCE >> 8;
  }
  partnersCharacteristic->setValue(bytes, length);

  // a board stops advertising when a phone connects. When the phone leaves, start again
  bool connected = phoneConnected();
  if (connected) partnersCharacteristic->notify();
  if (!connected && phoneWasConnected) BLEDevice::startAdvertising();
  phoneWasConnected = connected;
}

bool phoneConnected() {
  return phone != NULL && phone->getConnectedCount() > 0;
}

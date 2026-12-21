/*
 * Example 2: Time of Flight (the board side)
 *
 * One board for each person, up to five in a group. Two boards measure the distance
 * between them by timing a radio message there and back. Radio travels about 30 cm in a
 * billionth of a second, so the boards time it to a fraction of that. Wi-Fi calls this
 * FTM, Fine Timing Measurement.
 * Each board tells its own phone how far away every other board in the group is, in cm.
 *
 * Signal strength (example 1) guesses distance from how loud a message is. A body or a
 * hand makes it quieter, so the guess jumps by metres. Time of flight measures the time
 * instead. A body still adds some, because the message has to go round it, but much less.
 *
 * How it works:
 *   Every board runs a small hidden Wi-Fi network that answers timing requests.
 *   Every board sends a short ESP-NOW message five times a second, as in example 1.
 *   It says who the board is, the address of its network, and the distances it measured.
 *   The boards take turns. In each turn, the group splits into pairs. In each pair, one
 *   board times its partner. The next time they meet, the other one times. Turns are
 *   SLOT_MS long, so with five boards every pair is measured about every two and a half seconds.
 *   Two boards alone are measured every turn.
 *   To take turns, the boards share a clock. They all follow the board with the lowest number.
 *
 * The p5 sketch that goes with it:
 *   https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/2-time-of-flight/
 *
 * BEFORE YOU UPLOAD
 *   BOARD_NUMBER  your own number, three digits. The same number goes in your p5 sketch.
 *   GROUP         your group's number, from 1 to 99. Every board in the group uses the same one.
 *   CHANNEL       the radio channel. Every board in the group uses the same one.
 *   POWER         leave it at full, unless the board keeps losing its partner.
 *   OFFSET_CM     the calibration. Every board reads too far, sometimes by many metres.
 *                 To find how much: put two boards exactly 1 m apart, nothing between them, and
 *                 wait 15 seconds. The Serial Monitor shows the distance. OFFSET_CM is that
 *                 distance in cm, minus 100. Do it with each partner. If one pair reads quite
 *                 differently, give that partner its own number in PARTNER_OFFSETS.
 *                 Or calibrate on the laptop instead (example 3).
 *
 * WIRING: nothing. The board's own radio does the work.
 *
 * Board: ESP32-C3 SuperMini. In the Arduino IDE: Tools > Board > esp32 > Nologo ESP32C3 Super Mini.
 * (Install "esp32 by Espressif Systems" in the Boards Manager first, version 3.3 or later.)
 * The ESP32-C3, -S2, -S3 and -C6 can do FTM. The first ESP32 and the UNO R4 WiFi can't.
 * Libraries: none to install. WiFi, ESP-NOW and BLE come with the esp32 boards.
 * Serial Monitor: 115200 baud. It prints the distances once a second.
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

// 2. THE CALIBRATION, in cm. Taken off every distance this board measures
const int OFFSET_CM = 0;
// a partner that needs its own number. For example { 911, 2250 } takes 2250 cm off partner 911
struct Offset {
  int board;
  int cm;
};
const Offset PARTNER_OFFSETS[] = {
  { 0, 0 },
};

// 3. THE FEEL
const int SLOT_MS = 500;            // one turn. A timing takes about 0.3 to 0.45 seconds
const int KEEP = 3;                 // each distance is the middle of the last 3 measurements
const int SEND_EVERY_MS = 200;      // send this board's message five times a second
const int LOST_AFTER_MS = 3000;     // no message for this long means that board is gone
const bool TELL_MY_PHONE = true;    // false: no Bluetooth. Use this with the laptop (example 3)

// 4. THE TIMING REQUEST. 16 frames, in bursts 200 ms apart. See the Wi-Fi FTM docs to change these
const uint8_t FRAMES = 16;
const uint16_t BURST_PERIOD = 2;    // in tenths of a second

// 5. THE MESSAGE
// Every board sends the same message as in example 1. Here every part is used.
// Don't change it, or the boards can't read each other.
const int MAX_PARTNERS = 4;         // a group of five: you and four others
const uint16_t NO_DISTANCE = 0xFFFF;

struct Heard {
  uint16_t board;   // the board this one hears
  int8_t rssi;      // how strong, in dBm, smoothed
  uint16_t cm;      // how far, in cm, as this board measured it. NO_DISTANCE before the first
} __attribute__((packed));

struct Message {
  char tag[2];      // 'D' '1': a message from this set of examples. Anything else is ignored
  uint8_t group;
  uint16_t board;
  uint32_t clock;   // the group's clock, in ms. Everyone follows the lowest board number
  uint8_t ap[6];    // the address of this board's timing network
  uint8_t count;    // how many of heard[] are filled in
  Heard heard[MAX_PARTNERS];
} __attribute__((packed));

// what this board knows about each partner
struct Partner {
  uint16_t board;            // 0 means this place is empty
  uint8_t ap[6];             // where to send timing requests
  float rssi;                // smoothed, from its messages
  unsigned long lastHeard;
  int samples[KEEP];         // the last few distances this board measured, in cm
  int sampleCount;
  unsigned long lastMeasured;
  int theirCm;               // the distance the partner measured to this board
  unsigned long theirAt;
  int tries;                 // turns since the last print, and how many worked
  int worked;
};
Partner partners[MAX_PARTNERS];

// the radio hands messages and timing results over in queues. loop() takes them out
struct Arrival {
  Message message;
  int rssi;
};
struct Timing {
  uint8_t ap[6];
  bool ok;
  int cm;
};
QueueHandle_t arrivals;
QueueHandle_t timings;

const uint8_t EVERYONE[6] = { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF };
const int MY_NUMBER = atoi(BOARD_NUMBER);

long clockOffset = 0;        // the group's clock is millis() + clockOffset
long lastSlot = -1;
bool timing = false;         // a timing request is out
unsigned long timingSince = 0;
Partner *timingWho = NULL;   // the partner being timed
unsigned long timingTotal = 0;   // how long the requests took, to print
int timingCount = 0;
unsigned long lastSend = 0;
unsigned long lastPhone = 0;
unsigned long lastPrint = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  light(false);
  arrivals = xQueueCreate(16, sizeof(Arrival));
  timings = xQueueCreate(4, sizeof(Timing));

  // 6. START THE TIMING NETWORK ON THE CLASS CHANNEL
  // Hidden, with a password nobody needs: it only answers timing requests
  WiFi.mode(WIFI_AP_STA);
  WiFi.setTxPower(POWER);
  WiFi.onEvent(onTiming, ARDUINO_EVENT_WIFI_FTM_REPORT);
  WiFi.softAP("ftm-" BOARD_NUMBER, "only-for-timing", CHANNEL, 1, 1, true);   // the last true: answer timing requests
  fewerBeacons();

  // 7. START ESP-NOW. onMessage() runs each time a message arrives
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

  // 8. START BLUETOOTH, so your phone can connect
  if (TELL_MY_PHONE) startBluetooth();

  Serial.println("Board-" BOARD_NUMBER " in group " + String(GROUP) + " on channel " + String(CHANNEL));
}

void loop() {
  // 9. TAKE OUT EVERY MESSAGE THAT ARRIVED
  Arrival a;
  while (xQueueReceive(arrivals, &a, 0) == pdTRUE) {
    hear(a.message, a.rssi);
  }

  // 10. TAKE OUT EVERY TIMING RESULT
  Timing t;
  while (xQueueReceive(timings, &t, 0) == pdTRUE) {
    if (!timing) continue;          // a late answer to a request already given up
    timing = false;
    timingTotal += millis() - timingSince;
    timingCount++;
    Partner *p = partnerWithAp(t.ap);
    if (p == NULL) continue;
    p->tries++;
    if (t.ok) {
      addSample(p, max(0, t.cm - offsetFor(p->board)));
      p->worked++;
    }
  }
  // a request that never came back is given up
  if (timing && millis() - timingSince > 3000) {
    esp_wifi_ftm_end_session();
    timing = false;
    timingWho->tries++;             // a turn that didn't work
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

  // 11. A NEW TURN? If it is this board's turn, time its partner for this turn
  long slot = groupClock() / SLOT_MS;
  if (slot != lastSlot) {
    lastSlot = slot;
    Partner *p = partnerThisTurn(slot);
    if (p != NULL && !timing) {
      if (WiFi.initiateFTM(FRAMES, BURST_PERIOD, CHANNEL, p->ap)) {
        timing = true;
        timingSince = millis();
        timingWho = p;
      } else {
        p->tries++;                 // the request didn't go out: a turn that didn't work
      }
    }
  }

  // 12. SEND THIS BOARD'S MESSAGE: who it is, its network, and what it measured
  if (millis() - lastSend >= SEND_EVERY_MS) {
    lastSend = millis() - random(0, 40);   // a little early or late, so the boards don't all send at once
    Message m = makeMessage();
    esp_now_send(EVERYONE, (uint8_t *)&m, sizeof(m));
  }

  // 13. TELL THE PHONE, five times a second
  if (TELL_MY_PHONE && millis() - lastPhone >= 200) {
    lastPhone = millis();
    tellThePhone();
  }

  // and print it once a second
  if (millis() - lastPrint >= 1000) {
    lastPrint = millis();
    printWhatIMeasure();
  }
}

// a message from another board
void hear(Message &m, int rssi) {
  if (m.group != GROUP || m.board == MY_NUMBER) return;
  Partner *p = findPartner(m.board);
  if (p == NULL) return;            // the group is full
  if (p->lastHeard == 0 || millis() - p->lastHeard > LOST_AFTER_MS) {
    p->rssi = rssi;
  } else {
    p->rssi = p->rssi + (rssi - p->rssi) * 0.2;
  }
  p->lastHeard = millis();
  memcpy(p->ap, m.ap, 6);

  // what it measured to this board
  for (int i = 0; i < m.count && i < MAX_PARTNERS; i++) {
    if (m.heard[i].board == MY_NUMBER && m.heard[i].cm != NO_DISTANCE) {
      p->theirCm = m.heard[i].cm;
      p->theirAt = millis();
    }
  }

  // the board with the lowest number keeps the clock
  if (m.board == lowestInGroup()) {
    clockOffset = (long)m.clock - (long)millis();
  }
}

// The distance to a partner, in cm: what this board measured and what the partner measured,
// averaged. -1 means no distance yet
int distanceTo(Partner *p) {
  int mine = (p->sampleCount > 0 && millis() - p->lastMeasured < 10000) ? middleSample(p) : -1;
  int theirs = (p->theirAt > 0 && millis() - p->theirAt < LOST_AFTER_MS) ? p->theirCm : -1;
  if (mine >= 0 && theirs >= 0) return (mine + theirs) / 2;
  if (mine >= 0) return mine;
  return theirs;
}

Message makeMessage() {
  Message m = {};
  m.tag[0] = 'D';
  m.tag[1] = '1';
  m.group = GROUP;
  m.board = MY_NUMBER;
  m.clock = groupClock();
  WiFi.softAPmacAddress(m.ap);
  for (int i = 0; i < MAX_PARTNERS; i++) {
    Partner *p = &partners[i];
    if (p->board == 0) continue;
    Heard &h = m.heard[m.count];
    h.board = p->board;
    h.rssi = (int8_t)round(p->rssi);
    // only what this board measured itself. The partner averages it with its own
    bool fresh = p->sampleCount > 0 && millis() - p->lastMeasured < 10000;
    h.cm = fresh ? middleSample(p) : NO_DISTANCE;
    m.count++;
  }
  return m;
}

void printWhatIMeasure() {
  Serial.print("Board-" BOARD_NUMBER);
  int heard = 0;
  for (int i = 0; i < MAX_PARTNERS; i++) {
    Partner *p = &partners[i];
    if (p->board == 0) continue;
    int cm = distanceTo(p);
    if (cm >= 0) {
      Serial.printf("   %03d: %d.%02d m", p->board, cm / 100, cm % 100);
    } else {
      Serial.printf("   %03d: no distance yet", p->board);
    }
    Serial.printf(" (%d dBm, %d of %d turns worked)", (int)round(p->rssi), p->worked, p->tries);
    p->tries = 0;
    p->worked = 0;
    heard++;
  }
  if (heard == 0) Serial.print("   nobody in group " + String(GROUP) + " yet");
  if (timingCount > 0) Serial.printf("   a timing takes %lu ms", timingTotal / timingCount);
  timingTotal = 0;
  timingCount = 0;
  Serial.println();
}

// You don't need to change anything below.

// The radio calls this for every ESP-NOW message on the channel, from any group.
// It runs in the radio's own task, so it only checks the message and queues it
void onMessage(const esp_now_recv_info_t *info, const uint8_t *data, int length) {
  if (length != sizeof(Message) || data[0] != 'D' || data[1] != '1') return;
  Arrival a;
  memcpy(&a.message, data, sizeof(Message));
  a.rssi = info->rx_ctrl->rssi;
  xQueueSend(arrivals, &a, 0);
}

// The radio calls this when a timing request is done. It also runs in the radio's task
void onTiming(arduino_event_t *event) {
  wifi_event_ftm_report_t *report = &event->event_info.wifi_ftm_report;
  Timing t;
  memcpy(t.ap, report->peer_mac, 6);
  t.ok = report->status == FTM_STATUS_SUCCESS;
  t.cm = report->dist_est;
  esp_wifi_ftm_get_report(NULL, 0);   // frees the frame-by-frame report, which this sketch doesn't use
  xQueueSend(timings, &t, 0);
}

// The network sends a beacon to say it is there, ten times a second by default.
// Twenty-five boards doing that would fill the channel, so this halves it.
// Not fewer: a timing waits for the partner's next beacon. At one a second, a timing took
// up to 1.3 seconds, longer than a turn. At five a second it takes 0.25 to 0.45 seconds.
// The number is in steps of 1.024 ms, so 200 is about a fifth of a second
void fewerBeacons() {
  wifi_config_t config;
  esp_wifi_get_config(WIFI_IF_AP, &config);
  config.ap.beacon_interval = 200;
  esp_wifi_set_config(WIFI_IF_AP, &config);
}

unsigned long groupClock() {
  return millis() + clockOffset;
}

// the lowest board number in the group, this board included
int lowestInGroup() {
  int lowest = MY_NUMBER;
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board != 0 && partners[i].board < lowest) lowest = partners[i].board;
  }
  return lowest;
}

// Who this board times in this turn, or NULL if it isn't its turn.
// It is a round robin, like a sports league. Everyone sits in a circle in number order. One seat
// stays put and the others move round one seat each turn. Opposite seats make a pair.
// With an odd number of boards, an empty seat makes it even. Whoever faces it sits out.
// Every pair meets once in each lap. In one lap the lower seat times, in the next lap the other.
Partner *partnerThisTurn(long slot) {
  // everyone in the group whose network address is known, in number order
  int members[MAX_PARTNERS + 1];
  Partner *who[MAX_PARTNERS + 1];
  int n = 0;
  members[n] = MY_NUMBER;
  who[n++] = NULL;
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board != 0 && hasNetwork(&partners[i])) {
      members[n] = partners[i].board;
      who[n++] = &partners[i];
    }
  }
  if (n < 2) return NULL;
  for (int i = 1; i < n; i++) {   // sort by number
    for (int j = i; j > 0 && members[j] < members[j - 1]; j--) {
      int m = members[j];
      members[j] = members[j - 1];
      members[j - 1] = m;
      Partner *w = who[j];
      who[j] = who[j - 1];
      who[j - 1] = w;
    }
  }
  int seats = (n % 2 == 0) ? n : n + 1;   // the empty seat is number n
  int turn = slot % (seats - 1);
  int lap = slot / (seats - 1);
  int me = 0;
  while (members[me] != MY_NUMBER) me++;
  // which seat each one sits in this turn. Seat 0 stays put
  int seatOf[MAX_PARTNERS + 2];
  int inSeat[MAX_PARTNERS + 2];
  for (int person = 0; person < seats; person++) {
    int seat = (person == 0) ? 0 : ((person - 1 - turn) % (seats - 1) + (seats - 1)) % (seats - 1) + 1;
    seatOf[person] = seat;
    inSeat[seat] = person;
  }
  int mySeat = seatOf[me];
  int partnerSeat = seats - 1 - mySeat;
  int other = inSeat[partnerSeat];
  if (other >= n) return NULL;     // facing the empty seat: sit this turn out
  bool lowerSeatTimes = (lap % 2 == 0);
  bool iTime = (mySeat < partnerSeat) == lowerSeatTimes;
  return iTime ? who[other] : NULL;
}

// the place for this board, or a free place for a new one
Partner *findPartner(uint16_t board) {
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == board) return &partners[i];
  }
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board == 0) {
      memset(&partners[i], 0, sizeof(Partner));
      partners[i].board = board;
      return &partners[i];
    }
  }
  return NULL;
}

// the calibration for one partner: its own number, or OFFSET_CM
int offsetFor(int board) {
  for (const Offset &o : PARTNER_OFFSETS) {
    if (o.board == board && board != 0) return o.cm;
  }
  return OFFSET_CM;
}

// a board running example 1 has no timing network. It sends an empty address
bool hasNetwork(Partner *p) {
  for (int i = 0; i < 6; i++) {
    if (p->ap[i] != 0) return true;
  }
  return false;
}

Partner *partnerWithAp(const uint8_t *ap) {
  for (int i = 0; i < MAX_PARTNERS; i++) {
    if (partners[i].board != 0 && memcmp(partners[i].ap, ap, 6) == 0) return &partners[i];
  }
  return NULL;
}

void addSample(Partner *p, int cm) {
  for (int i = KEEP - 1; i > 0; i--) p->samples[i] = p->samples[i - 1];
  p->samples[0] = cm;
  if (p->sampleCount < KEEP) p->sampleCount++;
  p->lastMeasured = millis();
}

// the middle of the last few measurements. One wild measurement doesn't move it
int middleSample(Partner *p) {
  int sorted[KEEP];
  int n = p->sampleCount;
  for (int i = 0; i < n; i++) sorted[i] = p->samples[i];
  for (int i = 1; i < n; i++) {
    for (int j = i; j > 0 && sorted[j] < sorted[j - 1]; j--) {
      int s = sorted[j];
      sorted[j] = sorted[j - 1];
      sorted[j - 1] = s;
    }
  }
  return sorted[n / 2];
}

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
    Partner *p = &partners[i];
    if (p->board == 0) continue;
    int8_t rssi = (int8_t)round(p->rssi);
    int cm = distanceTo(p);
    uint16_t value = cm >= 0 ? cm : NO_DISTANCE;
    bytes[length++] = p->board & 0xFF;
    bytes[length++] = p->board >> 8;
    bytes[length++] = (uint8_t)rssi;
    bytes[length++] = value & 0xFF;
    bytes[length++] = value >> 8;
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

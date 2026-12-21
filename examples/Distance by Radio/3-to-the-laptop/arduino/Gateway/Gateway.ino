/*
 * Example 3: To the Laptop (the gateway board)
 *
 * One more board, plugged into the laptop with a USB cable. It doesn't measure anything.
 * It hears the ESP-NOW message of every board on the channel, from every group, and passes
 * each one to the laptop as one line of text. A page in Chrome reads the lines over the
 * cable (Web Serial), puts every distance in one table, and shares the table with the
 * phones through your Share server.
 *
 * The boards run example 1 (Signal Strength) or example 2 (Time of Flight), with
 * TELL_MY_PHONE set to false. They need no Bluetooth and no Wi-Fi password.
 * The phones need no Bluetooth either, so this works in Safari on an iPhone.
 *
 * Each line is JSON, for example:
 *   {"group":1,"board":910,"gateway":-52,"heard":[{"board":911,"rssi":-48,"cm":132}]}
 *     group, board   who sent it
 *     gateway        how strong the message was here, at the gateway, in dBm
 *     heard          what that board hears: each partner's strength, and its distance in cm.
 *                    cm is null from a Signal Strength board, or before the first timing
 * Once a second it also prints {"gateway":"listening","channel":1,"messages":42}:
 * how many messages it heard in that second.
 *
 * The page that goes with it (Chrome on a laptop):
 *   https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/3-to-the-laptop/laptop/
 *
 * BEFORE YOU UPLOAD
 *   CHANNEL   the same channel as the boards.
 *
 * WIRING: nothing. Plug it into the laptop.
 *
 * Board: ESP32-C3 SuperMini. In the Arduino IDE: Tools > Board > esp32 > Nologo ESP32C3 Super Mini.
 * Libraries: none to install.
 * Close the Serial Monitor before you connect the page. Only one program can have the port.
 */

#include <WiFi.h>
#include <esp_now.h>

// 1. THE CHANNEL. The same as the boards
const int CHANNEL = 1;

// 2. THE MESSAGE. The same as in examples 1 and 2. Don't change it
const int MAX_PARTNERS = 4;
const uint16_t NO_DISTANCE = 0xFFFF;

struct Heard {
  uint16_t board;
  int8_t rssi;
  uint16_t cm;
} __attribute__((packed));

struct Message {
  char tag[2];
  uint8_t group;
  uint16_t board;
  uint32_t clock;
  uint8_t ap[6];
  uint8_t count;
  Heard heard[MAX_PARTNERS];
} __attribute__((packed));

// the radio hands messages over in a queue. loop() takes them out
struct Arrival {
  Message message;
  int rssi;
};
QueueHandle_t arrivals;

int messages = 0;          // in the last second
unsigned long lastCount = 0;

void setup() {
  Serial.begin(115200);
  Serial.setTxTimeoutMs(0);     // when no page is reading, don't wait for one
  pinMode(LED_BUILTIN, OUTPUT);
  light(false);

  // 3. START THE RADIO ON THE CLASS CHANNEL, AND LISTEN
  arrivals = xQueueCreate(32, sizeof(Arrival));
  WiFi.mode(WIFI_STA);
  WiFi.setChannel(CHANNEL);
  if (esp_now_init() != ESP_OK) {
    Serial.println("{\"gateway\":\"ESP-NOW did not start. Press RESET.\"}");
    while (true) delay(1000);
  }
  esp_now_register_recv_cb(onMessage);
}

void loop() {
  // 4. PASS EACH MESSAGE ON AS ONE LINE
  Arrival a;
  while (xQueueReceive(arrivals, &a, 0) == pdTRUE) {
    Message &m = a.message;
    Serial.printf("{\"group\":%d,\"board\":%d,\"gateway\":%d,\"heard\":[", m.group, m.board, a.rssi);
    for (int i = 0; i < m.count && i < MAX_PARTNERS; i++) {
      Heard &h = m.heard[i];
      if (i > 0) Serial.print(",");
      if (h.cm == NO_DISTANCE) {
        Serial.printf("{\"board\":%d,\"rssi\":%d,\"cm\":null}", h.board, h.rssi);
      } else {
        Serial.printf("{\"board\":%d,\"rssi\":%d,\"cm\":%d}", h.board, h.rssi, h.cm);
      }
    }
    Serial.println("]}");
    messages++;
  }

  // 5. ONCE A SECOND, SAY IT IS STILL LISTENING
  if (millis() - lastCount >= 1000) {
    lastCount = millis();
    Serial.printf("{\"gateway\":\"listening\",\"channel\":%d,\"messages\":%d}\n", CHANNEL, messages);
    light(messages > 0);        // the light is on while messages arrive
    messages = 0;
  }
}

// You don't need to change anything below.

// The radio calls this for every ESP-NOW message on the channel.
// It runs in the radio's own task, so it only checks the message and queues it
void onMessage(const esp_now_recv_info_t *info, const uint8_t *data, int length) {
  if (length != sizeof(Message) || data[0] != 'D' || data[1] != '1') return;
  Arrival a;
  memcpy(&a.message, data, sizeof(Message));
  a.rssi = info->rx_ctrl->rssi;
  xQueueSend(arrivals, &a, 0);
}

// The SuperMini's blue light is on when its pin is LOW
void light(bool on) {
  digitalWrite(LED_BUILTIN, on ? LOW : HIGH);
}

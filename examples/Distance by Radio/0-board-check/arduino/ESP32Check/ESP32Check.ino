/*
 * Example 0: Board Check
 *
 * The first sketch for a new ESP32-C3 SuperMini. It checks the board and listens to the room.
 *   1. It blinks the blue light three times, so you know the upload worked.
 *   2. It prints what the board is: the chip, its addresses, and whether it can time Wi-Fi (FTM).
 *      An ESP32-C3 needs revision 3 or later for that. Revision 3 prints as 3, revision 1.1 as 101.
 *   3. It listens to each Wi-Fi channel, 1 to 11, and counts what it hears: how many networks,
 *      and how much traffic. Then it says which of channels 1, 6 and 11 is quietest.
 *      Every board in the group should use that channel (CHANNEL in examples 1, 2 and 3).
 *   It does it again every 20 seconds.
 *
 * Wi-Fi in a building is crowded. Every laptop, phone and access point shares a few channels.
 * Our boards add their own messages, so pick the channel with the least going on.
 *
 * The page that goes with it draws the channels as bars (Chrome on a laptop):
 *   https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/0-board-check/
 * Or read it in the Serial Monitor, at 115200 baud.
 *
 * WIRING: nothing.
 *
 * Board: ESP32-C3 SuperMini. In the Arduino IDE: Tools > Board > esp32 > Nologo ESP32C3 Super Mini.
 * (Install "esp32 by Espressif Systems" in the Boards Manager first, version 3.3 or later.)
 * Libraries: none to install.
 *
 * Upload fails? Hold the BOOT button, press and let go of RESET, let go of BOOT, then upload again.
 * Nothing in the Serial Monitor? Check Tools > USB CDC On Boot is Enabled.
 */

#include <WiFi.h>
#include <esp_wifi.h>
#include <esp_mac.h>

// 1. THE CHANNELS TO CHECK. North America uses 1 to 11
const int LAST_CHANNEL = 11;
const int LISTEN_MS = 500;          // how long to listen to each channel
const int CHECK_EVERY_MS = 20000;

int networks[LAST_CHANNEL + 1];     // how many networks on each channel
int strongest[LAST_CHANNEL + 1];    // the strongest one, in dBm
int frames[LAST_CHANNEL + 1];       // radio frames heard each second
int kilobytes[LAST_CHANNEL + 1];    // and how much they carried, in kB each second

volatile int heardFrames = 0;       // counted by onFrame() while it listens
volatile long heardBytes = 0;

unsigned long lastCheck = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  for (int i = 0; i < 3; i++) {
    light(true);
    delay(200);
    light(false);
    delay(200);
  }

  WiFi.mode(WIFI_STA);
  WiFi.setTxPower(WIFI_POWER_19_5dBm);  // full power, as the other examples use
  delay(2000);                          // time to open the Serial Monitor
}

void loop() {
  if (lastCheck == 0 || millis() - lastCheck >= CHECK_EVERY_MS) {
    lastCheck = millis();
    light(true);
    printTheBoard();
    countNetworks();
    listenToChannels();
    printTheChannels();
    light(false);
  }
}

// 2. WHAT THIS BOARD IS
void printTheBoard() {
  Serial.println();
  Serial.printf("Chip: %s, revision %d, %d MHz, %d MB flash\n", ESP.getChipModel(), ESP.getChipRevision(),
                ESP.getCpuFreqMHz(), ESP.getFlashChipSize() / (1024 * 1024));
  Serial.println("Address (Wi-Fi):    " + WiFi.macAddress());
  // the address of the hidden network example 2 runs. It isn't running here, so ask the chip
  uint8_t ap[6];
  esp_read_mac(ap, ESP_MAC_WIFI_SOFTAP);
  Serial.printf("Address (network):  %02X:%02X:%02X:%02X:%02X:%02X\n", ap[0], ap[1], ap[2], ap[3], ap[4], ap[5]);
#if CONFIG_ESP_WIFI_FTM_INITIATOR_SUPPORT && CONFIG_ESP_WIFI_FTM_RESPONDER_SUPPORT
  const char *ftm = "yes";
#else
  const char *ftm = "no";
#endif
  // An ESP32-C3 older than revision 3 has the timing turned on but sends zeros (esp-idf issue 7578)
  if (String(ESP.getChipModel()) == "ESP32-C3" && ESP.getChipRevision() < 3) ftm = "no, this revision is too old";
  Serial.printf("Can time Wi-Fi (FTM), both ways: %s\n", ftm);
  // the same, as one line for the page
  Serial.printf("{\"check\":\"board\",\"chip\":\"%s\",\"revision\":%d,\"flash\":%d,\"mac\":\"%s\",\"ftm\":\"%s\"}\n",
                ESP.getChipModel(), ESP.getChipRevision(), ESP.getFlashChipSize() / (1024 * 1024),
                WiFi.macAddress().c_str(), ftm);
}

// 3. HOW MANY NETWORKS ON EACH CHANNEL. Hidden ones count too
void countNetworks() {
  for (int c = 0; c <= LAST_CHANNEL; c++) {
    networks[c] = 0;
    strongest[c] = -100;
  }
  int found = WiFi.scanNetworks(false, true);
  for (int i = 0; i < found; i++) {
    int c = WiFi.channel(i);
    if (c < 1 || c > LAST_CHANNEL) continue;
    networks[c]++;
    strongest[c] = max(strongest[c], (int)WiFi.RSSI(i));
  }
  WiFi.scanDelete();
}

// 4. HOW MUCH TRAFFIC ON EACH CHANNEL. The radio listens to everything for LISTEN_MS
void listenToChannels() {
  esp_wifi_set_promiscuous_rx_cb(onFrame);
  esp_wifi_set_promiscuous(true);
  for (int c = 1; c <= LAST_CHANNEL; c++) {
    esp_wifi_set_channel(c, WIFI_SECOND_CHAN_NONE);
    heardFrames = 0;
    heardBytes = 0;
    delay(LISTEN_MS);
    frames[c] = heardFrames * 1000 / LISTEN_MS;
    kilobytes[c] = heardBytes * 1000 / LISTEN_MS / 1024;
  }
  esp_wifi_set_promiscuous(false);
}

void printTheChannels() {
  Serial.println("channel  networks  strongest  frames/s  kB/s");
  for (int c = 1; c <= LAST_CHANNEL; c++) {
    Serial.printf("  %2d       %3d      %4d     %6d   %4d\n", c, networks[c], strongest[c], frames[c], kilobytes[c]);
  }
  // the quietest of 1, 6 and 11: the least traffic. These three don't overlap each other
  int quietest = 1;
  if (kilobytes[6] < kilobytes[quietest]) quietest = 6;
  if (kilobytes[11] < kilobytes[quietest]) quietest = 11;
  Serial.printf("Quietest of 1, 6 and 11: channel %d. Use CHANNEL = %d on every board.\n", quietest, quietest);

  // the same, as one line for the page
  Serial.print("{\"check\":\"channels\",\"quietest\":");
  Serial.print(quietest);
  printList("networks", networks);
  printList("strongest", strongest);
  printList("frames", frames);
  printList("kilobytes", kilobytes);
  Serial.println("}");
}

void printList(const char *name, int *values) {
  Serial.printf(",\"%s\":[", name);
  for (int c = 1; c <= LAST_CHANNEL; c++) {
    if (c > 1) Serial.print(",");
    Serial.print(values[c]);
  }
  Serial.print("]");
}

// You don't need to change anything below.

// The radio calls this for every frame it hears while it listens
void onFrame(void *buffer, wifi_promiscuous_pkt_type_t type) {
  wifi_promiscuous_pkt_t *frame = (wifi_promiscuous_pkt_t *)buffer;
  heardFrames = heardFrames + 1;
  heardBytes = heardBytes + frame->rx_ctrl.sig_len;
}

// The SuperMini's blue light is on when its pin is LOW
void light(bool on) {
  digitalWrite(LED_BUILTIN, on ? LOW : HIGH);
}

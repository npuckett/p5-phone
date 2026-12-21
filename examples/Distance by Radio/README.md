# Distance by Radio

How far apart people are, measured between small boards they carry. One ESP32-C3 SuperMini per
person, up to five in a group. The boards talk to each other over ESP-NOW and measure the distance
between them. Each person's phone reads their own board over Bluetooth (p5-phone `bleSetup`), or a
laptop reads every board at once and shares the distances with the phones (p5-phone Share).

**Arduino setup:** esp32 core 3.3 or later, board **Nologo ESP32C3 Super Mini**. No libraries to
install: the sketches use the core's own ESP-NOW, Wi-Fi and BLE.

Each board has a three-digit `BOARD_NUMBER`. The examples use 910 to 914. Boards with the same
`GROUP` and `CHANNEL` find each other. Each broadcasts one ESP-NOW message five times a second
(`Message` in each sketch, 36 bytes: its number, a group clock, its network address, and up to four
partners `{ board, rssi, cm }`).

| Folder | Board sketch | What it measures | The page |
|---|---|---|---|
| [`0-board-check`](0-board-check/) | [`ESP32Check.zip`](0-board-check/ESP32Check.zip) | the chip and its revision (time of flight needs revision 3 or later), and the traffic on channels 1 to 11 | laptop, Web Serial: a bar for each channel, the quietest of 1, 6 and 11 |
| [`1-signal-strength`](1-signal-strength/) | [`SignalStrength.zip`](1-signal-strength/SignalStrength.zip) | the signal strength (RSSI) of each partner's ESP-NOW messages, smoothed | phone, Web Bluetooth |
| [`2-time-of-flight`](2-time-of-flight/) | [`TimeOfFlight.zip`](2-time-of-flight/TimeOfFlight.zip) | Wi-Fi round trip time (FTM, 802.11mc) to each partner. Each board runs a hidden network to be timed, and the boards take turns timing each other on a shared clock | phone, Web Bluetooth |
| [`3-to-the-laptop`](3-to-the-laptop/) | [`Gateway.zip`](3-to-the-laptop/Gateway.zip) | nothing: a board on the laptop's USB prints every message it hears as a line of JSON | `laptop/`: Web Serial and Share; `phone/`: reads Share, no Bluetooth |

Each zip holds one sketch folder, so it opens straight into the Arduino IDE. The `.ino` files are
also here, under each example's `arduino/` folder.

## Signal strength or time of flight

Signal strength guesses distance from how loud a message is. A body between two boards makes it
quieter, so turning your back on someone makes them seem to step away.

Time of flight times radio messages there and back. It is steadier, but not exact: expect it to be
off by half a metre or more, and a new distance arrives every second or two. It also reads a fixed
amount too far for each pair of boards, often 20 m or more, so calibrate it: `OFFSET_CM` and
`PARTNER_OFFSETS` in `TimeOfFlight`, or the **set 1 m** button for each pair on the laptop page.

Tested on two ESP32-C3 SuperMinis (chip revision v0.4): every time of flight timing worked, 0.23 to
0.43 s each.

## Bluetooth (examples 1 and 2)

The service UUID is `19b10000-e8f2-537e-4f6c-d104768a1` + the board number, and one characteristic,
`19b10005-...` (`partners`, notify): 5 bytes a partner, `uint16` board, `int8` rssi, `uint16` cm
(`0xFFFF` is none), little-endian. Set `BOARD_NUMBER` to the same number in the Arduino code and the
p5 sketch, or open the page with `?board=911`.

Web Bluetooth works in Chrome on Android and on a laptop. On an iPhone, open the page in the Bluefy
app. Example 3 needs no Bluetooth on the phone.

## To the laptop (example 3)

Set `TELL_MY_PHONE = false` on the boards, and put the gateway board on the laptop's USB. The laptop
page (desktop Chrome, for Web Serial) writes `shared.pairs` (`{ '910-911': { a, b, group, cm, rssi } }`)
in the Share room `distance`, keeps every reading for a CSV, and shows a QR code for the phones. The
**set 1 m** calibration is kept in `localStorage`.

Share needs your own server: deploy [`companion/P5PhoneShare`](../../companion/P5PhoneShare) with
`wrangler deploy` and put its address in `SHARE_HOST` in both sketches, or open the laptop page with
`?shareHost=https://....workers.dev`. The QR code carries the server and the room to the phones.

In the p5 Web Editor, set `SHARE_HOST` in the code: an editor link's `?shareHost=` does not reach the
sketch. There the laptop's QR code opens p5-phone's copy of the phone page; to use your own copy, put
its link in `PHONE_PAGE`.

## Changing the Arduino code

Rebuild the zips after changing an `.ino`:

```sh
sh "examples/Distance by Radio/make-zips.sh"
```

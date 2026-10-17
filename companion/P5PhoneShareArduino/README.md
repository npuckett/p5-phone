# P5PhoneShareArduino

**Untested on a board as of 2026-10-17.**
The protocol code has been tested against the real Share server and real browsers, with a computer standing in for the board. Nobody has run it on an Uno R4 WiFi yet. The last section lists what a real board still has to prove.

**Companion Arduino library for [p5-phone](https://github.com/npuckett/p5-phone)'s Share.**
Your board joins a Share room by itself over Wi-Fi. It can read the room, write its own values, and send and receive events. Phones and projector pages in the same room see the board as one more guest.

This is **Level 3** in Connecting to Things. No laptop in the middle and no Bluetooth pairing.

## Why the board connects out

A page on GitHub Pages is HTTPS. A browser will not let an HTTPS page reach a plain `http://` device on the local network. So a board that runs its own little web server cannot talk to a page you have deployed.

This library does it the other way round. The board connects **out** to your Share server over `wss://`, a secure WebSocket. A phone does exactly the same thing. The phones, the projector page and the board all meet at the server.

## Boards

| Board | Notes |
|---|---|
| Arduino UNO R4 WiFi | The one this was written for. Uses `WiFiS3` and `WiFiSSLClient`. |
| ESP32 boards, ESP32-S3 and the Nano ESP32 | Compiles. Uses `WiFiClientSecure`. Core 3 and later checks the server's certificate. Arduino's own Nano ESP32 core (version 2) does not check it. |

Other boards are not supported.

## Install

It is not in Library Manager yet. Install it from a ZIP.

1. Download this folder as a ZIP.
2. In Arduino IDE 2, choose **Sketch → Include Library → Add .ZIP Library…** and pick the ZIP.
3. You do not need to install any other library. This one reads and writes its own JSON so that it fits in the R4's memory.
4. Deploy your own Share server if you have not. The page **Your Own Share Server** has the steps. You need the address that `npx wrangler deploy` prints. It looks like `https://p5-phone-share.your-name.workers.dev`.
5. Open **File → Examples → P5PhoneShareArduino → 01_ShareJoin**. Open the `arduino_secrets.h` tab and fill in your Wi-Fi name, your Wi-Fi password and your server address.

## The 30-second version

```cpp
#include <P5PhoneShare.h>
P5PhoneShare share;

void setup() {
  share.joinWiFi("my-network", "my-password");
  share.begin("https://p5-phone-share.your-name.workers.dev", "my-room");
}

void loop() {
  share.loop();                              // ALWAYS call this first

  share.setMe("value", analogRead(A0));      // the board's own value
  float tilt = share.sharedNumber("average.x");   // read the room
  analogWrite(9, (tilt + 1) * 127);
}
```

The phone side is the usual p5-phone:

```javascript
shareSetup({ host: 'https://p5-phone-share.your-name.workers.dev', room: 'my-room' });

function draw() {
  for (const g of guests) {
    if (g.role === 'board') {
      circle(width / 2, height / 2, g.value);   // the board's A0 reading
    }
  }
}
```

## Examples

| # | Sketch | What it shows | Wiring |
|---|---|---|---|
| 01 | `ShareJoin` | Join a room. Print the status, the guest count and events. | None |
| 02 | `ShareLamp` | The Class Lamp. The class's average tilt sets an LED. Reads the Crowd Tilt room from Class 11. It is **quiet** (`share.setQuiet(true)`), so it reads only `shared.average` and needs the projector page open. See "A busy room can be too much for the R4". | LED and 220 Ω resistor on D9 |
| 03 | `ShareSensor` | Send A0 as `me.value`. A button on D2 sends a `press` event. | Potentiometer on A0, optional button D2 to GND |

Each example has its own `arduino_secrets.h`. Never put your real password in a file you share or commit.

## What the board looks like to everyone else

The board is a guest. It sets `me.role` to `"board"` for you. Pages that only want phones can leave it out:

```javascript
const phones = guests.filter(g => g.role === 'phone');
```

The Class 11 examples already count only `role === 'phone'`. Everything else the board writes with `setMe()` shows up as a field on its guest: `setMe("value", 512)` is `g.value`, and `setMe("tilt.x", 0.25)` is `g.tilt.x`.

## API

Every call is on the `share` object. Names with a dot, like `"average.x"`, reach inside objects. Array items are numbers, like `"list.0"`.

### Start

| Call | What it does |
|---|---|
| `share.joinWiFi(ssid, pass)` | Joins your Wi-Fi. Waits until the board has an address, or 20 seconds. Returns `true` when it worked. Leave `pass` as `""` for an open network. If the Wi-Fi drops later, `loop()` joins again. |
| `share.begin(host, room)` | Sets up the room. `host` is your server address. It joins when `loop()` runs. |
| `share.begin(host, room, app)` | The same, with the `app` name your phone sketches pass to `shareSetup()`. The default is `"default"`. |
| `share.setQuiet(true)` | Asks the server not to send the board the other guests' `me` changes. **Call it before `begin()`.** For a board that reads only `shared`. See "A busy room can be too much for the R4" for what you give up. Needs a server built from `feat/share-quiet` or later. An older server ignores it. |
| `share.loop()` | **Call this every time round `loop()`.** It reads, sends, pings and reconnects. `share.update()` does the same. |
| `share.end()` | Leaves the room and stops. |
| `share.setDebug(true)` | Prints what the library is doing to `Serial`. Call `Serial.begin()` first. |

The first time round, `loop()` takes a second or two. It is opening the secure connection, and your sketch waits. The same happens each time it reconnects.

### Status

| Call | What it does |
|---|---|
| `share.connected()` | `true` once the server has welcomed the board. |
| `share.isHost()` | `true` if the board is the room's host. See "Start order and host". |
| `share.isQuiet()` | `true` once the server has agreed to be quiet for this board. `false` if you did not call `setQuiet(true)`, and `false` with an older server. |
| `share.status()` | `"idle"`, `"joining"`, `"connected"` or `"waiting"` (to try again). |
| `share.lastError()` | The last thing that went wrong, as text. |
| `share.wifiConnected()` | `true` if the board is on the Wi-Fi. |
| `share.clientId()` | The board's id in the room. |
| `share.messagesReceived()`, `messagesSent()`, `bytesReceived()`, `reconnects()` | Counters. Good for watching what is happening. |

### Read the room

| Call | What it does |
|---|---|
| `share.sharedNumber("name", fallback)` | A number from the room's `shared` object. Gives `fallback` if it is not there. |
| `share.sharedBool("name", fallback)` | A true or false. |
| `share.sharedString("name", fallback)` | Text, up to 23 characters. Copy it if you need it after the next `loop()`. |
| `share.hasShared("name")` | `true` if the name is there. |
| `share.guestCount()` | How many guests the board is keeping track of. |
| `share.phoneCount()` | The same, without guests whose role is `"projector"` or `"board"`. `phoneCount("phone")` counts one role. |
| `share.guestNumber(i, "name", fallback)` | A number from guest number `i`. |
| `share.guestBool(i, "name", fallback)` | A true or false from a guest. |
| `share.guestHas(i, "name")` | `true` if the guest has that name. |
| `share.guestIs(i, "name", "text")` | `true` if the guest's text value is that text. The board **compares** guest text. It does not keep it. |
| `share.averageGuests("name", fallback)` | The average of one number across the guests that have it. **Skips guests whose role is `"projector"` or `"board"`.** `averageGuests("x", 0, "phone")` counts only guests with role `"phone"`. |
| `share.guestsTruncated()` | `true` if the room has more guests than the board can keep. |

Guest numbers are in the order the server listed them. That order can change when someone joins or leaves.

**On a quiet board** (`setQuiet(true)`), `guestCount()`, `phoneCount()`, `guestIs()` and a guest's role stay right. The numbers do not: `guestNumber()`, `guestBool()` and `averageGuests()` give the values the guests had when the board joined, and again each time anyone joins or leaves. They do not update live between those. Read the room's total from `shared` instead, as the Class Lamp does.

### Write

| Call | What it does |
|---|---|
| `share.setMe("name", value)` | Sets a value on the board's own `me`. The value can be a number, `true` or `false`, or text. Safe to call every `loop()`. It sends at most 10 times a second, and only when the value changed. Returns `false` if the name is bad or the board is out of room (8 values, one is the role). |
| `share.setShared("name", value)` | Writes to the room's `shared` object. **Last write wins.** See below. |
| `share.emit("name")` | Sends a one-shot event to everyone else. Nothing is stored. |
| `share.emit("name", value)` | The same, with a number, `true` or `false`, or text. |
| `share.setSendInterval(ms)` | Changes the 100 ms limit on sending. |

### React

| Call | What it does |
|---|---|
| `share.onConnect(fn)` | `fn()` runs when the board joins the room. |
| `share.onDisconnect(fn)` | `fn()` runs when it leaves, or loses the connection. |
| `share.onEvent(fn)` | `fn(name, value)` runs for each event from another page. `value` is the number that came with it (1 for `true`, 0 for anything else). For text, call `share.eventText()` inside `fn`. |

All three run inside `share.loop()`.

## Last write wins

If two guests write the same `shared` value at nearly the same moment, one write is lost. So a board should normally write its own `me` with `setMe()`. Each guest keeps its own `me`, and a page that wants a total adds them up. The Class 11 examples work this way.

Use `setShared()` for something only the board writes, like a status text. Never use it for something several guests write.

## Start order and host

- **Start a page in the room before the board.** The first one into an empty room sets up the shared object. The board always starts it empty. If the board is first, the pages that join later cannot give the room their starting `shared` values.
- The first guest in an empty room is the **host**. If the host leaves, the server picks the guest with the lowest id. **It does not know a board is not a page.** So a board can become the host. Pages that wait to become host with `shareIsHost` will not.
- If a page needs to know it has the room to itself, count guests with `role === 'phone'`. Do not rely on `shareIsHost`.

## Limits

The board keeps everything in fixed arrays. Nothing grows while it runs. The sizes are set in `src/P5PhoneShareConfig.h`. Edit the file, or pass `-DNAME=value` to the compiler.

| Setting | Default | What it limits |
|---|---|---|
| `P5PHONE_SHARE_MAX_GUESTS` | 40 | Guests kept. A bigger room still works, and `guestsTruncated()` turns `true`. |
| `P5PHONE_SHARE_MAX_FIELDS` | 8 | Values kept for each guest. Extra values are left out. |
| `P5PHONE_SHARE_MAX_SHARED` | 16 | Values kept from `shared`. |
| `P5PHONE_SHARE_MAX_KEYS` | 32 | Different value names, across `shared` and all guests. |
| `P5PHONE_SHARE_KEY_LEN` | 24 | Longest name, so 23 characters. |
| `P5PHONE_SHARE_STR_LEN` | 24 | Longest `shared` text, so 23 characters. |
| `P5PHONE_SHARE_MAX_ME` | 8 | Values the board writes with `setMe()`. One is the role. |
| `P5PHONE_SHARE_TX_BUFFER` | 512 | Biggest message the board sends, in bytes. A longer batch is split. |
| `P5PHONE_SHARE_MAX_MESSAGE` | 8192 | Messages bigger than this are skipped. |

With these numbers the library uses **about 7 KB** of the R4's 32 KB for global variables. That was measured from the compiler's report. The WiFiS3 library takes about 7.5 KB before that. Each guest costs 72 bytes, so 40 guests are 2.9 KB.

The library uses only a little stack, about 1.5 KB at most. It has no `malloc` of its own. The secure connection object is allocated once, and it holds a 1 KB buffer.

What is left out:

- Numbers are 32-bit floats. Whole numbers above 16 million lose their last digits.
- Floats are sent with up to four decimals.
- A guest's text is compared, not stored, so there is no `guestString()`. Use `guestIs(i, "role", "phone")`.
- `shared` text is cut to 23 characters.
- Array length changes (`list.length`) are kept as a plain value. They do not shorten the array.

## A busy room can be too much for the R4

**By default, the server sends the board every change that every guest makes.**

A Crowd Tilt phone sends two values ten times a second. The server passes each one on in a message of about 146 bytes. That was measured with 30 test guests. It comes to 37 KB a second for a class of 30.

The R4 talks to its Wi-Fi chip over a serial link at 115200 baud. That is about 11 KB a second at best. So an R4 that is sent everything can keep up with about **6 to 8 phones** that send ten times a second. With more, the board falls behind, and what it sees gets older. This is worked out from the link speed. It has not been measured on a board.

### The fix: `share.setQuiet(true)`

Most boards do not need the phones' values. A lamp or a display reads one total, which the projector page adds up and writes to `shared.average`. Say so before `begin()`:

```cpp
share.setQuiet(true);   // before begin()
share.begin("https://p5-phone-share.your-name.workers.dev", "my-room");
```

The server then leaves the other guests' `me` changes out for this board. Everything else still comes: `shared` (every change), events, and who joins and leaves. With 29 phones and a projector the room sends the board about 5 messages a second, the `shared.average` writes, instead of about 290.

What you give up:

- **`averageGuests()` and the other guest values are not live.** `guestNumber()`, `guestBool()` and `averageGuests()` give the values each guest had when the board joined, and again each time anyone joins or leaves. Between those they stand still. A board that needs to add up the phones itself cannot be quiet.
- **Counts and roles stay right.** `guestCount()`, `phoneCount()`, `phoneCount("phone")` and `guestIs(i, "role", "phone")` are correct. Set the role in the phone's `me` before it joins, as the Class 11 examples do.
- **The projector page must be open.** It is the one that adds the phones up. A quiet board without a projector page has no total to read.

Check `share.isQuiet()`. It is `true` once the server has agreed. **The server must be built from p5-phone's `feat/share-quiet` branch or later** (redeploy it with `npx wrangler deploy`). An older server ignores the request. Then `isQuiet()` stays `false`, the board still works, and it is sent everything, so the 6 to 8 phones limit applies again.

One cost stays. Each time anyone joins or leaves, the server sends the board the whole guest list, with every guest's `me` as it is then. For 30 phones that is about 2.8 KB a message, and about 45 KB in all while a class of 30 joins one by one. A class joins over a minute or two, so it is far below the link speed. It is also below `P5PHONE_SHARE_MAX_MESSAGE`. A room of 60 phones with bigger `me` objects could pass that size. The board then skips the list and `guestsTruncated()` turns `true`.

Other ways to help:

- Read a total that one page works out. The Class 11 projector pages write `shared.average` about five times a second.
- Slow the phones down. In Crowd Tilt, `sendEvery = 500` in the phone sketch cuts the traffic to a fifth.
- Use a smaller room for the board.
- An ESP32 board has Wi-Fi on the chip. It does not have this limit.

## Wi-Fi

- The R4's Wi-Fi is **2.4 GHz only**.
- **WPA2 personal and a phone hotspot work.**
- **WPA2-Enterprise does not work on the stock R4 firmware** (core 1.6.0, firmware 0.6.0). `WiFi.begin()` only takes a name and a password. Join a standalone network or a hotspot instead.
- The network must let the board reach the internet on port 443. Client isolation does not matter, because the board never talks to other devices on the network.
- A sign-in page (a captive portal) blocks the board. So can a network that wants each device's MAC address registered first.
- `WiFi.begin()` blocks. A board that cannot find the network keeps trying every 15 seconds from inside `loop()`, and each try takes a few seconds.

To try the library before you work on certificates, run a server on your own computer and use a plain address:

```sh
cd server
npx wrangler dev --ip 0.0.0.0 --port 8787
```

Then use `http://<your computer's address>:8787` as the host, for example `http://192.168.1.20:8787`. The board connects without TLS. This only works while the board and the computer are on the same network. The pages you test with have to be plain `http://` too, because an HTTPS page cannot reach an `http://` server. A page open on the same computer works.

## If something goes wrong

Turn on `share.setDebug(true)` and open the Serial Monitor at 115200. `share.lastError()` has the last problem.

| It says | It means | Try |
|---|---|---|
| `could not open the connection` | The Wi-Fi is down, the name is wrong, or the secure connection failed. | Check `share.wifiConnected()`. Check the host in `arduino_secrets.h`. Try the plain local server above to see whether TLS is the problem. |
| `server answered HTTP 404` | The address answered, but it is not a Share server. | Use the address `npx wrangler deploy` printed. Do not add a path to it. |
| `no welcome from the server` | The server answered the handshake but never welcomed the board. | Redeploy the server. It has to speak protocol version 2. |
| `Unsupported protocol version` | The server is older than the library, or newer. | Run `npx wrangler deploy` with the latest P5PhoneShare. |
| `the server stopped answering` | Nothing came back for 45 seconds. | It joins again by itself. |
| `the connection closed` | The server or the network closed it. | It joins again by itself. |
| `hello is too big for the send buffer` | Too many or too long `setMe()` values set before joining. | Set fewer, or raise `P5PHONE_SHARE_TX_BUFFER`. |
| Joins, but `guestCount()` is 0 | Nobody else is in that room. | Check the room name and the app name match the phone sketch. |
| Phone sees the board, board sees nobody | The room names match but the apps do not. The key is `app:room`. | Pass the same `app` to `begin()`. |

## How it speaks

You do not need this to use the library. It helps if you build something else that joins a room.

The wire protocol is written down in `companion/P5PhoneShare/PROTOCOL.md`. This library speaks version 2:

- It opens `wss://<host>/parties/share-room/<app>%3A<room>`. The room key is `app:room`, passed through `encodeURIComponent`.
- It sends `hello` with `"me":{"role":"board", ...}` and an empty `shared`. After `setQuiet(true)` it adds `"quiet":true`. The server's `welcome` then says `"quiet":true` if it agreed.
- It reads `welcome`, `presence`, `patch`, `batch`, `host`, `emit` and `error`.
- It sends changes as `batch` messages with `"scope":"me"` or `"scope":"shared"`, and events as `emit`.
- It pings every 15 seconds. A server that does not answer for three times that long is treated as gone.
- It reconnects after 1.5, 3, 6, 12 and then every 20 seconds.
- Frames from the board are masked, as the WebSocket standard says.

The library has its own small WebSocket client. ArduinoHttpClient's `WebSocketClient` was looked at first. It was left out because its send buffer is fixed at 128 bytes and it cuts longer messages without saying so, and because it can lose bytes when a frame header arrives in two pieces.

The server writes its messages with the keys in a fixed order, and the library relies on it: `scope`, then `path`, then `value`, and the sender's `clientId` last. A guest's changes are held until `clientId` arrives, so the board knows whose changes they are.

## Testing without a board

`test/` runs the library's protocol code on a computer. It is the same file the R4 runs, with a plain socket in place of the secure client. It cannot test TLS.

```sh
# from the library folder
clang++ -std=c++11 -Wall -Wextra -g -fsanitize=address,undefined -Isrc \
  test/board_host.cpp src/P5PhoneShareCore.cpp -o /path/to/board_host

# 1. A mock server that behaves badly on purpose. No other server needed.
BOARD_BIN=/path/to/board_host node test/mock-tests.js

# 2. The real Share server and real browsers.
#    Start the server: (cd companion/P5PhoneShare && npx wrangler dev --port 8792 --ip 127.0.0.1)
NODE_PATH=/path/to/p5-phone/node_modules BOARD_BIN=/path/to/board_host \
  SHARE_URL=http://127.0.0.1:8792 P5_JS=/path/to/p5.js P5PHONE_JS=/path/to/src/p5-phone.js \
  node test/e2e-share.js
```

The mock tests check the quiet option too: that the hello carries it (and only after `setQuiet(true)`), that a welcome with `quiet` sets `isQuiet()`, that an older server's welcome leaves it `false`, and that a reconnect asks again. The mock tests send fragmented messages, pings in the middle of a message, one byte at a time, oversize messages, bad JSON, a close, a dropped connection, an HTTP error and silence. They also send 3000 randomly damaged messages. The end-to-end test uses p5-phone's own `shareSetup()` in headless Chromium, and 30 and 45 guests that each send ten times a second. It then does the same with a quiet board (`board_host --share-quiet`). It first asks the server whether it knows the quiet option. Against one that does, the quiet board is sent none of the guests' `me` changes and still gets `shared`, events, joins and leaves. Against an older one, it checks that the request is ignored and the board is sent everything.

## Needs a real board

None of these has been run yet:

1. **TLS to `workers.dev` from the R4.** Does the Wi-Fi chip's built-in list of trusted certificate authorities cover Cloudflare's certificate? The `tests/r4-wifi-check` sketch in the course examples repo checks an HTTPS request to a host.
2. **How long `loop()` takes.** Each call makes one or two requests to the Wi-Fi chip. Check that the lamp still feels smooth.
3. **Memory in a real room.** The global variables are known. The heap and the stack with 20 to 30 guests are not.
4. **The serial-link limit.** The "6 to 8 phones" figure comes from the baud rate. Also try the Class Lamp (it is quiet) with 20 to 30 phones, and see whether `share.messagesReceived()` stays low and the lamp stays smooth.
5. **Reconnecting.** Switch the hotspot off and on. Restart the server. Watch `reconnects()`.
6. **Pongs from the real server.** The local server (`wrangler dev`) answers the board's pings. If Cloudflare did not, the board would drop and rejoin every 45 seconds, and `reconnects()` would climb in a quiet room.
7. **A board that is unplugged.** How long it stays in the guest list.
8. **The campus Wi-Fi.** The standalone 2.4 GHz network: does it let the board out on port 443?
9. **ESP32 boards.** They compile. The certificate check against `workers.dev` has not been run.

## License

MIT. See [LICENSE](LICENSE).

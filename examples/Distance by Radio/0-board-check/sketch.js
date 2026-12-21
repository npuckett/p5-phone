// Example 0: Board Check (the laptop page)
// Plug in a board running Board Check, and press Connect. This page reads what the board prints
// over the USB cable (Web Serial) and draws it: what the board is, and how busy each Wi-Fi
// channel is in this room. Run it in Chrome on a laptop.
//
// Arduino code for the board: ESP32Check.zip
//   https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/0-board-check/ESP32Check.zip
//
// Each bar is one channel. Its height is how much traffic the board heard there, in kB a second.
// The number on it is how many networks use it. Channels 1, 6 and 11 don't overlap each other,
// so the boards use one of those. The yellow one is the quietest. The board checks again every
// 20 seconds. Walk round the room with it, or check at another time of day.
//
// Key data:
//   board      what the board is: { chip, revision, flash, mac, ftm }
//   channels   what it heard: { quietest, networks, strongest, frames, kilobytes }.
//              each list has one number for each channel, 1 to 11

let board = null;
let channels = null;
let checkedAt = 0;
let connectButton;

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont('system-ui');
  connectButton = createButton('Connect');
  connectButton.mousePressed(function () {
    if (serialConnected) disconnectSerial();
    else connectSerial(onLine);
  });
  placeButton();
}

function placeButton() {
  const u = min(width / 1280, height / 720);
  connectButton.position(width - 200 * u, 84 * u);
  connectButton.style('font', '600 ' + round(15 * u) + 'px system-ui');
  connectButton.style('padding', round(8 * u) + 'px ' + round(14 * u) + 'px');
}

// 1. A LINE ARRIVED. The board prints a table for people and a line of JSON for this page.
// Only the JSON lines are used
function onLine(line) {
  if (line[0] !== '{') return;
  serialStatus = 'Connected to the board.';
  let m;
  try {
    m = JSON.parse(line);
  } catch (err) {
    return;
  }
  if (m.check === 'board') board = m;
  if (m.check === 'channels') {
    channels = m;
    checkedAt = millis();
  }
}

function draw() {
  const u = min(width / 1280, height / 720);   // one size unit. 1 is a 1280 by 720 screen
  background(20);
  noStroke();
  fill(255);
  textAlign(LEFT, TOP);
  textStyle(BOLD);
  textSize(30 * u);
  text('Board Check', 40 * u, 80 * u);
  textStyle(NORMAL);
  fill(160);
  textSize(16 * u);
  text(serialStatus, 40 * u, 122 * u, 700 * u, 40 * u);
  connectButton.html(serialConnected ? 'Disconnect' : 'Connect');

  // 2. WHAT THE BOARD IS
  let y = 170 * u;
  fill(220);
  textSize(18 * u);
  if (board) {
    text(board.chip + ', revision ' + board.revision + ', ' + board.flash + ' MB flash.   Address ' + board.mac, 40 * u, y);
    fill(board.ftm === 'yes' ? color(92, 224, 138) : color(255, 120, 100));
    text(board.ftm === 'yes' ? 'It can time Wi-Fi (FTM) both ways: it can measure, and be measured.'
      : 'It cannot time Wi-Fi (FTM): ' + board.ftm + '. Example 2 will not work on it.', 40 * u, y + 28 * u);
  } else if (serialConnected) {
    text('Waiting for the board. Press its RESET button to start a check now.', 40 * u, y);
  }

  // 3. THE CHANNELS, as bars
  if (!channels) return;
  const left = 40 * u;
  const bottom = height - 90 * u;
  const barW = (width - 80 * u) / 11;
  const most = max(1, max(channels.kilobytes));
  const tall = bottom - 360 * u;   // the tallest bar stops under the words
  for (let c = 1; c <= 11; c++) {
    const i = c - 1;
    const x = left + i * barW;
    const h = map(channels.kilobytes[i], 0, most, 2 * u, tall);
    const usable = c === 1 || c === 6 || c === 11;
    fill(c === channels.quietest ? color(255, 200, 0) : usable ? 120 : 55);
    rect(x + 8 * u, bottom - h, barW - 16 * u, h, 4 * u);
    fill(255);
    textAlign(CENTER, BOTTOM);
    textSize(14 * u);
    text(channels.kilobytes[i] + ' kB/s', x + barW / 2, bottom - h - 24 * u);
    fill(160);
    textSize(12 * u);
    text(channels.frames[i] + ' frames/s', x + barW / 2, bottom - h - 6 * u);
    fill(usable ? 255 : 120);
    textAlign(CENTER, TOP);
    textSize(20 * u);
    text(c, x + barW / 2, bottom + 8 * u);
    fill(160);
    textSize(12 * u);
    const nets = channels.networks[i];
    text(nets + (nets === 1 ? ' network' : ' networks'), x + barW / 2, bottom + 34 * u);
  }

  fill(255, 200, 0);
  textAlign(LEFT, TOP);
  textSize(24 * u);
  textStyle(BOLD);
  text('Quietest of 1, 6 and 11: channel ' + channels.quietest + '. Use CHANNEL = ' + channels.quietest + ' on every board.', 40 * u, 240 * u);
  textStyle(NORMAL);
  fill(140);
  textSize(14 * u);
  text('Checked ' + round((millis() - checkedAt) / 1000) + ' s ago. It checks again every 20 seconds.', 40 * u, 274 * u);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  placeButton();
}

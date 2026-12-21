// Example 2: Time of Flight (the phone side)
// Up to five people, a board each. The boards time radio messages there and back to measure
// how far apart they are (Wi-Fi FTM). This page shows it: you in the middle, and the others
// around you, at their distance in metres. A ring every metre.
//
// Time of flight is steadier than signal strength (example 1), but it is not exact. Expect it to
// be off by half a metre or more, and a body between two boards adds some. Calibrate first:
// see OFFSET_CM in the Arduino code. A new distance arrives every second or two, not at once.
//
// Arduino code for the board: TimeOfFlight.zip
//   https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/2-time-of-flight/TimeOfFlight.zip
//
// Bluetooth from a web page works in Chrome on Android and on a laptop.
// On an iPhone, open this page in the Bluefy app. Example 3 needs no Bluetooth.
//
// Try this:
//   Two boards, two phones. Stand 1 m apart, then 3 m. Does the page agree with a tape measure?
//   Stand still and turn round, so your body is between the boards. How much does it change?
//   Walk toward each other. Nearer than CLOSE_M, the screen fills with their colour.
//
// Key data:
//   partners    the other boards your board hears: [{ board, rssi, cm }], nearest first.
//               board is three digits, like '911'. cm is -1 until the first distance arrives
//   nearest     the nearest partner with a distance, or null
//   CLOSE_M     how near counts as close, in metres

// 1. YOUR BOARD NUMBER
// Three digits, the same as BOARD_NUMBER in the Arduino code.
// Change '910' at the end of the line below to your number. (The first part lets a page
// address such as ...?board=911 choose the board. Leave it.)
const BOARD_NUMBER = new URLSearchParams(location.search).get('board') || '910';

// 2. THE ADDRESSES (UUIDs). They match the Arduino code.
const SERVICE_UUID = '19b10000-e8f2-537e-4f6c-d104768a1' + BOARD_NUMBER;
const PARTNERS_UUID = '19b10005-e8f2-537e-4f6c-d104768a1' + BOARD_NUMBER;

// 3. THE FEEL
const CLOSE_M = 1;      // nearer than this, in metres, counts as close
const SHOW_M = 5;       // the outer ring, in metres

let partners = [];      // the other boards, nearest first
let nearest = null;
let shown = {};         // where each dot is drawn. it eases toward the new distance
let connectButton;

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont('system-ui');

  // 4. SET UP BLUETOOTH. The same as example 1: five bytes for each partner
  bleSetup({
    serviceUUID: SERVICE_UUID,
    characteristics: [
      { name: 'partners', uuid: PARTNERS_UUID, type: 'bytes', notify: true, read: true }
    ]
  });

  connectButton = createButton('Connect');
  connectButton.position(20, 20);
  connectButton.mousePressed(connectOrDisconnect);
  lockGestures();

  // on a laptop, a QR code of this page so you can open it on your phone. In the Web Editor, save first
  showDesktopQr({ label: 'Open on your phone', size: 120 });
}

// 5. NEW DISTANCES ARRIVED
function bleReceive(name, value) {
  if (name === 'partners') {
    partners = readPartners(value);
    // nearest first. A board with no distance yet goes last
    partners.sort(function (a, b) {
      return (a.cm < 0 ? 1e9 : a.cm) - (b.cm < 0 ? 1e9 : b.cm);
    });
    nearest = partners.find(function (p) {
      return p.cm >= 0;
    }) || null;
  }
}

function bleReady() {
  bleRead('partners');
}

// Five bytes for each partner:
//   two for its number (the low byte first), one for its RSSI (-128 to 127),
//   two for its distance in cm (65535 means no distance yet)
function readPartners(bytes) {
  const list = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i + 5 <= bytes.length; i += 5) {
    const cm = view.getUint16(i + 3, true);
    list.push({
      board: String(view.getUint16(i, true)).padStart(3, '0'),
      rssi: view.getInt8(i + 2),
      cm: cm === 65535 ? -1 : cm
    });
  }
  return list;
}

function draw() {
  const k = min(width / 390, height / 700);   // one size unit for this screen
  background(20);

  // someone is close: the screen fills with their colour
  if (nearest && nearest.cm / 100 < CLOSE_M) {
    noStroke();
    fill(boardColour(nearest.board, 70));
    rect(0, 0, width, height);
  }

  // 6. USE IT. You are in the middle, with a ring every metre.
  // Each partner sits at its own angle, at its distance
  const cx = width / 2;
  const cy = height * 0.48;
  const reach = min(width, height * 0.6) * 0.42;   // SHOW_M metres, in pixels
  const perMetre = reach / SHOW_M;
  noFill();
  strokeWeight(1);
  textSize(12 * k);
  for (let m = 1; m <= SHOW_M; m++) {
    stroke(m === CLOSE_M ? 110 : 50);
    noFill();
    circle(cx, cy, m * perMetre * 2);
    noStroke();
    fill(110);
    textAlign(LEFT, BOTTOM);
    text(m + ' m', cx + 3 * k, cy - m * perMetre - 2 * k);
  }

  for (const p of partners) {
    if (p.cm < 0) continue;   // no distance yet
    const target = min(p.cm / 100, SHOW_M) * perMetre;
    shown[p.board] = lerp(shown[p.board] || target, target, 0.15);
    const a = boardAngle(p.board);
    const x = cx + cos(a) * shown[p.board];
    const y = cy + sin(a) * shown[p.board];
    stroke(boardColour(p.board, 120));
    strokeWeight(2 * k);
    line(cx, cy, x, y);
    noStroke();
    fill(boardColour(p.board));
    circle(x, y, 44 * k);
    fill(20);
    textAlign(CENTER, CENTER);
    textSize(15 * k);
    text(p.board, x, y);
  }
  noStroke();
  fill(255);
  circle(cx, cy, 52 * k);
  fill(20);
  textAlign(CENTER, CENTER);
  textSize(15 * k);
  text('you', cx, cy);

  // the words: who is nearest, and how far
  fill(255);
  textAlign(CENTER, TOP);
  if (!bleConnected) {
    textSize(24 * k);
    text('Connect to Board-' + BOARD_NUMBER, cx, 90 * k);
  } else if (partners.length === 0) {
    textSize(28 * k);
    text('Nobody yet', cx, 80 * k);
    fill(170);
    textSize(16 * k);
    text('Your board hears boards with the same GROUP and CHANNEL.', 30 * k, 120 * k, width - 60 * k, 60 * k);
  } else if (!nearest) {
    textSize(28 * k);
    text('Measuring...', cx, 80 * k);
  } else {
    textSize(20 * k);
    text(nearest.cm / 100 < CLOSE_M ? 'close to ' + nearest.board : 'nearest is ' + nearest.board, cx, 70 * k);
    textSize(44 * k);
    textStyle(BOLD);
    text(metresText(nearest.cm), cx, 96 * k);
    textStyle(NORMAL);
  }

  // every partner, nearest first, with its distance and strength
  textSize(17 * k);
  for (let i = 0; i < partners.length; i++) {
    const p = partners[i];
    const y = height - 150 * k + i * 26 * k;
    fill(boardColour(p.board));
    circle(40 * k, y, 14 * k);
    fill(255);
    textAlign(LEFT, CENTER);
    text(p.board + '   ' + (p.cm < 0 ? 'measuring' : metresText(p.cm)), 58 * k, y);
    fill(150);
    textAlign(RIGHT, CENTER);
    text(p.rssi + ' dBm', width - 30 * k, y);
  }

  drawStatus(k);
}

// a distance as words, like 1.4 m
function metresText(cm) {
  return (cm / 100).toFixed(1) + ' m';
}

// each board has its own angle and colour, from its number, so they stay put
function boardAngle(board) {
  return radians((Number(board) * 137.5) % 360);
}

function boardColour(board, alpha = 255) {
  colorMode(HSB, 360, 100, 100, 255);
  const c = color((Number(board) * 137.5) % 360, 60, 100, alpha);
  colorMode(RGB, 255);
  return c;
}

function connectOrDisconnect() {
  if (bleConnected) {
    bleDisconnect();
  } else {
    bleConnect();   // opens the list of boards. Pick Board- and your number
  }
}

function drawStatus(k) {
  fill(150);
  noStroke();
  textAlign(LEFT, BOTTOM);
  textSize(14 * k);
  let words = 'Not connected. Looking for Board-' + BOARD_NUMBER;
  if (bleConnected) words = 'Connected to ' + bleDeviceName;
  if (!bleSupported) words = 'No Bluetooth here. Use Chrome, or Bluefy on an iPhone.';
  text(words, 20 * k, height - 16 * k);
  connectButton.html(bleConnected ? 'Disconnect' : 'Connect');
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

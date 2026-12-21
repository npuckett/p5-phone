// Example 1: Signal Strength (the phone side)
// Up to five people, a board each. Your board hears the others in its group and measures how
// strong each one is (RSSI). This page shows it: you in the middle, and the others around you.
// The stronger a board, the closer its dot.
//
// RSSI is a negative number, in dBm. About -30 is touching, -50 is an arm's length,
// -70 is across a room. It jumps around. Hands, bodies and walls all change it.
// Turn your back on someone and they seem to step away. Example 2 measures time instead.
//
// Arduino code for the board: SignalStrength.zip
//   https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/1-signal-strength/SignalStrength.zip
//
// Bluetooth from a web page works in Chrome on Android and on a laptop.
// On an iPhone, open this page in the Bluefy app. Example 3 needs no Bluetooth.
//
// Try this:
//   Two boards, two phones. Walk apart and back. Watch the dot and the number.
//   Stand still and turn round. Does the other person move?
//   Hold your board in your fist. Then hold it up.
//
// Key data:
//   partners    the other boards your board hears: [{ board, rssi, cm }], strongest first.
//               board is three digits, like '911'. rssi is in dBm. cm is -1 here (example 2 fills it)
//   nearest     the strongest partner, or null

// 1. YOUR BOARD NUMBER
// Three digits, the same as BOARD_NUMBER in the Arduino code. The other boards in your group
// are found by the board: they have the same GROUP.
// Change '910' at the end of the line below to your number. (The first part lets a page
// address such as ...?board=911 choose the board. Leave it.)
const BOARD_NUMBER = new URLSearchParams(location.search).get('board') || '910';

// 2. THE ADDRESSES (UUIDs). They match the Arduino code.
const SERVICE_UUID = '19b10000-e8f2-537e-4f6c-d104768a1' + BOARD_NUMBER;
const PARTNERS_UUID = '19b10005-e8f2-537e-4f6c-d104768a1' + BOARD_NUMBER;

// 3. THE FEEL. Change these after you have walked apart and back once
const TOUCHING = -35;   // this strong or stronger: touching
const NEAR = -55;       // this strong or stronger: near
const FAR = -75;        // weaker than this: far away

let partners = [];      // the other boards, strongest first
let nearest = null;
let shown = {};         // where each dot is drawn. it eases toward the new reading
let connectButton;

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont('system-ui');

  // 4. SET UP BLUETOOTH. bytes means the page gets the raw bytes and reads them itself:
  // five bytes for each partner (see readPartners below). notify: true means the board
  // sends them five times a second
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

// 5. NEW READINGS ARRIVED
function bleReceive(name, value) {
  if (name === 'partners') {
    partners = readPartners(value);
    partners.sort(function (a, b) {
      return b.rssi - a.rssi;
    });
    nearest = partners[0] || null;
  }
}

function bleReady() {
  bleRead('partners');
}

// Five bytes for each partner:
//   two for its number (the low byte first), one for its RSSI (-128 to 127),
//   two for its distance in cm (65535 means no distance)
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

  // 6. USE IT. You are in the middle. Each partner sits at its own angle, and the stronger
  // its signal, the nearer the middle. map() turns -30 (touching) to -90 (gone) into a radius
  const cx = width / 2;
  const cy = height * 0.48;
  const reach = min(width, height * 0.6) * 0.42;
  noFill();
  stroke(50);
  strokeWeight(1);
  circle(cx, cy, reach * 2);
  circle(cx, cy, reach);

  for (const p of partners) {
    const target = map(p.rssi, -30, -90, 0.12, 1, true) * reach;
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

  // the words: who is strongest, and how close that sounds
  fill(255);
  textAlign(CENTER, TOP);
  if (!bleConnected) {
    textSize(24 * k);
    text('Connect to Board-' + BOARD_NUMBER, cx, 90 * k);
  } else if (!nearest) {
    textSize(28 * k);
    text('Nobody yet', cx, 80 * k);
    fill(170);
    textSize(16 * k);
    text('Your board hears boards with the same GROUP and CHANNEL.', 30 * k, 120 * k, width - 60 * k, 60 * k);
  } else {
    textSize(20 * k);
    text(nearest.board + ' is', cx, 70 * k);
    textSize(40 * k);
    textStyle(BOLD);
    text(closeness(nearest.rssi), cx, 96 * k);
    textStyle(NORMAL);
  }

  // every partner, strongest first, with its number
  textSize(17 * k);
  for (let i = 0; i < partners.length; i++) {
    const p = partners[i];
    const y = height - 150 * k + i * 26 * k;
    fill(boardColour(p.board));
    circle(40 * k, y, 14 * k);
    fill(255);
    textAlign(LEFT, CENTER);
    text(p.board + '   ' + closeness(p.rssi), 58 * k, y);
    textAlign(RIGHT, CENTER);
    text(p.rssi + ' dBm', width - 30 * k, y);
  }

  drawStatus(k);
}

// a word for the strength. Change TOUCHING, NEAR and FAR above to fit your space
function closeness(rssi) {
  if (rssi >= TOUCHING) return 'touching';
  if (rssi >= NEAR) return 'near';
  if (rssi >= FAR) return 'in the room';
  return 'far away';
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

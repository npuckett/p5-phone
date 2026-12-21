// 3 To the Laptop: the phone page
// The laptop reads every board through its gateway and shares one table of distances. This page
// joins the same Share room and only reads it. It finds your board in the table and shows the
// others around you: in metres if the boards measure time of flight, by signal strength if not.
// No Bluetooth, so it works in Safari on an iPhone.
//
// Join from the laptop's QR code. It carries the server and the room.
// Then type your board number, or add ?board=910 to the address.
//
// Try this:
//   Open it on two phones with two board numbers. Walk apart and back.
//   Compare it with examples 1 and 2. Is the laptop slower? Steadier?
//
// Key data:
//   partners    the boards your board measured: [{ board, cm, rssi }], nearest first.
//               cm is -1 when there is no distance (a Signal Strength board)
//   nearest     the first of partners, or null
//   CLOSE_M     how near counts as close, in metres

// Your Share server: deploy companion/P5PhoneShare (wrangler deploy) and paste its address here,
// or add ?shareHost=https://....workers.dev to the page address.
const SHARE_HOST = 'https://YOUR_SUBDOMAIN.workers.dev';
const ROOM = 'distance';   // your room. the laptop uses the same one

// 1. YOUR BOARD NUMBER: from the address, such as ...?board=910. Without one, the page asks
let BOARD_NUMBER = new URLSearchParams(location.search).get('board') || '';

// 2. THE FEEL
const CLOSE_M = 1;          // nearer than this, in metres, counts as close
const SHOW_M = 5;           // the outer ring, in metres

let partners = [];
let nearest = null;
let shown = {};             // where each dot is drawn. it eases toward the new reading
let numberBox, goButton;

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont('system-ui');

  // no board number yet: ask for one, then join
  if (!BOARD_NUMBER) {
    numberBox = createInput('', 'number');
    numberBox.attribute('placeholder', '910');
    numberBox.style('font', '700 28px system-ui');
    numberBox.style('width', '120px');
    goButton = createButton('Go');
    goButton.style('font', '700 24px system-ui');
    goButton.mousePressed(useThisNumber);
    placeTheBox();
    return;
  }
  joinTheRoom();
}

function joinTheRoom() {
  // this page only reads the table, so it is quiet: it doesn't get the other phones' values
  shareSetup({
    host: SHARE_HOST,
    room: ROOM,
    app: 'distance',
    me: { role: 'phone', board: BOARD_NUMBER },
    quiet: true
  });
  enablePermissionsTap(['share'], 'Tap to join');   // the tap joins the room
  showDesktopQr();   // on a laptop: a QR code, so a phone can open it
}

function useThisNumber() {
  const n = String(numberBox.value()).trim();
  if (!/^\d{1,3}$/.test(n)) return;
  BOARD_NUMBER = n.padStart(3, '0');
  numberBox.remove();
  goButton.remove();
  numberBox = null;
  // keep the number in the address, so a reload remembers it. The Web Editor's preview
  // has no address to change, so there it is only remembered until the page closes
  try {
    const q = new URLSearchParams(location.search);
    q.set('board', BOARD_NUMBER);
    history.replaceState(null, '', '?' + q.toString());
  } catch (e) {}
  joinTheRoom();
}

function placeTheBox() {
  numberBox.position(width / 2 - 110, height / 2);
  goButton.position(width / 2 + 40, height / 2);
}

// 3. FIND YOUR BOARD IN THE TABLE. Each pair is { a, b, group, cm, rssi }
function readMyPairs() {
  partners = [];
  const pairs = shared.pairs;
  if (!pairs || typeof pairs !== 'object') return;
  for (const key of Object.keys(pairs)) {
    const p = pairs[key];
    if (!p) continue;
    if (p.a === BOARD_NUMBER) partners.push({ board: p.b, cm: p.cm, rssi: p.rssi });
    if (p.b === BOARD_NUMBER) partners.push({ board: p.a, cm: p.cm, rssi: p.rssi });
  }
  // nearest first: by distance when there is one, else by strength
  partners.sort(function (a, b) {
    if (a.cm >= 0 && b.cm >= 0) return a.cm - b.cm;
    if (a.cm >= 0 || b.cm >= 0) return a.cm >= 0 ? -1 : 1;
    return b.rssi - a.rssi;
  });
  nearest = partners[0] || null;
}

function draw() {
  const k = min(width / 390, height / 700);   // one size unit for this screen
  background(20);
  if (!BOARD_NUMBER) {
    fill(255);
    noStroke();
    textAlign(CENTER, BOTTOM);
    textSize(24 * k);
    text('Your board number', width / 2, height / 2 - 20);
    return;
  }
  readMyPairs();
  const metres = nearest && nearest.cm >= 0;   // time of flight boards. Otherwise signal strength

  // someone is close: the screen fills with their colour
  if (metres && nearest.cm / 100 < CLOSE_M) {
    noStroke();
    fill(boardColour(nearest.board, 70));
    rect(0, 0, width, height);
  }

  // 4. USE IT. You in the middle. With distances, a ring every metre. With signal strength
  // only, the stronger a board, the nearer the middle (-30 dBm touching, -90 gone)
  const cx = width / 2;
  const cy = height * 0.48;
  const reach = min(width, height * 0.6) * 0.42;
  const perMetre = reach / SHOW_M;
  strokeWeight(1);
  textSize(12 * k);
  for (let m = 1; m <= SHOW_M; m++) {
    if (!metres && m % 2 === 0) continue;   // signal strength has no metres: two plain rings
    stroke(metres && m === CLOSE_M ? 110 : 50);
    noFill();
    circle(cx, cy, m * perMetre * 2);
    if (metres) {
      noStroke();
      fill(110);
      textAlign(LEFT, BOTTOM);
      text(m + ' m', cx + 3 * k, cy - m * perMetre - 2 * k);
    }
  }
  for (const p of partners) {
    let target;
    if (metres) {
      if (p.cm < 0) continue;
      target = min(p.cm / 100, SHOW_M) * perMetre;
    } else {
      target = map(p.rssi, -30, -90, 0.12, 1, true) * reach;
    }
    shown[p.board] = lerp(shown[p.board] || target, target, 0.15);
    const a = radians((Number(p.board) * 137.5) % 360);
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
  text(BOARD_NUMBER, cx, cy);

  // the words at the top
  fill(255);
  textAlign(CENTER, TOP);
  if (!shareConnected) {
    textSize(20 * k);
    text(serverStatusText(), 20 * k, 80 * k, width - 40 * k, 120 * k);
  } else if (!nearest) {
    textSize(28 * k);
    text('Nobody yet', cx, 70 * k);
    fill(170);
    textSize(16 * k);
    text('The laptop shares what the gateway hears. Is board ' + BOARD_NUMBER + ' on, and is the laptop connected?',
      30 * k, 110 * k, width - 60 * k, 80 * k);
  } else {
    textSize(20 * k);
    text((metres && nearest.cm / 100 < CLOSE_M ? 'close to ' : 'nearest is ') + nearest.board, cx, 70 * k);
    textSize(44 * k);
    textStyle(BOLD);
    text(metres ? (nearest.cm / 100).toFixed(1) + ' m' : nearest.rssi + ' dBm', cx, 96 * k);
    textStyle(NORMAL);
  }

  // everyone, nearest first
  textSize(17 * k);
  for (let i = 0; i < partners.length; i++) {
    const p = partners[i];
    const y = height - 150 * k + i * 26 * k;
    fill(boardColour(p.board));
    circle(40 * k, y, 14 * k);
    fill(255);
    textAlign(LEFT, CENTER);
    text(p.board + (p.cm >= 0 ? '   ' + (p.cm / 100).toFixed(1) + ' m' : ''), 58 * k, y);
    fill(150);
    textAlign(RIGHT, CENTER);
    text(p.rssi + ' dBm', width - 30 * k, y);
  }

  fill(150);
  textAlign(LEFT, BOTTOM);
  textSize(14 * k);
  text('Board ' + BOARD_NUMBER + '. ' + serverStatusText(), 20 * k, height - 16 * k);
}

// each board has its own colour, from its number. The laptop uses the same one
function boardColour(board, alpha = 255) {
  colorMode(HSB, 360, 100, 100, 255);
  const c = color((Number(board) * 137.5) % 360, 60, 100, alpha);
  colorMode(RGB, 255);
  return c;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  if (numberBox) placeTheBox();
}

// the Share status, or what to do when the page has no server yet
function serverStatusText() {
  const fromAddress = new URLSearchParams(location.search).has('shareHost');
  if (SHARE_HOST.includes('YOUR_SUBDOMAIN') && !fromAddress) {
    return 'No Share server: set SHARE_HOST, or ?shareHost= in the address.';
  }
  return shareStatusText();
}

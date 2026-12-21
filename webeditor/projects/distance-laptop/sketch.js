// 3 To the Laptop: the laptop page
// One gateway board on this laptop's USB cable hears every board in the room. This page reads
// what it hears (Web Serial), puts every distance in one table, and shares the table with the
// phones through Share. A phone only has to read it, so the phones need no Bluetooth.
//
// The boards run example 1 (Signal Strength) or example 2 (Time of Flight) with
// TELL_MY_PHONE set to false. The gateway board runs Gateway.zip.
// Run this page in Chrome on a laptop. Phones join with the QR code.
//
// The table: each row is one board, and each column what that board measured to another.
// The two boards in a pair measure each other, so each pair has two readings. They should agree.
// The page averages them for the phones.
// The lines under the table are each pair over the last minute: the distance in white and the
// signal strength in yellow. Walk two boards apart and back, and compare the two lines.
//
// Recording: the page keeps the readings since you connected, up to KEEP_ROWS. Save writes them
// to a CSV file, one row for each reading, to open in a spreadsheet. It keeps what the boards
// sent, before the calibration below.
//
// Calibration: time of flight reads too far, sometimes by many metres, and each pair can be
// different. Put two boards exactly 1 m apart with nothing between them, wait 15 seconds, and
// click "set 1 m" on that pair. From then on the page takes that much off the pair. Shift-click
// to take it away. The browser remembers it on this laptop. Calibrate each pair once.
//
// Your room: change ROOM to your room. The phones must use the same one.
// Only one laptop writes the table. Open this page once for a room.
//
// Key data:
//   boards        what each board last said: { '910': { group, gateway, seen, heard: { '911': { rssi, cm } } } }
//   pairKey(a, b) the name of a pair, the lower number first, like '910-911'
//   pairNow(a, b) what the pair is now: { cm, rssi }, both directions averaged and calibrated.
//                 cm is -1 with no distance
//   offsets       the calibration for each pair, in cm: { '910-911': 2240 }
//   shared.pairs  what the phones read: { '910-911': { a, b, group, cm, rssi } }

// Your Share server: deploy companion/P5PhoneShare (wrangler deploy) and paste its address here,
// or add ?shareHost=https://....workers.dev to the page address.
const SHARE_HOST = 'https://YOUR_SUBDOMAIN.workers.dev';
const ROOM = 'distance';   // your room. the phones use the same one
// The page the QR code opens on the phones. On a site, it is the phone/ folder beside this one.
// The Web Editor has no folder beside it, so there the QR opens p5-phone's copy of the phone page.
// To use your own copy, paste its link here (in the Web Editor: File > Share > Fullscreen).
const PHONE_PAGE = location.hostname.endsWith('p5js.org') || location.protocol === 'blob:'
  ? 'https://npuckett.github.io/p5-phone/examples/Distance%20by%20Radio/3-to-the-laptop/phone/'
  : new URL('../phone/', location.href).href;

// the feel of the piece
const LOST_AFTER_MS = 3000;   // a board not heard for this long is gone
const HISTORY_MS = 60000;     // the lines under the table show this much time
const SEND_EVERY_MS = 250;    // send changes to the phones four times a second
const KEEP_ROWS = 300000;     // the recording keeps this many rows, about 10 minutes of a full room

let boards = {};       // what each board last said
let history = {};      // each pair over time: { '910-911': [{ t, cm, rssi }] }
let recording = ['time_ms,group,board,gateway_dbm,partner,rssi_dbm,cm'];
let gateway = null;    // the gateway's last 'listening' line: { channel, messages, at }
let chosenGroup = -1;  // the group on the screen
let groupTabs = [];    // where each group's tab is drawn, for the mouse
let sentPairs = {};    // what the phones have, so only changes are sent
let offsets = loadOffsets();
let oneMetreButtons = [];   // where each pair's "set 1 m" is drawn, for the mouse
let connectButton, saveButton;
let u = 1;             // one size unit. 1 is a 1280 by 720 screen
let qrSize = 160;

function setup() {
  createCanvas(windowWidth, windowHeight);
  textFont('system-ui');
  sizeThePage();

  shareSetup({
    host: SHARE_HOST,
    room: ROOM,
    app: 'distance',
    shared: { pairs: {} },
    me: { role: 'laptop' }
  });
  shareConnect().catch(function () {});   // a laptop needs no tap to join
  // on a timer, not in draw(): a tab hidden behind another one stops drawing, but its timers
  // keep going, so the phones still get the table while the slides are up
  setInterval(sendPairs, SEND_EVERY_MS);

  connectButton = createButton('Connect the gateway');
  connectButton.mousePressed(function () {
    if (serialConnected) disconnectSerial();
    else connectSerial(onLine);
  });
  saveButton = createButton('Save the readings (CSV)');
  saveButton.mousePressed(saveReadings);
  placeButtons();

  // the code takes a phone to the phone page, with the server and the room in its address
  if (location.protocol === 'https:' || location.protocol === 'blob:') {
    showDesktopQr({
      url: getShareJoinUrl(PHONE_PAGE),
      share: false,
      size: qrSize,
      position: 'bottom-right',
      label: 'Phones join here',
      closable: false,
      rememberDismiss: false
    });
  }
}

function sizeThePage() {
  u = min(width / 1280, height / 720);
  qrSize = round(150 * u);
}

function placeButtons() {
  const x = width - 330 * u;
  connectButton.position(x, 130 * u);
  saveButton.position(x, 180 * u);
  for (const b of [connectButton, saveButton]) {
    b.style('font', '600 ' + round(15 * u) + 'px system-ui');
    b.style('padding', round(8 * u) + 'px ' + round(14 * u) + 'px');
  }
}

// 1. A LINE ARRIVED FROM THE GATEWAY
function onLine(line) {
  let m;
  try {
    m = JSON.parse(line);
  } catch (err) {
    return;   // half a line from when the port opened. skip it
  }
  if (m.gateway === 'listening') {
    gateway = { channel: m.channel, messages: m.messages, at: millis() };
    serialStatus = 'Connected to the gateway.';
    return;
  }
  if (typeof m.board !== 'number' || !Array.isArray(m.heard)) return;

  // 2. KEEP WHAT THIS BOARD SAID
  const name = threeDigits(m.board);
  const b = { group: m.group, gateway: m.gateway, seen: millis(), heard: {} };
  for (const h of m.heard) {
    const partner = threeDigits(h.board);
    b.heard[partner] = { rssi: h.rssi, cm: typeof h.cm === 'number' ? h.cm : -1 };
    recording.push([round(millis()), m.group, name, m.gateway, partner, h.rssi, typeof h.cm === 'number' ? h.cm : ''].join(','));
  }
  if (m.heard.length === 0) recording.push([round(millis()), m.group, name, m.gateway, '', '', ''].join(','));
  if (recording.length > KEEP_ROWS + 20000) recording.splice(1, 20000);   // the oldest go, a block at a time
  boards[name] = b;
  if (chosenGroup < 0) chosenGroup = m.group;

  // and add each of its pairs to the history
  for (const partner of Object.keys(b.heard)) {
    const now = pairNow(name, partner);
    const key = pairKey(name, partner);
    if (!history[key]) history[key] = [];
    history[key].push({ t: millis(), cm: now.cm, rssi: now.rssi });
    while (history[key].length > 0 && history[key][0].t < millis() - HISTORY_MS) history[key].shift();
  }
}

function threeDigits(n) {
  return String(n).padStart(3, '0');
}

function pairKey(a, b) {
  return Number(a) < Number(b) ? a + '-' + b : b + '-' + a;
}

// the boards heard lately, in one group, in number order
function boardsIn(group) {
  return Object.keys(boards).filter(function (name) {
    return boards[name].group === group && millis() - boards[name].seen < LOST_AFTER_MS;
  }).sort();
}

function groupsHeard() {
  const groups = [];
  for (const name of Object.keys(boards)) {
    const b = boards[name];
    if (millis() - b.seen < LOST_AFTER_MS && groups.indexOf(b.group) < 0) groups.push(b.group);
  }
  return groups.sort(function (a, b) {
    return a - b;
  });
}

// what board a measured to board b: { rssi, cm }, or null
function reading(a, b) {
  const from = boards[a];
  if (!from || millis() - from.seen > LOST_AFTER_MS) return null;
  return from.heard[b] || null;
}

// 3. ONE PAIR, BOTH WAYS, CALIBRATED
function pairNow(a, b) {
  const now = pairRaw(a, b);
  const offset = offsets[pairKey(a, b)] || 0;
  if (now.cm >= 0) now.cm = max(0, now.cm - offset);
  return now;
}

// Each board measured the other. Average what there is
function pairRaw(a, b) {
  const one = reading(a, b);
  const two = reading(b, a);
  const both = [one, two].filter(Boolean);
  const withCm = both.filter(function (r) {
    return r.cm >= 0;
  });
  return {
    rssi: both.length ? round(both.reduce(function (s, r) { return s + r.rssi; }, 0) / both.length) : 0,
    cm: withCm.length ? round(withCm.reduce(function (s, r) { return s + r.cm; }, 0) / withCm.length) : -1
  };
}

// 4. SEND THE PAIRS TO THE PHONES. Only what changed, four times a second
function sendPairs() {
  if (!shareConnected) return;
  if (!shared.pairs || typeof shared.pairs !== 'object') shared.pairs = {};
  const live = {};
  for (const group of groupsHeard()) {
    const names = boardsIn(group);
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const a = names[i];
        const b = names[j];
        if (!reading(a, b) && !reading(b, a)) continue;   // they don't hear each other
        const now = pairNow(a, b);
        const key = pairKey(a, b);
        live[key] = true;
        const old = sentPairs[key];
        if (old && abs(old.cm - now.cm) < 5 && abs(old.rssi - now.rssi) < 1) continue;
        const pair = { a: a, b: b, group: group, cm: now.cm, rssi: now.rssi };
        shared.pairs[key] = pair;
        sentPairs[key] = pair;
      }
    }
  }
  // a pair that has gone quiet is taken away
  for (const key of Object.keys(sentPairs)) {
    if (!live[key]) {
      delete shared.pairs[key];
      delete sentPairs[key];
    }
  }
}

// back after a lost connection: send everything again
function shareReady() {
  sentPairs = {};
  shared.pairs = {};
}

function draw() {
  background(20);

  const left = 40 * u;
  const colX = width - 340 * u;
  drawTabs(left, 40 * u);
  const names = chosenGroup >= 0 ? boardsIn(chosenGroup) : [];
  if (names.length === 0) {
    noStroke();
    fill(160);
    textSize(20 * u);
    textAlign(LEFT, TOP);
    text(serialConnected ? 'No boards yet. Are they on channel ' + (gateway ? gateway.channel : '?') +
      ', with TELL_MY_PHONE set to false?' : 'Connect the gateway board to start.', left, 110 * u, colX - left - 40 * u, 80 * u);
  } else {
    const below = drawTable(names, left, 100 * u);
    drawHistory(names, left, below + 30 * u, colX - left - 40 * u);
  }
  drawSide(colX, 300 * u);
}

// a tab for each group heard. click one to see it
function drawTabs(x, y) {
  groupTabs = [];
  textSize(16 * u);
  textAlign(LEFT, CENTER);
  for (const group of groupsHeard()) {
    const words = 'group ' + group + '  (' + boardsIn(group).length + ')';
    const tab = { x: x, y: y, w: textWidth(words) + 24 * u, h: 32 * u, group: group };
    groupTabs.push(tab);
    noStroke();
    fill(group === chosenGroup ? color(255, 200, 0) : 44);
    rect(tab.x, tab.y, tab.w, tab.h, 6 * u);
    fill(group === chosenGroup ? 20 : 220);
    text(words, tab.x + 12 * u, tab.y + tab.h / 2);
    x += tab.w + 8 * u;
  }
}

function mousePressed() {
  for (const b of oneMetreButtons) {
    if (mouseX >= b.x && mouseX <= b.x + b.w && mouseY >= b.y && mouseY <= b.y + b.h) {
      if (keyIsDown(SHIFT)) {
        delete offsets[b.key];
      } else {
        const raw = pairRaw(b.a, b.b);
        if (raw.cm >= 0) offsets[b.key] = raw.cm - 100;   // so that it reads 100 cm now
      }
      saveOffsets();
    }
  }
  for (const tab of groupTabs) {
    if (mouseX >= tab.x && mouseX <= tab.x + tab.w && mouseY >= tab.y && mouseY <= tab.y + tab.h) {
      chosenGroup = tab.group;
    }
  }
}

// the table: each row is one board, each column what it measured to another.
// it returns where the table ends
function drawTable(names, x, y) {
  const cellW = 120 * u;
  const cellH = 52 * u;
  noStroke();
  textAlign(CENTER, CENTER);
  fill(130);
  textSize(13 * u);
  text('measured by', x + cellW / 2, y + cellH / 2);
  for (let i = 0; i < names.length; i++) {
    fill(boardColour(names[i]));
    textSize(18 * u);
    text(names[i], x + (i + 1) * cellW + cellW / 2, y + cellH / 2);   // across the top: to
    text(names[i], x + cellW / 2, y + (i + 1) * cellH + cellH / 2);   // down the side: by
  }
  for (let r = 0; r < names.length; r++) {
    for (let c = 0; c < names.length; c++) {
      const cx = x + (c + 1) * cellW;
      const cy = y + (r + 1) * cellH;
      fill(r === c ? 26 : 34);
      rect(cx + 2 * u, cy + 2 * u, cellW - 4 * u, cellH - 4 * u, 4 * u);
      if (r === c) continue;
      const got = reading(names[r], names[c]);
      if (!got) {
        fill(90);
        textSize(13 * u);
        text("doesn't hear", cx + cellW / 2, cy + cellH / 2);
        continue;
      }
      fill(255);
      textSize(18 * u);
      text(got.cm >= 0 ? (got.cm / 100).toFixed(2) + ' m' : '-', cx + cellW / 2, cy + cellH / 2 - 9 * u);
      fill(255, 200, 0);
      textSize(13 * u);
      text(got.rssi + ' dBm', cx + cellW / 2, cy + cellH / 2 + 12 * u);
    }
  }
  fill(130);
  textSize(13 * u);
  textAlign(LEFT, TOP);
  const bottom = y + (names.length + 1) * cellH;
  text('Each row is what that board measured. The gateway hears each board at: ' + names.map(function (n) {
    return n + ' ' + boards[n].gateway + ' dBm';
  }).join(',  '), x, bottom + 6 * u, (names.length + 1) * cellW + 300 * u, 40 * u);
  return bottom + 30 * u;
}

// each pair over the last minute: distance in white (0 to 5 m, or more to fit),
// strength in yellow (-30 to -90 dBm)
function drawHistory(names, x, y, w) {
  const rowH = 46 * u;
  const labelW = 170 * u;
  let row = 0;
  oneMetreButtons = [];
  noStroke();
  fill(130);
  textSize(13 * u);
  textAlign(LEFT, BOTTOM);
  text('The last minute. White: distance, from 0 to the number at its left.  Yellow: signal strength, -30 to -90 dBm.  Both: lower is nearer.', x, y - 4 * u);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const key = pairKey(names[i], names[j]);
      const points = history[key] || [];
      const top = y + row * rowH;
      if (top + rowH > height - 20 * u) return;   // no room for more
      row++;
      noStroke();
      fill(30);
      rect(x + labelW, top, w - labelW, rowH - 6 * u, 4 * u);
      fill(220);
      textSize(15 * u);
      textAlign(LEFT, CENTER);
      text(key, x, top + rowH / 2 - 3 * u);
      const now = pairNow(names[i], names[j]);
      fill(150);
      textSize(12 * u);
      text((now.cm >= 0 ? (now.cm / 100).toFixed(2) + ' m  ' : '') + now.rssi + ' dBm', x, top + rowH / 2 + 12 * u);
      // the calibration button, for pairs that measure distance
      if (now.cm >= 0) {
        const b = { x: x + 84 * u, y: top + 4 * u, w: 74 * u, h: 22 * u, key: key, a: names[i], b: names[j] };
        oneMetreButtons.push(b);
        fill(44);
        rect(b.x, b.y, b.w, b.h, 4 * u);
        fill(offsets[key] !== undefined ? color(92, 224, 138) : 220);
        textAlign(CENTER, CENTER);
        textSize(12 * u);
        text(offsets[key] !== undefined ? '-' + offsets[key] + ' cm' : 'set 1 m', b.x + b.w / 2, b.y + b.h / 2);
      }
      // the distance scale: 5 m, or more if the pair reads further. before calibration it can read 20 m or more
      let farthest = 500;
      for (const p of points) farthest = max(farthest, p.cm);
      farthest = ceil(farthest / 100) * 100;
      drawLine(points, 'cm', 0, farthest, color(255), x + labelW, top, w - labelW, rowH - 6 * u);
      drawLine(points, 'rssi', -30, -90, color(255, 200, 0), x + labelW, top, w - labelW, rowH - 6 * u);
      // the scale, top left: the newest readings are on the right, so it covers the oldest
      noStroke();
      fill(30);
      rect(x + labelW + 2 * u, top + 2 * u, 34 * u, 15 * u, 3 * u);
      fill(130);
      textSize(11 * u);
      textAlign(LEFT, TOP);
      text(farthest / 100 + ' m', x + labelW + 6 * u, top + 4 * u);
    }
  }
}

function drawLine(points, field, near, far, colour, x, y, w, h) {
  noFill();
  stroke(colour);
  strokeWeight(1.5 * u);
  beginShape();
  for (const p of points) {
    if (field === 'cm' && p.cm < 0) continue;
    const px = map(p.t, millis() - HISTORY_MS, millis(), x, x + w);
    const py = map(p[field], near, far, y + h - 3 * u, y + 3 * u, true);
    vertex(px, py);
  }
  endShape();
}

// the column on the right: the gateway, Share, the recording, and the code for phones
function drawSide(x, w) {
  noStroke();
  textAlign(LEFT, TOP);
  fill(255);
  textStyle(BOLD);
  textSize(28 * u);
  text('To the Laptop', x, 34 * u);
  textStyle(NORMAL);
  fill(160);
  textSize(14 * u);
  text(serialStatus, x, 76 * u, w, 44 * u);
  connectButton.html(serialConnected ? 'Disconnect the gateway' : 'Connect the gateway');

  let y = 230 * u;
  fill(200);
  if (gateway && millis() - gateway.at < 3000) {
    text('Gateway on channel ' + gateway.channel + ', ' + gateway.messages + ' messages a second.', x, y, w, 40 * u);
  } else if (serialConnected) {
    fill(255, 200, 0);
    text('Nothing from the gateway. Is it running Gateway.ino? Press its RESET button.', x, y, w, 40 * u);
  }
  y += 44 * u;
  fill(200);
  text((recording.length - 1) + ' readings kept. Save them before you close the page.', x, y, w, 40 * u);
  y += 50 * u;

  fill(shareConnected ? color(92, 224, 138) : color(255, 200, 0));
  circle(x + 7 * u, y + 9 * u, 12 * u);
  fill(200);
  text(serverStatusText(), x + 22 * u, y, w - 22 * u, 40 * u);
  y += 44 * u;
  const phones = guestsWith('role', 'phone').length;
  text(phones + (phones === 1 ? ' phone' : ' phones') + ' reading the table.', x, y, w, 40 * u);
  y += 30 * u;
  if (guestsWith('role', 'laptop').length > 0) {
    fill(255, 200, 0);
    text('Another laptop is in this room. Only one page should write the table. Close one.', x, y, w, 54 * u);
  }
}

// the calibration, kept in this browser
function loadOffsets() {
  try {
    return JSON.parse(localStorage.getItem('distance-offsets')) || {};
  } catch (err) {
    return {};
  }
}

function saveOffsets() {
  try {
    localStorage.setItem('distance-offsets', JSON.stringify(offsets));
  } catch (err) {
    // a private window can say no. the calibration lasts until the page closes
  }
}

// every reading since the page opened, as a CSV file
function saveReadings() {
  const blob = new Blob([recording.join('\n') + '\n'], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'distances-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}

// each board has its own colour, from its number. The phones use the same one
function boardColour(board, alpha = 255) {
  colorMode(HSB, 360, 100, 100, 255);
  const c = color((Number(board) * 137.5) % 360, 60, 100, alpha);
  colorMode(RGB, 255);
  return c;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  sizeThePage();
  placeButtons();
}

// the Share status, or what to do when the page has no server yet
function serverStatusText() {
  const fromAddress = new URLSearchParams(location.search).has('shareHost');
  if (SHARE_HOST.includes('YOUR_SUBDOMAIN') && !fromAddress) {
    return 'No Share server: set SHARE_HOST, or ?shareHost= in the address.';
  }
  return shareStatusText();
}

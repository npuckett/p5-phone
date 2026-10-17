#!/usr/bin/env node
/**
 * Checks the Arduino Share client against the real Share server and real browsers.
 *
 * The "board" is test/board_host.cpp: the same protocol code an Uno R4 runs, built for
 * a computer with a plain socket instead of the board's TLS client. The browser
 * pages use p5-phone's own shareSetup(), so this shows that a board and p5-phone
 * agree about the protocol, in both directions.
 *
 * Needs:
 *   - a Share server running: (cd companion/P5PhoneShare && npx wrangler dev --port 8792 --ip 127.0.0.1)
 *   - the board built: see the top of board_host.cpp
 *   - Playwright with Chromium, and p5 1.x for the pages.
 *
 * Run (all paths can be changed with these variables):
 *   NODE_PATH=/path/to/p5-phone/node_modules \
 *   BOARD_BIN=/path/to/board_host SHARE_URL=http://127.0.0.1:8792 \
 *   P5_JS=/path/to/p5/lib/p5.js P5PHONE_JS=/path/to/src/p5-phone.js \
 *   node test/e2e-share.js
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const SHARE_URL = process.env.SHARE_URL || 'http://127.0.0.1:8792';
const P5_JS = process.env.P5_JS || path.join(__dirname, '../../../node_modules/p5/lib/p5.js');
const P5PHONE_JS = process.env.P5PHONE_JS || path.join(__dirname, '../../../src/p5-phone.js');
let ORIGIN = ''; // the little web server below fills this in
const RUN = Date.now().toString(36);
const APP = 'arduino-test';

const { rows, check, sleep, until, Board: BoardBase, report } = require('./helpers');
class Board extends BoardBase {
  constructor(room, extra = []) { super(SHARE_URL, room, APP, extra); }
}

// ---------- browser pages that use p5-phone ----------

function pageHtml(config) {
  return `<!doctype html><html><head>
<script src="/p5.js"></script><script src="/p5-phone.js"></script></head><body>
<script>
window.evlog = [];
function setup() { createCanvas(50, 50); shareSetup(${JSON.stringify(config)}); shareConnect().catch(function () {}); window.ready = true; }
function draw() {}
function shareEvent(n, d) { evlog.push({ n: n, d: d }); }
</script></body></html>`;
}

// A small web server for the pages. A real one on 127.0.0.1 keeps Chromium's
// local-network checks happy when the page talks to a Share server on 127.0.0.1.
const configs = new Map();
const web = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') {
    res.setHeader('content-type', 'text/html');
    return res.end(pageHtml(configs.get(u.searchParams.get('c'))));
  }
  const file = u.pathname === '/p5.js' ? P5_JS : u.pathname === '/p5-phone.js' ? P5PHONE_JS : null;
  if (!file) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', 'application/javascript');
  res.end(fs.readFileSync(file));
});

async function openPage(browser, config) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  const key = Math.random().toString(36).slice(2);
  configs.set(key, config);
  await p.goto(ORIGIN + '/?c=' + key);
  await p.waitForFunction(() => window.shareConnected === true, null, { timeout: 8000 });
  return p;
}

const pageState = (p) => p.evaluate(() => ({
  isHost: window.shareIsHost,
  id: window.shareClientId,
  shared: JSON.parse(JSON.stringify(window.shared)),
  guests: window.guests.map((g) => Object.assign({ id: g.id }, JSON.parse(JSON.stringify(g)))),
  evlog: window.evlog.slice(),
}));

// ---------- scenarios ----------

async function mainScenario(browser) {
  const S = 'board and phones';
  const room = `main-${RUN}`;
  const A = await openPage(browser, {
    host: SHARE_URL, room, app: APP,
    shared: { average: { x: 0, y: 0, n: 0 }, hits: 0, mode: 'calm', flag: true },
    me: { role: 'phone', name: 'Pip', x: 0.5, y: -0.25 },
  });
  check(S, 'phone A is the host of the empty room', (await pageState(A)).isHost === true);

  const board = new Board(room);
  check(S, 'board joins (welcome received)', !!(await board.waitLine(/^EV connect/, 0, 8000)));
  let st = await board.state();
  check(S, 'board is not the host', st.host === '0' && st.connected === '1', JSON.stringify(st));
  check(S, 'board has a client id', st.id && st.id.length > 8, st.id);
  check(S, 'board sees one guest, a phone', st.guests === '1' && st.phones === '1', `${st.guests}/${st.phones}`);
  check(S, 'guest x', (await board.num('guest 0 x', 'guest 0 x')) === 0.5);
  check(S, 'guest y (negative)', (await board.num('guest 0 y', 'guest 0 y')) === -0.25);
  check(S, 'guest text compared (role)', /= 1/.test(await board.ask('is 0 role phone', /^OUT is/)));
  check(S, 'guest text compared (name)', /= 1/.test(await board.ask('is 0 name Pip', /^OUT is/)));
  check(S, 'a different text is not equal', /= 0/.test(await board.ask('is 0 name Moss', /^OUT is/)));
  check(S, 'average of guests', (await board.num('avg x phone', 'avg x')) === 0.5);
  check(S, 'shared nested number', (await board.num('shared average.x', 'shared average.x')) === 0);
  check(S, 'shared text', /text=calm/.test(await board.ask('shared mode', /^OUT shared mode/)));
  check(S, 'shared bool', /bool=1/.test(await board.ask('shared flag', /^OUT shared flag/)));

  // The board's own values reach the page.
  board.send('setme value 512');
  board.send('setme tilt.x 0.25');
  board.send('setme label lamp one');
  board.send('setme on true');
  const seen = await until(async () => {
    const s = await pageState(A);
    const g = s.guests.find((x) => x.role === 'board');
    return g && g.value === 512 && g.tilt && g.tilt.x === 0.25 && g.label === 'lamp one' && g.on === true;
  });
  const s1 = await pageState(A);
  const bg = s1.guests.find((x) => x.role === 'board');
  check(S, 'page sees the board in guests with role board', !!bg, JSON.stringify(bg));
  check(S, 'page sees me.value, a nested name, text and a bool', !!seen, JSON.stringify(bg));
  check(S, 'the board id is the one the board reports', bg && bg.id === st.id);

  // Changes arrive from the page.
  const B = await openPage(browser, {
    host: SHARE_URL, room, app: APP, me: { role: 'phone', name: 'Moss', x: -0.1, y: 0.2 },
  });
  const two = await until(async () => (await board.state()).phones === '2');
  check(S, 'board sees a second phone join', !!two);
  check(S, 'average over two phones', Math.abs((await board.num('avg x phone', 'avg x')) - 0.2) < 1e-6);
  await B.evaluate(() => { window.me.x = 0.9; });
  const moved = await until(async () => Math.abs((await board.num('avg x phone', 'avg x')) - 0.7) < 1e-6);
  check(S, 'a phone changing me.x reaches the board', !!moved);
  await B.evaluate(() => { window.me.pos = { a: 1, b: 2 }; });
  const nested = await until(async () => (await board.num('guest 0 pos.a', 'guest 0 pos.a')) === 1 ||
    (await board.num('guest 1 pos.a', 'guest 1 pos.a')) === 1);
  check(S, 'a phone setting an object makes dotted names', !!nested);
  await B.evaluate(() => { window.me.pos = { a: 7 }; });
  const replaced = await until(async () => {
    for (const i of [0, 1]) {
      const l = await board.ask(`guest ${i} pos.b`, new RegExp('^OUT guest ' + i + ' pos.b'));
      if (l && /has=1/.test(l)) return false;
    }
    return true;
  });
  check(S, 'replacing an object removes names it no longer has', !!replaced);

  // A projector page.
  const C = await openPage(browser, {
    host: SHARE_URL, room, app: APP, me: { role: 'projector', x: 100 },
  });
  const three = await until(async () => (await board.state()).guests === '3');
  st = await board.state();
  check(S, 'board sees the projector as a guest but not a phone', three && st.phones === '2', `${st.guests}/${st.phones}`);
  check(S, 'average skips the projector', Math.abs((await board.num('avg x', 'avg x')) - 0.7) < 1e-6);
  check(S, 'phones with role phone only', /= 2/.test(await board.ask('phones phone', /^OUT phones/)));
  check(S, 'phones with role projector', /= 1/.test(await board.ask('phones projector', /^OUT phones/)));

  // The room's shared object.
  await A.evaluate(() => { window.shared.average = { x: 0.3, y: 0.1, n: 2 }; window.shared.mode = 'wild'; });
  const sharedOk = await until(async () => Math.abs((await board.num('shared average.x', 'shared average.x')) - 0.3) < 1e-6);
  check(S, 'shared object replaced by a page', !!sharedOk);
  check(S, 'shared number n', (await board.num('shared average.n', 'shared average.n')) === 2);
  check(S, 'shared text updated', await until(async () => /text=wild/.test(await board.ask('shared mode', /^OUT shared mode/))));
  await A.evaluate(() => { delete window.shared.mode; });
  check(S, 'shared name deleted', await until(async () => /has=0/.test(await board.ask('shared mode', /^OUT shared mode/))));

  board.send('setshared score 7');
  board.send('setshared title hello there');
  const wrote = await until(async () => {
    const s = await pageState(A);
    return s.shared.score === 7 && s.shared.title === 'hello there';
  });
  check(S, 'the board can write shared', !!wrote);
  check(S, 'the board sees its own shared write', (await board.num('shared score', 'shared score')) === 7);

  // Events both ways.
  await A.evaluate(() => { shareEmit('hit', 5); shareEmit('note', 'C#'); shareEmit('bare'); });
  check(S, 'event with a number reaches the board', !!(await board.waitLine(/^EV event hit 5/, 0, 3000)));
  check(S, 'event with text reaches the board', !!(await board.waitLine(/^EV event note 0 text=C#/, 0, 3000)));
  check(S, 'event with no data reaches the board', !!(await board.waitLine(/^EV event bare 0/, 0, 3000)));
  board.send('emit pulse 3');
  board.send('emit say hello');
  board.send('emit nodata');
  const ev = await until(async () => {
    const e = (await pageState(B)).evlog;
    return e.some((x) => x.n === 'pulse' && x.d === 3) && e.some((x) => x.n === 'say' && x.d === 'hello') &&
      e.some((x) => x.n === 'nodata');
  });
  check(S, 'board events reach other pages', !!ev, JSON.stringify((await pageState(B)).evlog));

  // Host handoff does not make the board a problem.
  await A.context().close();
  const left = await until(async () => (await board.state()).guests === '2');
  check(S, 'board sees a phone leave', !!left);
  st = await board.state();
  check(S, 'status still connected', st.status === 'connected' && st.reconnects === '0', JSON.stringify(st));

  // The board leaves.
  board.send('end');
  const gone = await until(async () => !(await pageState(B)).guests.some((g) => g.role === 'board'));
  check(S, 'a deliberate leave removes the board from guests', !!gone);

  for (const p of [B, C]) check(S, 'page had no errors', p.errors.length === 0, p.errors.join(' | '));
  await B.context().close();
  await C.context().close();
  await board.quit();
  check(S, 'board program ran clean (no sanitizer output)', board.stderr === '', board.stderr.slice(0, 200));
}

// The board is in the room first. Phones join afterwards.
async function boardFirst(browser) {
  const S = 'board first';
  const room = `first-${RUN}`;
  const board = new Board(room);
  await board.waitLine(/^EV connect/, 0, 8000);
  let st = await board.state();
  check(S, 'board alone in the room is the host', st.host === '1' && st.guests === '0');
  board.send('setme value 10');
  await sleep(300);
  const A = await openPage(browser, { host: SHARE_URL, room, app: APP, shared: { seed: 1 }, me: { role: 'phone', name: 'A' } });
  const s = await pageState(A);
  check(S, 'the board started the room with an empty shared, so the phone\'s own seed was ignored (see the README)', JSON.stringify(s.shared) === '{}', JSON.stringify(s.shared));
  const bg = s.guests.find((g) => g.role === 'board');
  check(S, 'a phone joining sees the board with its value', bg && bg.value === 10, JSON.stringify(bg));
  check(S, 'the phone is not the host', s.isHost === false);
  await board.waitLine(/^EV connect/, 0);
  const one = await until(async () => (await board.state()).guests === '1');
  check(S, 'board sees the phone', !!one);
  await A.context().close();
  const zero = await until(async () => (await board.state()).guests === '0');
  check(S, 'board sees the phone leave', !!zero);
  await board.quit();
  check(S, 'board program ran clean', board.stderr === '', board.stderr.slice(0, 200));
}

// The server picks the lowest id as the new host. It does not know a board is not a page.
async function hostHandoff(browser) {
  const S = 'host handoff (a finding, not something to fix in the board)';
  const room = `host-${RUN}`;
  const A = await openPage(browser, { host: SHARE_URL, room, app: APP, me: { role: 'phone' } });
  const board = new Board(room);
  await board.waitLine(/^EV connect/, 0, 8000);
  check(S, 'phone A is host, the board is not', (await pageState(A)).isHost && (await board.state()).host === '0');
  await A.context().close();
  const becameHost = await until(async () => (await board.state()).host === '1');
  check(S, 'when the only other guest (the host) leaves, the board becomes host', !!becameHost);
  const B = await openPage(browser, { host: SHARE_URL, room, app: APP, me: { role: 'phone' } });
  check(S, 'a phone joining next is not host, because the board holds it', (await pageState(B)).isHost === false);
  await B.context().close();
  await board.quit();
}

function wsUrlFor(room) {
  return SHARE_URL.replace(/^http/, 'ws') + '/parties/share-room/' + encodeURIComponent(APP + ':' + room);
}

// Does this server know the quiet option? Ask the way a board does: send hello with
// quiet:true and see whether the welcome says quiet. (An older server ignores the field.)
async function serverHasQuiet() {
  const room = `probe-${RUN}`;
  const ws = new WebSocket(wsUrlFor(room));
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 5000);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', v: 2, app: APP, room, me: {}, shared: {}, quiet: true }));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'welcome') {
        clearTimeout(timer);
        try { ws.close(1000); } catch (err) { /* ignore */ }
        resolve(m.quiet === true);
      }
    };
    ws.onerror = () => { clearTimeout(timer); resolve(false); };
  });
}

// A board that asks for quiet (setQuiet(true)) in a room with a phone and a projector page.
// With a server that has the option, the board gets no me changes, and still gets
// everything else. With an older server it is told nothing special and gets everything.
async function quietBoard(browser, serverQuiet) {
  const S = serverQuiet ? 'quiet board' : 'quiet board against a server without the option';
  const room = `quiet-${RUN}`;
  const A = await openPage(browser, {
    host: SHARE_URL, room, app: APP, shared: { average: { x: 0, y: 0, n: 0 } },
    me: { role: 'phone', name: 'Pip', x: 0.5, y: -0.25 },
  });
  const P = await openPage(browser, { host: SHARE_URL, room, app: APP, me: { role: 'projector', x: 100 } });

  const board = new Board(room, ['--share-quiet']);
  check(S, 'board joins', !!(await board.waitLine(/^EV connect/, 0, 8000)));
  check(S, 'the board\'s hello carries "quiet":true', !!(await board.waitLine(/^TX \{"type":"hello".*,"quiet":true\}$/, 0, 1000)),
    board.lines.find((l) => /^TX \{"type":"hello"/.test(l)));
  let st = await board.state();
  check(S, serverQuiet ? 'isQuiet() is true: the server agreed' : 'isQuiet() is false: the server is older and ignores it', st.quiet === (serverQuiet ? '1' : '0'), st.quiet);
  check(S, 'the board knows who is here: 2 guests, 1 phone (the projector is not a phone)', st.guests === '2' && st.phones === '1', `${st.guests}/${st.phones}`);
  check(S, 'and their roles', /= 1/.test(await board.ask('phones phone', /^OUT phones/)) && /= 1/.test(await board.ask('phones projector', /^OUT phones/)));
  check(S, 'the phone\'s value at the time the board joined is there', (await board.num('avg x phone', 'avg x')) === 0.5);

  // The phone changes me.x twenty times.
  const before = parseInt(st.in, 10);
  for (let i = 1; i <= 20; i++) {
    await A.evaluate((v) => { window.me.x = v; }, 0.5 + i / 100);
    await sleep(70);
  }
  await sleep(500);
  st = await board.state();
  const got = parseInt(st.in, 10) - before;
  const x = await board.num('avg x phone', 'avg x');
  if (serverQuiet) {
    check(S, 'the board is sent none of the phone\'s me changes (20 changes, 0 messages)', got === 0, `${got} messages`);
    check(S, 'so its copy of the phone still has the old x', x === 0.5, x);
  } else {
    check(S, 'an older server sends the board every change', got >= 10, `${got} messages`);
    check(S, 'and the board\'s copy of the phone is live', Math.abs(x - 0.7) < 1e-6, x);
  }

  // Everything else still arrives.
  await A.evaluate(() => { window.shared.average = { x: 0.3, y: 0.1, n: 1 }; });
  check(S, 'a shared change arrives', !!(await until(async () => Math.abs((await board.num('shared average.x', 'shared average.x')) - 0.3) < 1e-6)));
  await A.evaluate(() => { shareEmit('hit', 5); });
  check(S, 'an event arrives', !!(await board.waitLine(/^EV event hit 5/, 0, 3000)));
  board.send('setme value 512');
  board.send('setshared score 7');
  const wrote = await until(async () => {
    const ps = await pageState(P);
    const g = ps.guests.find((q) => q.role === 'board');
    return g && g.value === 512 && ps.shared.score === 7;
  });
  check(S, 'the board\'s own me and shared writes reach the pages', !!wrote);

  // A join and a leave.
  const C = await openPage(browser, { host: SHARE_URL, room, app: APP, me: { role: 'phone', name: 'Moss', x: -0.1 } });
  const joined = await until(async () => (await board.state()).guests === '3');
  st = await board.state();
  check(S, 'a phone joining reaches the board, with its role', !!joined && st.phones === '2', `${st.guests}/${st.phones}`);
  const xs = await board.num('avg x phone', 'avg x');
  if (serverQuiet) {
    check(S, 'and the join refreshed the board\'s copy: the first phone\'s latest x is there now', Math.abs(xs - (0.7 + -0.1) / 2) < 1e-6, xs);
  } else {
    check(S, 'averages are live', Math.abs(xs - (0.7 + -0.1) / 2) < 1e-6, xs);
  }
  const mid = parseInt(st.in, 10);
  await C.evaluate(() => { window.me.x = 0.9; });
  await sleep(500);
  st = await board.state();
  if (serverQuiet) check(S, 'a later change by that phone is not sent', parseInt(st.in, 10) === mid, `${parseInt(st.in, 10) - mid} messages`);
  await C.context().close();
  const left = await until(async () => (await board.state()).guests === '2');
  check(S, 'a phone leaving reaches the board', !!left);
  st = await board.state();
  check(S, 'still connected, no reconnects', st.status === 'connected' && st.reconnects === '0', JSON.stringify(st));

  for (const p of [A, P, C]) check(S, 'page had no errors', p.errors.length === 0, p.errors.join(' | '));
  await A.context().close();
  await P.context().close();
  await board.quit();
  check(S, 'board program ran clean (no sanitizer output)', board.stderr === '', board.stderr.slice(0, 200));
}

// Many guests that all send ten times a second, with raw WebSockets. With quiet, the board
// asks not to be sent their me changes.
async function crowd(n, room, expectKept, quiet = false, serverQuiet = false) {
  const S = `crowd of ${n}${quiet ? (serverQuiet ? ' (quiet board)' : ' (quiet board, older server)') : ''}`;
  const board = new Board(room, quiet ? ['--share-quiet'] : []);
  await board.waitLine(/^EV connect/, 0, 8000);
  const wsUrl = wsUrlFor(room);
  const joinBytes0 = parseInt((await board.state()).bytes, 10);
  const socks = [];
  for (let i = 0; i < n; i++) {
    const ws = new WebSocket(wsUrl);
    await new Promise((res) => { ws.onopen = res; });
    ws.onmessage = () => {};
    ws.send(JSON.stringify({ type: 'hello', v: 2, app: APP, room, me: { role: 'phone', name: 'g' + i, x: 0, y: 0, hue: i }, shared: {} }));
    socks.push(ws);
  }
  await sleep(500);
  const kept = await until(async () => {
    const st = await board.state();
    return parseInt(st.guests, 10) === expectKept;
  }, 6000);
  let st = await board.state();
  check(S, `board keeps ${expectKept} guests`, !!kept, JSON.stringify(st));
  check(S, 'truncated flag', st.truncated === (n > expectKept ? '1' : '0'), st.truncated);
  const joinBytes = parseInt(st.bytes, 10) - joinBytes0;
  rows.push({ scenario: S, name: `INFO ${n} guests joining cost the board ${(joinBytes / 1024).toFixed(1)} KB (${st.in} messages)`, ok: true, detail: '' });
  if (quiet) check(S, 'every guest\'s role is known to the board', st.phones === String(expectKept), st.phones);

  const before = parseInt(st.in, 10);
  const bytesBefore = parseInt(st.bytes, 10);
  const t0 = Date.now();
  let sent = 0;
  const timer = setInterval(() => {
    socks.forEach((ws, i) => {
      ws.send(JSON.stringify({ type: 'batch', v: 2, ops: [
        { scope: 'me', path: 'x', value: Math.round(Math.sin((Date.now() + i * 50) / 700) * 100) / 100 },
        { scope: 'me', path: 'y', value: 0.5 },
      ] }));
      sent++;
    });
  }, 100);
  await sleep(5000);
  clearInterval(timer);
  await sleep(500);
  st = await board.state();
  const got = parseInt(st.in, 10) - before;
  const bytes = parseInt(st.bytes, 10) - bytesBefore;
  const avgY = await board.num('avg y phone', 'avg y');
  if (quiet && serverQuiet) {
    check(S, 'a quiet board receives none of the updates', got === 0, `sent ${sent}, board read ${got} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    rows.push({ scenario: S, name: `INFO the board read ${bytes} bytes in ${((Date.now() - t0) / 1000).toFixed(1)} s while ${sent} updates went by`, ok: true, detail: '' });
    check(S, 'it still has each guest as it was when it joined (y is 0, not 0.5)', avgY === 0, avgY);
  } else {
    check(S, 'board receives the updates', got >= sent * 0.95, `sent ${sent}, board read ${got} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    rows.push({ scenario: S, name: `INFO ${(bytes / got).toFixed(0)} bytes per update message, ${(bytes / 5.6 / 1024).toFixed(1)} KB/s in total`, ok: true, detail: '' });
    check(S, 'average y is 0.5', avgY === 0.5, avgY);
  }
  check(S, 'still connected, no reconnects', st.status === 'connected' && st.reconnects === '0', JSON.stringify(st));
  socks.forEach((ws) => ws.close(1000));
  const empty = await until(async () => (await board.state()).guests === '0', 6000);
  check(S, 'board sees everyone leave', !!empty);
  await board.quit();
  check(S, 'board program ran clean', board.stderr === '', board.stderr.slice(0, 300));
}

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  ORIGIN = 'http://127.0.0.1:' + web.address().port;
  const browser = await chromium.launch();
  try {
    await mainScenario(browser);
    await boardFirst(browser);
    await hostHandoff(browser);
    await crowd(30, `crowd30-${RUN}`, 30);
    await crowd(45, `crowd45-${RUN}`, 40);
    // The quiet option. The checks adapt to the server: one built from feat/share-quiet or
    // later agrees, an older one ignores the request.
    const serverQuiet = await serverHasQuiet();
    console.log(`Share server at ${SHARE_URL} ${serverQuiet ? 'knows' : 'does not know'} the quiet option.`);
    await quietBoard(browser, serverQuiet);
    await crowd(30, `crowd30q-${RUN}`, 30, true, serverQuiet);
    await crowd(45, `crowd45q-${RUN}`, 40, true, serverQuiet);
  } catch (e) {
    check('run', 'finished without an exception', false, e && e.stack);
  } finally {
    await browser.close();
    web.close();
  }
  const fails = report();
  process.exit(fails ? 1 : 0);
})();

#!/usr/bin/env node
/**
 * End-to-end checks for what a room needs when one member is a machine that others control,
 * such as a robot: an owner nobody can pose as, ids that only the server chooses, events to
 * one member, and shareOn() for add-ons.
 *
 * Starts `wrangler dev` for companion/P5PhoneShare on 127.0.0.1:8804 and the last released
 * server on 8805, then
 *   1. talks to the server over raw WebSockets, and
 *   2. drives pages in Chromium with the real client (src/p5-phone.js), with the last
 *      release's client on the new server, and with the new client on the last release's server.
 *
 * The last release is read with `git archive <ref>`: v1.16.1 or SHARE_OLD_REF. The workers keep
 * their state in a temporary folder, so a run leaves nothing behind.
 *
 * Needs: npx playwright install chromium; (cd companion/P5PhoneShare && npm install).
 * Run: node test-share-owner-e2e.js   (or: npm run test:share-owner)
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { chromium, devices } = require('playwright');

const ORIGIN = 'http://localhost:9997';
const PORT = 8804;
const OLD_PORT = 8805;
const HOST = `http://127.0.0.1:${PORT}`;
const OLD_HOST = `http://127.0.0.1:${OLD_PORT}`;
const SERVER_DIR = process.env.SHARE_E2E_SERVER_DIR || path.join(__dirname, 'companion', 'P5PhoneShare');
const LIB = path.join(__dirname, process.env.SHARE_E2E_LIB || 'src/p5-phone.js');
const OLD_REF = process.env.SHARE_OLD_REF || 'v1.16.1';
const RUN = Date.now().toString(36);
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'share-owner-e2e-'));

const rows = [];
function check(scenario, name, ok, detail) {
  rows.push({ scenario, check: name, ok: !!ok, detail: detail === undefined ? '' : String(detail).slice(0, 90) });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- local workers ----------

function waitForHttp(url, ms) {
  const end = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      http.get(url, (res) => { res.resume(); resolve(); }).on('error', () => {
        if (Date.now() > end) reject(new Error('worker did not start: ' + url));
        else setTimeout(tryOnce, 300);
      });
    };
    tryOnce();
  });
}

function startWorker({ dir, port, inspector, state }) {
  const wrangler = path.join(SERVER_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const child = spawn(process.execPath, [wrangler, 'dev', '--port', String(port), '--ip', '127.0.0.1',
    '--inspector-port', String(inspector), '--persist-to', state], {
    cwd: dir,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  child.getLog = () => log;
  return child;
}

// The last release: its worker and its client, read from git so they cannot drift.
function prepareOldRelease() {
  const dir = path.join(WORK, 'old');
  fs.mkdirSync(dir);
  const tar = execFileSync('git', ['archive', OLD_REF, 'companion/P5PhoneShare', 'src/p5-phone.js'],
    { cwd: __dirname, maxBuffer: 256 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
  const serverDir = path.join(dir, 'companion', 'P5PhoneShare');
  fs.symlinkSync(path.join(SERVER_DIR, 'node_modules'), path.join(serverDir, 'node_modules'));
  return { serverDir, lib: path.join(dir, 'src', 'p5-phone.js') };
}

// ---------- an owned room ----------

// Written from PROTOCOL.md, not shared with the server, so it checks the server's own version.
function newOwnedRoom(word = 'comet') {
  const key = crypto.randomBytes(32).toString('base64url');
  const hash = crypto.createHash('sha256').update('p5-phone-share owner:' + key).digest();
  const bits = [...hash].map((b) => b.toString(2).padStart(8, '0')).join('');
  let tag = '';
  for (let i = 0; i < 16; i++) tag += 'abcdefghijkmnpqrstuvwxyz23456789'[parseInt(bits.slice(i * 5, i * 5 + 5), 2)];
  return { key, room: word + '.' + tag };
}

// ---------- raw WebSocket client ----------

const WS = typeof WebSocket !== 'undefined' ? WebSocket : require(path.join(SERVER_DIR, 'node_modules', 'ws'));

class Wire {
  constructor(host, room, query = '') {
    this.msgs = [];
    this.closed = null;
    this.ws = new WS(host.replace(/^http/, 'ws') + '/parties/share-room/' + encodeURIComponent('robot:' + room) + query);
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('wire: could not open ' + room));
    });
    this.ws.onmessage = (e) => { try { this.msgs.push(JSON.parse(String(e.data))); } catch (err) { /* ignore */ } };
    this.ws.onclose = (e) => { this.closed = e.code; };
  }
  send(obj) { this.ws.send(JSON.stringify(Object.assign({ v: 2 }, obj))); }
  of(type) { return this.msgs.filter((m) => m.type === type); }
  events(name) { return this.msgs.filter((m) => m.type === 'emit' && m.name === name); }
  last(type) { return this.of(type).pop(); }
  waitFor(pred, ms = 3000) { return until(() => this.msgs.find(pred), ms); }
  close() { try { this.ws.close(1000, 'bye'); } catch (e) { /* ignore */ } }
}

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const got = fn();
    if (got) return got;
    if (Date.now() > end) return null;
    await sleep(20);
  }
}

async function joinWire(host, room, { query, ...hello } = {}) {
  const w = new Wire(host, room, query);
  await w.ready;
  w.send(Object.assign({ type: 'hello', app: 'robot', room, me: {} }, hello));
  w.welcome = await w.waitFor((m) => m.type === 'welcome');
  w.id = w.welcome && w.welcome.clientId;
  return w;
}

async function ownerChecks() {
  let S = 'wire: the owner';
  const { key, room } = newOwnedRoom();
  const early = await joinWire(HOST, room, { me: { role: 'robot', name: 'fake' } });
  check(S, 'someone who comes before the owner is not the owner, whatever its me says', early.welcome.owner === null);
  const bridge = await joinWire(HOST, room, { me: { role: 'robot' }, owner: key });
  check(S, 'the key makes the bridge the owner', bridge.welcome.owner === bridge.id);
  const told = await early.waitFor((m) => m.type === 'presence' && m.joined === bridge.id);
  check(S, 'the others are told who the owner is', told && told.owner === bridge.id);
  const phone = await joinWire(HOST, room);
  check(S, 'a phone that joins is told too', phone.welcome.owner === bridge.id);
  check(S, 'nobody but the owner ever sees the key', ![early, bridge, phone].some((w) => JSON.stringify(w.msgs).includes(key)));

  const other = newOwnedRoom();
  const bad = await joinWire(HOST, room, { owner: other.key });
  check(S, 'another room\'s key is refused, and the owner stays', bad.welcome.owner === bridge.id && bad.of('error').some((m) => /not the key/.test(m.message)));
  for (const [what, value] of [['a tag instead of a key', room.split('.')[1]], ['true', true], ['an object', { key }], ['a long text', key + 'x'.repeat(400)]]) {
    const w = await joinWire(HOST, room, { owner: value });
    check(S, `${what} is not a key`, w.welcome.owner === bridge.id && w.of('error').length === 1);
    w.close();
  }
  const mark = phone.msgs.length;
  bridge.send({ type: 'patch', scope: 'me', path: 'driver', value: 'x' });
  await phone.waitFor((m) => m.type === 'patch' && m.path === 'driver');
  const later = await joinWire(HOST, room);
  check(S, 'the owner is still the owner after a change to its me', later.welcome.owner === bridge.id);
  bridge.send({ type: 'emit', name: '/state', data: [1] });
  const st = await phone.waitFor((m) => m.type === 'emit' && phone.msgs.indexOf(m) >= mark);
  check(S, 'its events carry the owner\'s id', st && st.clientId === bridge.id);

  S = 'wire: the owner comes back';
  const again = await joinWire(HOST, room, { me: { role: 'robot' }, owner: key });
  check(S, 'a second connection with the key takes over', again.welcome.owner === again.id);
  check(S, 'the first one is closed with 4001', !!(await until(() => bridge.closed)) && bridge.closed === 4001, bridge.closed);
  check(S, 'the new owner\'s guests do not have the old one', !again.welcome.guests.some((g) => g.id === bridge.id));
  const p = await until(() => phone.last('presence').owner === again.id && !phone.last('presence').guests.some((g) => g.id === bridge.id));
  check(S, 'a phone sees one owner, the new one', !!p);
  again.close();
  check(S, 'when the owner leaves, the phones are told it is not here', !!(await until(() => phone.last('presence').owner === null)));
  [early, phone, bad, later].forEach((w) => w.close());
  await sleep(500);
  const squatter = await joinWire(HOST, room, { me: { role: 'robot' }, owner: other.key });
  check(S, 'after everyone left, the room still cannot be taken without its key', squatter.welcome.owner === null);
  const back = await joinWire(HOST, room, { owner: key });
  check(S, 'and the owner can still come back', back.welcome.owner === back.id);
  [squatter, back].forEach((w) => w.close());

  S = 'wire: ordinary rooms';
  const a = await joinWire(HOST, `plain-${RUN}`, { owner: key });
  const b = await joinWire(HOST, `plain-${RUN}`);
  await a.waitFor((m) => m.type === 'presence');
  check(S, 'an ordinary room has no owner, and a key does nothing', !('owner' in a.welcome) && !('owner' in b.welcome) && !('owner' in a.last('presence')) && a.of('error').length === 0);
  [a, b].forEach((w) => w.close());
}

// A room with nobody talking goes to sleep after about 10 seconds, and forgets everything it
// did not store. This one has to wait for that.
async function sleepChecks() {
  const S = 'wire: after the room slept';
  const { key, room } = newOwnedRoom();
  const bridge = await joinWire(HOST, room, { me: { role: 'robot' }, owner: key });
  const phone = await joinWire(HOST, room);
  await sleep(15000);
  const late = await joinWire(HOST, room);
  check(S, 'the owner is still the owner', late.welcome.owner === bridge.id && bridge.closed === null);
  bridge.send({ type: 'emit', name: 'psst', to: phone.id });
  check(S, 'and an event to one member still reaches only that one', !!(await phone.waitFor((m) => m.type === 'emit' && m.name === 'psst')) && !late.events('psst').length);
  [bridge, phone, late].forEach((w) => w.close());
}

async function idChecks() {
  const S = 'wire: ids';
  const room = `ids-${RUN}`;
  const victim = await joinWire(HOST, room, { me: { name: 'Ana' } });
  const witness = await joinWire(HOST, room);
  const thief = await joinWire(HOST, room, { query: '?_pk=' + victim.id });
  check(S, 'asking for someone\'s id gets you a new one', thief.id && thief.id !== victim.id);
  thief.send({ type: 'emit', name: 'hi', clientId: victim.id });
  const hi = await witness.waitFor((m) => m.type === 'emit' && m.name === 'hi');
  check(S, 'an event says who really sent it', hi && hi.clientId === thief.id);
  thief.send({ type: 'patch', scope: 'me', path: 'name', value: 'Thief', clientId: victim.id });
  const pt = await witness.waitFor((m) => m.type === 'patch' && m.path === 'name');
  check(S, 'and so does a change to me', pt && pt.clientId === thief.id);
  check(S, 'the one it tried to be is untouched and still connected', victim.closed === null && witness.last('presence').guests.find((g) => g.id === victim.id).data.name === 'Ana');
  const odd = await joinWire(HOST, room, { query: '?_pk=a&_pk=' + victim.id + '&x=1' });
  check(S, 'asking twice does not help', odd.id && odd.id !== victim.id && odd.id !== 'a');
  [victim, witness, thief, odd].forEach((w) => w.close());

  const old = await joinWire(OLD_HOST, room, { me: { name: 'Ana' } });
  const oldThief = await joinWire(OLD_HOST, room, { query: '?_pk=' + old.id });
  check(S, 'the check can fail: the last release gave the id away', oldThief.id === old.id);
  [old, oldThief].forEach((w) => w.close());
}

async function directChecks() {
  const S = 'wire: events to one member';
  const room = `direct-${RUN}`;
  const [a, b, c] = [await joinWire(HOST, room), await joinWire(HOST, room), await joinWire(HOST, room, { quiet: true })];
  check(S, 'the welcome says the server can do it', a.welcome.direct === true);
  a.send({ type: 'emit', name: 'secret', data: { n: 1 }, to: b.id });
  a.send({ type: 'emit', name: 'secret-quiet', data: 2, to: c.id });
  a.send({ type: 'emit', name: 'gone', to: 'nobody-with-this-id' });
  a.send({ type: 'emit', name: 'self', to: a.id });
  for (const to of ['', null, 7, [b.id], { id: b.id }]) a.send({ type: 'emit', name: 'bad', to });
  a.send({ type: 'emit', name: 'all' });
  await until(() => b.events('all').length && c.events('all').length);
  const got = b.events('secret')[0];
  check(S, 'it arrives with its data, its sender and to', got && eq(got.data, { n: 1 }) && got.clientId === a.id && got.to === b.id);
  check(S, 'once, and nobody else gets it', b.events('secret').length === 1 && !c.events('secret').length && !a.events('secret').length);
  check(S, 'a quiet member can get one too', c.events('secret-quiet').length === 1 && !b.events('secret-quiet').length);
  check(S, 'to someone who has left: nobody gets it, and it is no error', ![a, b, c].some((w) => w.events('gone').length) && !a.of('error').some((m) => /gone|nobody/.test(m.message)));
  check(S, 'to yourself: nothing', ![a, b, c].some((w) => w.events('self').length));
  check(S, 'a to that is not an id reaches nobody, and the sender is told', ![b, c].some((w) => w.events('bad').length) && a.of('error').length === 5);
  check(S, 'without to, everyone else still gets it', b.events('all').length === 1 && c.events('all').length === 1 && !('to' in b.events('all')[0]));
  const quietOne = new Wire(HOST, room);
  await quietOne.ready;
  quietOne.send({ type: 'emit', name: 'early', to: b.id });
  check(S, 'not before hello', !!(await quietOne.waitFor((m) => m.type === 'error')) && !b.events('early').length);
  [a, b, c, quietOne].forEach((w) => w.close());
}

// ---------- pages ----------

function pageHtml(config) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="/node_modules/p5/lib/p5.js"></script><script src="/src/p5-phone.js"></script></head>
<body style="margin:0"><script>
window.evlog = [];
function setup(){ createCanvas(200, 200); shareSetup(${JSON.stringify(config)}); window.ready = true; }
function draw(){ background(40); }
function shareEvent(n, d, from){ evlog.push([n, d === undefined ? null : d, from]); }
</script></body></html>`;
}

async function openPhone(browser, config, lib = LIB) {
  const ctx = await browser.newContext(devices['Pixel 7']);
  const p = await ctx.newPage();
  p.errors = [];
  p.cons = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  p.on('console', (m) => p.cons.push(m.type() + ': ' + m.text()));
  await p.route(ORIGIN + '/**', (r) => {
    const pathname = new URL(r.request().url()).pathname;
    if (pathname === '/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: pageHtml(config) });
    const file = pathname === '/src/p5-phone.js' ? lib : path.join(__dirname, pathname);
    if (!fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ contentType: 'application/javascript; charset=utf-8', body: fs.readFileSync(file) });
  });
  await p.goto(ORIGIN + '/');
  await p.waitForFunction(() => window.ready === true, null, { timeout: 20000 });
  await p.evaluate(() => shareConnect());
  p.joined = await waitFor(p, () => window.shareConnected === true, 8000);
  p.id = await p.evaluate(() => shareClientId);
  return p;
}

async function waitFor(p, fn, ms = 4000, arg) {
  try {
    await p.waitForFunction(fn, arg, { timeout: ms, polling: 50 });
    return true;
  } catch (e) {
    return false;
  }
}

const heard = (p, name) => p.evaluate((n) => evlog.filter((e) => e[0] === n), name);

async function clientChecks(browser) {
  let S = 'client: the owner';
  const { key, room } = newOwnedRoom();
  const cfg = (me) => ({ host: HOST, app: 'robot', room, me });
  const A = await openPhone(browser, cfg({ name: 'A' }));
  const B = await openPhone(browser, cfg({ name: 'B', role: 'robot' }));
  const owner = (p) => p.evaluate(() => [shareOwned, shareOwner]);
  check(S, 'an owned room with no owner here', eq(await owner(A), [true, '']));
  const bridge = await joinWire(HOST, room, { me: { role: 'robot', name: 'arm' }, owner: key });
  check(S, 'shareOwner is the bridge once it joins', await waitFor(A, (id) => shareOwner === id, 4000, bridge.id));
  check(S, 'shareGuest(shareOwner) is the bridge, not the page that says it is a robot', (await A.evaluate(() => shareGuest(shareOwner).name)) === 'arm' && (await A.evaluate(() => guestsWith('role', 'robot').length)) === 2);

  S = 'client: shareEmit to one';
  check(S, 'a phone can send to the owner alone', (await A.evaluate(() => shareEmit('/target', { n: 1 }, { to: shareOwner }))) === true);
  const t = await bridge.waitFor((m) => m.type === 'emit' && m.name === '/target');
  check(S, 'the owner gets it, with the phone\'s id', t && t.clientId === A.id && eq(t.data, { n: 1 }));
  bridge.send({ type: 'emit', name: '/status', data: ['only you'], to: A.id });
  check(S, 'the owner can answer one phone', await waitFor(A, () => evlog.some((e) => e[0] === '/status')));
  const refused = await A.evaluate(() => [
    shareEmit('x', 1, { to: undefined }), shareEmit('x', 1, { to: '' }), shareEmit('x', 1, { to: null }), shareEmit('x', 1, { to: 3 }),
    shareEmit('x', 1, { to: 'someone who left' }), shareEmit('x', 1, { to: shareClientId })]);
  check(S, 'to nobody, to someone who left or to yourself: false, and not sent', refused.every((r) => r === false), refused.join());
  check(S, 'no to: everyone, as before', (await A.evaluate(() => [shareEmit('all', 1), shareEmit('all', 2, {}), shareEmit('all', 3, null)])).every(Boolean) && await waitFor(B, () => evlog.filter((e) => e[0] === 'all').length === 3));
  check(S, 'the other phone heard none of the private ones', eq(await B.evaluate(() => [...new Set(evlog.map((e) => e[0]))]), ['all']) && !bridge.events('x').length);

  S = 'client: shareOn';
  await B.evaluate(() => {
    window.got = [];
    window.offs = [
      shareOn('ping', () => { throw new Error('an add-on with a bug'); }),
      shareOn('ping', (d, from) => got.push(['one', d, from])),
      shareOn('ping', (d) => got.push(['two', d])),
      shareOn('other', () => got.push(['other'])),
    ];
  });
  await A.evaluate(() => shareEmit('ping', 5));
  await waitFor(B, () => evlog.some((e) => e[0] === 'ping'));
  check(S, 'listeners get the data and the sender, and only their own event', eq(await B.evaluate(() => got), [['one', 5, A.id], ['two', 5]]));
  check(S, 'the sketch\'s own shareEvent still runs, even after a listener that throws', (await heard(B, 'ping')).length === 1);
  check(S, 'and the mistake shows in the console', B.cons.some((l) => /an add-on with a bug/.test(l)));
  await B.evaluate(() => { offs[1](); offs[1](); });
  await A.evaluate(() => shareEmit('ping', 6));
  await waitFor(B, () => evlog.filter((e) => e[0] === 'ping').length === 2);
  check(S, 'the function it returns stops that one only', eq((await B.evaluate(() => got)).slice(2), [['two', 6]]));
  check(S, 'a bad call does not throw', eq(await B.evaluate(() => [typeof shareOn(), typeof shareOn('x', 3)]), ['function', 'function']));

  S = 'client: the owner goes';
  bridge.close();
  check(S, 'shareOwner is empty when the bridge leaves, and the room is still owned', await waitFor(A, () => shareOwner === '' && shareOwned === true));
  await A.evaluate(() => shareDisconnect());
  check(S, 'and after leaving the room', eq(await owner(A), [false, '']));
  check(S, 'no page errors', !A.errors.length && !B.errors.length, A.errors.concat(B.errors).join());
  for (const p of [A, B]) await p.context().close();
}

async function compatChecks(browser, oldRelease) {
  let S = 'compat: last release\'s page, new server';
  const { key, room } = newOwnedRoom();
  const bridge = await joinWire(HOST, room, { me: { role: 'robot', name: 'arm' }, owner: key });
  const O = await openPhone(browser, { host: HOST, app: 'robot', room, shared: { n: 0 }, me: { name: 'old' } }, oldRelease.lib);
  const N = await openPhone(browser, { host: HOST, app: 'robot', room, me: { name: 'new' } });
  check(S, 'both join', O.joined && N.joined);
  await O.evaluate(() => { me.x = 3; shared.n = 4; shareEmit('wave', 1); });
  check(S, 'me, shared and events still go both ways', await waitFor(N, () => shared.n === 4 && guests.some((g) => g.name === 'old' && g.x === 3) && evlog.some((e) => e[0] === 'wave')));
  await N.evaluate((id) => shareEmit('psst', 1, { to: id }), O.id);
  check(S, 'an event to the old page alone reaches it', await waitFor(O, () => evlog.some((e) => e[0] === 'psst')));
  bridge.close();
  check(S, 'no page errors', !O.errors.length && !N.errors.length);
  for (const p of [O, N]) await p.context().close();

  S = 'compat: new page, last release\'s server';
  const w = await joinWire(OLD_HOST, room, { me: { role: 'robot' }, owner: key });
  check(S, 'the old server ignores a key and says nothing about an owner', !('owner' in w.welcome) && !('direct' in w.welcome) && !w.of('error').length);
  const [A, B] = [await openPhone(browser, { host: OLD_HOST, app: 'robot', room }), await openPhone(browser, { host: OLD_HOST, app: 'robot', room })];
  check(S, 'shareOwned is false, so a page can tell', eq(await A.evaluate(() => [shareOwned, shareOwner]), [false, '']));
  await waitFor(A, () => guests.length === 2);
  check(S, 'an event for one is not sent, and never goes to everyone', (await A.evaluate((id) => shareEmit('private', 1, { to: id }), B.id)) === false);
  await A.evaluate(() => shareEmit('public', 1));
  await waitFor(B, () => evlog.some((e) => e[0] === 'public'));
  check(S, 'ordinary events work as before', eq(await B.evaluate(() => evlog.map((e) => e[0])), ['public']));
  w.close();
  for (const p of [A, B]) await p.context().close();
}

// ---------- run ----------

(async () => {
  const workers = [];
  const stop = () => {
    for (const w of workers) { try { process.kill(-w.pid); } catch (e) { /* already gone */ } }
    try { fs.rmSync(WORK, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };
  process.on('exit', stop);
  process.on('SIGINT', () => { stop(); process.exit(130); });

  let browser;
  try {
    const oldRelease = prepareOldRelease();
    workers.push(startWorker({ dir: SERVER_DIR, port: PORT, inspector: 9342, state: path.join(WORK, 'state-new') }));
    workers.push(startWorker({ dir: oldRelease.serverDir, port: OLD_PORT, inspector: 9343, state: path.join(WORK, 'state-old') }));
    // The test pages come from Playwright's router, so Chromium treats them as public and
    // blocks their WebSocket to 127.0.0.1. Real sketches reach a public workers.dev URL.
    [browser] = await Promise.all([
      chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks'] }),
      waitForHttp(HOST + '/', 60000), waitForHttp(OLD_HOST + '/', 60000)]);
    // Each uses rooms of its own, so they can run at the same time.
    await Promise.all([ownerChecks(), sleepChecks(), idChecks(), directChecks(), clientChecks(browser), compatChecks(browser, oldRelease)]);
  } catch (err) {
    console.error(err);
    check('harness', 'ran to completion', false, err.message);
    if (process.env.SHARE_E2E_LOG) workers.forEach((w) => console.error(w.getLog()));
  } finally {
    if (browser) await browser.close();
    stop();
  }
  console.table(rows);
  const failed = rows.filter((r) => !r.ok);
  console.log(failed.length ? `${failed.length} of ${rows.length} FAILED` : `All ${rows.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})();

#!/usr/bin/env node
/**
 * Robustness checks for the board's protocol code, with a mock server that behaves badly
 * on purpose. It needs no Share server and no browser.
 *
 * The mock speaks WebSocket by hand, so it can send what a real server might:
 * messages split into frames, pings between the pieces, one byte at a time, messages
 * that are too big, bad JSON, a close, a dropped connection, an HTTP error, silence.
 *
 * Run:
 *   BOARD_BIN=/path/to/board_host node test/mock-tests.js
 */

const net = require('net');
const crypto = require('crypto');
const { rows, check, sleep, until, Board, report } = require('./helpers');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(op, payload, fin = true) {
  const len = payload.length;
  let h;
  if (len < 126) h = Buffer.from([(fin ? 0x80 : 0) | op, len]);
  else if (len < 65536) h = Buffer.from([(fin ? 0x80 : 0) | op, 126, len >> 8, len & 255]);
  else {
    h = Buffer.alloc(10);
    h[0] = (fin ? 0x80 : 0) | op;
    h[1] = 127;
    h.writeUInt32BE(0, 2);
    h.writeUInt32BE(len, 6);
  }
  return Buffer.concat([h, payload]);
}

// One connection from the board.
class Conn {
  constructor(sock, index) {
    this.sock = sock;
    this.index = index;
    this.buf = Buffer.alloc(0);
    this.upgraded = false;
    this.texts = [];
    this.pings = 0;
    this.pongs = [];
    this.closes = [];
    this.request = '';
    this.onText = () => {};
    sock.on('data', (d) => this.data(d));
    sock.on('error', () => {});
  }
  data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    if (!this.upgraded) {
      const end = this.buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      this.request = this.buf.slice(0, end).toString();
      this.buf = this.buf.slice(end + 4);
      this.upgraded = true;
      this.onRequest(this);
      return;
    }
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = this.buf.readUInt32BE(6); off = 10; }
      const masked = (b1 & 0x80) !== 0;
      if (this.buf.length < off + (masked ? 4 : 0) + len) return;
      const mask = masked ? this.buf.slice(off, off + 4) : null;
      const bodyStart = off + (masked ? 4 : 0);
      const body = Buffer.from(this.buf.slice(bodyStart, bodyStart + len));
      if (mask) for (let i = 0; i < len; i++) body[i] ^= mask[i & 3];
      this.buf = this.buf.slice(bodyStart + len);
      if (!masked) this.unmasked = true;
      const op = b0 & 0x0f;
      if (op === 1) { this.texts.push(body.toString()); this.onText(body.toString(), this); }
      else if (op === 9) { this.pings++; this.send(10, body); }
      else if (op === 10) this.pongs.push(body);
      else if (op === 8) { this.closes.push(body); }
    }
  }
  accept() {
    const key = /Sec-WebSocket-Key: (.*)\r\n/i.exec(this.request + '\r\n')[1].trim();
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    this.sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  }
  send(op, payload, fin = true) { this.sock.write(frame(op, Buffer.from(payload), fin)); }
  text(s) { this.send(1, Buffer.from(s)); }
  json(o) { this.text(JSON.stringify(o)); }
  // Send raw bytes in small pieces with a pause, to test slow arrival.
  async drip(buf, size = 1, ms = 2) {
    for (let i = 0; i < buf.length; i += size) {
      this.sock.write(buf.slice(i, i + size));
      await sleep(ms);
    }
  }
}

class Mock {
  constructor(handler) {
    this.conns = [];
    this.handler = handler;
    this.server = net.createServer((sock) => {
      const c = new Conn(sock, this.conns.length);
      this.conns.push(c);
      c.onRequest = (conn) => this.handler(conn);
    });
  }
  async start() {
    await new Promise((r) => this.server.listen(0, '127.0.0.1', r));
    this.port = this.server.address().port;
    this.url = 'http://127.0.0.1:' + this.port;
  }
  stop() {
    this.conns.forEach((c) => c.sock.destroy());
    this.server.close();
  }
}

const welcome = (extra = {}) => Object.assign({
  type: 'welcome', v: 2, clientId: 'mock-board', isHost: false, shared: {}, guests: [], you: { role: 'board' },
}, extra);

// Default behaviour: accept the upgrade, and answer a hello with a welcome.
function standard(welcomeFn) {
  return (conn) => {
    conn.accept();
    conn.onText = (t, c) => {
      if (/"type":"hello"/.test(t)) c.json(welcomeFn ? welcomeFn(c) : welcome());
    };
  };
}

async function withBoard(mock, extra, fn, logs = false) {
  const board = new Board(mock.url, 'mock-room', 'default', [...(process.env.LOGS || logs ? [] : ['--quiet']), ...extra]);
  try {
    await fn(board);
  } finally {
    await board.quit();
    if (process.env.DUMP) console.log(board.lines.join('\n') + '\n' + board.stderr);
  }
  return board;
}

const cleanRun = (S, board) => check(S, 'board program ran clean (no sanitizer output)', board.stderr === '', board.stderr.slice(0, 300));

// ---------- scenarios ----------

async function values() {
  const S = 'reading values and JSON details';
  const longKey = 'k'.repeat(40);
  const shared = {
    s: 'naïve "q" \\ / ', lone: '\ud83d', emoji: '\u{1F600}', num: -0.5e1, big: 1e2, t: true, f: false, n: null,
    arr: [1, [2, 3], { k: 4 }], deep: { a: { b: { c: { d: 1 } } } }, [longKey]: 1, spaced: 7,
    x: { y: { z: { w: { v: { u: { t: { s: { r: { q: 1 } } } } } } } } },
  };
  const guests = [
    { id: 'g-one', data: { role: 'phone', name: 'Pip', x: 0.25, y: -1, tilt: { x: 3, y: [4, 5] }, ok: true, gone: null } },
    { id: 'g-two', data: { role: 'projector', x: 100 } },
    { id: 'g-three', data: { role: 'phone', x: 0.75 } },
  ];
  const mock = new Mock(standard(() => welcome({ shared, guests })));
  await mock.start();
  const board = await withBoard(mock, [], async (b) => {
    // pretty-printed JSON with whitespace and a trailing newline also has to work
    await b.waitLine(/^EV connect/, 0, 5000);
    const st = await b.state();
    check(S, 'joins with the welcome', st.connected === '1' && st.id === 'mock-board', JSON.stringify(st));
    check(S, 'not host when isHost is false', st.host === '0');
    check(S, 'three guests', st.guests === '3', st.guests);
    const q = async (cmd) => b.ask(cmd, new RegExp('^OUT ' + cmd.split(' ')[0]));
    check(S, 'negative exponent number', /number=-5 /.test(await q('shared num')));
    check(S, 'capital E number', /number=100 /.test(await q('shared big')));
    check(S, 'bool true', /bool=1/.test(await q('shared t')));
    check(S, 'bool false is present', /bool=0.*has=1/.test(await q('shared f')));
    check(S, 'null is not "has"', /has=0/.test(await q('shared n')));
    check(S, 'array element', /number=1 /.test(await q('shared arr.0')));
    check(S, 'array in array', /number=3 /.test(await q('shared arr.1.1')));
    check(S, 'object in array', /number=4 /.test(await q('shared arr.2.k')));
    check(S, 'nested four deep', /number=1 /.test(await q('shared deep.a.b.c.d')));
    check(S, 'name that is too long is left out', /has=0/.test(await q('shared ' + longKey)));
    check(S, 'text with escapes decodes', (await q('shared s')).endsWith('text=na\u00efve "q" \\ /  has=1'), await q('shared s'));
    check(S, 'lone half of a pair becomes the replacement character', (await q('shared lone')).endsWith('text=\ufffd has=1'));
    check(S, 'a character outside the basic plane passes through as text', /text=\u{1F600} has=1$/u.test(await q('shared emoji')));
    check(S, 'a 10-deep object is cut off, not a crash', /has=0/.test(await q('shared x.y.z.w.v.u.t.s.r.q')));
    check(S, 'still connected after that', (await b.state()).connected === '1');
    check(S, 'guest nested number', /number=3 /.test(await q('guest 0 tilt.x')));
    check(S, 'guest array element', /number=5 /.test(await q('guest 0 tilt.y.1')));
    check(S, 'guest bool', /number=1 /.test(await q('guest 0 ok')));
    check(S, 'guest null is not present', /has=0/.test(await q('guest 0 gone')));
    check(S, 'phones are counted without the projector', (await b.state()).phones === '2');
    check(S, 'average skips the projector', /= 0.5$/.test(await q('avg x')), await q('avg x'));
    check(S, 'average of one role', /= 0.5$/.test(await q('avg x phone')));  // 0.25 and 0.75 are both phones
    check(S, 'average of the projector only', /= 100$/.test(await q('avg x projector')));
    check(S, 'average of a name nobody has uses the fallback', /= -999$/.test(await q('avg nothing')));
  });
  cleanRun(S, board);
  mock.stop();
}

async function framing() {
  const S = 'frames: fragments, pings, slow arrival';
  const msg = JSON.stringify(welcome({
    shared: { a: 1, text: 'in three pieces' },
    guests: [{ id: 'one', data: { role: 'phone', x: 0.5 } }, { id: 'two', data: { role: 'phone', x: 0.25 } }],
  }));
  // three frames, with a ping between the second and third
  const mock = new Mock((conn) => {
    conn.accept();
    conn.onText = async (t, c) => {
      if (!/"type":"hello"/.test(t)) return;
      const b = Buffer.from(msg);
      const cut1 = 20;
      const cut2 = 70;
      c.send(1, b.slice(0, cut1), false);
      c.send(0, b.slice(cut1, cut2), false);
      c.send(9, Buffer.from('ping-in-the-middle'));
      c.send(0, b.slice(cut2), true);
    };
  });
  await mock.start();
  let board = await withBoard(mock, [], async (b) => {
    check(S, 'message in three frames, ping between them, joins', !!(await b.waitLine(/^EV connect/, 0, 5000)));
    const st = await b.state();
    check(S, 'both guests read', st.guests === '2', JSON.stringify(st));
    check(S, 'shared text read across frames', /text=in three pieces/.test(await b.ask('shared text', /^OUT shared text/)));
    check(S, 'the ping was answered with the same bytes', await until(() => mock.conns[0].pongs.some((p) => p.toString() === 'ping-in-the-middle')));
  });
  cleanRun(S, board);
  mock.stop();

  // one byte at a time, with a 126+ length header (message over 125 bytes)
  const big = JSON.stringify(welcome({
    shared: { pad: 'x'.repeat(200) },
    guests: Array.from({ length: 6 }, (_, i) => ({ id: 'id-' + i, data: { role: 'phone', x: i / 10 } })),
  }));
  const mock2 = new Mock((conn) => {
    conn.accept();
    conn.onText = async (t, c) => {
      if (!/"type":"hello"/.test(t)) return;
      await c.drip(frame(1, Buffer.from(big)), 1, 1);
    };
  });
  await mock2.start();
  board = await withBoard(mock2, [], async (b) => {
    check(S, 'one byte at a time (16-bit length): joins', !!(await b.waitLine(/^EV connect/, 0, 8000)));
    const st = await b.state();
    check(S, 'six guests read', st.guests === '6', JSON.stringify(st));
  });
  cleanRun(S, board);
  mock2.stop();

  // the board sends in tiny pieces: the mock must still decode the frames
  const mock3 = new Mock(standard());
  await mock3.start();
  board = await withBoard(mock3, ['--chop', '3'], async (b) => {
    check(S, 'board bytes in pieces of 3: the handshake and hello get through', !!(await b.waitLine(/^EV connect/, 0, 8000)));
    b.send('setme value 1');
    check(S, 'and a change gets through', await until(() => mock3.conns[0].texts.some((t) => /"path":"value","value":1/.test(t))));
  });
  cleanRun(S, board);
  mock3.stop();
}

async function sending() {
  const S = 'what the board sends';
  const mock = new Mock(standard());
  await mock.start();
  const board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const c = mock.conns[0];
    const hello = JSON.parse(c.texts[0]);
    check(S, 'hello carries version, app, room, role', hello.type === 'hello' && hello.v === 2 && hello.app === 'default' && hello.room === 'mock-room' && hello.me.role === 'board', c.texts[0]);
    check(S, 'hello starts the shared seed empty', JSON.stringify(hello.shared) === '{}');
    check(S, 'request path is encoded like encodeURIComponent', /GET \/parties\/share-room\/default%3Amock-room HTTP\/1.1/.test(c.request), c.request.split('\r\n')[0]);
    check(S, 'upgrade headers are there', /Upgrade: websocket/i.test(c.request) && /Sec-WebSocket-Version: 13/.test(c.request) && /Sec-WebSocket-Key: \S{24}/.test(c.request));
    check(S, 'frames from the board are masked', !c.unmasked);

    const send = async (cmds) => { b.send(cmds.join('\n')); await sleep(350); };
    const last = () => JSON.parse(c.texts[c.texts.length - 1]);
    await send(['setme value 0.1']);
    check(S, 'float 0.1', JSON.stringify(last().ops) === JSON.stringify([{ scope: 'me', path: 'value', value: 0.1 }]), c.texts[c.texts.length - 1]);
    await send(['setme value -0.5']);
    check(S, 'float -0.5', last().ops[0].value === -0.5);
    await send(['setme value 123456.789']);
    check(S, 'float 123456.789 (four decimals)', Math.abs(last().ops[0].value - 123456.789) < 0.001, c.texts[c.texts.length - 1]);
    await send(['setme value 0.00001']);
    check(S, 'very small float', last().ops[0].value === 0, c.texts[c.texts.length - 1]);
    await send(['setme value 0.99996']);
    check(S, 'rounding carries into the whole number', last().ops[0].value === 1, c.texts[c.texts.length - 1]);
    await send(['setme value 42']);
    check(S, 'integer', last().ops[0].value === 42);
    await send(['setme value -7']);
    check(S, 'negative integer', last().ops[0].value === -7);
    await send(['setme value 2147483647']);
    check(S, 'biggest 32-bit integer', last().ops[0].value === 2147483647);
    await send(['setme label say "hi" \\ there']);
    check(S, 'text with quote and backslash is escaped', last().ops[0].value === 'say "hi" \\ there', c.texts[c.texts.length - 1]);
    await send(['setme label été \u{1F600}']);
    check(S, 'UTF-8 passes through', last().ops[0].value === 'été \u{1F600}');
    await send(['setme label a-text-longer-than-twenty-three-characters']);
    check(S, 'long text is cut to 23 characters', last().ops[0].value === 'a-text-longer-than-twen', last().ops[0].value);
    await send(['setme on true']);
    check(S, 'bool', last().ops[0].value === true);
    const before = c.texts.length;
    await send(['setme on true\nsetme label a-text-longer-than-twenty-three-characters']);
    check(S, 'setting the same value again sends nothing', c.texts.length === before, `${before} -> ${c.texts.length}`);

    // throttle: many changes in 100 ms, one message with the last value
    const n0 = c.texts.length;
    for (let i = 0; i < 20; i++) { b.send('setme value ' + (1000 + i)); }
    await sleep(500);
    const sent = c.texts.slice(n0).map((t) => JSON.parse(t));
    check(S, 'many quick changes become at most two messages, the last value wins', sent.length <= 2 && sent[sent.length - 1].ops[0].value === 1019, JSON.stringify(sent).slice(0, 160));

    // several names together are one batch, in the order they were set
    const n1 = c.texts.length;
    await send(['setme p 1', 'setme q 2', 'setme r.s 3']);
    const batch = c.texts.slice(n1).map((t) => JSON.parse(t));
    check(S, 'several changes go as one batch with dotted names kept', batch.length === 1 && batch[0].ops.map((o) => o.path).join() === 'p,q,r.s', JSON.stringify(batch).slice(0, 200));

    // a batch that cannot fit in one message is split
    const n2 = c.texts.length;
    const cmds = [];
    const free = 8 - 1 - 1 - 3 - 2;  // slots left: role, value, label, on, p, q, r.s, plus the two above
    void free;
    await send(['setme t1 ' + 'a'.repeat(23)]);
    const n3 = c.texts.length;
    await send(['setme t1 ' + 'b'.repeat(23)]);
    check(S, 'changing text sends one op', JSON.parse(c.texts[c.texts.length - 1]).ops.length === 1);
    void cmds; void n2; void n3;

    // shared writes
    const n4 = c.texts.length;
    await send(['setshared score 7']);
    check(S, 'shared write goes out with scope shared', JSON.parse(c.texts[n4]).ops[0].scope === 'shared' && JSON.parse(c.texts[n4]).ops[0].path === 'score');
    const n5 = c.texts.length;
    await send(['setshared score 7']);
    check(S, 'writing the same shared value again sends nothing', c.texts.length === n5);

    // events
    c.texts.length = 0;
    b.send('emit pulse');
    b.send('emit pulse 0.5');
    b.send('emit say hi there');
    await sleep(300);
    const ev = c.texts.map((t) => JSON.parse(t));
    check(S, 'emit with no data has no data key', ev[0].type === 'emit' && ev[0].name === 'pulse' && !('data' in ev[0]), c.texts[0]);
    check(S, 'emit with a number', ev[1].data === 0.5);
    check(S, 'emit with text', ev[2].data === 'hi there');

    // a name the server would reject is refused here
    check(S, 'a name with __proto__ is refused', /ok=0/.test(await b.ask('setme a.__proto__.b 1', /^OUT setme/)));
    check(S, 'a name that is too long is refused', /ok=0/.test(await b.ask('setme ' + 'n'.repeat(30) + ' 1', /^OUT setme/)));
  });
  cleanRun(S, board);
  mock.stop();
}

async function sendingMany() {
  const S = 'what the board sends: limits';
  const mock = new Mock(standard());
  await mock.start();
  const board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const c = mock.conns[0];
    c.texts.length = 0;
    // role is slot 1. Seven more fit.
    const names = [0, 1, 2, 3, 4, 5, 6].map((i) => 'n' + i + 'x'.repeat(20));
    b.send(names.map((n, i) => `setme ${n} ` + String.fromCharCode(97 + i).repeat(23)).join('\n'));
    const r = await b.ask('setme n7 1', /^OUT setme n7/);
    check(S, 'the eighth name is refused (8 slots, one is role)', /ok=0/.test(r), r);
    await sleep(500);
    const msgs = c.texts.map((t) => JSON.parse(t));
    const paths = [].concat(...msgs.map((m) => m.ops.map((o) => o.path)));
    check(S, 'seven long values arrive in order', paths.join() === names.join(), paths.join());
    check(S, 'a message that would not fit is split in two', msgs.length === 2, `${msgs.length} messages, sizes ${c.texts.map((t) => t.length).join('/')}`);
    check(S, 'no message is bigger than 512 bytes', c.texts.every((t) => t.length <= 512));
    // 16-bit lengths: the second frame's header was 4 bytes. If the mock decoded it, it is right.
    check(S, 'each message parsed as JSON', msgs.every((m) => m.type === 'batch'));
  });
  cleanRun(S, board);
  mock.stop();

  // values set before the board joins go in the hello
  const mock2 = new Mock(standard());
  await mock2.start();
  const b2 = new Board(mock2.url, 'early', 'default', ['--quiet', '--early']);
  await b2.waitLine(/^EV connect/, 0, 5000);
  const hello = JSON.parse(mock2.conns[0].texts[0]);
  check(S, 'values set before joining are in the hello', hello.me.role === 'board' && hello.me.early === 5 && hello.me.tag === 'set early', mock2.conns[0].texts[0]);
  await sleep(300);
  check(S, 'a dotted name set before joining is sent as a change after the welcome', mock2.conns[0].texts.slice(1).some((t) => /"path":"pos.x","value":1/.test(t)), JSON.stringify(mock2.conns[0].texts));
  await b2.quit();
  cleanRun(S, b2);
  mock2.stop();
}

async function patches() {
  const S = 'patches and presence from the server';
  const mock = new Mock(standard(() => welcome({
    guests: [{ id: 'one', data: { role: 'phone', x: 1 } }],
    shared: { a: { b: 1, c: 2 }, keep: 5 },
  })));
  await mock.start();
  const board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const c = mock.conns[0];
    const q = async (cmd) => b.ask(cmd, new RegExp('^OUT ' + cmd.split(' ')[0]));
    // guest changes: scope, path, value, clientId
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'x', value: 0.5, clientId: 'one' });
    await sleep(150);
    check(S, 'a me patch changes the guest', /number=0.5 /.test(await q('guest 0 x')));
    c.json({ type: 'batch', v: 2, ops: [{ scope: 'me', path: 'x', value: 2 }, { scope: 'me', path: 'y', value: 3 }, { scope: 'me', path: 'z', value: 'text' }], clientId: 'one' });
    await sleep(150);
    check(S, 'a batch changes several names', /number=2 /.test(await q('guest 0 x')) && /number=3 /.test(await q('guest 0 y')));
    check(S, 'text from a guest can be compared', /= 1/.test(await b.ask('is 0 z text', /^OUT is/)));
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'y', clientId: 'one' });  // no value: delete
    await sleep(150);
    check(S, 'a patch with no value deletes the name', /has=0/.test(await q('guest 0 y')));
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'p', value: { q: 1, r: [7, 8] }, clientId: 'one' });
    await sleep(150);
    check(S, 'an object value becomes dotted names', /number=1 /.test(await q('guest 0 p.q')) && /number=8 /.test(await q('guest 0 p.r.1')));
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'p', value: 5, clientId: 'one' });
    await sleep(150);
    check(S, 'a plain value replaces the object', /number=5 /.test(await q('guest 0 p')) && /has=0/.test(await q('guest 0 p.q')));
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'p.q', value: 9, clientId: 'one' });
    await sleep(150);
    check(S, 'a dotted path sets a name inside', /number=9 /.test(await q('guest 0 p.q')));
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'x', value: 77, clientId: 'newcomer' });
    await sleep(150);
    check(S, 'a change from a guest the board has not heard of adds the guest', (await b.state()).guests === '2' && /number=77 /.test(await q('guest 1 x')));
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'x', value: 88, clientId: 'mock-board' });
    await sleep(150);
    check(S, 'a change claiming to be from the board itself is ignored', (await b.state()).guests === '2');
    // presence replaces the list and drops the board's own entry
    c.json({ type: 'presence', v: 2, guests: [{ id: 'one', data: { role: 'phone', x: 4 } }, { id: 'mock-board', data: { role: 'board' } }, { id: 'three', data: { role: 'phone', x: 6 } }], joined: 'three' });
    await sleep(150);
    check(S, 'presence replaces the list and leaves the board out', (await b.state()).guests === '2' && /number=4 /.test(await q('guest 0 x')));
    // shared
    c.json({ type: 'patch', v: 2, scope: 'shared', path: 'a', value: { z: 3 }, clientId: 'one' });
    await sleep(150);
    check(S, 'a shared object replaces what was there', /number=3 /.test(await q('shared a.z')) && /has=0/.test(await q('shared a.b')));
    check(S, 'other shared names stay', /number=5 /.test(await q('shared keep')));
    c.json({ type: 'batch', v: 2, ops: [{ scope: 'shared', path: 'keep', value: 6 }, { scope: 'shared', path: 'a' }], clientId: 'one' });
    await sleep(150);
    check(S, 'a shared batch applies in order, delete included', /number=6 /.test(await q('shared keep')) && /has=0/.test(await q('shared a.z')));
    c.json({ type: 'patch', v: 2, scope: 'shared', path: 'x.__proto__.y', value: 1, clientId: 'one' });
    c.json({ type: 'patch', v: 2, scope: 'nope', path: 'k', value: 1, clientId: 'one' });
    c.json({ type: 'patch', v: 2, scope: 'shared', value: 1, clientId: 'one' });
    c.json({ type: 'patch', v: 2, path: 'k', value: 1, clientId: 'one' });
    await sleep(150);
    check(S, 'unsafe, unknown-scope and incomplete patches change nothing', /has=0/.test(await q('shared x.__proto__.y')) && /has=0/.test(await q('shared k')));
    // host
    c.json({ type: 'host', v: 2, clientId: 'mock-board', isHost: true });
    await sleep(100);
    check(S, 'a host message makes the board host', (await b.state()).host === '1');
    c.json({ type: 'host', v: 2, clientId: 'x', isHost: false });
    await sleep(100);
    check(S, 'and takes it away', (await b.state()).host === '0');
    // keys that arrive in other orders still work (value before clientId, always, but scope after value is not supported)
    c.json({ type: 'patch', v: 2, clientId: 'one', scope: 'me', path: 'late', value: 1 });
    await sleep(150);
    check(S, 'clientId first also works for guests', /number=1 /.test(await q('guest 0 late')));
    check(S, 'still connected, no reconnects', (await b.state()).reconnects === '0');
  });
  cleanRun(S, board);
  mock.stop();
}

async function events() {
  const S = 'events from the server';
  const mock = new Mock(standard());
  await mock.start();
  const board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const c = mock.conns[0];
    c.json({ type: 'emit', v: 2, name: 'hit', data: 5, clientId: 'x' });
    c.json({ type: 'emit', v: 2, name: 'flag', data: true, clientId: 'x' });
    c.json({ type: 'emit', v: 2, name: 'off', data: false, clientId: 'x' });
    c.json({ type: 'emit', v: 2, name: 'note', data: 'C#', clientId: 'x' });
    c.json({ type: 'emit', v: 2, name: 'obj', data: { a: 1 }, clientId: 'x' });
    c.json({ type: 'emit', v: 2, name: 'nothing', clientId: 'x' });
    c.json({ type: 'emit', v: 2, name: 'half', data: 0.25, clientId: 'x' });
    await sleep(300);
    const has = (re) => b.lines.some((l) => re.test(l));
    check(S, 'number', has(/^EV event hit 5 text=$/));
    check(S, 'true is 1', has(/^EV event flag 1 text=$/));
    check(S, 'false is 0', has(/^EV event off 0 text=$/));
    check(S, 'text arrives in eventText', has(/^EV event note 0 text=C#$/));
    check(S, 'an object becomes 0 and no text', has(/^EV event obj 0 text=$/));
    check(S, 'no data', has(/^EV event nothing 0 text=$/));
    check(S, 'fraction', has(/^EV event half 0.25 text=$/));
  });
  cleanRun(S, board);
  mock.stop();
}

async function oversize() {
  const S = 'messages that are too big';
  const huge = (n) => Array.from({ length: n }, (_, i) => ({ id: 'guest-' + i, data: { role: 'phone', name: 'name' + i, x: i / 100, y: 0.5, z: 1, more: 'x'.repeat(30) } }));
  const mock = new Mock((conn) => {
    conn.accept();
    conn.onText = (t, c) => {
      if (/"type":"hello"/.test(t)) c.json(welcome({ guests: huge(200), shared: { a: 1 } }));  // about 25 KB
    };
  });
  await mock.start();
  const board = await withBoard(mock, [], async (b) => {
    check(S, 'a welcome over 8 KB still joins', !!(await b.waitLine(/^EV connect/, 0, 5000)));
    const st = await b.state();
    check(S, 'the board has its id, no guests, and says it is truncated', st.id === 'mock-board' && st.guests === '0' && st.truncated === '1', JSON.stringify(st));
    const c = mock.conns[0];
    c.json({ type: 'presence', v: 2, guests: huge(300), joined: 'x' });
    await sleep(400);
    check(S, 'a presence over 8 KB is skipped, not fatal', (await b.state()).connected === '1');
    c.json({ type: 'presence', v: 2, guests: huge(5), joined: 'x' });
    await sleep(200);
    const st2 = await b.state();
    check(S, 'a normal presence afterwards works again', st2.guests === '5' && st2.truncated === '0', JSON.stringify(st2));
    c.json({ type: 'presence', v: 2, guests: huge(50), joined: 'x' });  // under 8 KB? 50 * ~150 = 7.5 KB
    await sleep(300);
    const st3 = await b.state();
    check(S, 'fifty guests (under 8 KB) fit, and only 40 are kept', st3.guests === '40' && st3.truncated === '1', JSON.stringify(st3));
    c.json({ type: 'presence', v: 2, guests: huge(500), joined: 'x' });  // about 75 KB: a 64-bit frame length
    await sleep(600);
    check(S, 'a message over 64 KB (64-bit length field) is skipped cleanly', (await b.state()).connected === '1');
    c.json({ type: 'presence', v: 2, guests: huge(3), joined: 'x' });
    await sleep(200);
    check(S, 'and the next one is read', (await b.state()).guests === '3');
    c.sock.write(Buffer.from([0x81, 127, 0, 0, 0, 1, 0, 0, 0, 0]));  // claims 4 GB
    check(S, 'a frame that claims to be 4 GB or more ends the connection', !!(await b.waitLine(/^EV disconnect/, 0, 3000)));
  });
  cleanRun(S, board);
  mock.stop();
}

async function reconnect() {
  const S = 'reconnecting';
  let mode = 'normal';
  const mock = new Mock((conn) => {
    if (mode === 'http404' && conn.index === 0) {
      conn.sock.write('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    conn.accept();
    conn.onText = (t, c) => {
      if (/"type":"hello"/.test(t)) {
        if (mode === 'error' && c.index === 0) c.json({ type: 'error', v: 2, message: 'Unsupported protocol version 3; server expects 2' });
        else c.json(welcome());
      }
    };
  });
  await mock.start();

  // the server answers HTTP 404 first
  mode = 'http404';
  let board = await withBoard(mock, [], async (b) => {
    const err = await b.waitLine(/server answered HTTP 404/, 0, 5000);
    check(S, 'HTTP error is reported', !!err);
    let st = await b.state();
    check(S, 'status is waiting and the error is kept', st.status === 'waiting' && /HTTP 404/.test(st.err), JSON.stringify(st));
    check(S, 'it tries again by itself (after about 1.5 s) and joins', !!(await b.waitLine(/^EV connect/, 0, 6000)));
  }, true);
  cleanRun(S, board);
  mock.conns.length = 0;

  // an error message in answer to hello
  mode = 'error';
  board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/server error: Unsupported protocol version/, 0, 5000);
    check(S, 'a version error during joining is kept as the error', !!(await until(async () => /Unsupported protocol/.test((await b.state()).err), 3000)));
    check(S, 'and it tries again and joins', !!(await b.waitLine(/^EV connect/, 0, 7000)));
    const c = mock.conns[1];
    c.json({ type: 'error', v: 2, message: 'Invalid patch path' });
    await sleep(200);
    const st = await b.state();
    check(S, 'an error after joining does not disconnect', st.connected === '1' && /Invalid patch path/.test(st.err), JSON.stringify(st));
  }, true);
  cleanRun(S, board);
  mock.conns.length = 0;

  // close frame
  mode = 'normal';
  board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const m = b.mark();
    mock.conns[0].send(8, Buffer.from([0x03, 0xe9]));  // 1001
    check(S, 'a close frame is answered with a close frame', await until(() => mock.conns[0].closes.length > 0 && mock.conns[0].closes[0][0] === 0x03));
    check(S, 'the board reports the disconnect', !!(await b.waitLine(/^EV disconnect/, m, 3000)));
    check(S, 'and joins again', !!(await b.waitLine(/^EV connect/, m, 6000)));
    check(S, 'one reconnect counted', (await b.state()).reconnects === '1');
  });
  cleanRun(S, board);
  mock.conns.length = 0;

  // dropped TCP connection
  board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const m = b.mark();
    mock.conns[0].sock.destroy();
    check(S, 'a dropped connection is noticed', !!(await b.waitLine(/^EV disconnect/, m, 4000)));
    check(S, 'and the board joins again', !!(await b.waitLine(/^EV connect/, m, 8000)));
    // values set meanwhile are sent in the new hello
    b.send('setme value 99');
    await sleep(300);
    const m2 = b.mark();
    mock.conns[mock.conns.length - 1].sock.destroy();
    await b.waitLine(/^EV disconnect/, m2, 4000);
    await b.waitLine(/^EV connect/, m2, 8000);
    const last = mock.conns[mock.conns.length - 1];
    check(S, 'the hello after a reconnect still carries the board\'s values', last.texts.length > 0 && JSON.parse(last.texts[0]).me.value === 99, last.texts[0]);
  });
  cleanRun(S, board);
  mock.stop();
}

async function watchdog() {
  const S = 'keeping the connection alive';
  // The mock never answers pings: the board must give up and reconnect.
  const quiet = new Mock((conn) => {
    conn.accept();
    conn.send = (op, payload, fin = true) => { if (op === 10) return; conn.sock.write(frame(op, Buffer.from(payload), fin)); };
    conn.onText = (t, c) => { if (/"type":"hello"/.test(t)) c.json(welcome()); };
  });
  await quiet.start();
  let board = await withBoard(quiet, ['--ping', '300'], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const m = b.mark();
    check(S, 'silence for three ping intervals ends the connection', !!(await b.waitLine(/^EV disconnect/, m, 4000)));
    const st = await b.state();
    check(S, 'and the reason is kept', /stopped answering/.test(st.err), JSON.stringify(st));
    check(S, 'pings were sent', quiet.conns[0].pings >= 2, quiet.conns[0].pings);
  });
  cleanRun(S, board);
  quiet.stop();

  // answers pings: stays up
  const live = new Mock(standard());
  await live.start();
  board = await withBoard(live, ['--ping', '300'], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    await sleep(3000);
    const st = await b.state();
    check(S, 'with pongs the connection stays up', st.connected === '1' && st.reconnects === '0', JSON.stringify(st));
    check(S, 'a ping about every 300 ms', live.conns[0].pings >= 6 && live.conns[0].pings <= 12, live.conns[0].pings);
  });
  cleanRun(S, board);
  live.stop();
}

async function garbage() {
  const S = 'garbage from the server';
  const mock = new Mock(standard(() => welcome({ shared: { ok: 1 }, guests: [{ id: 'one', data: { role: 'phone', x: 1 } }] })));
  await mock.start();
  const board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const c = mock.conns[0];
    const bad = ['{"type":', '[1,2', 'nul', '{"type":"patch","v":2,"scope":"me","path":"x","value":}', '{"a" 1}', '{"type":"patch" "v":2}',
      '"just a string"', '123', 'true', '', '   ', '{"type":"patch","v":2,"scope":"me","path":"x","value":"unterminated', '{"k":"\\q"}',
      '{"k":"\\u12G4"}', '{"type":"unknown","v":2,"stuff":[1,2,{"a":null}]}', '{"type":"presence","v":2,"guests":"nope"}',
      '{"type":"presence","v":2,"guests":[1,2,null,"x",[],{"id":5,"data":7}]}', '{"type":"emit","v":2,"name":5}', '[[[[[[[[[[[[[[[[[[[[[[1]]]]]]]]]]]]]]]]]]]]]]',
      '{"type":"welcome","v":2}'];
    for (const t of bad) c.text(t);
    c.send(2, Buffer.from([1, 2, 3]));            // binary
    c.send(0, Buffer.from('stray continuation'));  // continuation with nothing to continue
    await sleep(300);
    let st = await b.state();
    check(S, 'bad JSON, odd shapes and binary frames do not disconnect it', st.connected === '1' && st.reconnects === '0', JSON.stringify(st));
    c.json({ type: 'presence', v: 2, guests: [{ id: 'one', data: { role: 'phone', x: 1 } }] });
    c.json({ type: 'patch', v: 2, scope: 'me', path: 'x', value: 5, clientId: 'one' });
    await sleep(200);
    check(S, 'and it still reads good messages afterwards', /number=5 /.test(await b.ask('guest 0 x', /^OUT guest/)));

    // random damage to real messages
    const goods = [
      JSON.stringify(welcome({ shared: { a: { b: [1, 2, { c: 'x' }] } }, guests: [{ id: 'one', data: { role: 'phone', x: 1, y: [1, 2] } }] })),
      JSON.stringify({ type: 'presence', v: 2, guests: [{ id: 'one', data: { role: 'phone', x: 2 } }, { id: 'two', data: { name: 'né' } }] }),
      JSON.stringify({ type: 'batch', v: 2, ops: [{ scope: 'me', path: 'x', value: 0.5 }, { scope: 'shared', path: 'k', value: { a: [1, 2] } }], clientId: 'one' }),
      JSON.stringify({ type: 'emit', v: 2, name: 'e', data: 'hello', clientId: 'one' }),
    ];
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 0; i < 3000; i++) {
      const s = Buffer.from(goods[Math.floor(rnd() * goods.length)]);
      const kind = Math.floor(rnd() * 4);
      let out = s;
      if (kind === 0) out = s.slice(0, Math.floor(rnd() * s.length));
      else if (kind === 1) { out = Buffer.from(s); for (let k = 0; k < 3; k++) out[Math.floor(rnd() * out.length)] = Math.floor(rnd() * 256); }
      else if (kind === 2) { const at = Math.floor(rnd() * s.length); out = Buffer.concat([s.slice(0, at), Buffer.from([Math.floor(rnd() * 256)]), s.slice(at)]); }
      else { const at = Math.floor(rnd() * s.length); out = Buffer.concat([s.slice(0, at), s.slice(at + 1 + Math.floor(rnd() * 5))]); }
      c.send(1, out);
    }
    await sleep(1500);
    st = await b.state();
    check(S, '3000 damaged messages: still connected, no crash', st.connected === '1' && st.reconnects === '0', JSON.stringify(st));
    c.json({ type: 'presence', v: 2, guests: [{ id: 'one', data: { role: 'phone', x: 42 } }] });
    await sleep(200);
    check(S, 'and a good message afterwards is still understood', /number=42 /.test(await b.ask('guest 0 x', /^OUT guest/)));
  });
  cleanRun(S, board);
  mock.stop();
}

// The quiet option: setQuiet(true) puts "quiet":true in the hello. The server's welcome
// says whether it was used.
async function quietOption() {
  const S = 'the quiet option';
  let reply = (c) => welcome();
  const mock = new Mock(standard((c) => reply(c)));
  await mock.start();

  // not asked for: no quiet field in the hello
  let board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const hello = JSON.parse(mock.conns[0].texts[0]);
    check(S, 'without setQuiet() the hello has no quiet field', hello.type === 'hello' && !('quiet' in hello), mock.conns[0].texts[0]);
    check(S, 'and isQuiet() is false', (await b.state()).quiet === '0');
  });
  cleanRun(S, board);
  mock.conns.length = 0;

  // asked for, and the server agrees (the field comes last in the welcome, after keep)
  reply = () => welcome({ keep: { expire: 60000, remaining: 59000 }, quiet: true });
  board = await withBoard(mock, ['--share-quiet', '--early'], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const hello = JSON.parse(mock.conns[0].texts[0]);
    check(S, 'setQuiet(true) puts "quiet":true in the hello', hello.quiet === true, mock.conns[0].texts[0]);
    check(S, 'the rest of the hello is as before (role, early values, empty shared)',
      hello.me.role === 'board' && hello.me.early === 5 && JSON.stringify(hello.shared) === '{}' && hello.v === 2 && hello.type === 'hello');
    check(S, 'the quiet field closes the hello properly (the last key)', /,"quiet":true\}$/.test(mock.conns[0].texts[0]));
    check(S, 'isQuiet() is true when the welcome says quiet (after a keep field)', (await b.state()).quiet === '1');
    check(S, 'it joined and is connected', (await b.state()).connected === '1');
  });
  cleanRun(S, board);
  mock.conns.length = 0;

  // asked for, an older server ignores it
  reply = () => welcome();
  board = await withBoard(mock, ['--share-quiet'], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    check(S, 'an older server\'s welcome has no quiet: isQuiet() is false', (await b.state()).quiet === '0');
    check(S, 'and the board is still connected', (await b.state()).connected === '1');
    check(S, 'and says so in the log', !!(await b.waitLine(/quiet was asked for, but the server does not support it/, 0, 1000)));
  }, true);
  cleanRun(S, board);
  mock.conns.length = 0;

  // a welcome too big to read in full still gives quiet
  reply = () => welcome({ shared: { pad: 'x'.repeat(9000) }, quiet: true });
  board = await withBoard(mock, ['--share-quiet'], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const st = await b.state();
    check(S, 'an oversize welcome still gives quiet', st.quiet === '1' && st.connected === '1', JSON.stringify(st));
  });
  cleanRun(S, board);
  mock.conns.length = 0;

  // guests whose me has a key called quiet do not turn it on
  reply = () => welcome({ guests: [{ id: 'one', data: { role: 'phone', quiet: true } }], you: { role: 'board', quiet: true } });
  board = await withBoard(mock, [], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    check(S, 'a guest\'s own value named quiet is not mistaken for the option', (await b.state()).quiet === '0');
  });
  cleanRun(S, board);
  mock.conns.length = 0;

  // the hello after a reconnect carries it again
  reply = () => welcome({ quiet: true });
  board = await withBoard(mock, ['--share-quiet'], async (b) => {
    await b.waitLine(/^EV connect/, 0, 5000);
    const m = b.mark();
    mock.conns[0].sock.destroy();
    check(S, 'the board rejoins', !!(await b.waitLine(/^EV connect/, m, 8000)));
    const again = mock.conns[1] && mock.conns[1].texts[0] ? JSON.parse(mock.conns[1].texts[0]) : {};
    check(S, 'the second hello carries quiet too', again.quiet === true, mock.conns[1] && mock.conns[1].texts[0]);
    check(S, 'and isQuiet() is true again', (await b.state()).quiet === '1');
  });
  cleanRun(S, board);
  mock.stop();
}

(async () => {
  const all = { values, framing, sending, sendingMany, patches, events, oversize, quietOption, reconnect, watchdog, garbage };
  try {
    for (const name of Object.keys(all)) {
      if (process.env.ONLY && process.env.ONLY !== name) continue;
      await all[name]();
    }
  } catch (e) {
    check('run', 'finished without an exception', false, e && e.stack);
  }
  const fails = report();
  process.exit(fails ? 1 : 0);
})();

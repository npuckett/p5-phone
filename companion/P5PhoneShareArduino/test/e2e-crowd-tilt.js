#!/usr/bin/env node
/**
 * Runs the real Class 11 Crowd Tilt pages (a projector page and two phone pages) against a
 * local Share server, with the board in the same room. It checks the names the
 * 02_ShareLamp example reads: shared.average.x / .y / .n from the projector, and each
 * phone's me.x / me.y / me.role.
 *
 * Needs the same things as e2e-share.js, the class-11 folder from the course examples repo,
 * and internet access (the pages load p5.js and p5-phone from jsDelivr).
 *
 *   CLASS_11_DIR=/path/to/f26-atelier1-examples/class-11 BOARD_BIN=... SHARE_URL=... \
 *   NODE_PATH=/path/to/p5-phone/node_modules node test/e2e-crowd-tilt.js
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { rows, check, sleep, until, Board, report } = require('./helpers');

const SHARE_URL = process.env.SHARE_URL || 'http://127.0.0.1:8792';
const DIR = process.env.CLASS_11_DIR;
if (!DIR) {
  console.error('Set CLASS_11_DIR to the class-11 folder of the examples repo.');
  process.exit(2);
}
const ROOM = 'ct-' + Date.now().toString(36);

const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
const web = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(DIR, u);
  if (!file.startsWith(DIR)) { res.statusCode = 403; return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});

async function open(browser, origin, which) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.goto(`${origin}/01-crowd-tilt/${which}/index.html?shareHost=${encodeURIComponent(SHARE_URL)}&room=${ROOM}`);
  return p;
}

(async () => {
  const S = 'real Crowd Tilt pages and the board';
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + web.address().port;
  const browser = await chromium.launch();
  let board;
  try {
    const projector = await open(browser, origin, 'projector');
    check(S, 'projector joins', await projector.waitForFunction(() => window.shareConnected === true, null, { timeout: 15000 }).then(() => true, () => false));

    const phones = [];
    for (let i = 0; i < 2; i++) {
      const p = await open(browser, origin, 'phone');
      await p.waitForSelector('canvas');
      await sleep(600);
      await p.mouse.click(450, 350);  // the tap to join
      const joined = await p.waitForFunction(() => window.shareConnected === true, null, { timeout: 15000 }).then(() => true, () => false);
      check(S, `phone ${i + 1} joins`, joined);
      phones.push(p);
    }

    board = new Board(SHARE_URL, ROOM, 'default', []);
    check(S, 'board joins the room the pages are in', !!(await board.waitLine(/^EV connect/, 0, 10000)));
    const three = await until(async () => (await board.state()).guests === '3', 6000);
    const st = await board.state();
    check(S, 'board sees 3 guests, 2 of them phones', !!three && st.phones === '2', JSON.stringify(st));

    // phone 1 holds the right arrow: its tilt is x = 1. phone 2 is level.
    await phones[0].bringToFront();
    await phones[0].keyboard.down('ArrowRight');
    const q = async (cmd, n) => {
      const l = await board.ask(cmd, new RegExp('^OUT ' + n));
      const m = l && l.match(/(?:number=|= )(-?[\d.eE+-]+)/);
      return m ? parseFloat(m[1]) : null;
    };
    const avg = await until(async () => Math.abs((await q('avg x phone', 'avg x')) - 0.5) < 0.02, 6000);
    check(S, 'averageGuests("x", 0, "phone") is 0.5', !!avg, await q('avg x phone', 'avg x'));
    const sharedX = await until(async () => Math.abs((await q('shared average.x', 'shared average.x')) - 0.5) < 0.02, 6000);
    check(S, 'shared average.x from the projector is 0.5', !!sharedX, await q('shared average.x', 'shared average.x'));
    check(S, 'shared average.n is 2', (await q('shared average.n', 'shared average.n')) === 2);
    check(S, 'shared average.y is 0', (await q('shared average.y', 'shared average.y')) === 0);
    check(S, 'hasShared("average.n") is true', /has=1/.test(await board.ask('shared average.n', /^OUT shared average.n/)));
    check(S, 'both ways agree', Math.abs((await q('avg x phone', 'avg x')) - (await q('shared average.x', 'shared average.x'))) < 0.03);
    check(S, 'role is phone for the phones', /= 1/.test(await board.ask('is 0 role phone', /^OUT is/)) && /= 1/.test(await board.ask('is 1 role phone', /^OUT is/)));
    check(S, 'the average without a role skips the projector (it has no x anyway)', Math.abs((await q('avg x', 'avg x')) - 0.5) < 0.02);

    // the board shows up on the pages as a guest with role board, and the phones do not count it
    const boardSeen = await phones[1].evaluate(() => window.guests.some((g) => g.role === 'board'));
    check(S, 'a phone page has the board in guests', boardSeen);
    check(S, 'the phone page footer counts only phones', await phones[1].evaluate(() => otherPhones().length === 1));

    await phones[0].keyboard.up('ArrowRight');
    await phones[0].keyboard.down('ArrowLeft');
    const flipped = await until(async () => Math.abs((await q('avg x phone', 'avg x')) + 0.5) < 0.02, 6000);
    check(S, 'holding the left arrow gives -0.5', !!flipped);
    await phones[0].keyboard.up('ArrowLeft');

    for (const p of [projector, ...phones]) check(S, 'page had no errors', p.errors.length === 0, p.errors.join(' | '));
    await board.quit();
    check(S, 'board program ran clean', board.stderr === '', board.stderr.slice(0, 200));
  } catch (e) {
    check(S, 'finished without an exception', false, e && e.stack);
    if (board) await board.quit();
  } finally {
    await browser.close();
    web.close();
  }
  process.exit(report() ? 1 : 0);
})();

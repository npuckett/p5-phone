// Shared by the test scripts: a way to run the host "board" program and read what it prints.
const path = require('path');
const { spawn } = require('child_process');

const BOARD_BIN = process.env.BOARD_BIN || path.join(__dirname, 'board_host');

const rows = [];
function check(scenario, name, ok, detail) {
  rows.push({ scenario, name, ok: !!ok, detail: detail === undefined ? '' : String(detail).slice(0, 110) });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    let v;
    try { v = await fn(); } catch (e) { v = false; }
    if (v) return v;
    if (Date.now() > end) return false;
    await sleep(60);
  }
}

// ---------- the board ----------

class Board {
  constructor(url, room, app, extra = []) {
    this.lines = [];
    this.buffer = '';
    this.child = spawn(BOARD_BIN, [url, room, app, ...extra], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.on('data', (d) => {
      this.buffer += d;
      let i;
      while ((i = this.buffer.indexOf('\n')) >= 0) {
        this.lines.push(this.buffer.slice(0, i));
        this.buffer = this.buffer.slice(i + 1);
      }
    });
    this.stderr = '';
    this.child.stderr.on('data', (d) => { this.stderr += d; });
    this.exited = new Promise((r) => this.child.on('exit', (code) => r(code)));
  }
  send(line) { this.child.stdin.write(line + '\n'); }
  mark() { return this.lines.length; }
  async waitLine(re, since = 0, ms = 5000) {
    let found = null;
    await until(() => {
      for (let i = since; i < this.lines.length; i++) {
        if (re.test(this.lines[i])) { found = this.lines[i]; return true; }
      }
      return false;
    }, ms);
    return found;
  }
  async ask(cmd, re, ms = 3000) {
    const since = this.mark();
    this.send(cmd);
    return this.waitLine(re, since, ms);
  }
  async num(cmd, name) {
    const line = await this.ask(cmd, new RegExp('^OUT ' + name));
    const m = line && line.match(/(?:number=|= )(-?[\d.eE+-]+)/);
    return m ? parseFloat(m[1]) : null;
  }
  async state() {
    const line = await this.ask('state', /^ST /);
    const o = {};
    if (!line) return o;
    const at = line.indexOf(' err=');  // the error text has spaces in it
    o.err = line.slice(at + 5);
    line.slice(3, at).split(' ').forEach((kv) => { const [k, v] = kv.split('='); o[k] = v; });
    return o;
  }
  async quit() {
    this.send('quit');
    await Promise.race([this.exited, sleep(2000)]);
    if (this.child.exitCode === null) this.child.kill();
  }
}


function report() {
  let fails = 0;
  let lastScenario = '';
  for (const r of rows) {
    if (r.scenario !== lastScenario) { console.log('\n' + r.scenario); lastScenario = r.scenario; }
    console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail && (!r.ok || process.env.VERBOSE) ? '   [' + r.detail + ']' : ''}`);
    if (!r.ok) fails++;
  }
  console.log(`\n${rows.length - fails} of ${rows.length} checks passed`);
  return fails;
}

module.exports = { rows, check, sleep, until, Board, report, BOARD_BIN };

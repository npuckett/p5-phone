#!/usr/bin/env node
/**
 * Browser checks for image(cam, x, y, w, h) with a PhoneCamera. Needs Playwright's Chromium
 * (npx playwright install chromium) and network access for the p5.js 2.x CDN build.
 * Chromium's fake camera stands in for a real one; the video is paused so every draw in a
 * check uses the same frame.
 * Run: node test-camera-rect.js   (or: npm run test:camera-rect)
 * Set P5PHONE_LIB=<path to a p5-phone build> to run it against another build.
 *
 * Under p5.js 1.x and 2.2.3:
 * 1. image(cam, 0, 0, width, height), the camera examples' call, draws exactly what
 *    image(cam) draws, in every mode, mirrored or not, and getDimensions() is the same.
 * 2. image(cam, x, y, w, h) draws the camera inside that rectangle, in every mode, and
 *    nothing outside it. In contain, fitWidth and fitHeight, cam.mapBox() of the whole
 *    video frame is where it was drawn, centered in the rectangle; in cover, the frame
 *    covers the rectangle; in fixed, fixedWidth x fixedHeight is centered on it.
 * 3. Mirrored, the camera stays in the rectangle and is the unmirrored picture flipped,
 *    and cam.mapPoint() flips with it.
 * 4. imageMode(CENTER) and imageMode(CORNERS) are honoured.
 * 5. image(cam) after a thumbnail maps to the whole canvas again.
 * Regression: image(cam, x, y, w, h) ignored everything after cam, so a thumbnail filled
 * the canvas and the map* helpers mapped to the whole canvas.
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ORIGIN = 'http://localhost:9999';
const LIB = fs.readFileSync(process.env.P5PHONE_LIB || path.join(__dirname, 'src/p5-phone.js'));
const P5_1 = '/node_modules/p5/lib/p5.js';
const P5_2 = 'https://cdn.jsdelivr.net/npm/p5@2.2.3/lib/p5.js';

const sketch = `
let cam;
function setup() {
  createCanvas(400, 300);
  pixelDensity(1);
  cam = createPhoneCamera('user', false, 'fitHeight');
  enableCameraTap('Tap to enable camera');
  noLoop();
  window.ready = true;
}
function draw() {}

const BG = [16, 19, 24];
// The canvas as rows of 'r,g,b' strings, after drawing with fn
window.snap = (fn) => {
  background(...BG);
  fn();
  loadPixels();
  const out = [];
  for (let i = 0; i < pixels.length; i += 4) out.push(pixels[i] + ',' + pixels[i + 1] + ',' + pixels[i + 2]);
  return out;
};
window.isBg = (px) => px === BG.join(',');
`;

function page(p5Src) {
  return `<!doctype html><html><head><meta charset="utf-8">
<script src="${p5Src}"></script><script src="/p5-phone.js"></script></head>
<body style="margin:0"><script>${sketch}</script></body></html>`;
}

let failures = 0;
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `\n      ${JSON.stringify(detail)}`}`);
  if (!ok) failures++;
}

async function run(browser, ver, src) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route(ORIGIN + '/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: page(src) });
    if (pathname === '/p5-phone.js') return route.fulfill({ contentType: 'application/javascript', body: LIB });
    const file = path.join(__dirname, pathname);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(file) });
  });
  await p.goto(ORIGIN + '/');
  await p.waitForFunction(() => window.ready === true, null, { timeout: 15000 });
  await p.click('#tapOverlay');
  await p.waitForFunction(() => cam.ready && cam.videoElement && cam.videoElement.readyState >= 2, null, { timeout: 15000 });
  await p.waitForTimeout(500);
  await p.evaluate(() => cam.videoElement.pause());
  await p.waitForTimeout(200);

  const modes = ['fitHeight', 'fitWidth', 'cover', 'contain', 'fixed'];

  // 1. The examples' full-canvas call is unchanged
  const same = await p.evaluate((modes) => {
    const out = [];
    for (const mode of modes) {
      for (const mirror of [false, true]) {
        cam.mode = mode;
        cam.mirror = mirror;
        const auto = snap(() => image(cam));
        const autoDims = JSON.stringify(cam.getDimensions());
        const full = snap(() => image(cam, 0, 0, width, height));
        const fullDims = JSON.stringify(cam.getDimensions());
        let diff = 0;
        for (let i = 0; i < auto.length; i++) if (auto[i] !== full[i]) diff++;
        const drawn = auto.filter((px) => !isBg(px)).length;
        out.push({ mode, mirror, diff, drawn, dimsSame: autoDims === fullDims });
      }
    }
    return out;
  }, modes);
  for (const r of same) {
    check(`p5.js ${ver}, ${r.mode}${r.mirror ? ', mirrored' : ''}: image(cam, 0, 0, width, height) draws what image(cam) draws`,
      r.diff === 0 && r.drawn > 1000 && r.dimsSame, r);
  }

  // 2 and 3. A thumbnail, in every mode, mirrored or not
  const thumbs = await p.evaluate((modes) => {
    const R = { x: 30, y: 40, w: 160, h: 100 };
    const out = [];
    for (const mode of modes) {
      cam.mode = mode;
      const res = {};
      for (const mirror of [false, true]) {
        cam.mirror = mirror;
        const px = snap(() => image(cam, R.x, R.y, R.w, R.h));
        let outside = 0;
        let inside = 0;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const inRect = x >= R.x && x < R.x + R.w && y >= R.y && y < R.y + R.h;
            const bg = isBg(px[y * width + x]);
            if (!inRect && !bg) outside++;
            if (inRect && !bg) inside++;
          }
        }
        const vw = cam.videoElement.videoWidth;
        const vh = cam.videoElement.videoHeight;
        const box = cam.mapBox({ x: 0, y: 0, width: vw, height: vh });
        const left = cam.mapPoint(0, vh / 2);
        res[mirror ? 'mirrored' : 'plain'] = { px, outside, inside, box, left };
      }
      // Mirrored is the plain picture flipped about the drawn video's center
      const box = res.plain.box;
      const axis = 2 * box.x + box.width; // x and axis - 1 - x swap
      let flipDiff = 0;
      let compared = 0;
      for (let y = R.y; y < R.y + R.h; y++) {
        for (let x = R.x; x < R.x + R.w; x++) {
          const fx = axis - 1 - x;
          if (fx < R.x || fx >= R.x + R.w) continue;
          compared++;
          if (res.mirrored.px[y * width + x] !== res.plain.px[y * width + fx]) flipDiff++;
        }
      }
      out.push({
        mode,
        R,
        plain: { outside: res.plain.outside, inside: res.plain.inside, box: res.plain.box, left: res.plain.left },
        mirrored: { outside: res.mirrored.outside, inside: res.mirrored.inside, box: res.mirrored.box, left: res.mirrored.left },
        flipDiff,
        compared,
      });
    }
    return out;
  }, modes);
  const near = (a, b) => Math.abs(a - b) < 0.5;
  for (const t of thumbs) {
    const { R, plain, mirrored } = t;
    const label = `p5.js ${ver}, ${t.mode}: image(cam, 30, 40, 160, 100)`;
    check(`${label} draws inside the rectangle and nowhere else`,
      plain.outside === 0 && mirrored.outside === 0 && plain.inside > 2000, { plain: [plain.outside, plain.inside], mirrored: [mirrored.outside, mirrored.inside] });
    const b = plain.box;
    let placed;
    if (t.mode === 'cover') {
      placed = b.x <= R.x + 0.5 && b.y <= R.y + 0.5 && b.x + b.width >= R.x + R.w - 0.5 && b.y + b.height >= R.y + R.h - 0.5;
    } else if (t.mode === 'fixed') {
      placed = near(b.x + b.width / 2, R.x + R.w / 2) && near(b.y + b.height / 2, R.y + R.h / 2) &&
        b.width === 640 && b.height === 480;
    } else {
      placed = near(b.x + b.width / 2, R.x + R.w / 2) && near(b.y + b.height / 2, R.y + R.h / 2) &&
        (t.mode === 'fitHeight' ? near(b.height, R.h) : true) &&
        (t.mode === 'fitWidth' ? near(b.width, R.w) : true) &&
        (t.mode === 'contain' ? b.width <= R.w + 0.5 && b.height <= R.h + 0.5 : true);
    }
    check(`${label}: cam.mapBox() of the video frame is laid out in the rectangle`, placed, { R, box: b });
    check(`${label}: mirrored is the same picture flipped in place`,
      t.compared > 1000 && t.flipDiff === 0 && near(mirrored.box.x, b.x) && near(mirrored.box.width, b.width),
      { flipDiff: t.flipDiff, compared: t.compared, box: mirrored.box });
    check(`${label}: mirrored, cam.mapPoint() flips with the picture`,
      near(plain.left.x, b.x) && near(mirrored.left.x, b.x + b.width), { plain: plain.left, mirrored: mirrored.left });
  }

  // 4. imageMode(CENTER) and imageMode(CORNERS)
  const modesOk = await p.evaluate(() => {
    cam.mode = 'fixed';
    cam.fixedWidth = 100;
    cam.fixedHeight = 60;
    cam.mirror = false;
    const at = (fn) => {
      const px = snap(fn);
      let minX = width, minY = height, maxX = -1, maxY = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (!isBg(px[y * width + x])) {
            minX = Math.min(minX, x); minY = Math.min(minY, y);
            maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
          }
        }
      }
      return [minX, minY, maxX + 1, maxY + 1];
    };
    const center = at(() => { push(); imageMode(CENTER); image(cam, 200, 150, 100, 60); pop(); });
    const centerBox = cam.mapBox({ x: 0, y: 0, width: cam.videoElement.videoWidth, height: cam.videoElement.videoHeight });
    cam.fixedWidth = 200;
    cam.fixedHeight = 100;
    const corners = at(() => { push(); imageMode(CORNERS); image(cam, 50, 60, 250, 160); pop(); });
    return { center, centerBox, corners };
  });
  check(`p5.js ${ver}: imageMode(CENTER) centers the camera on x, y`,
    modesOk.center.join() === '150,120,250,180' && modesOk.centerBox.x === 150 && modesOk.centerBox.y === 120, modesOk);
  check(`p5.js ${ver}: imageMode(CORNERS) takes two corners`, modesOk.corners.join() === '50,60,250,160', modesOk.corners);

  // 5. image(cam) after a thumbnail maps to the whole canvas again
  const back = await p.evaluate(() => {
    cam.mode = 'fitHeight';
    snap(() => image(cam, 10, 10, 80, 60));
    const thumb = cam.getDimensions();
    snap(() => image(cam));
    const full = cam.getDimensions();
    return { thumb, full };
  });
  check(`p5.js ${ver}: image(cam) after a thumbnail maps to the whole canvas again`,
    back.thumb.height === 60 && back.full.height === 300 && back.full.y === 0, back);

  check(`p5.js ${ver}: no page errors`, errors.length === 0, errors);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    for (const [ver, src] of [['1.x', P5_1], ['2.2.3', P5_2]]) {
      await run(browser, ver, src);
    }
  } finally {
    await browser.close();
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

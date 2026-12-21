// 06 · Tilt to Run Time
// 116 photos of the sky, taken one after another. Time runs through them.
// Hold the phone level and time stands still.
// Tip the right edge down and the clouds move forward. Tip the left edge down and they go back.
// The further you tip, the faster it runs.
// 03 used the tilt to choose a photo. Here the tilt chooses a speed.
//
// Sequencer is by Andreas Gysin (MIT licence): https://github.com/ertdfgcvb/Sequencer
// The cloud photos come from its examples/sequences folder, at 800 × 600.

// The photos load from the p5-phone examples site, so this sketch also runs
// in the p5.js Web Editor without uploading 116 files.
// For your own photos, put a frames folder next to sketch.js and change this to 'frames/'.
const FRAMES = 'https://npuckett.github.io/p5-phone/examples/Phone%20and%20Image%20Sequences/06_tilt_to_run_time/frames/';

let seq;
let ready = false;
let loaded = 0;
let total = 116;

let position = 0; // where time has got to, in photos. It has decimals.

function setup() {
  createCanvas(windowWidth, windowHeight);
  lockGestures();

  // on a laptop, show a QR code of this page so you can open it on your phone.
  // it only shows on a public https address, like the p5-phone examples site.
  if (location.protocol === 'https:' && window.self === window.top) {
    showDesktopQr();
  }

  enableGyroTap('Tap to enable motion sensors');
  angleMode(DEGREES);

  seq = Sequencer.make({
    canvas: document.querySelector('#sequence'),
    from: FRAMES + '001.jpg',
    to: FRAMES + '116.jpg',
    playMode: 'none',    // p5 picks the photo, not the library
    scaleMode: 'cover',  // fill the screen. The sky can lose its edges.
    imageLoad: (e) => {
      loaded = e.count;
      total = e.total;
    },
    queueComplete: () => {
      ready = true;
    },
  });
  seq.size(width, height);
}

function draw() {
  clear();

  noStroke();
  fill(0, 160);
  rect(0, 0, width, 72);
  fill(255);
  textSize(16);

  if (!ready) {
    text('loading ' + loaded + ' of ' + total, 20, 30);
    return;
  }

  if (window.sensorsEnabled) {
    // 1. read the input: tilt side to side
    let tilt = constrain(rotationY, -45, 45);

    // 2. a small tilt counts as level, so time can stand still in a hand
    let speed = 0;
    if (abs(tilt) > 5) {
      // 3. map the tilt onto a speed: up to half a photo each frame, either way
      speed = map(tilt, -45, 45, -0.5, 0.5);
    }

    // 4. use it: move time on by the speed
    position = position + speed;

    // wrap round at both ends: past the last photo is the first, before the first is the last
    if (position >= total) {
      position = position - total;
    }
    if (position < 0) {
      position = position + total;
    }

    let frame = floor(position);
    showFrame(frame);

    text('speed: ' + nf(speed, 1, 2) + '   frame: ' + frame, 20, 30);
    text('tip the phone sideways to run time', 20, 54);
  } else {
    showFrame(0);
    text('Tap to enable motion sensors', 20, 30);
  }
}

// draws one photo on Sequencer's canvas
function showFrame(n) {
  seq.current = n;   // Sequencer remembers it, so a resize redraws the same photo
  seq.drawImage(n);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  seq.size(windowWidth, windowHeight);
}

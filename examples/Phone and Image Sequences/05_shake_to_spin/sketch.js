// 05 · Shake to Spin
// Shake the phone and the marble spins. A harder, longer shake spins it faster.
// Then it slows down by itself, a little every frame, until it stops.
// The shake sets a speed, not a single step.
//
// Sequencer is by Andreas Gysin (MIT licence): https://github.com/ertdfgcvb/Sequencer
// The marble photos come from its examples/sequences folder, cropped and resized to 720 × 720.

// The photos load from the p5-phone examples site, so this sketch also runs
// in the p5.js Web Editor without uploading 75 files.
// For your own photos, put a frames folder next to sketch.js and change this to 'frames/'.
const FRAMES = 'https://npuckett.github.io/p5-phone/examples/Phone%20and%20Image%20Sequences/05_shake_to_spin/frames/';

let seq;
let ready = false;
let loaded = 0;
let total = 75;

let position = 0; // where the spin has got to, in photos. It has decimals.
let spin = 0;     // how many photos to move each frame. This is the speed.

function setup() {
  createCanvas(windowWidth, windowHeight);
  lockGestures();

  // on a laptop, show a QR code of this page so you can open it on your phone.
  // it only shows on a public https address, like the p5-phone examples site.
  if (location.protocol === 'https:' && window.self === window.top) {
    showDesktopQr();
  }

  enableGyroTap('Tap to enable motion sensors');
  setShakeThreshold(30); // lower is easier to trigger

  seq = Sequencer.make({
    canvas: document.querySelector('#sequence'),
    from: FRAMES + '001.jpg',
    to: FRAMES + '075.jpg',
    playMode: 'none',      // p5 picks the photo, not the library
    scaleMode: 'contain',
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
    // move on by the speed, then slow the speed down a little
    position = position + spin;
    spin = spin * 0.97; // closer to 1 spins for longer
    if (spin < 0.01) {
      spin = 0;
    }

    // floor() makes it a whole photo. % total wraps it round to the first.
    let frame = floor(position) % total;
    showFrame(frame);

    text('spin: ' + nf(spin, 1, 2) + ' photos a frame   frame: ' + frame, 20, 30);
    text('shake to spin the marble', 20, 54);
  } else {
    showFrame(0);
    text('Tap to enable motion sensors', 20, 30);
  }
}

function deviceShaken() {
  // p5.js calls this again and again while the phone is shaking.
  // each call adds a little speed, so a longer shake spins faster.
  spin = spin + 0.1;
  spin = min(spin, 2); // a top speed: 2 photos a frame is about one and a half turns a second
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

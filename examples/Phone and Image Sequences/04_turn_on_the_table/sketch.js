// 04 · Turn It on the Table
// Lay the phone flat on a table and turn it, like a dial.
// The footballer turns with it. One full turn of the phone is one full turn of the figure.
// The photos were taken on a turntable, so the phone becomes the turntable.
//
// rotationZ is the turn around the screen: 0 to 360 degrees.
// It only means "turning on the table" while the phone lies flat.
// Where 0 is depends on the phone. That doesn't matter here: only the turning counts.
//
// Sequencer is by Andreas Gysin (MIT licence): https://github.com/ertdfgcvb/Sequencer
// The footballer photos come from its examples/sequences folder, cropped and resized to 720 × 720.

// The photos load from the p5-phone examples site, so this sketch also runs
// in the p5.js Web Editor without uploading 75 files.
// For your own photos, put a frames folder next to sketch.js and change this to 'frames/'.
const FRAMES = 'https://npuckett.github.io/p5-phone/examples/Phone%20and%20Image%20Sequences/04_turn_on_the_table/frames/';

let seq;
let ready = false;
let loaded = 0;
let total = 75;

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
    // 1. read the input: the turn on the table, 0 to 360
    let turn = rotationZ;
    // 2. no constrain needed. A circle has no ends: 360 is back at 0.
    // 3. map the circle onto the photos. floor() keeps it a whole number.
    //    % total wraps 360 back round to photo 0.
    let frame = floor(map(turn, 0, 360, 0, total)) % total;
    // if the figure turns the wrong way, use this line instead:
    // let frame = floor(map(360 - turn, 0, 360, 0, total)) % total;

    // 4. use it
    showFrame(frame);

    text('rotationZ: ' + round(rotationZ) + '   frame: ' + frame, 20, 30);
    text('lay the phone flat and turn it', 20, 54);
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

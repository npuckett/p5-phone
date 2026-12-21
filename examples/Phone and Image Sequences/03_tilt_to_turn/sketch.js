// 03 · Tilt to Turn
// Tilting the phone side to side turns the pig.
// Hold it level and the pig faces you. Tip it either way and the pig turns,
// half way round each way, so it shows its back at both ends.
// Four steps: read the tilt, keep it in range, map it onto the photos, show one.
// The files are numbered so that the middle one, frames/038.jpg, faces you.
//
// Two libraries share the work:
//   Sequencer loads the 75 photos and draws them on its own canvas.
//   p5.js and p5-phone read the tilt and choose which photo it draws.
//
// Sequencer is by Andreas Gysin (MIT licence): https://github.com/ertdfgcvb/Sequencer
// The pig photos come from its examples/sequences folder, cropped and resized to 720 × 720.

// The photos load from the p5-phone examples site, so this sketch also runs
// in the p5.js Web Editor without uploading 75 files.
// For your own photos, put a frames folder next to sketch.js and change this to 'frames/'.
const FRAMES = 'https://npuckett.github.io/p5-phone/examples/Phone%20and%20Image%20Sequences/03_tilt_to_turn/frames/';

let seq;            // the image sequence
let ready = false;  // true once every photo has arrived
let loaded = 0;     // how many have arrived so far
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
  angleMode(DEGREES); // rotation values in degrees

  seq = Sequencer.make({
    canvas: document.querySelector('#sequence'),
    from: FRAMES + '001.jpg',
    to: FRAMES + '075.jpg',
    playMode: 'none',      // p5 picks the photo, not the library
    scaleMode: 'contain',  // show the whole photo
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
  clear(); // see-through, so the photo underneath shows

  // a dark band at the top for the words
  noStroke();
  fill(0, 160);
  rect(0, 0, width, 50);
  fill(255);
  textSize(16);

  if (!ready) {
    text('loading ' + loaded + ' of ' + total, 20, 30);
    return;
  }

  if (window.sensorsEnabled) {
    let last = total - 1;

    // 1. read the input: tilt side to side
    let tilt = rotationY;
    // 2. keep it inside the range we want
    tilt = constrain(tilt, -45, 45);
    // 3. map the tilt range onto the photo range
    let frame = round(map(tilt, -45, 45, 0, last));
    // 4. use it
    showFrame(frame);

    text('rotationY: ' + round(rotationY) + '   frame: ' + frame, 20, 30);
  } else {
    showFrame(floor(total / 2)); // the middle photo faces you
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

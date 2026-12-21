// 02 · Drag to Turn
// 75 photos of a pig on a turntable, one every few degrees.
// Sequencer has its own drag: slide a finger sideways and the pig turns.
// There is no p5.js here. This is the library by itself.
// The next examples hand the choice of photo to the phone's motion instead.
//
// Sequencer is by Andreas Gysin (MIT licence): https://github.com/ertdfgcvb/Sequencer
// The pig photos come from its examples/sequences folder, cropped and resized to 720 × 720.

// the address ends in a commit, so the library can't change under this sketch
import Sequencer from 'https://cdn.jsdelivr.net/gh/ertdfgcvb/Sequencer@0fdc15314a46e4629fe55ba8139261ad5e4c85e7/dist/sequencer.min.js';

// The photos load from the p5-phone examples site, so this sketch also runs
// in the p5.js Web Editor without uploading 75 files.
// For your own photos, put a frames folder next to sketch.js and change this to 'frames/'.
const FRAMES = 'https://npuckett.github.io/p5-phone/examples/Phone%20and%20Image%20Sequences/02_drag_to_turn/frames/';

const label = document.querySelector('#label');
const progress = document.querySelector('#progress');

const seq = Sequencer.make({
  canvas: document.querySelector('#sequence'),
  from: FRAMES + '001.jpg',
  to: FRAMES + '075.jpg',

  playMode: 'drag',    // a drag picks the photo
  direction: '-x',     // sideways. '-x' turns the pig the way the finger moves.
  pixelsPerFrame: 8,   // how far to drag for one photo. Smaller turns faster.
  loop: 'loop',        // after the last photo comes the first, so it turns all the way round
  scaleMode: 'contain', // show the whole photo. The black background fills the rest.

  imageLoad: (e) => {
    label.textContent = 'loading ' + e.count + ' of ' + e.total;
    progress.style.width = (e.count / e.total * 100) + '%';
  },
  queueComplete: () => {
    label.textContent = 'drag sideways to turn the pig';
    progress.style.opacity = 0;
  },
});

seq.size(window.innerWidth, window.innerHeight);
window.addEventListener('resize', () => {
  seq.size(window.innerWidth, window.innerHeight);
});

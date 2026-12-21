# Phone and Image Sequences

A folder of numbered photos, played like a GIF. The phone's motion picks the photo.

These examples use [Sequencer](https://github.com/ertdfgcvb/Sequencer) by [Andreas Gysin](https://ertdfgcvb.xyz), under the MIT licence. All the photo sequences (pig, footballer, marble and clouds) come from Sequencer's own `examples/sequences/` folder. The pig, footballer and marble were cropped and resized to 720 × 720. The clouds are 800 × 600. The photos are not p5-phone's own. Sequencer's licence is in [LICENSE-Sequencer.txt](LICENSE-Sequencer.txt).

## Why not a GIF?

A GIF keeps every frame in one file, with only 256 colours. Photos lose their colour, and the file gets very big. An image sequence keeps each frame as its own JPG, in full colour.

| Sequence | Frames | As JPGs | As one GIF |
| --- | --- | --- | --- |
| Pig on a turntable, 720 × 720 | 75 | 2.0 MB | 13.3 MB |
| Clouds, 800 × 600 | 116 | 3.6 MB | 32.6 MB |

The GIFs were made from the same photos, at the same size. They are six to nine times bigger, and they look worse.

The cost: a GIF is one file and one `loadImage()`. A sequence is a whole folder, so it needs a library that loads every photo and tells you how far it has got.

## The examples

| Example | What it does |
| --- | --- |
| [01_load_and_play](01_load_and_play/) | Loads 116 photos of the sky with a progress bar, then plays them forward and back. Sequencer alone, no p5.js. |
| [02_drag_to_turn](02_drag_to_turn/) | Drag sideways and the pig turns. Sequencer's own drag, no p5.js. |
| [03_tilt_to_turn](03_tilt_to_turn/) | `rotationY` picks the photo. Hold the phone level and the pig faces you. |
| [04_turn_on_the_table](04_turn_on_the_table/) | Lay the phone flat and turn it like a dial. `rotationZ` turns the footballer. |
| [05_shake_to_spin](05_shake_to_spin/) | `deviceShaken()` adds speed. The marble spins, then slows to a stop. |
| [06_tilt_to_run_time](06_tilt_to_run_time/) | `rotationY` sets a speed. Tip right and the clouds go forward, tip left and they go back. |

01 and 02 work on a laptop too. 03 to 06 need a phone.

## How the code fits together

In 03 to 06 two libraries share the work, each on its own canvas.

- **Sequencer** loads the photos and draws them on the canvas underneath.
- **p5.js and p5-phone** read the phone and decide which photo to show. p5's canvas sits on top. It is see-through, and holds the words and the tap.

Sequencer comes as a module, so `index.html` hands it to `sketch.js`:

```html
<script type="module">
  import Sequencer from 'https://cdn.jsdelivr.net/gh/ertdfgcvb/Sequencer@0fdc15314a46e4629fe55ba8139261ad5e4c85e7/dist/sequencer.min.js';
  window.Sequencer = Sequencer;
</script>
```

The address ends in a commit, so the library can't change under the sketch. p5.js 2.x starts after the page loads, so `window.Sequencer` is ready by `setup()`.

In `setup()` you give Sequencer the first and the last file. It works out the ones in between:

```js
seq = Sequencer.make({
  canvas: document.querySelector('#sequence'),
  from: FRAMES + '001.jpg',
  to: FRAMES + '075.jpg',
  playMode: 'none',      // p5 picks the photo, not the library
  scaleMode: 'contain',  // or 'cover' to fill the screen
  queueComplete: () => { ready = true; },
});
```

Then `draw()` works out a frame number and shows it:

```js
function showFrame(n) {
  seq.current = n;
  seq.drawImage(n);
}
```

Other `playMode` values let the library do it alone: `'auto'` plays, `'drag'` follows a finger, `'hover'` follows the mouse. The full list is in the [Sequencer README](https://github.com/ertdfgcvb/Sequencer#options).

## Where the photos load from

Each example keeps its own `frames/` folder. The sketches load the photos from the p5-phone examples site by full address, for example `https://npuckett.github.io/p5-phone/examples/Phone%20and%20Image%20Sequences/03_tilt_to_turn/frames/`. That way a copy in the p5.js Web Editor works without uploading the photos.

To use your own photos, put a `frames` folder next to `sketch.js` and change `FRAMES` to `'frames/'`.

## Make your own

Any video can become a sequence. So can a burst of photos, or a GIF. You need one folder of JPGs named `001.jpg`, `002.jpg`, and so on.

From a video, with [ffmpeg](https://ffmpeg.org). This keeps 15 frames a second, 720 pixels wide:

```sh
mkdir frames
ffmpeg -i clip.mov -vf "fps=15,scale=720:-1" -q:v 4 frames/%03d.jpg
```

From a GIF. These come out as PNG files, so end `from:` and `to:` with `.png`:

```sh
ffmpeg -i stitch.gif frames/%03d.png
```

Premiere, After Effects and Photoshop can all export a video as a JPEG sequence too.

1. Put the `frames` folder next to `sketch.js`, and set `FRAMES` to `'frames/'`.
2. Change `to:` to your last file, for example `FRAMES + '090.jpg'`.
3. Open it on the phone and check the loading count reaches the end.

Keep it phone sized. 720 pixels wide is plenty for a phone screen. Between 50 and 150 photos load in a few seconds. For a turntable, 60 to 75 photos make a smooth full turn.

## Credit

Sequencer is by Andreas Gysin, https://ertdfgcvb.xyz, MIT licence: https://github.com/ertdfgcvb/Sequencer. The pig, footballer, marble and cloud photos come from Sequencer's `examples/sequences/` folder. Sequencer's licence text is in [LICENSE-Sequencer.txt](LICENSE-Sequencer.txt).

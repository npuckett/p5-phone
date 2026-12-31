# Web Editor migration log

Maintainer workflow (CORS server, batch sync, validation): [docs/web-editor/batch-sync.md](docs/web-editor/batch-sync.md)

Several examples link to the p5 Web Editor so users can edit starter sketches and host code for phones. This file records sketch IDs and verification status. Update it after every migration batch.

## Migration log

**2026-12-30 (p5-phone 1.17.0):** Exported with `npm run export:webeditor` (in a670f7e), then synced with `npx p5-webeditor-sync sync --batch all`: 45 projects updated, six skipped as unchanged because they do not load p5-phone (the three THREE.js projects, sequence-load-and-play, sequence-drag-to-turn and distance-board-check), no failures, sketch IDs unchanged. `npm run verify:webeditor` verified all 45 against `p5-phone@1.17.0`. Before the sync, all 51 live projects matched the last synced files, so no edits made in the editor were overwritten. Read back afterwards through the editor API, all 51 match `webeditor/projects/`. On an emulated Pixel 7, 12 Present pages (blank-template, touch-basic, orientation-basic, device-shaken, sound-basic, gif-fetch, ui-canvas, ui-banner, combined-permissions, distance-laptop, sequence-tilt-to-turn, ml5-handpose-phone) each draw a canvas and load `p5-phone@1.17.0`. The only errors are distance-laptop's, from its placeholder `SHARE_HOST` and the blocked Wake Lock. The CC2026 sketches on the creationcomputation account were not synced in this batch.

**2026-12-21 (Image Sequences and Distance by Radio):** Created 11 new projects under `npuckett` with `npx p5-webeditor-sync sync --batch sequences` and `--batch distance` (new batches in `p5-webeditor.config.json`): 11 created, no failures. `export-projects.mjs` leaves out the sequences' `frames/` (they load their photos from GitHub Pages by full URL, like the Phone and GIF sketches) and the distance examples' `arduino/` folders and zips (the pages link the zips on Pages). Verify skipped sequence-load-and-play, sequence-drag-to-turn and distance-board-check, which do not load p5-phone. Opened every Present page in Chromium: the six sequences load their frames from `npuckett.github.io` and the four motion ones show the motion tap; the distance pages draw with no errors of their own. The preview frame's `allow` includes `bluetooth` and `serial`, so the BLE and Web Serial pages can run there. Inside the editor's `blob:` frame, Distance to the Laptop's QR opens p5-phone's phone page on Pages (`PHONE_PAGE`) with the room and `SHARE_HOST`, and the phone page's Go button joins without reloading. `?shareHost=` on an editor link does not reach the sketch, so Web Editor copies of the two Share pages need `SHARE_HOST` set in the code. The Share pages log a `screen-wake-lock` permissions-policy error in the editor (the frame blocks Wake Lock); the page still runs. Not tested with boards.

**2026-10-26 (p5-phone 1.16.1):** Exported with `npm run export:webeditor` (in d7018eb), then synced with `npx p5-webeditor-sync sync --batch all`: 37 projects updated, the three THREE.js projects skipped as unchanged, no failures, sketch IDs unchanged. `npm run verify:webeditor` verified all 37 against `p5-phone@1.16.1`. The CC2026 sketches on the creationcomputation account were not synced in this batch.

**2026-10-22 (p5-phone 1.16.0):** Exported with `npm run export:webeditor` (in b205aba), then synced with `npx p5-webeditor-sync sync --batch all`: 37 projects updated, the three THREE.js projects skipped as unchanged, no failures, sketch IDs unchanged. `npm run verify:webeditor` verified all 37 against `p5-phone@1.16.0`. The device-shaken Present page loads and shows its motion tap, with no console errors. The CC2026 sketches on the creationcomputation account were not synced in this batch.

**2026-10-08 (sound tracks):** Sound Basic and Volume by Touches carried `tracks/*.mp3` that their sketches never load (both make their sound with `p5.Oscillator`), and p5-webeditor-sync 1.1.0 uploaded those MP3s corrupted (about 221,000 U+FFFD characters each). `export-projects.mjs` now leaves their `tracks/` out. Re-exported, then synced the two with `npx p5-webeditor-sync sync --slug sound-basic` and `--slug volume-touches`: both updated, sketch IDs unchanged. Read back through the editor API, each has only `index.html` and `sketch.js`, both match `webeditor/projects/`, and `index.html` loads `p5-phone@1.15.4`. The Sound Basic Present page loads with no console errors.

**2026-10-08 (p5-phone 1.15.4):** Exported with `npm run export:webeditor` (in d81cf39), then synced with `npx p5-webeditor-sync sync --batch all`: 37 projects updated, the three THREE.js projects skipped as unchanged, no failures, sketch IDs unchanged. `npm run verify:webeditor` verified all 37 against `p5-phone@1.15.4`. On an emulated Pixel 7 the device-shaken Present page loads `p5-phone@1.15.4` and the tap focuses the sketch's canvas, with no page errors. The same day the 57 CC2026 sketches on the creationcomputation account were synced to 1.15.4 and verified.

**2026-10-06 (p5-phone 1.15.3):** Exported with `npm run export:webeditor` (in f985a35), then synced with `npx p5-webeditor-sync sync --batch all`: 37 projects updated, the three THREE.js projects skipped as unchanged, no failures, sketch IDs unchanged. `npm run verify:webeditor` verified all 37 against `p5-phone@1.15.3`; the THREE.js projects do not load p5-phone and are skipped. On an emulated Pixel 7, the Present pages of device-shaken, orientation-basic, acceleration, motion-synth, touch-basic and blank-template each load `p5-phone@1.15.3` with no page errors. In the four motion sketches, the tap to start (motion-synth's own `#motion-sound-start` button) moves focus to the sketch's canvas inside the editor's `blob:` frame, which is the 1.15.3 fix that keeps Chrome 153+ from suspending motion sensors there.

**2026-10-05 (Phone and GIF images):** The four Phone and GIF sketches now load their images from GitHub Pages (see [Phone and GIF images](#phone-and-gif-images)). `npx p5-webeditor-sync sync --batch all` updated gif-fetch, gif-collision, gif-fly and gif-roll in place and skipped the other 36 as unchanged; verify passed 37/37. Read back through the editor API, each of the four now has only `index.html` and `sketch.js`, with no `gifs/` folder. Opened their Present pages on an emulated Pixel 7: each loads `p5-phone@1.15.2` and its image from `npuckett.github.io` (200), the GIFs decode with 12, 24 and 16 frames, and there are no console errors. The images had been broken since the 2026-09-26 sync.

**2026-10-05 (p5-phone 1.15.2):** Synced with `npm run sync:webeditor`: 37 projects updated, the three THREE.js projects skipped as unchanged, no failures, sketch IDs unchanged. `npm run verify:webeditor` verified all 37 against `p5-phone@1.15.2`; the THREE.js projects do not load p5-phone and are skipped. Read all 40 back through the editor API: every text file matches `webeditor/projects/`, and the 37 load `p5-phone@1.15.2`. Opened the Present pages of blank-template, touch-basic, orientation-basic, ui-canvas, sound-basic and gif-fetch in headless Chromium: canvas created, `p5-phone@1.15.2` loaded, and inside the editor's `blob:` frame `showDesktopQr()` resolves to the sketch's own `https://editor.p5js.org/npuckett/full/<id>` link (the 1.15.2 fix). No console errors, except gif-fetch's "Unknown gif block": the Phone and GIF images are still corrupted on upload (p5-webeditor-sync 1.1.0). See [Phone and GIF images](#phone-and-gif-images).

**2026-10-02 (p5-phone 1.15.1):** Synced with `npm run sync:webeditor`: 37 projects updated, the three THREE.js projects skipped as unchanged, no failures, sketch IDs unchanged. `npm run verify:webeditor` verified all 37 against `p5-phone@1.15.1`; the THREE.js projects do not load p5-phone and are skipped. Spot-checked Touch Zones (`lZWVCIGVoD`) and Phone and GIF Fetch (`iFWnkkrpK`) through the editor API: both load `p5-phone@1.15.1`. Found while checking: the four Phone and GIF images on the Web Editor are corrupted. See [Phone and GIF images](#phone-and-gif-images).

**2026-09-26 (p5-phone 1.15.0):** Synced 37 projects with `npm run sync:webeditor`, no failures; sketch IDs unchanged. `npm run verify:webeditor` verified all 37 against `p5-phone@1.15.0`; the three THREE.js projects do not load p5-phone and are skipped. Spot-checked the live Touch Zones project (`lZWVCIGVoD`) through the editor API: it loads `p5-phone@1.15.0`.

**2026-09-21 (p5-phone 1.14.0):** Synced 37 projects with `npm run sync:webeditor` (`gif-fly` failed once with a network error and succeeded on `--slug gif-fly` retry). `npm run verify:webeditor` verified all 37 against `p5-phone@1.14.0`; the three THREE.js projects do not load p5-phone and are skipped. Full-preview smoke test (Pixel 7 emulation) of blank-template, combined-permissions, mic-level and ui-banner: canvas created, `p5-phone@1.14.0` loaded, no page errors. Sketch IDs unchanged.

## Verified on phone

| Catalog id | Title | Web Editor | Full preview | Notes |
| --- | --- | --- | --- | --- |
| haptic-feedback | Haptic Feedback | https://editor.p5js.org/npuckett/sketches/jolA5eA_M | https://editor.p5js.org/npuckett/full/jolA5eA_M | Updated from local files with p5 2.2.3 and p5-phone 1.10.0; user confirmed phone test works. |

## Created and browser verified

These sketches were created under `npuckett`, loaded in public full-preview pages, and verified for canvas creation, `p5@2.2.3`, `p5-phone@1.11.0`, and no runtime/page errors in browser smoke testing. Existing hosted HTML files were updated to `p5-phone@1.11.0` on 2026-06-02.

**2026-06-11:** Local examples and `webeditor/projects/` export pins updated to `p5-phone@1.12.1`. Run `npm run sync:webeditor` after `npx p5-webeditor-sync login` to push updates to the sketches below.

| Catalog id | Title | Web Editor | Full preview | Replaces |
| --- | --- | --- | --- | --- |
| blank-template | Blank Template | https://editor.p5js.org/npuckett/sketches/X9JmobuuM | https://editor.p5js.org/npuckett/full/X9JmobuuM | https://editor.p5js.org/creationcomputation/sketches/R-c_HpeUg |
| touch-basic | Basic Touch | https://editor.p5js.org/npuckett/sketches/kfcPPs1a3 | https://editor.p5js.org/npuckett/full/kfcPPs1a3 | https://editor.p5js.org/creationcomputation/sketches/zIRMsYKRN |
| touch-zones | Touch Zones | https://editor.p5js.org/npuckett/sketches/lZWVCIGVoD | https://editor.p5js.org/npuckett/full/lZWVCIGVoD | https://editor.p5js.org/creationcomputation/sketches/PkhKKZWMC |
| touch-count | Touch Count | https://editor.p5js.org/npuckett/sketches/dWJJTZ9qEh | https://editor.p5js.org/npuckett/full/dWJJTZ9qEh | https://editor.p5js.org/creationcomputation/sketches/g-9HeBb8B |
| touch-distance | Touch Distance | https://editor.p5js.org/npuckett/sketches/5HUoDmiyG | https://editor.p5js.org/npuckett/full/5HUoDmiyG | https://editor.p5js.org/creationcomputation/sketches/s6icb8y_o |
| touch-angle | Touch Angle | https://editor.p5js.org/npuckett/sketches/M6N0chnCq | https://editor.p5js.org/npuckett/full/M6N0chnCq | https://editor.p5js.org/creationcomputation/sketches/IPYIo8_FV |
| orientation-basic | Orientation | https://editor.p5js.org/npuckett/sketches/-_pUgcYmW | https://editor.p5js.org/npuckett/full/-_pUgcYmW | https://editor.p5js.org/creationcomputation/sketches/Sf_um9wYw |
| rotational-velocity | Rotational Velocity | https://editor.p5js.org/npuckett/sketches/fij6LZwPQ | https://editor.p5js.org/npuckett/full/fij6LZwPQ | https://editor.p5js.org/creationcomputation/sketches/IDSid9rOX |
| acceleration | Acceleration | https://editor.p5js.org/npuckett/sketches/AsM63da8sJ | https://editor.p5js.org/npuckett/full/AsM63da8sJ | https://editor.p5js.org/creationcomputation/sketches/xaxOYgK9q |
| device-shaken | Device Shaken | https://editor.p5js.org/npuckett/sketches/FgraGpDkn | https://editor.p5js.org/npuckett/full/FgraGpDkn | New link |
| device-moved | Device Moved | https://editor.p5js.org/npuckett/sketches/0UdVXvdcN | https://editor.p5js.org/npuckett/full/0UdVXvdcN | New link |
| device-orientation | Device Orientation | https://editor.p5js.org/npuckett/sketches/ayDVWysQ2 | https://editor.p5js.org/npuckett/full/ayDVWysQ2 | New link |
| combined-permissions | Combined Permissions | https://editor.p5js.org/npuckett/sketches/GgquhEnKv | https://editor.p5js.org/npuckett/full/GgquhEnKv | New link for `enablePermissionsTap(['sensors', 'mic'])`; created with `p5-phone@1.11.0`. |
| torch-touch-toggle | Torch Touch Toggle | https://editor.p5js.org/npuckett/sketches/6bBT4VeRa | https://editor.p5js.org/npuckett/full/6bBT4VeRa | New link; uses npm-hosted `p5-phone@1.11.0`. |
| torch-disco | Torch Disco | https://editor.p5js.org/npuckett/sketches/049BpqM9K | https://editor.p5js.org/npuckett/full/049BpqM9K | New link; uses `enablePermissionsTap(['torch', 'vibration'])` with slow flashlight pulses. |
| shake-torch-toggle | Shake Torch Toggle | https://editor.p5js.org/npuckett/sketches/OH_hsgddL | https://editor.p5js.org/npuckett/full/OH_hsgddL | New link; uses `enablePermissionsTap(['sensors', 'torch'])`. |
| mic-level | Microphone Level | https://editor.p5js.org/npuckett/sketches/fuWalYu-L | https://editor.p5js.org/npuckett/full/fuWalYu-L | https://editor.p5js.org/creationcomputation/sketches/ySuEk7s6- |
| speech-recognition | Speech Recognition | https://editor.p5js.org/npuckett/sketches/kMjBzPtoYL | https://editor.p5js.org/npuckett/full/kMjBzPtoYL | New link |
| sound-basic | Sound Basic | https://editor.p5js.org/npuckett/sketches/x8Mix5h19D | https://editor.p5js.org/npuckett/full/x8Mix5h19D | New generated-sound link; no tracks/loadSound asset dependency. |
| volume-touches | Volume by Touches | https://editor.p5js.org/npuckett/sketches/bfJNTE16Ni | https://editor.p5js.org/npuckett/full/bfJNTE16Ni | New generated-sound link; no tracks/loadSound asset dependency. |
| motion-synth | Motion Synth | https://editor.p5js.org/npuckett/sketches/i17rxtwHM | https://editor.p5js.org/npuckett/full/i17rxtwHM | New generated-sound link; no tracks/loadSound asset dependency. |
| ui-banner | Banner Permission Style | https://editor.p5js.org/npuckett/sketches/cE3a0kZPa | https://editor.p5js.org/npuckett/full/cE3a0kZPa | New link. |
| ui-canvas | Canvas Permission Style | https://editor.p5js.org/npuckett/sketches/5IwCEIxI- | https://editor.p5js.org/npuckett/full/5IwCEIxI- | New link; sketch updated to use published `enableGyroCanvas()` API. |
| ui-custom-element | Custom Element Permission Style | https://editor.p5js.org/npuckett/sketches/dzTJBBH_94 | https://editor.p5js.org/npuckett/full/dzTJBBH_94 | New link; sketch updated to use published `enableGyroOn()` API. |
| ml5-bodypose-phone | PHONE BodyPose Two Points | https://editor.p5js.org/npuckett/sketches/hXHfWAYSN | https://editor.p5js.org/npuckett/full/hXHfWAYSN | Updated 2026-06-02 with `p5-phone@1.11.0`, ml5 loaded-callback startup, and direct video drawing fix. |
| ml5-facemesh-phone | PHONE FaceMesh Two Points | https://editor.p5js.org/npuckett/sketches/DLnD9LIMG | https://editor.p5js.org/npuckett/full/DLnD9LIMG | Updated 2026-06-02 with `p5-phone@1.11.0`, ml5 loaded-callback startup, and direct video drawing fix. |
| ml5-handpose-phone | PHONE HandPose Two Points | https://editor.p5js.org/npuckett/sketches/aBF5_M0jN3 | https://editor.p5js.org/npuckett/full/aBF5_M0jN3 | Updated 2026-06-02 with `p5-phone@1.11.0`, ml5 loaded-callback startup, direct video drawing fix, and camera toggle. |
| gaze-detector | Gaze Detector Class | https://editor.p5js.org/npuckett/sketches/y3aGKwPIx_ | https://editor.p5js.org/npuckett/full/y3aGKwPIx_ | Updated 2026-06-02 with `p5-phone@1.11.0`, `GazeDetector.js` ml5 loaded-callback startup, and direct video drawing fix. |
| three-bodypose | THREE BodyPose Two Points | https://editor.p5js.org/npuckett/sketches/L-ch91hH8 | https://editor.p5js.org/npuckett/full/L-ch91hH8 | New link; includes `functions.js`, Three.js, p5 2 compatibility shim, and ml5 preload-counter polyfill. Camera permission denial ignored in browser smoke test. |
| three-facemesh | THREE FaceMesh Two Points | https://editor.p5js.org/npuckett/sketches/Olii4GsA6 | https://editor.p5js.org/npuckett/full/Olii4GsA6 | New link; includes `functions.js`, Three.js, p5 2 compatibility shim, and ml5 preload-counter polyfill. Camera permission denial ignored in browser smoke test. |
| three-handpose | THREE HandPose Two Points | https://editor.p5js.org/npuckett/sketches/El8kyGBLL | https://editor.p5js.org/npuckett/full/El8kyGBLL | New link; includes `functions.js`, Three.js, p5 2 compatibility shim, and ml5 preload-counter polyfill. Camera permission denial ignored in browser smoke test. |

## Phone and GIF images

The four Phone and GIF sketches load their images by full URL from p5-phone's GitHub Pages site, for example `https://npuckett.github.io/p5-phone/examples/Phone%20and%20Gif/fetch/gifs/corgiswimflip.gif`. Pages serves them byte for byte with `Access-Control-Allow-Origin: *`. The images stay in `examples/Phone and Gif/*/gifs/`, which is where Pages serves them from, so moving or renaming one breaks the Web Editor sketch as well. `npm run export:webeditor` leaves those `gifs/` folders out, so no binary file goes through the sync.

Until 2026-10-05 the sync uploaded the images, and they arrived corrupted. p5-webeditor-sync 1.1.0 reads every file as UTF-8 text (`fs.readFileSync(path, "utf8")` in `lib/payload.mjs`), so every byte that is not valid UTF-8 became U+FFFD. From the 2026-09-26 sync on, the full preview served `corgiswimflip.gif` as 298,667 bytes of mostly `EF BF BD` instead of 160,889, and the sketches showed no image. Until p5-webeditor-sync sends binary files intact, load any image, sound or font a Web Editor sketch needs by full URL the same way. The Atelier 1 Class 4 and 5 sketches do this with `https://digitalfuturesocadu.github.io/f26-atelier1-examples/...`.

| Catalog id | Title | Web Editor | Full preview | Image on GitHub Pages |
| --- | --- | --- | --- | --- |
| gif-fetch | Phone and GIF Fetch | https://editor.p5js.org/npuckett/sketches/iFWnkkrpK | https://editor.p5js.org/npuckett/full/iFWnkkrpK | [`fetch/gifs/corgiswimflip.gif`](https://npuckett.github.io/p5-phone/examples/Phone%20and%20Gif/fetch/gifs/corgiswimflip.gif) |
| gif-collision | Phone and GIF Collision | https://editor.p5js.org/npuckett/sketches/hYTeGTQFO | https://editor.p5js.org/npuckett/full/hYTeGTQFO | [`collision/gifs/spaceSuit2.png`](https://npuckett.github.io/p5-phone/examples/Phone%20and%20Gif/collision/gifs/spaceSuit2.png) |
| gif-fly | Phone and GIF Fly | https://editor.p5js.org/npuckett/sketches/9QJ58vzOU | https://editor.p5js.org/npuckett/full/9QJ58vzOU | [`fly/gifs/comparison.gif`](https://npuckett.github.io/p5-phone/examples/Phone%20and%20Gif/fly/gifs/comparison.gif) |
| gif-roll | Phone and GIF Roll | https://editor.p5js.org/npuckett/sketches/FgHXAZajKF | https://editor.p5js.org/npuckett/full/FgHXAZajKF | [`roll/gifs/how-penciles-are-made.gif`](https://npuckett.github.io/p5-phone/examples/Phone%20and%20Gif/roll/gifs/how-penciles-are-made.gif) |

## BLE examples (2026-06-08)

Created under `npuckett` with p5-phone@1.12.1. Pair with a P5PhoneBLE Arduino sketch or compatible peripheral.

| Catalog id | Title | Web Editor | Full preview |
| --- | --- | --- | --- |
| ble-input | BLE Input | https://editor.p5js.org/npuckett/sketches/R_B8pEHK5 | https://editor.p5js.org/npuckett/full/R_B8pEHK5 |
| ble-send | BLE Send Only | https://editor.p5js.org/npuckett/sketches/IefGlj-5t | https://editor.p5js.org/npuckett/full/IefGlj-5t |
| ble-both | BLE Send and Receive | https://editor.p5js.org/npuckett/sketches/J3-X0BAKb | https://editor.p5js.org/npuckett/full/J3-X0BAKb |

## Image Sequences (2026-12-21)

Created under `npuckett` with p5-phone@1.16.1. The frames load from GitHub Pages; Sequencer and the photos are by Andreas Gysin (MIT).

| Catalog id | Title | Web Editor | Full preview |
| --- | --- | --- | --- |
| sequence-load-and-play | Image Sequence Load and Play | https://editor.p5js.org/npuckett/sketches/08YHmXYEb | https://editor.p5js.org/npuckett/full/08YHmXYEb |
| sequence-drag-to-turn | Image Sequence Drag to Turn | https://editor.p5js.org/npuckett/sketches/XMjy8YW6A | https://editor.p5js.org/npuckett/full/XMjy8YW6A |
| sequence-tilt-to-turn | Image Sequence Tilt to Turn | https://editor.p5js.org/npuckett/sketches/rqZc6bOnF | https://editor.p5js.org/npuckett/full/rqZc6bOnF |
| sequence-turn-on-the-table | Image Sequence Turn on the Table | https://editor.p5js.org/npuckett/sketches/bLtNF_mtR | https://editor.p5js.org/npuckett/full/bLtNF_mtR |
| sequence-shake-to-spin | Image Sequence Shake to Spin | https://editor.p5js.org/npuckett/sketches/SFFLVIY3p | https://editor.p5js.org/npuckett/full/SFFLVIY3p |
| sequence-tilt-to-run-time | Image Sequence Tilt to Run Time | https://editor.p5js.org/npuckett/sketches/zlsfD8f2M | https://editor.p5js.org/npuckett/full/zlsfD8f2M |

## Distance by Radio (2026-12-21)

Created under `npuckett` with p5-phone@1.16.1. Each page links its Arduino zip on GitHub Pages. The two Share pages need `SHARE_HOST` set in the code.

| Catalog id | Title | Web Editor | Full preview |
| --- | --- | --- | --- |
| distance-board-check | Distance Board Check | https://editor.p5js.org/npuckett/sketches/RV3JW7Mll | https://editor.p5js.org/npuckett/full/RV3JW7Mll |
| distance-signal-strength | Distance by Signal Strength | https://editor.p5js.org/npuckett/sketches/jVO5aaFKy | https://editor.p5js.org/npuckett/full/jVO5aaFKy |
| distance-time-of-flight | Distance by Time of Flight | https://editor.p5js.org/npuckett/sketches/s3QuXix9d | https://editor.p5js.org/npuckett/full/s3QuXix9d |
| distance-laptop | Distance to the Laptop | https://editor.p5js.org/npuckett/sketches/CjmIzJxX0x | https://editor.p5js.org/npuckett/full/CjmIzJxX0x |
| distance-laptop-phone | Distance from the Laptop (phone) | https://editor.p5js.org/npuckett/sketches/woeK6jhLB | https://editor.p5js.org/npuckett/full/woeK6jhLB |

## Not migrated

NFC examples are intentionally not linked to p5 Web Editor. Even the Web Editor full-page preview is contained inside a frame, which blocks Web NFC; host these examples directly on an HTTPS server instead.

The Screen Wake Lock example is not linked either, for a similar reason: the Web Editor preview iframe does not include `screen-wake-lock` in its `allow` attribute, so `navigator.wakeLock.request()` fails with `NotAllowedError`.

| Catalog id | Title | Reason |
| --- | --- | --- |
| nfc-tag-identifier | NFC Tag Identifier | Requires direct HTTPS hosting; do not add a p5 Web Editor link. |
| nfc-two-tag-effects | Two Tag Effects | Requires direct HTTPS hosting; do not add a p5 Web Editor link. |
| keep-screen-on | Keep Screen On | The preview iframe blocks Screen Wake Lock; requires direct HTTPS hosting. |
| ux-compare | UX Compare Index | This is a multi-page reference index whose buttons point to external hosted demos, not a single editable p5 Web Editor sketch. |



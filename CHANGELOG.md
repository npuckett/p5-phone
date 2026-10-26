# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Fixed
- **A page that joined while another phone was moving could stop for good.** When a page joined or reloaded while another phone kept changing its `me` (by tilting, say), the worker could send it that phone's `me` patch before its `welcome`. The worker relayed `me` patches to every open connection, including one whose `hello` had not arrived yet. The client then made a guest from the patch: a guest with `x` but no `name`. Until the welcome came, 10 to 20 ms later on the deployed worker, a sketch that draws `text(guest.name)` threw, and p5.js 2.x stops for good after one error in `draw()`. On the class worker, 5 of 10 laptop reloads froze while a phone tilted. `wrangler dev` answers in about 1 ms, so it hid the bug. Both sides are fixed, and each fix is enough on its own:
  - **The worker sends a connection nothing before its welcome.** No `patch`, `batch`, `presence`, `emit`, `host`, `kept` or `reset`. The welcome carries the room as it is when it is sent, so nothing is lost. A connection that leaves before its welcome sends no `presence`, and it is never made host. **Redeploy the worker (`npx wrangler deploy`)** for this half. It also protects sketches that load 1.16.1 or earlier.
  - **The client ignores everything but `welcome` and `error` until its welcome**, and a `me` patch from an id that is not in `guests` makes no guest. Guests come only from the welcome and from `presence`, which carry each phone's whole `me`. This half works against a worker that has not been redeployed.
  - Sketches that draw only from `guestsWith('name')` were safe already, and still are.
  - `PROTOCOL.md` says so under `welcome`.
- Added checks to all three Share suites. In each, a joining phone's `hello` is held back 400 ms while another phone changes its `me` every 16 ms, and the joining sketch draws every guest's name. `npm run test:share` (now 90 checks) also checks with raw WebSockets that a connection is sent nothing before its hello (`me` patches, `shared`, events, joins and leaves), that its first message is the welcome, and that a phone still waiting is never made host. It also gives the client a patch, a `presence` and an event before its welcome, and a `me` patch from an unknown id after it. `npm run test:share-keep` (now 118) checks a kept room: no `kept` or `reset` before the welcome. `npm run test:share-quiet` (now 112) checks a quiet phone, which the worker cannot know is quiet before its hello. Those two also run each half of the fix alone, against v1.15.4's worker and client. With both old ones the keep suite shows the freeze ("Cannot read properties of undefined (reading 'toString')" from `text()` under p5.js 2.2.3).

## [1.16.1] - 2026-10-26

### Fixed
- **With `lockGestures()` on, a tap on a `createButton()` did nothing under p5.js 1.x.** On a phone, the button's `mousePressed()` and `mouseClicked()` never ran, and neither did a plain `click` listener. That was true in both modes. `lockGestures()` makes the sketch's `touchStarted()` and `touchEnded()` return `false`, and then p5.js 1.x calls `preventDefault()` on the tap's `touchstart` and `touchend`. After that the browser sends no `mousedown` and no `click`. 1.16.0's text-field fix left buttons out. Under p5.js 2.x a single tap worked. In fullscreen mode, though, a second tap within 300 ms was cancelled as a double-tap zoom, so quick taps counted only every second one. A tap on a button within 20 px of the screen's edge did nothing. Now `lockGestures()` does not cancel presses on buttons, and its edge and double-tap checks skip them. Every tap counts, under p5.js 1.x and 2.x, with a mouse and with touch, in both modes. The sketch's own `mousePressed()` still runs for them. While gestures are locked, form controls and buttons get `touch-action: manipulation`, so the browser does not read two quick taps on one as a double-tap zoom. That covers the checkboxes from 1.16.0's fix too: their second quick tap gets through. The rule has no specificity, so a page's own `touch-action` rule wins, and `unlockGestures()` removes it. A long-press or right-click on a button is still cancelled. Links are not covered yet: under p5.js 1.x, a tap on a `createA()` link still does not open it.

### Added
- `npm run test:camera-forms` gains 70 checks for `createButton()` with `lockGestures()`, in the same eight setups as the form-control checks (p5.js 1.x and 2.2.3, touch and mouse, fullscreen and embedded). One tap or click must run the button's `mousePressed()`, its `mouseClicked()` and a plain `click` listener once each, and three presses 60 ms apart must count three times. A tap must click a button at the screen's edge, and no press on a button may be cancelled. While gestures are locked, buttons must have `touch-action: manipulation`, a page's own `touch-action` rule must still win, and `unlockGestures()` must take the rule away. A right-click on a button in fullscreen and a press on the canvas must still be cancelled. There are 160 checks in all. `test-camera-forms.html` gains a switch for p5.js 1.x and a button that counts taps.

### Changed
- **Docs: `lockGestures()` leaves buttons alone too.** The README's `lockGestures()` section, SKILL.md and its four copies, `examples/SKILL.zip` and the Copilot instructions list buttons with the form controls. The `stopPropagation` workaround for older versions now covers buttons, and says which versions need it: 1.15.4 and earlier for fields, 1.16.0 and earlier for buttons.
- **Docs caught up with 1.16.0.** SKILL.md (and its four copies, and `examples/SKILL.zip`), the Copilot instructions and the homepage API list said `'share'` could not go in `enablePermissions*`; it can, after `shareSetup()`. SKILL.md, the README and the homepage also said p5-phone had no wake-lock function, and SKILL.md told assistants not to use `keepScreenOn()`. Their wake-lock sections now lead with `keepScreenOn()` and `window.screenAwake`, with the browser API as the fallback for 1.15.4 and earlier. The homepage API list gains `shareJoined` / `shareLeft`, `shareGuest()`, `guestsWith()`, `shareStatusText()`, `shareKept` / `shareKeptUntil` / `shareQuiet`, the other Share callbacks and the `keepScreenOn` option.

## [1.16.0] - 2026-10-22

### Added
- **Share helpers for the code every multi-phone sketch was writing by hand.** All client-side; they need no worker change.
  - **`'share'` in the permission list.** `enablePermissionsTap(['gyro', 'share'], 'Tap to join')` asks for motion and joins the room set up by `shareSetup()` from one tap. It does not wait for the room before `userSetupComplete()` runs. Aliases: `room`, `rooms`.
  - **Joining keeps the screen on.** A phone leaves its room when the screen locks, so `shareConnect()` (and so every `enableShare*` helper and `'share'`) asks for a screen wake lock, and asks again when the page comes back. `shareSetup({ keepScreenOn: false })` turns it off. The same thing is public as **`keepScreenOn(on = true)`** for any sketch, with `window.screenAwake`.
  - **`shareJoined(id, data)` and `shareLeft(id, data)` callbacks.** The worker already said who joined and who left in each presence message; p5-phone now passes it on. `shareJoined` runs for phones that join after you (not for the ones already there), with `guests` already updated. `shareLeft` gets the leaver's last `me`.
  - **`shareGuest(id)`**: the guest with that id, your own `me` for your own id, or `null`. With `shareEvent(name, data, from)` it answers "who sent this?".
  - **`guestsWith(field, value?)`**: the guests that have a field, or that have it set to a value. `guestsWith('role', 'phone')` leaves out a projector page; `guestsWith('value')` leaves out phones that have not sent one.
  - **`shareStatusText()`**: one plain sentence about the connection to draw on the canvas (tap to join, joining, in room X with N others, cannot reach the room, a server on a different version). A sketch's own function with the same name still wins.
- **Share keep option: a room that remembers between visits.** Until now a Share room's `shared` was cleared when the last phone left. `shareSetup({ keep: true })` (or `keep: '24h'`, `'7d'`, `'30m'`, a number of milliseconds, or `{ expire: '24h' }`) makes the worker keep `shared` in its Durable Object storage. The copy is deleted `expire` after the last change to `shared`: each change moves the deadline, and a visit does not. The default is 7 days, the most is 30 days, and the least is 1 second. A Durable Object alarm does the deleting, and a room whose time has run out is also deleted when it wakes with nobody in it, or when a phone joins. A room with a phone in it is never deleted: the time is checked again when the last phone leaves. The first phone to create the room sets the rule, and a later phone's `keep` is ignored. Only `shared` is kept, never `me` or `guests`. A kept room holds at most 64 KB of `shared`; a write that would go over is refused as a whole and the phone gets a `shareError` that starts "Not saved", and its screen goes back to the room's value. New globals: `shareKept` (`true` once the server says it keeps this room, so `false` with an older worker, in a room that already existed without keep, or before joining) and `shareKeptUntil` (a `Date.now()`-style time in ms, or `0`, kept up to date as the room changes). A phone that reconnects to a room it knew was kept offers only its starting `shared`, so expired content cannot come back from a phone's memory. If keep was asked for and the room is not kept, the console says so.
- **`shareClear()`.** Puts `shared` back to the value given to `shareSetup()` (or `{}`) for every phone in the room, and replaces the kept copy at once. Writes made just before the call are cleared with it, writes made just after it stay. Any phone in the room can call it, in a kept room or not, so a sketch should give the button to one person. `me` and `guests` are not touched. Against a worker that is older than this, `shareClear()` sets `shareError` ("Unexpected message type: clear") and the room keeps working.
- **Wire protocol (still v2).** `hello.keep` and `welcome.keep` are optional fields. New messages: `kept` (the deadline moved), `clear` (client to worker) and `reset` (worker to clients: `shared` was replaced as a whole). A peer that does not know them ignores them, so protocol v2 clients and workers still work with each other. The fields are in `companion/P5PhoneShare/PROTOCOL.md`. **Redeploy the worker (`npx wrangler deploy`) before sketches use `keep`.** No migration is needed: `wrangler.jsonc` already asks for SQLite-backed Durable Objects, which run the expiry alarm.
- **Share quiet option: a page that does not read the other phones' values.** The worker sent every change to `me` from every phone to every other phone, so a room of n phones made n times n messages. 30 phones sending 10 times a second made about 8,700 messages a second out of the room, 60 phones lagged, and an Arduino Uno R4 (about 11 KB a second over its link to its Wi-Fi chip) could keep up with 6 to 8 phones. Many pages never read those values. A class-wide phone page reads only `shared`, because the projector adds up the phones and writes `shared.average`, and a board reads `shared.average` too. Only the projector needs every phone's `me`. `shareSetup({ quiet: true })` makes the worker leave the other phones' `me` changes out for that phone. Each phone chooses for itself. A quiet phone still sends its own `me`, and the projector page, which does not set `quiet`, still sees every phone. A quiet phone still gets every `shared` change, events (`shareEvent`), joins and leaves, `shareClear()` and the keep messages. **With `quiet`, `guests` tells you who is here and their `role` and `name`, but not their live values.** Each entry is a snapshot of that phone's `me`, taken when you join and taken again each time anyone joins or leaves. In between it does not change. So put `role` and `name` in the `me` you pass to `shareSetup()`. A value a phone changes later does not reach a quiet page. New global: `shareQuiet`, `true` once the worker has confirmed it (`welcome.quiet`) and `false` before joining, after `shareDisconnect()` and with an older worker. Against an older worker the console says so, and the sketch gets everything, as before. `quiet` must be `true` or `false`; anything else makes `shareSetup()` fail with a message. Measured against `wrangler dev` with 30 fake phones at 10 Hz (two `me` values each) and the projector writing `shared.average` 5 times a second: 8,674 messages a second out of the room with 30 ordinary phones, and 440 with 29 quiet phones and the projector. The `me` relays alone fall from 8,524 to 290 a second, 29 times fewer. One quiet phone is sent 5 messages a second instead of 289, and the room sends 58 KB a second instead of 1,222 KB. Joins and leaves are not changed: each one still sends everyone the whole guest list, and while 30 phones join one by one a watcher is sent 31 presence messages, 45 KB in all, the biggest 2.8 KB.
- **Wire protocol (still v2).** `hello.quiet` and `welcome.quiet` are optional fields. There are no new messages. For a quiet connection the worker sends a `patch` or `batch` only if it has `shared` ops, and cuts a batch down to its `shared` ops. An older worker ignores `hello.quiet` and sends everything, and its `welcome` has no `quiet`, so a new client against an old worker works and `shareQuiet` stays `false`. An older client never sends it. The setting lives in the connection's state, so it survives the Durable Object hibernating (checked with `wrangler dev`: after 15 seconds idle the object ran `onStart` again and the quiet phone was still quiet). **Redeploy the worker (`npx wrangler deploy`) before sketches use `quiet`.** No migration is needed. The fields are in `companion/P5PhoneShare/PROTOCOL.md`.
- Added `npm run test:share-quiet` (`test-share-quiet-e2e.js`), 105 checks against `wrangler dev` on port 8802: the option on the wire; what a quiet connection is and is not sent (me patches, mixed and me-only batches, shared, events, presence, host changes, `kept`, `reset`); that it stays quiet after the phone has sent changes of its own and after 15 seconds idle; the message counts above; then phones in Chromium for `shareQuiet`, `guests`, rejoining after a lost connection, and quiet with keep. It also runs the last release's worker (read with `git archive v1.15.4`, on port 8803) and client: an old client in a room with quiet phones, and a new client against an old worker. Two deliberate breaks of the worker (not skipping quiet connections, and forgetting the setting after a `me` patch) make 19 and 10 of the checks fail. `npm test` gains 16 contract checks for the option on both sides (102 in all).
- Added `npm run test:share-keep` (`test-share-keep-e2e.js`), 110 checks against `wrangler dev` on port 8793: the policy and its limits on the wire, persistence and expiry with the real alarm, `clear`, the 64 KB limit, then phones in Chromium for `keep`, `shareClear()`, the size error and a wall that five phones write to at the same moment. It also runs the last release's worker (read with `git archive v1.15.4`, on port 8794) and client against the new ones: an old client in a kept room, and a new client against an old worker. `npm test` gains 36 contract checks for the keep option on both sides (the client's time parser and the worker's `protocol.ts`).
- **`shareEvent(name, data, from)` now says who sent an event.** The worker has always stamped each `shareEmit` with the sender's id, but p5-phone dropped it. `from` is the same id as `guests[i].id`, so `guests.find(g => g.id === from)` gives the sender's `me`. Sketches that take two arguments are unchanged. No worker redeploy is needed.
- Added `npm run test:camera-forms` (`test-camera-forms.js`), a Playwright check of the fixes below, with Chromium's fake camera. First, `image(cam)` under p5.js 1.x, 2.2.3 and 2.3.4. The check covers page load, the camera tap, 2 seconds of frames and a camera switch: no p5.js warnings, and the camera covers the canvas. `image()` of a `p5.Graphics` must still draw, and under p5.js 2.x a wrong argument must still get p5's warning. Second, form controls with `lockGestures()`, under p5.js 1.x and 2.2.3, with a mouse and with touch, in fullscreen and embedded mode. A text field, a textarea and a `contenteditable` element must take focus and typing, and a select must take focus. Two quick presses on a checkbox must toggle it twice. A tap must focus a field at the screen's edge, and a right-click in a field must not be cancelled. A press and a right-click on the canvas must still be cancelled. There are 90 checks, and 49 fail on 1.15.4. `test-camera-forms.html` is the same check on a laptop and on real phones, with switches for 1.15.4 and for embedded mode. `npm run test:focus` (now 47 checks) adds a text field in a copy of the p5.js Web Editor's frames, tapped on a phone and clicked on a laptop. Both checks fail on 1.15.4.

### Fixed
- **A page out of its Share room kept counting phones it could no longer see.** `guests` was left as it was when the connection closed (a network drop, a hidden page, or `shareDisconnect()`), so averages and counts included phones that had gone. It is now empty until the page rejoins, and the welcome fills it again.
- **`enableShareTap()` and the other `enableShare*` helpers did not run `userSetupComplete()`.** Every other `enable*` helper does. They now call it after starting the join.
- **Guest ids were hidden.** `guests[i].id` was not enumerable, so `console.log(guests)` and `JSON.stringify(guests)` left it out. It now shows.
- **A `?room=` or `?shareHost=` in the address replaced the sketch's own setting without a word.** It still wins (that is how join links work), and the console now says so.
- **The `01_share_shared` example taught the mistake the README warns about.** Every phone added 1 to `shared.score`, so two taps at the same moment counted once. Now only the host writes the score, and the other phones send it a `plusOne` event.
- **`image(cam)` logged a p5.js warning on every frame under p5.js 2.2.3.** When the first sketch starts, p5.js 2.2.3 wraps every p5 function in a decorator that checks its arguments. p5-phone's `image()` override, which draws a `PhoneCamera`, ended up inside that wrapper, so p5 checked the arguments before the override ran. It logged "Expected Image or Element or Texture or Framebuffer or FramebufferTexture or Renderer or Graphics at the first parameter in image()" once a frame, and that flood buried every other message in the console. p5.js 2.3.4 does the same. p5-phone now also registers the override with p5's `registerDecorator()`, which puts it outside p5's check, so a `PhoneCamera` is drawn before p5 checks the arguments. Any other argument still gets p5's check. p5.js 1.x, p5.js 2.0 to 2.2.2 and the minified builds have no such check and are unchanged. The ml5 examples avoided the warning with a `drawPhoneCamera()` helper that draws through `drawingContext.drawImage()`; with this fix, plain `image(cam)` works there too.
- **Starting a `PhoneCamera` logged "Expected object at the second parameter in createCapture()" under p5.js 2.2.3.** p5-phone called `createCapture(constraints, callback)`, and p5.js 2.x checks `createCapture()` as `(type, flipped, callback)`. p5-phone now calls `createCapture(constraints)` and runs its ready step from its own `loadedmetadata` listener. That listener is added right after p5's own, where p5 called the callback, so the timing is the same. Switching cameras with `cam.active` works the same way.
- **`lockGestures()` kept text fields from taking focus.** `lockGestures()` wraps the sketch's `mousePressed()`, `mouseDragged()` and `mouseReleased()` (in p5.js 1.x, its touch callbacks too) so that they return `false`, which makes p5 cancel the press. p5 listens on `window`, so it also cancelled presses on the page's form controls. A click or tap on a `createInput()` field left `document.activeElement` on `BODY`, and typing did nothing. That happened under p5.js 1.x and 2.2.3, with a mouse and with touch. On a phone, selects and checkboxes did not respond either. Embedded mode made no difference, because both modes wrap the handlers the same way. Now presses on form controls are not cancelled: inputs of any type, textareas, selects, labels and `contenteditable` elements. They take focus and typing. The sketch's `mousePressed()` still runs for them, even if it returns `false`. The fullscreen lock's own handlers leave form controls alone too. A tap within 20 px of the screen's edge works. A second tap within 300 ms works; it had been blocked as a double-tap zoom, so a checkbox missed its second toggle. A long-press or right-click in a text field still offers Paste. Pinch-zoom and pull-to-refresh stay blocked, and presses on the canvas are still cancelled.

### Changed
- **Docs: what `lockGestures()` leaves alone.** The README's `lockGestures()` section lists the form controls it leaves alone. It also shows a workaround for sketches that load 1.15.4 or earlier: stop each field's `pointerdown`, `mousedown`, `touchstart` and `touchend` from propagating, so p5 never sees the press. Embedded mode is not a workaround. SKILL.md and its four copies and the Copilot instructions say the same. The README and SKILL.md also note the camera warnings in 1.15.4. CONTRIBUTING lists `npm run test:camera-forms`.
- **Docs: enabling several inputs and outputs from one tap has its own section.** It was hard to find. `enablePermissions*` appeared on the examples homepage only as one row of the permission table and as cards under Audio and under Torch. The README covered just `enableAll*` (motion plus microphone), under "Combined Activation". Both now have a "Multiple Inputs and Outputs" section in the API, second after Core Setup on the homepage and after Status Variables in the README. It explains the idea and covers all six styles and the list of names, with the status flag each one sets. It also gives the one-call rule and how to add Bluetooth or Share from `userSetupComplete()`. Each Quick Start has a new subheading, "Several inputs and outputs from one tap", with a complete sketch, and the homepage sidebar links both.
- **The README Quick Start no longer leaves motion off.** It called `enableGyroTap()` and then `enableMicTap()`. The second call removes the first one's tap screen, so only the microphone asked. Its comment also claimed the mic tap turns on sound output, but only a `sound` request sets `window.soundEnabled`. It now calls `enablePermissionsTap(['gyro', 'mic', 'sound'], 'Tap to start')`.
- **Docs: `gyro` names motion in the list.** The docs wrote motion as `sensors` in `enablePermissions*` lists. That name is more generic than the others and doesn't match `enableGyroTap()`. They now write `gyro`, which always worked. `sensors`, `motion` and the other names still work too. `gyro` still sets `window.sensorsEnabled`, and the docs say so. The Quick Start's several-at-once sketch is also simpler: motion and the microphone, each checked in `draw()`, with no `mousePressed()`. The README's "Multiple Inputs and Outputs" section points to it instead of repeating a longer sketch.

## [1.15.4] - 2026-10-08

### Fixed
- **In the p5.js Web Editor, only the motion tap gave the sketch focus.** 1.15.3 focused the sketch's canvas when a tap asked for motion, and on touches with `lockGestures()` on. Every other permission tap left focus on the editor page. That was checked in a copy of the editor's frames with the microphone, sound, speech, vibration, torch, camera, GPS and Bluetooth examples. So did a mouse click with `lockGestures()`. The keyboard only reaches the focused frame, so in the Web Editor on a laptop `keyPressed()` never ran once `lockGestures()` was on. Now, inside any iframe, every tap or click on the sketch focuses its canvas, and so does every permission request. That includes a sketch with no permission tap and no `lockGestures()`: there the browser focused the frame but no element in it, so Chrome kept the motion sensors paused. A top-level page is unchanged. `npm run test:focus` (now 43 checks) also covers a vibration tap, a plain tap, and a laptop click followed by a key press; 5 of those focus checks fail on 1.15.3.
- **`torchError` said only "Permission denied" when the camera was blocked.** When a site's camera access is blocked, the browser refuses without asking. Chrome also blocks a site for 7 days after 3 dismissed or 4 unanswered prompts. In an iframe, the permission belongs to the top page, not the sketch's frame. In the p5.js Web Editor that is editor.p5js.org, so unanswered prompts from every editor sketch count together. A torch sketch could fail in the editor and work on GitHub Pages, with no prompt on the phone. `torchError` now names the blocked site and says where to allow the camera again: Android Chrome's site settings or iPhone Safari's Website Settings. In the editor it adds that the setting covers every sketch there. "Permission dismissed" and "Permission denied by system" (the phone's own setting) get their own messages. Other errors are unchanged.
- **NFC in an iframe reported a generic error.** Web NFC only works when the sketch is the whole page. In the p5.js Web Editor on Android, `scan()` fails with an `InvalidStateError`, which p5-phone reported as `nfcStatus` `'error'`. Now, in an iframe, the NFC tap stops before scanning. It sets `nfcStatus` to `'unsupported'`, which the NFC examples already handle, and `nfcError` says to open the sketch on its own page. A top-level page is unchanged. `npm run test:focus` checks both; on 1.15.3 the iframe check fails.

### Changed
- **Docs: what works in the p5.js Web Editor.** This comes from an audit of every input and output in a copy of the editor's frames, checked against Chrome and WebKit source. Motion is the only feature Chrome pauses for an unfocused frame. Keyboard events only reach the focused frame. NFC needs a top-level page, and the editor's iframe does not allow the wake lock. The rest needs only the tap's user gesture inside the sketch. The README FAQ has a table of what works there. The NFC section says it does not work in an iframe. SKILL.md and its four copies, the Copilot instructions, the homepage's `enableNfcTap` entry and the Web Editor troubleshooting table say the same.
- **Docs: the motion tap matters on Android in the p5.js Web Editor.** The README FAQ said the tap is a no-op on Android. It is still needed there, because it is what gives the sketch focus (1.15.3). The FAQ now has a "works on GitHub Pages but not in the Web Editor" entry. SKILL.md and its four copies, the Copilot instructions, the homepage's `enableGyroTap` entry and the Web Editor troubleshooting table say to start motion sketches with a p5-phone tap and to load 1.15.3 or later. CONTRIBUTING lists `npm run test:focus`.
- **`examples/SKILL.zip` holds the current skill.** It still had the short June entry-point file, which pinned `p5-phone@1.10.0`. It now has the full SKILL.md, the same file as the four copies. The workshop page links to it as the skill download.

## [1.15.3] - 2026-10-06

### Added
- Added `npm run test:focus` (`test-iframe-focus.js`), a Playwright check of the fix below. It uses a stand-in for the p5.js Web Editor's frames: an editor.p5js.org page, a preview.p5js.org iframe, and the sketch in a `blob:` iframe. With `lockGestures()` and `enableSensorTap()`, it checks that the tap to start moves focus to the sketch's canvas with no focus ring. It also checks that a tap on the canvas brings focus back after a tap on the editor page took it away. It runs under p5.js 1.x and 2.2.3, and with `lockGestures({ mode: 'embedded' })`. On a top-level page the canvas is left alone. Chrome does not suspend emulated sensors, so the test checks focus rather than readings.

### Fixed
- **Motion did nothing in the p5.js Web Editor on Android.** Since Chrome 153 (stable 2026-09-08), Chrome suspends a frame's motion sensors unless that frame, or one of the same origin, has focus. It resumes them only when an element in the newly focused frame takes focus. The Web Editor runs the sketch in a preview.p5js.org iframe inside editor.p5js.org, and the tap to start never moved focus there: the tap overlay cancels its `touchend`, and `lockGestures()` makes p5 cancel every press. So `deviceShaken()`, `rotationX` and `accelerationX` never changed, while the same sketch on GitHub Pages worked. Now the tap focuses the sketch's canvas: the motion permission request does it, and with `lockGestures()` on, so does a later tap on the sketch. The canvas gets `tabindex="-1"` and is focused with `focusVisible: false`, so no focus ring is drawn. A top-level page (GitHub Pages, localhost) is unchanged. An element the sketch focused itself, such as an input, keeps its focus.

## [1.15.2] - 2026-10-05

### Added
- Added `npm run test:qr` (`test-desktop-qr.js`), a Playwright check of the address `showDesktopQr()` encodes: on a normal page (GitHub Pages, localhost) it is still `location.href`, query and hash included; in a stand-in for the p5.js Web Editor (a `blob:` iframe inside preview.p5js.org with the editor's `<base href>` and `window.editorOrigin`) it is the Present link from both the editor view and a share link; an explicit `url` and `setQrUrl()` still win; an unsaved editor sketch and a `blob:` page outside the editor show no QR.

### Fixed
- **`showDesktopQr()` encoded an address no phone can open in the p5.js Web Editor.** The editor runs a sketch from `blob:https://preview.p5js.org/<uuid>` in an iframe, and that was the QR. The QR is now the sketch's Present link, `https://editor.p5js.org/<user>/full/<id>`, rebuilt from the `<base href>` the editor adds (`https://preview.p5js.org/<user>/sketches/<id>/`) and `window.editorOrigin`. The phone gets the last saved version. An unsaved sketch, and any other `blob:` page, shows no QR (a console line says why) rather than a dead one. Pages served from a real address are unchanged. Share join parameters are left off in the editor, which drops query strings before the sketch sees them; phones join from the room and host set in `shareSetup()`.

## [1.15.1] - 2026-10-02

### Added
- Added `npm run test:input` (`test-input-state.js`), a Playwright check of the first two fixes below: the empty tilt reading under p5.js 1.x, 2.2.3 and 2.3.4 (no warnings for 3 seconds after the tap, then real readings come through), and cancelled touches under p5.js 2.2.3, with and without `lockGestures()` (real cancels from Chromium's touch emulation, a cancel at 0, 0 the way WebKit sends one, two fingers, a mouse), plus a check that p5-phone leaves the cancel to p5.js 2.3.4. `test-input-state.html` is the same check on a laptop and on real phones, with a switch to compare against 1.15.0.
- Added `npm run test:modes` (`test-sketch-modes.js`), a Playwright check of the p5.js 1.x startup fix and the `remove()` globals fix below: a global-mode sketch logs no p5.js warnings under p5.js 1.x and 2.2.3, `p.lockGestures()` and `p.enableGyroTap()` work in instance mode under both, and `remove()` in a global-mode sketch leaves p5-phone's functions on `window`, with no errors after it, under p5.js 1.x, 2.2.3 and 2.3.4.
- Added `npm run test:remove` (`test-remove-cleanup.js`), a Playwright check of the `remove()` fix below under p5.js 2.2.3 and 2.3.4: with `lockGestures()` on, a GPS watch running and Share connected, `remove()` must unlock the gestures, clear the watch and close the Share socket with no reconnect and no `shareClosed()` call; with nothing started, it must not log "GPS watch stopped" or change `geoStatus` and `shareStatus`; and a `remove()` within 100 ms of `lockGestures()` must leave the sketch's mouse handlers unwrapped. GPS and the Share worker are stand-ins, so it needs no location permission or running worker.

### Changed
- **Docs: the torch / flashlight works on iPhone too.** The README, SKILL.md and its copies, the Copilot instructions, the examples homepage and a source comment said it was Android Chrome only. WebKit added the `torch` camera constraint in Safari 17.4 (iOS 17.4), and it was tested on an iPhone on 2026-10-01. `isTorchSupported()` / `window.torchSupported` is still the runtime check for phones with no rear flash and older browsers. The library code did not change.

### Fixed
- **Tilt sketches flooded the console on a laptop.** A computer with no tilt sensor sends one `deviceorientation` event with every angle `null` (Chrome on a laptop does on each page load). p5.js copied it into `rotationX/Y/Z`, which stay `null` in `angleMode(DEGREES)`, so every `map()` or `round()` on them logged "Expected number at the first parameter in map()" each frame: hundreds of warnings a second, in the p5 Web Editor's console too. `window.sensorsEnabled` turns true after the tap on a laptop as well, so gating on it did not help. p5-phone now drops the empty reading before p5 sees it, and `rotationX/Y/Z` stay 0 until a real reading arrives. A reading with any angle in it still goes through. Sketches no longer need their own `deviceorientation` listener for this.
- **Cancelled touches stayed down with p5.js 2.0 to 2.3.0.** Those versions (2.2.3 included) have no `pointercancel` handler, so a touch the phone took back (a system swipe, too many fingers, a scroll or zoom the browser took over) stayed in `touches` until the page reloaded, `mouseIsPressed` stayed `true` until another finger lifted, and `mouseReleased()` never ran for it. p5-phone now hands the cancel to p5's own release handling, with or without `lockGestures()`, at the finger's last position (WebKit sends some cancels at 0, 0). `mouseReleased(e)` gets `e.type === 'pointercancel'`, so a tone started in `mousePressed()` and faded in `mouseReleased()` stops. A mouse's `pointercancel`, sent when a native drag starts, is left to p5, which releases it on `dragend`. p5.js 2.3.1 added its own `pointercancel` handling, which releases the touch without calling `mouseReleased()`; p5-phone leaves the cancel to p5 there.
- **p5.js 1.x logged 144 warnings at startup.** With the unminified p5.js 1.x (`p5.js` rather than `p5.min.js`), a global-mode sketch logged "p5 had problems creating the global function …, possibly because your code is already using that name as a variable" before `setup()` ran, once for each p5-phone function: `lockGestures`, `enableGyroTap` and 142 more. In global mode, p5.js 1.x copies every enumerable `p5.prototype` property onto `window`, and p5-phone's functions are on `window` already. p5-phone now adds them to `p5.prototype` as non-enumerable properties, which that copy skips; instance mode still finds them (`p.lockGestures()`). `remove()` in a 1.x global-mode sketch clears every enumerable `p5.prototype` name from `window`, so it used to set `lockGestures`, `unlockGestures` and the rest to `undefined`; now they stay. p5.js 2.x had the same `remove()` problem another way (next two entries).
- **Removing a p5.js 2.x sketch released nothing.** The p5.js 2.x addon registered its cleanup as `lifecycles.preremove`, but p5.js 2.x only runs the hooks named in `p5.lifecycleHooks` (`presetup`, `postsetup`, `predraw`, `postdraw`, `remove`) and drops any other name without a warning. So `remove()` never did what the hook was for: unlocking the gestures (since 1.12.0; the touch listeners and the back-button trap stayed on the page), clearing the GPS watch (since 1.13.0) and disconnecting Share (since 1.14.0). The hook is now `lifecycles.remove`, which p5 runs after it stops `draw()` and removes the canvas: `remove()` unlocks the gestures, clears the GPS watch and disconnects Share, without calling `shareClosed()`. A sketch that never started GPS does not log "GPS watch stopped". p5.js 1.x sketches still get no cleanup from `remove()`; call `unlockGestures()`, `stopGeo()` and `shareDisconnect()` before it.
- **`remove()` in a p5.js 2.x global-mode sketch cleared p5-phone's functions.** After `remove()`, `lockGestures`, `unlockGestures`, `vibrate`, `debug` and the rest of p5-phone's functions were `undefined` on `window`, so p5-phone code still running on the page, or another sketch started on it, failed with "… is not a function". p5.js 2.x's `remove()` clears every enumerable property of the sketch from `window`, and the addon put p5-phone's functions on each sketch for instance mode. They are non-enumerable there now, as on `p5.prototype` for 1.x, and `p.lockGestures()` still works. Both versions share one list of the 144 functions.
- **`lockGestures()` could wrap the mouse handlers after an unlock.** `lockGestures()` wraps the sketch's mouse handlers (and in p5.js 1.x its touch handlers) 100 ms after it runs. If `unlockGestures()` or `remove()` ran first, the wrap still happened, on an unlocked page, and after a p5.js 2.x `remove()` it threw "debugWarn is not a function". It is skipped now.

### Documentation
- README, SKILL.md (all five copies) and the Copilot instructions: `rotationX/Y/Z` follow `angleMode()`, so they are radians unless the sketch calls `angleMode(DEGREES)`. The README and skill sketches that turn tilt into pixels now call it; in radians, `rotationY * 3` moved a few pixels. The README's rotation ranges are corrected (`rotationY` runs from -90° to 90°, `rotationZ` from 0° to 360°).
- README, SKILL.md and the Copilot instructions: `mouseIsPressed` turns false as soon as any one finger lifts, so multi-finger sketches should test `touches.length > 0`. SKILL.md has a new Touch section.
- The 1.13.0 notes said the GPS watch was released on sketch removal in p5.js 2.x; they now say it was not until this release. The README, the examples homepage and the `lockGestures()` bug write-up said `p.remove()` unlocks the gestures without naming a p5.js version; they now say p5.js 2.x.

## [1.15.0] - 2026-09-26

### Added
- **The sound tap starts Tone.js and your own audio contexts, not only p5.sound.** Every activation that asks for sound or the microphone now also calls `Tone.start()` when Tone.js is loaded, and resumes any `AudioContext` the sketch creates after p5-phone loads (for example `let audio = new AudioContext()` for smplr). p5-phone sees those contexts because it wraps the `AudioContext` constructor when it loads; `new AudioContext()` still returns a plain native context. Sketches that load Tone.js without p5.sound used to get no sound from `enableSoundTap()`.
- **Audio wakes on the next touch.** After the first unlock, any later touch, click or key resumes audio the phone put to sleep, for example after leaving the page or locking the screen. A sketch no longer needs its own `userStartAudio()` in `mousePressed()` for this. Audio the sketch paused on purpose (`userStopAudio()`, `Tone.getContext().rawContext.suspend()`, `ctx.suspend()`) stays paused until the sketch resumes it.
- Added `npm run test:audio` (`test-audio-unlock.js`), a Playwright check of the unlock and the wake with p5.sound 0.3.0, legacy p5.sound, Tone.js (loaded before and after p5-phone) and a sketch's own context. `test-audio-unlock.html` is the same check for real phones, with a switch to compare against 1.14.0.

### Fixed
- **Combined taps started sound after the motion prompt.** `enablePermissionsTap(['motion', 'sound'])`, `enableAllTap()` and the other combined and `enableAll…` styles waited for iOS's motion permission before starting audio. Once the person answers the prompt the tap is over, so iOS could leave the audio off until another tap. Audio now starts first, while the tap is still being handled. The single-permission helpers (`enableSoundTap()`, `enableMicTap()`, …) already did this.

## [1.14.0] - 2026-09-21

### Added
- Added **Share** multi-user shared state via Cloudflare PartyServer: `shareSetup()`, `shareConnect()` / `shareDisconnect()`, proxied `shared` / `me` / `guests`, `shareSet` / `shareSetMe` / `shareEmit`, and `enableShareTap|Button|Canvas|Banner|Minimal|On` gesture helpers.
- Share join links: `shareSetup` reads `?shareHost=&room=&app=` (URL overrides config); `getShareJoinUrl()` builds the link; `showDesktopQr()` after `shareSetup` encodes it (and updates the address bar) so students only scan/open one URL.
- Added companion template [`companion/P5PhoneShare`](companion/P5PhoneShare) (Durable Object room + wire protocol) for free-tier deploy with Wrangler.
- Share sync behavior: last write wins and every phone converges on the worker's order, even when two phones write the same key at once (the worker echoes shared patches to their sender). Arrays sync (`shared.list.push(x)`, index writes). Unchanged values are not re-sent and changes are batched every 50 ms (`shareSetup({ sendInterval })`), so per-frame `me.x = mouseX` stays inside the Cloudflare free tier. `me` set before joining or before a reconnect is kept. On phones, a hidden page (locked screen, other app) leaves the room at once and rejoins when visible (`disconnectWhenHidden`, default on mobile). Wire protocol v2; see [PROTOCOL.md](companion/P5PhoneShare/PROTOCOL.md).
- `enableShareTap('Join')` and the other `enableShare*` helpers accept a label string as well as an options object.
- Added examples `share/01_share_shared`, `02_share_presence`, `03_share_both`.
- Added `test-share-contract.js` for JSON/patch helpers; wired into `npm test`.
- Added `npm run test:share` (`test-share-e2e.js`): runs the companion worker under `wrangler dev` and drives several emulated phones through joining, sync, presence, events, host handoff, reconnect, hidden pages, room reset, concurrent writes, and the share examples. `test-share.html` runs the share examples against `src/` on real phones.
- Added a sixth permission-activation style, **Minimal**: a bare semi-transparent full-screen overlay with an optional radiating circular icon in the center, as a cleaner alternative to the frosted message box used by `Tap`. Color, opacity, icon, icon color, and icon size are all adjustable.
- Added `enableSensorMinimal()`, `enableMicMinimal()`, `enableSoundMinimal()`, `enableSpeechMinimal()`, `enableVibrationMinimal()`, `enableTorchMinimal()` (+ `enableFlashlightMinimal` alias), `enableNfcMinimal()`, `enableGeoMinimal()`, `enableBleMinimal()`, `enableAllMinimal()`, `enableCameraMinimal()`, and `enablePermissionsMinimal()` (+ `enableHardwareMinimal` alias). Call forms: `enableXxxMinimal('Tap')`, `enableXxxMinimal({ color, opacity, icon, iconColor, iconSize, message })`, or `enableXxxMinimal('Tap', { opacity: 0.6 })`.
- Added `showDesktopQr()`, `hideDesktopQr()`, and `setQrUrl()` — a dev helper that renders a floating QR code of the current page on **desktop only** and is a no-op on mobile, so you never have to generate or dismiss a QR on the phone. Options: `{ url, position, size, label, closable, rememberDismiss }`. Closing the panel hides it for the session.
- Added device-detection globals `window.isMobile` and `window.isDesktop` (best-effort: UA + coarse-pointer + touch signals, including the iPadOS-13+ Mac-UA case).
- Added `window.micOpen`: `true` only while the microphone stream is really live (works with p5.sound 0.3.x and the legacy p5.sound for p5.js 1.x). `window.micEnabled` is unchanged and still only means the request ran — it is `true` even when the person denies the microphone or no input exists, because p5.sound 0.3.x swallows that failure inside `mic.start()`.
- With the legacy p5.sound, a failed `mic.start()` now logs a clear p5-phone warning (and shows in the debug panel).
- Added `npm run test:press`, a Playwright check that taps every activation style under p5.js 1.x and 2.x with mouse and touch and asserts p5 is left fully released.

### Fixed
- **Enabling tap left p5 half-pressed.** The Tap, Button, Banner, and Minimal activation UIs (and `enable…On()` custom elements) called `stopPropagation()` on the release (`touchend` / `pointerup`) but not on the press. p5 listens on `window`, so it saw the press and never the release: `mouseIsPressed` stayed `true`, `touches[]` kept a phantom entry, and `mouseReleased()` / `touchEnded()` never fired until the next complete tap. Affected p5.js 2.x with mouse and touch, and p5.js 1.x with touch. The release now propagates; `preventDefault()` on `touchend` is kept so the synthesized click cannot land on the sketch once the UI is removed.
- Touch activation now runs from `touchend` rather than the `pointerup` that precedes it. A fast handler (vibration, sound, Android motion) used to remove the overlay between the two events, and a `touchend` dispatched to a detached element never reaches `window`, so p5.js 1.x missed the release. Apple Pencil is handled the same way.
- Examples that called `mic.getLevel()` threw `mic.getLevel is not a function` with p5.sound 0.3.x as soon as the mic was enabled (`blankTemplate`, `UXcompare/microphone-demo`, `UXcompare/slider-vs-microphone`, `combined/01_permissions_combo`, homepage snippets). They now read the level through `p5.Amplitude`.
- `UXcompare/microphone-demo` and `UXcompare/gyroscope-demo`: the START button did nothing, so the mic / motion sensors never turned on. It now calls `enableMicOn` / `enableGyroOn`.
- `UXcompare/slider-vs-microphone` defined `mousePressed` / `mouseDragged` / `mouseReleased` twice; the unused copy is gone.

### Documentation
- Root `SKILL.md` was missing the Share docs; all five SKILL.md copies are identical again.
- README, SKILL.md, and agent instructions no longer document `mic.getLevel()`, which does not exist on `p5.AudioIn` in p5.sound 0.3.x. The documented pattern is `mic.disconnect(); mic.connect(amplitude); amplitude.getLevel()`. The `disconnect()` matters: every p5.sound 0.3.x node is wired to the speakers by default.

### Notes
- The desktop QR lazily loads `qrcodejs` from a CDN only when shown on desktop, so mobile sketches download no extra bytes. It gracefully warns and removes the panel if the CDN is blocked (strict CSP / offline).

## [1.13.0] - 2026-07-21

### Added
- Added GPS / geolocation support via `navigator.geolocation` — works on both iOS Safari and Android Chrome (HTTPS required). Coarse by default for battery friendliness; opt into real GPS with `setGeoOptions({ enableHighAccuracy: true })`.
- Added `enableGeoTap()`, `enableGeoButton()`, `enableGeoCanvas()`, `enableGeoBanner()`, and `enableGeoOn()` gesture-gated activation helpers.
- Added `stopGeo()`, `setGeoOptions()`, `getGeoPosition()`, `geoDistance()` (Haversine), and `geoInPolygon()` (ray-casting geofence test).
- Added GPS status globals: `window.geoEnabled`, `geoStatus`, `geoError`, and `lastGeoPosition`.
- Added optional sketch callbacks: `geoRead(position)` for position updates and `onGeoError(error)` for stream errors.
- Added `geo` / `gps` / `location` / `geolocation` tokens to the permission router (`enablePermissionsTap(['geo'], …)`).
- Added `test-geo-contract.js` for the `geoDistance` / `geoInPolygon` pure helpers; wired into `npm test`.

### Notes
- The GPS watch was meant to be released automatically on sketch removal in p5.js 2.x, preventing the shared-watch leak that affected the legacy `p5.geolocation` library. **Correction:** it was not. The hook was registered as `lifecycles.preremove`, a name p5.js 2.x ignores, so from 1.13.0 to 1.15.0 the watch kept running after `remove()`. Fixed in the release after 1.15.0.
- iOS does not deliver GPS updates while the screen is locked or the tab is backgrounded.
- `navigator.permissions.query({name:'geolocation'})` always returns `'prompt'` on Safari (WebKit bug); p5-phone does not gate UI on it.

## [1.12.1] - 2026-06-11

### Added
- Added `bleRead()` for polling read-only BLE characteristics.
- Wired `npm test` to `test-ble-contract.js`, testing the shipped encode/decode helpers.

### Fixed
- Fixed duplicate BLE notification listeners stacking on auto-reconnect.
- Fixed BLE auto-reconnect giving up after a single failed attempt; retries now use backoff until `bleDisconnect()`.
- Fixed `bleSetup()` accepting duplicate characteristic names silently.
- Fixed unbounded canvas permission polling in `_createCanvasToEnable`.
- Fixed `PhoneCamera.remove()` leaving instances in `window._phoneCameras`.
- Fixed p5 version detection defaulting to v1 when p5-phone loads before p5.js.
- Fixed debug panel HTML injection via `innerHTML`.
- Added warnings for oversized BLE string writes and read-only BLE profiles.

## [1.12.0] - 2026-06-08

### Added
- Added Web Bluetooth (BLE) support for typed send/receive between p5.js sketches and Arduino-class peripherals.
- Added `bleSetup()`, `bleConnect()`, `bleDisconnect()`, `bleWrite()`, and `isBleSupported()`.
- Added `enableBleTap()`, `enableBleButton()`, `enableBleCanvas()`, `enableBleBanner()`, and `enableBleOn()` gesture-gated connect helpers.
- Added BLE status globals: `window.bleSupported`, `bleConnected`, `bleStatus`, `bleError`, `bleDeviceName`, and `bleValues`.
- Added optional sketch callbacks: `bleReceive(name, value)`, `bleReady(deviceName)`, and `bleClosed()`.
- Added UUID auto-derivation in `bleSetup()` when characteristic UUIDs are omitted (matches the P5PhoneBLE Arduino contract).
- Added `examples/Phone Sensor Examples/ble/01_send_receive/`.

### Notes
- Web Bluetooth requires HTTPS (or localhost). iOS Safari/Chrome do not support it; use the Bluefy browser on iPhone/iPad.
- Embedded iframes (e.g. Canvas LMS) need `allow="bluetooth"` on the iframe element.

## [1.11.0] - 2026-06-02

### Added
- Added Android Chrome-oriented torch/flashlight control through the rear camera track.
- Added `enableTorchTap()`, `enableTorchButton()`, `enableTorchCanvas()`, `enableTorchBanner()`, and `enableTorchOn()` permission helpers plus matching `enableFlashlight*` aliases.
- Added `torchOn()`, `torchOff()`, `toggleTorch()`, `setTorch()`, `stopTorch()`, and flashlight aliases for simple operation.
- Added `window.torchEnabled`, `window.torchSupported`, `window.torchActive`, `window.torchError`, and `window.torchCapability` status globals.
- Added `torch`, `flashlight`, `flash`, and `light` aliases to `enablePermissions*()` and `enableHardware*()` multi-hardware permission helpers.
- Added touch, disco, and shake flashlight examples.

## [1.10.0] - 2026-06-02

### Added
- Added `enablePermissionsTap()`, `enablePermissionsButton()`, `enablePermissionsCanvas()`, `enablePermissionsBanner()`, and `enablePermissionsOn()` for requesting any selected combination of hardware permissions from one user gesture.
- Added `enableHardware*` aliases for the new arbitrary-combination permission helpers.
- Added `window.cameraEnabled` and included camera status in the `permissionsReady` event detail.

## [1.9.3] - 2026-06-02

### Fixed
- Fixed `PhoneCamera` drawing in p5.js 2.x by rendering the native video element directly instead of passing p5 media wrappers back through `image()`.
- Improved `PhoneCamera` display sizing by using the native video element dimensions when available.
- Updated ML5 PhoneCamera examples to wait for model-loaded callbacks before starting detection.

## [1.9.2] - 2026-06-02

### Fixed
- Fixed p5.js 2.x global-mode startup crashes caused by duplicate p5-phone addon registration of globals such as `lockGestures()`.
- Kept p5.js 2.x instance-mode support by attaching p5-phone methods during the `presetup` lifecycle instead of registering colliding prototype globals.

### Changed
- Updated the npm peer dependency range to advertise support for both p5.js 1.x and 2.x.
- Updated examples and teaching snippets to use p5.js `2.2.3`, `p5.js-compatibility@0.2.0` preload support, and `p5.sound@0.3.0` where sound is required.
- Converted image and sound asset-loading examples from `preload()` to `async setup()` with awaited `loadImage()` and `loadSound()` calls.

## [1.9.1] - 2026-06-02

### Added
- NFC tag alias helpers: `setNfcTagAlias()`, `getNfcTagAlias()`, and `isNfcTag()` for naming physical tags and using aliases in conditionals.
- NFC read messages now include `message.alias`, with `window.lastNfcAlias` and `window.nfcTagAliases` available for sketches.
- NFC two-tag effects example showing `shirt` and `table` aliases used in simple `if (isNfcTag(...))` branches.
- Basic movement examples for `deviceShaken()`, `deviceMoved()`, and `deviceOrientation`, including threshold controls for `setShakeThreshold()` and `setMoveThreshold()`.
- Motion Synth sound example showing generated p5.sound oscillator audio controlled by phone motion sensors.
- `PhoneCamera.mapBox()` and `PhoneCamera.mapBoxes()` for mapping ML5 object-detection bounding boxes through p5-phone camera scaling and mirroring.
- ML5 phone object detection example using `ml5.objectDetection('cocossd')` and mapped bounding boxes.

### Changed
- NFC example is now a tag identifier workflow with larger centered tag IDs, alias entry, and a downloadable tag-name list.
- ML5 FaceMesh and HandPose examples now use the current `flipped: false` option name.

### Fixed
- PHONE BodyPose example now tracks the right shoulder at index `12` instead of the nose for the shoulder-distance pair.

## [1.9.0] - 2026-04-08

### Added
- **NFC Tag Reading (Android Only)**: Read NFC tags via the Web NFC API (`NDEFReader`)
  - 5 UI activation styles: `enableNfcTap()`, `enableNfcButton()`, `enableNfcCanvas()`, `enableNfcBanner()`, `enableNfcOn()`
  - `stopNfc()` to stop scanning via `AbortController`
  - `window.nfcEnabled` status variable
  - `window.lastNfcMessage` / `window.lastNfcSerialNumber` globals for most recent tag data
  - User-defined `nfcRead(message, serialNumber)` callback with pre-decoded NDEF records (text, url, mime/JSON)
  - Graceful degradation on unsupported platforms (iOS, desktop) with console warnings
  - Registered on `window`, `p5.prototype`, and `p5.registerAddon()` for p5.js 1.x and 2.0+ compatibility
- NFC documentation section in README with platform support, API reference, record types table, and examples
- NFC example: `examples/Phone Sensor Examples/nfc/01_nfc_read/`
- NFC added to `.github/instructions/p5-phone.instructions.md` permission table

## [1.8.0] - 2025-06-26

### Added
- **p5.js 2.0 compatibility**: Full support for both p5.js 1.x and 2.0+
  - Automatic version detection via `p5.VERSION` (`_p5MajorVersion`, `_isP5v2`)
  - `p5.registerAddon()` integration for p5.js 2.0+ (in addition to existing `p5.prototype` registration)
  - `_overrideP5Touch()` conditionally wraps touch callbacks only in 1.x (no-ops in 2.0 where Pointer API handles all input)
- p5.js 2.0 CDN comments in all example HTML files
- `test-p5v2.html` — test page for verifying p5.js 2.0 compatibility
- "p5.js Version Compatibility" section in README with feature matrix

### Changed
- All 31 example `sketch.js` files: `touchStarted()` → `mousePressed()`, `touchMoved()` → `mouseDragged()`, `touchEnded()` → `mouseReleased()` (works in both p5.js 1.x and 2.0)
- Homepage `index.html` updated: Touch Events section → Touch/Pointer Events, function declarations renamed
- Section headers in examples updated from "TOUCH EVENT FUNCTIONS" to "INPUT EVENT FUNCTIONS"
- README code examples updated to use `mousePressed`/`mouseReleased` instead of `touchStarted`/`touchEnded`
- Updated `.github/copilot-instructions.md` and `.github/instructions/p5-phone.instructions.md` with 2.0 compatibility notes

## [1.7.0] - 2025-06-25

### Added
- **Permission UI Styles**: Three new ways to present permission prompts
  - **Canvas style** (`enableSensorCanvas`, `enableMicCanvas`, etc.) — message drawn on the p5 canvas, tap canvas to activate
  - **Banner style** (`enableSensorBanner`, `enableMicBanner`, etc.) — animated slide-in banner at top of screen
  - **Custom element** (`enableSensorOn`, `enableMicOn`, etc.) — bind activation to any HTML element via CSS selector
- `enableSpeechButton(text)` — button-based speech recognition activation (was missing)
- All 21 new API functions registered on both `window` and `p5.prototype`

### Fixed
- **Timing bug**: `_initializeP5TouchOverrides()` replaced infinite `window._setupDone` poll with canvas-detection loop (max 50 attempts)
- **Duplicate notifications**: `enableAllTap`/`enableAllButton` now use internal Core functions to prevent multiple `_notifySketchReady()` calls
- **Infinite polling**: `_checkVideoReady()` now has max 100 attempts (10s timeout) instead of polling forever
- **Console override safety**: `_setupConsoleOverrides()` wrapped in try/catch to prevent crashes
- **Missing global**: Added `window.speechEnabled = false` initialization
- Removed dead `_permissionsInitialized` variable
- `_notifySketchReady()` event detail now includes `speech: window.speechEnabled`

### Changed
- `_removeExistingUI()` now also removes `#permissionBanner` elements
- Internal permission handlers split into Core (no notify) + wrapped (with notify) pairs

## [1.6.4] - 2025-01-31

### Added
- **Speech Recognition Support**: New `enableSpeechTap()` method for Web Speech API integration
  - Activates audio context without creating p5.AudioIn (prevents microphone hardware conflict on mobile)
  - Compatible with p5.js-speech library and p5.SpeechRec
  - Includes new speech recognition example using touch-to-talk pattern
  - Works reliably on mobile devices (Android/iOS)

## [1.6.1] - 2025-01-29

### Fixed
- Version comment in source file header (was incorrectly showing v1.5.0)

## [1.6.0] - 2025-01-29

### Added
- **PhoneCamera Class**: New ML5-optimized camera class for computer vision integration
  - `createPhoneCamera(active, mirror, mode)` - Create camera with display options
  - `cam.videoElement` - Clean API to access native HTML video element for ML5
  - `cam.onReady(callback)` - Callback fired when camera is initialized
  - `cam.mapKeypoint(keypoint)` - Map single ML5 keypoint to screen coordinates
  - `cam.mapKeypoints(keypoints)` - Map array of ML5 keypoints to screen coordinates
  - Display modes: 'fitHeight', 'cover', 'contain', 'fixed'
  - Properties: `cam.ready`, `cam.video`, `cam.active`, `cam.mirror`, `cam.mode`
  
- **Auto-initialization**: Camera permission detection and automatic initialization
- **iOS orientation fix**: Proper handling of video orientation with MediaPipe runtime
- **ML5 Integration Examples**: 
  - FaceMesh (468 keypoints, nose tracking)
  - HandPose (21 keypoints, 3D depth, both hands)
  - BodyPose (33 keypoints, BlazePose, full skeleton)

### Changed
- Camera initialization now waits for permissions to prevent iOS orientation bugs
- All ML5 examples use `runtime: 'mediapipe'` for consistent cross-platform behavior

### Fixed
- iOS video rotation bug (90-degree rotation) in BodyPose tracking
- Coordinate mapping offset handling with Math.max(0, dims.x) for negative offsets
- Camera permission handling on iOS requiring user interaction

### Documentation
- Added comprehensive PhoneCamera (ML5 Integration) section to README
- API reference for all PhoneCamera methods and properties
- Display modes documentation
- Coordinate mapping explanation
- Important notes about ML5 flipping options and iOS compatibility

## [1.5.0] - Previous Release

Initial stable release with core phone sensor functionality.

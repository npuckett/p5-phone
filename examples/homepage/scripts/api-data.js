window.P5PHONE_PERMISSION_MATRIX = [
  { capability: 'Motion sensors', status: 'window.sensorsEnabled', tap: 'enableGyroTap(message)', button: 'enableGyroButton(text)', canvas: 'enableGyroCanvas(message)', banner: 'enableGyroBanner(message, position)', minimal: 'enableGyroMinimal(message|opts)', custom: 'enableGyroOn(selector)', notes: 'Use for rotationX/Y/Z, accelerationX/Y/Z, deviceMoved(), and deviceShaken().' },
  { capability: 'Microphone', status: 'window.micOpen (live) / window.micEnabled (requested)', tap: 'enableMicTap(message)', button: 'enableMicButton(text)', canvas: 'enableMicCanvas(message)', banner: 'enableMicBanner(message, position)', minimal: 'enableMicMinimal(message|opts)', custom: 'enableMicOn(selector)', notes: 'Requires p5.sound when using p5.AudioIn. Read the level with mic.connect(amplitude); amplitude.getLevel() (after mic.disconnect()).' },
  { capability: 'Sound output', status: 'window.soundEnabled', tap: 'enableSoundTap(message)', button: 'enableSoundButton(text)', canvas: 'enableSoundCanvas(message)', banner: 'enableSoundBanner(message, position)', minimal: 'enableSoundMinimal(message|opts)', custom: 'enableSoundOn(selector)', notes: 'Unlocks browser audio playback after a user gesture: p5.sound, Tone.js, and any AudioContext the sketch makes. Later touches resume audio the phone paused.' },
  { capability: 'Speech recognition', status: 'window.speechEnabled', tap: 'enableSpeechTap(message)', button: 'enableSpeechButton(text)', canvas: 'enableSpeechCanvas(message)', banner: 'enableSpeechBanner(message, position)', minimal: 'enableSpeechMinimal(message|opts)', custom: 'enableSpeechOn(selector)', notes: 'Activates audio context. Create your own p5.SpeechRec after permission.' },
  { capability: 'Vibration', status: 'window.vibrationEnabled', tap: 'enableVibrationTap(message)', button: 'enableVibrationButton(text)', canvas: 'enableVibrationCanvas(message)', banner: 'enableVibrationBanner(message, position)', minimal: 'enableVibrationMinimal(message|opts)', custom: 'enableVibrationOn(selector)', notes: 'Android-oriented. Use vibrate(pattern) for haptics.' },
  { capability: 'Torch / flashlight', status: 'window.torchEnabled, window.torchActive', tap: 'enableTorchTap(message)', button: 'enableTorchButton(text)', canvas: 'enableTorchCanvas(message)', banner: 'enableTorchBanner(message, position)', minimal: 'enableTorchMinimal(message|opts)', custom: 'enableTorchOn(selector)', notes: 'iPhone (iOS 17.4+) and Android Chrome over HTTPS. Starts a rear camera stream and controls the flashlight with torchOn(), torchOff(), and toggleTorch().' },
  { capability: 'NFC', status: 'window.nfcEnabled', tap: 'enableNfcTap(message)', button: 'enableNfcButton(text)', canvas: 'enableNfcCanvas(message)', banner: 'enableNfcBanner(message, position)', minimal: 'enableNfcMinimal(message|opts)', custom: 'enableNfcOn(selector)', notes: 'Android Chrome with HTTPS only. Use nfcRead(message, serialNumber).' },
  { capability: 'GPS / geolocation', status: 'window.geoEnabled', tap: 'enableGeoTap(message)', button: 'enableGeoButton(text)', canvas: 'enableGeoCanvas(message)', banner: 'enableGeoBanner(message, position)', minimal: 'enableGeoMinimal(message|opts)', custom: 'enableGeoOn(selector)', notes: 'iOS Safari + Android Chrome over HTTPS. Coarse by default; setGeoOptions({ enableHighAccuracy: true }) for real GPS. Use geoRead(position).' },
  { capability: 'Bluetooth (BLE)', status: 'window.bleConnected', tap: 'enableBleTap(options?)', button: 'enableBleButton(options?)', canvas: 'enableBleCanvas(options?)', banner: 'enableBleBanner(options?)', minimal: 'enableBleMinimal(options?)', custom: 'enableBleOn(selector)', notes: 'Call bleSetup() first. Chrome/Edge over HTTPS. iOS: Bluefy browser. iframe needs allow="bluetooth".' },
  { capability: 'Share (multi-user)', status: 'window.shareConnected', tap: 'enableShareTap(options?)', button: 'enableShareButton(options?)', canvas: 'enableShareCanvas(options?)', banner: 'enableShareBanner(options?)', minimal: 'enableShareMinimal(options?)', custom: 'enableShareOn(selector)', notes: 'Call shareSetup({ host, room }) first. Deploy companion/P5PhoneShare (PartyServer). Mutate shared / me; read guests.' },
  { capability: 'Camera', status: 'window.cameraEnabled || cam.ready', tap: 'enableCameraTap(message)', button: 'enableCameraButton(text)', canvas: 'enableCameraCanvas(message)', banner: 'enableCameraBanner(message, position)', minimal: 'enableCameraMinimal(message|opts)', custom: 'enableCameraOn(selector)', notes: 'Pair with createPhoneCamera() for ML5-friendly mapping.' },
  { capability: 'Motion + microphone', status: 'window.sensorsEnabled && window.micEnabled', tap: 'enableAllTap(message)', button: 'enableAllButton(text)', canvas: 'enableAllCanvas(message)', banner: 'enableAllBanner(message, position)', minimal: 'enableAllMinimal(message|opts)', custom: 'enableAllOn(selector)', notes: 'Convenience flow for sketches that need both sensors and mic.' },
  { capability: 'Any combination', status: 'depends on selected permissions', tap: "enablePermissionsTap(['gyro', 'torch'])", button: "enablePermissionsButton(['torch', 'vibration'], text)", canvas: "enablePermissionsCanvas(['camera', 'mic'])", banner: "enablePermissionsBanner(['gyro', 'nfc'], msg)", minimal: "enablePermissionsMinimal(['gyro', 'mic'], msg|opts)", custom: "enablePermissionsOn(selector, ['camera', 'mic'])", notes: 'Use sensors, mic, sound, speech, vibration, torch, nfc, geo, and camera in any combination. enableHardware* aliases are also available.' }
];

window.P5PHONE_API_SECTIONS = [
  {
    id: 'core',
    title: 'Core Setup',
    description: 'The callback and naming conventions shared by every enable* helper. Gesture locking, the desktop QR code, the debug console, and screen wake lock are under Utilities.',
    relatedApis: [
      { label: 'mousePressed()', href: 'https://beta.p5js.org/reference/p5/mousePressed/', summary: 'p5.js 2.x press callback for mouse, touch, and pointer input.' },
      { label: 'mouseDragged()', href: 'https://beta.p5js.org/reference/p5/mouseDragged/', summary: 'p5.js 2.x drag callback for mouse, touch, and pointer input.' },
      { label: 'mouseReleased()', href: 'https://beta.p5js.org/reference/p5/mouseReleased/', summary: 'p5.js 2.x release callback for mouse, touch, and pointer input.' },
      { label: 'touches', href: 'https://beta.p5js.org/reference/p5/touches/', summary: 'Array of current touch points for multi-touch sketches.' }
    ],
    items: [
      { name: 'userSetupComplete', signature: 'function userSetupComplete() { ... }', summary: 'Optional sketch callback. p5-phone calls it after a permission request completes successfully.', tags: ['callback'] },
      { name: 'alias families', signature: 'enableSensor* = enableGyro*, enableHardware* = enablePermissions*, enableFlashlight* = enableTorch*', summary: 'Alternate names for the same helpers. Each alias family exists in all six styles: Tap, Button, Canvas, Banner, Minimal, and On.', tags: ['setup', 'alias'] }
    ]
  },
  {
    id: 'multiple',
    title: 'Multiple Inputs and Outputs',
    description: 'Most sketches need more than one thing: motion and sound, the microphone and the flashlight. Ask for all of them from one tap with a single enablePermissions* call and a list. Then check each feature\'s own flag, because a phone can grant one and not another. Call only one enable* function: each one removes the tap screen or button of the one before, so only the last one would ask.',
    example: `// one call: one tap asks for everything in the list
enablePermissionsTap(['gyro', 'mic', 'torch'], 'Tap to start');

// not two calls: the second removes the first one's tap screen,
// so only the microphone would ask
enableGyroTap('Tap for motion');
enableMicTap('Tap for the microphone');`,
    items: [
      { name: 'enablePermissionsTap', signature: 'enablePermissionsTap(list, message)', summary: "A full-screen tap that asks for every feature in the list. The usual choice: enablePermissionsTap(['gyro', 'mic'], 'Tap to start').", tags: ['combined', 'tap'] },
      { name: 'enablePermissionsButton', signature: 'enablePermissionsButton(list, buttonText, statusText)', summary: 'A generated button that asks for every feature in the list.', tags: ['combined', 'button'] },
      { name: 'enablePermissionsCanvas', signature: 'enablePermissionsCanvas(list, message)', summary: 'Asks for the list on the first touch on the canvas, with no overlay.', tags: ['combined', 'canvas'] },
      { name: 'enablePermissionsBanner', signature: 'enablePermissionsBanner(list, message, position)', summary: "A slide-in banner that asks for the list. position is 'top' or 'bottom'.", tags: ['combined', 'banner'] },
      { name: 'enablePermissionsMinimal', signature: 'enablePermissionsMinimal(list, message | options)', summary: 'A bare overlay with a pulsing icon that asks for the list.', tags: ['combined', 'minimal'] },
      { name: 'enablePermissionsOn', signature: 'enablePermissionsOn(selector, list)', summary: 'Your own HTML element asks for the list when it is tapped. The selector comes first here, then the list.', tags: ['combined', 'custom'] },
      { name: 'the list', signature: "'gyro' 'mic' 'sound' 'speech' 'vibration' 'torch' 'nfc' 'geo' 'camera' 'share'", summary: 'Any of these, in any order, as an array or a space- or comma-separated string. gyro is motion, like enableGyroTap(). share joins the room set up by shareSetup() and keeps the screen on. Other names work too: motion, microphone, audio, flashlight, gps, location, webcam, room and more.', tags: ['combined', 'list'] },
      { name: 'one flag per feature', signature: 'window.sensorsEnabled, micOpen, soundEnabled, torchEnabled, vibrationEnabled, geoEnabled, cameraEnabled', summary: 'Each feature sets its own flag (gyro sets window.sensorsEnabled). Check them one by one, so the sketch keeps working when the phone grants one feature and not another.', tags: ['combined', 'status'] },
      { name: 'userSetupComplete', signature: 'function userSetupComplete() { ... }', summary: "Runs once, after every request in the tap has finished. The place to start Bluetooth.", tags: ['combined', 'callback'] },
      { name: 'one enable* call', signature: 'enableGyroTap(); enableMicTap(); // only the mic asks', summary: 'Each enable* function removes the tap screen, button, banner or overlay of the one before, so two calls in a row leave only the last. Put everything in one list instead.', tags: ['combined', 'rule'] },
      { name: 'Bluetooth', signature: 'function userSetupComplete() { enableBleButton(); }', summary: 'Bluetooth is not on the list. Start it after the first tap: show enableBleButton() from userSetupComplete(), because the Bluetooth chooser needs a tap of its own.', tags: ['combined', 'ble'] },
      { name: 'Share in the same tap', signature: "shareSetup({ host, room }); enablePermissionsTap(['gyro', 'share'], 'Tap to join')", summary: 'Call shareSetup() in setup(), then put share in the list. The tap joins the room and keeps the screen on. userSetupComplete() does not wait for the room: check window.shareConnected, or use shareReady().', tags: ['combined', 'share'] },
      { name: 'enableAllTap', signature: 'enableAllTap(message)', summary: "Shorthand for enablePermissionsTap(['gyro', 'mic']). Also enableAllButton, enableAllCanvas, enableAllBanner, enableAllMinimal and enableAllOn.", tags: ['combined', 'shorthand'] },
      { name: 'enableHardwareTap', signature: 'enableHardwareTap(list, message)', summary: 'The same functions under another name, in all six styles.', tags: ['combined', 'alias'] }
    ]
  },
  {
    id: 'motion',
    title: 'Motion Sensors',
    description: 'Enable orientation, acceleration, movement, and shake data. The public API still uses the historic Gyro name.',
    relatedApis: [
      { label: 'rotationX', href: 'https://beta.p5js.org/reference/p5/rotationX/', summary: 'Device tilt forward and backward.' },
      { label: 'rotationY', href: 'https://beta.p5js.org/reference/p5/rotationY/', summary: 'Device tilt left and right.' },
      { label: 'rotationZ', href: 'https://beta.p5js.org/reference/p5/rotationZ/', summary: 'Device rotation around the screen.' },
      { label: 'accelerationX', href: 'https://beta.p5js.org/reference/p5/accelerationX/', summary: 'Device acceleration left and right.' },
      { label: 'accelerationY', href: 'https://beta.p5js.org/reference/p5/accelerationY/', summary: 'Device acceleration up and down.' },
      { label: 'accelerationZ', href: 'https://beta.p5js.org/reference/p5/accelerationZ/', summary: 'Device acceleration forward and back.' },
      { label: 'deviceOrientation', href: 'https://beta.p5js.org/reference/p5/deviceOrientation/', summary: 'Current device orientation state.' },
      { label: 'deviceMoved()', href: 'https://beta.p5js.org/reference/p5/deviceMoved/', summary: 'Callback fired when movement crosses the move threshold.' },
      { label: 'deviceShaken()', href: 'https://beta.p5js.org/reference/p5/deviceShaken/', summary: 'Callback fired when shaking crosses the shake threshold.' },
      { label: 'setMoveThreshold()', href: 'https://beta.p5js.org/reference/p5/setMoveThreshold/', summary: 'Sets movement callback sensitivity.' },
      { label: 'setShakeThreshold()', href: 'https://beta.p5js.org/reference/p5/setShakeThreshold/', summary: 'Sets shake callback sensitivity.' }
    ],
    items: [
      { name: 'enableGyroTap', signature: 'enableGyroTap(message)', summary: 'Shows a full-screen tap overlay to request motion sensor permission. In the p5.js Web Editor the tap also gives the sketch focus, which Android Chrome 153+ needs before it sends motion.', tags: ['tap', 'sensors'] },
      { name: 'enableGyroButton', signature: 'enableGyroButton(buttonText, statusText)', summary: 'Adds a generated button for requesting motion sensors.', tags: ['button', 'sensors'] },
      { name: 'window.sensorsEnabled', signature: 'window.sensorsEnabled', summary: 'Boolean status flag. True after motion sensors are active or after the Android no-op path succeeds.', tags: ['status'] }
    ]
  },
  {
    id: 'audio',
    title: 'Microphone, Sound, and Speech',
    description: 'Separate activation paths keep p5.AudioIn, audio playback, and speech recognition clear.',
    relatedApis: [
      { label: 'p5.AudioIn', href: 'https://beta.p5js.org/reference/p5.sound/p5.AudioIn/', summary: 'p5.sound microphone input source.' },
      { label: 'p5.AudioIn.start()', href: 'https://beta.p5js.org/reference/p5.AudioIn/start/', summary: 'Starts microphone input after permission.' },
      { label: 'p5.Amplitude', href: 'https://beta.p5js.org/reference/p5.sound/p5.Amplitude/', summary: 'p5.sound analyzer for audio level sketches.' },
      { label: 'p5.Amplitude.getLevel()', href: 'https://beta.p5js.org/reference/p5.Amplitude/getLevel/', summary: 'Reads the current audio level in p5.sound 2.x docs.' },
      { label: 'userStartAudio()', href: 'https://beta.p5js.org/reference/p5/userStartAudio/', summary: 'p5 audio-unlock helper that p5-phone wraps for mobile sketches.' },
      { label: 'loadSound()', href: 'https://beta.p5js.org/reference/p5/loadSound/', summary: 'Loads a sound file for playback.' },
      { label: 'p5.SoundFile.play()', href: 'https://beta.p5js.org/reference/p5.SoundFile/play/', summary: 'Starts sound-file playback after audio is unlocked.' },
      { label: 'p5.Oscillator', href: 'https://beta.p5js.org/reference/p5.sound/p5.Oscillator/', summary: 'Generated sound source for synth-style sketches.' }
    ],
    items: [
      { name: 'enableMicTap', signature: 'enableMicTap(message)', summary: 'Requests microphone access from a tap. Use with p5.sound and p5.AudioIn.', tags: ['microphone', 'tap'] },
      { name: 'enableSoundTap', signature: 'enableSoundTap(message)', summary: 'Unlocks browser audio output so sound files or oscillators can play. Also starts Tone.js and any AudioContext the sketch makes.', tags: ['sound', 'tap'] },
      { name: 'enableSpeechTap', signature: 'enableSpeechTap(message)', summary: 'Activates the audio context for Web Speech API use without creating a p5.AudioIn instance.', tags: ['speech', 'tap'] },
      { name: 'with other features', signature: "enablePermissionsTap(['mic', 'gyro'], message)", summary: 'To ask for the microphone or sound together with motion, the camera or anything else from one tap, see Multiple Inputs and Outputs.', tags: ['combined'] }
    ]
  },
  {
    id: 'camera',
    title: 'Camera and PhoneCamera',
    description: 'PhoneCamera is optimized for ML5 sketches where video coordinates need to map onto a p5 canvas.',
    relatedApis: [
      { label: 'createCapture()', href: 'https://beta.p5js.org/reference/p5/createCapture/', summary: 'p5.js video-capture helper when you do not need PhoneCamera mapping.' }
    ],
    items: [
      { name: 'createPhoneCamera', signature: "createPhoneCamera(active = 'user', mirror = true, mode = 'fitHeight')", summary: 'Creates a PhoneCamera instance. active is user or environment; mode can be fitHeight, fitWidth, cover, contain, or fixed.', tags: ['camera', 'ml5'] },
      { name: 'cam.onReady', signature: 'cam.onReady(callback)', summary: 'Runs a callback once the camera video element is ready. Initialize ML5 models inside this callback.', tags: ['camera', 'callback'] },
      { name: 'cam.mapKeypoint', signature: 'cam.mapKeypoint(keypoint)', summary: 'Maps one ML5 keypoint from video coordinates into canvas coordinates while handling scaling, offsets, and mirroring.', tags: ['ml5', 'keypoints'] },
      { name: 'cam.mapBox', signature: 'cam.mapBox(box)', summary: 'Maps one object-detection bounding box. Supports x/y/width/height and xMin/yMin/xMax/yMax shapes.', tags: ['ml5', 'boxes'] }
    ]
  },
  {
    id: 'ble',
    title: 'Bluetooth Low Energy',
    description: 'Web Bluetooth helpers for typed send/receive with Arduino-class BLE peripherals. Call bleSetup() in setup(), then connect from a user gesture.',
    items: [
      { name: 'bleSetup', signature: 'bleSetup({ serviceUUID, namePrefix, characteristics })', summary: 'Declares the BLE service profile before connecting. Characteristics need name, type, and read/write/notify flags. UUIDs auto-derive when omitted.', tags: ['ble', 'setup'] },
      { name: 'enableBleButton', signature: "enableBleButton({ label: 'Connect device' })", summary: 'Shows a connect button. Other styles: enableBleTap, enableBleCanvas, enableBleBanner, enableBleOn.', tags: ['ble', 'button'] },
      { name: 'bleWrite', signature: "bleWrite('brightness', value, { ack: false })", summary: 'Writes a typed value to a declared characteristic. Default uses writeWithResponse; ack:false streams without response.', tags: ['ble'] },
      { name: 'bleValues', signature: 'bleValues.temp', summary: 'Object of latest decoded notification values. Read synchronously in draw().', tags: ['ble', 'status'] },
      { name: 'bleReceive', signature: 'function bleReceive(name, value) { ... }', summary: 'Optional callback fired on each notification, like nfcRead for NFC.', tags: ['callback', 'ble'] },
      { name: 'isBleSupported', signature: 'isBleSupported()', summary: 'Returns whether Web Bluetooth is available. Sets bleSupported and bleError when unsupported.', tags: ['ble', 'status'] },
      { name: 'bleConnect', signature: 'await bleConnect()', summary: 'Opens the browser device chooser and connects. Must run from a user gesture; the enableBle* helpers call it for you.', tags: ['ble'] },
      { name: 'bleRead', signature: "await bleRead('temp')", summary: 'Reads a readable characteristic once and returns the decoded value (also updates bleValues). For values without notify.', tags: ['ble'] },
      { name: 'bleDisconnect', signature: 'bleDisconnect()', summary: 'Disconnects and stops auto-reconnect.', tags: ['ble'] }
    ]
  },
  {
    id: 'share',
    title: 'Share (multi-user)',
    description: 'PartyServer-backed shared variables across phones. Deploy companion/P5PhoneShare, call shareSetup(), then connect from a user gesture.',
    items: [
      { name: 'shareSetup', signature: "shareSetup({ host, room, app, shared, me, keep, quiet, sendInterval, disconnectWhenHidden, keepScreenOn })", summary: 'Configures the PartyServer host and room. Seeds shared (room) and me (this client). URL ?shareHost=&room=&app= override host/room/app when present. keep (true, ms, \'24h\', \'7d\' or { expire }) keeps shared after the last phone leaves, up to 30 days after the last change. quiet: true stops the server sending this phone the other phones\' me changes, for a page that reads only shared; guests then shows who is here and their role, not live values.', tags: ['share', 'setup'] },
      { name: 'getShareJoinUrl', signature: 'getShareJoinUrl()', summary: 'Returns the sketch URL with shareHost/room/app query params for copy-link or QR sharing.', tags: ['share'] },
      { name: 'enableShareTap', signature: "enableShareTap({ label: 'Tap to join room' })", summary: 'Shows a join overlay. Other styles: enableShareButton, Canvas, Banner, Minimal, On. Pair with showDesktopQr() on desktop.', tags: ['share', 'tap'] },
      { name: 'shared / me / guests', signature: 'shared.score = 1; me.x = 0.5; guests.length', summary: 'Proxied live objects. Mutate shared and me (arrays too); read guests in draw(). Unchanged values are not re-sent, so me.x = mouseX in draw() is fine.', tags: ['share', 'status'] },
      { name: 'shareEmit', signature: "shareEmit('pulse', data, { to })", summary: 'Room one-shot events. The others handle them in function shareEvent(name, data, from), where from is the sender\'s id, as in guests[i].id. With { to: id } only that guest gets it.', tags: ['share'] },
      { name: 'shareOn', signature: "const stop = shareOn('pulse', (data, from) => { ... })", summary: 'Listen for one event by name. The sketch\'s own shareEvent() still runs. Call the function it returns to stop.', tags: ['share'] },
      { name: 'shareOwned / shareOwner', signature: 'if (shareOwner) shareEmit(\'/target\', data, { to: shareOwner })', summary: 'In a room that belongs to a program such as a robot\'s, shareOwned is true and shareOwner is the id of that guest, checked by the server.', tags: ['share', 'status'] },
      { name: 'shareReady', signature: 'function shareReady() { ... }', summary: 'Optional callback after welcome state is applied.', tags: ['callback', 'share'] },
      { name: 'shareReceive / shareClosed / shareHostChanged', signature: 'function shareReceive(path, value) { ... }', summary: 'Optional callbacks: another phone changed a value, the connection closed, or this phone became (or stopped being) the host: shareHostChanged(isHost).', tags: ['callback', 'share'] },
      { name: 'shareJoined / shareLeft', signature: 'function shareJoined(id, data) { ... }', summary: 'Optional callbacks when another phone joins after you (data is its me, already in guests) or leaves (data is its last me, already gone from guests).', tags: ['callback', 'share'] },
      { name: 'shareGuest', signature: 'shareGuest(id)', summary: 'The guest with that id (its me), your own me for your own id, or null. Use it with from in shareEvent(name, data, from) to find who sent an event.', tags: ['share'] },
      { name: 'guestsWith', signature: "guestsWith('role', 'phone')", summary: "The guests that have a field, or that have it set to a value. guestsWith('value') skips phones that have not sent one yet; guestsWith('role', 'phone') skips a projector page.", tags: ['share'] },
      { name: 'shareStatusText', signature: 'text(shareStatusText(), 20, 40)', summary: 'One plain sentence about the connection to draw on the canvas, such as \u201cIn room demo \u00b7 2 others here\u201d or \u201cCannot reach the room. Trying again.\u201d', tags: ['share', 'status'] },
      { name: 'shareKept / shareKeptUntil / shareQuiet', signature: 'if (window.shareKept) { ... }', summary: 'shareKept is true once the server keeps this room; shareKeptUntil is when the kept copy is deleted if nothing changes (ms, like Date.now()), or 0. shareQuiet is true once the server has agreed not to send this phone the other phones\' me changes.', tags: ['share', 'status'] },
      { name: 'keepScreenOn option', signature: 'shareSetup({ keepScreenOn: false })', summary: 'Joining asks for a screen wake lock so the phone stays in the room, and window.screenAwake says whether it is held. Pass keepScreenOn: false to skip it. See Screen Wake Lock under Utilities.', tags: ['share', 'wake lock'] },
      { name: 'shareClear', signature: 'shareClear()', summary: 'Puts shared back to the value given to shareSetup() (or {}) for every phone in the room, and erases the kept copy. Any phone in the room can call it.', tags: ['share'] },
      { name: 'shareSet / shareSetMe', signature: "shareSet('pos.x', 0.5); shareSetMe('name', 'Ana')", summary: 'Explicit dotted-path writes to shared or me; same effect as assigning through the proxies.', tags: ['share'] },
      { name: 'shareConnect / shareDisconnect', signature: 'shareConnect(); shareDisconnect()', summary: 'Low-level join and leave. shareConnect must run from a user gesture; the enableShare* helpers call it for you.', tags: ['share'] },
      { name: 'isShareSupported', signature: 'isShareSupported()', summary: 'Returns whether WebSocket is available; sets shareSupported and shareStatus.', tags: ['share', 'status'] }
    ]
  },
  {
    id: 'robot',
    title: 'Drive a robot',
    description: 'Move a Universal Robots arm from phones and tablets, alone, in turns, or as a group. UR Robot Bridge, a free app, opens a Share room for its robot and shows a code to scan. With no robot it runs a fake one, so you can try it on your own laptop. For now it lets phones in for the fake robot and a simulator, not for an arm. The functions below come from phone-robot.js, a file in each starter, not from this library. Host the page on GitHub Pages or similar: the p5.js Web Editor does not pass the room on to the sketch.',
    relatedApisTitle: 'Guide and starters',
    relatedApis: [
      { label: 'Phones, in the UR Robot Bridge guide', href: 'https://digitalfuturesocadu.github.io/ur-robot-bridge/phones.html', summary: 'How to try it, the starters to download, who drives, and what to do when something goes wrong.' },
      { label: 'Starters on GitHub', href: 'https://github.com/DigitalFuturesOCADU/ur-robot-bridge/tree/main/templates', summary: 'Three for p5.js: one person, taking turns, and a group together. AGENTS.md in each lists every function.' }
    ],
    items: [
      { name: 'robotSetup', signature: "robotSetup({ name: 'Ana' })", summary: 'Call it in setup(). The room comes from the scanned code. Returns false when there is none.', tags: ['share', 'setup'] },
      { name: 'enableRobotTap', signature: "enableRobotTap('Tap to join')", summary: 'Joins the robot\'s room from a tap, and keeps the screen on.', tags: ['share', 'tap'] },
      { name: 'robotFinger', signature: 'if (robotFinger && robotMayDrive) { ... }', summary: 'Where the finger is, in pixels, or null when none is down. Drive only while it is set. When the targets stop, the arm pauses.', tags: ['share', 'touch'] },
      { name: 'robotTarget', signature: 'robotTarget(x, y, z)', summary: 'Follow a point, in centimetres. Call it from draw() while a finger is down. One phone in the room drives at a time, and the bridge ignores the others.', tags: ['share'] },
      { name: 'robotAcross / robotDeep / robotUp', signature: 'robotAcross(robotFinger.x / width)', summary: 'Turn 0 to 1 into centimetres across the robot\'s working area, so the same page works with every robot.', tags: ['share'] },
      { name: 'robotState / robotStatus', signature: 'robotState.x', summary: 'Where the tool is, 5 times a second, and the bridge\'s last words, such as Following.', tags: ['share', 'status'] }
    ]
  },
  {
    id: 'nfc',
    title: 'NFC',
    description: 'Web NFC helpers for Android Chrome sketches that read physical tags and assign aliases. Compatible with widely available NFC Type 2 tags (NTAG213/215/216) and any NDEF-formatted tag.',
    items: [
      { name: 'enableNfcTap', signature: 'enableNfcTap(message)', summary: 'Starts NFC scanning from a user tap. Requires Android Chrome and HTTPS, and the sketch must be the whole page: not in the p5.js Web Editor or another iframe.', tags: ['nfc', 'tap'] },
      { name: 'nfcRead', signature: 'function nfcRead(message, serialNumber) { ... }', summary: 'Optional sketch callback called whenever a tag is read. message.records contains decoded NDEF records and message.alias when available.', tags: ['callback'] },
      { name: 'setNfcTagAlias', signature: 'setNfcTagAlias(serialNumber, alias)', summary: 'Stores a human-readable alias for a tag ID. Pass an empty alias to remove it.', tags: ['alias'] },
      { name: 'getNfcTagAlias', signature: 'getNfcTagAlias(serialNumber?)', summary: 'Returns the alias stored for a tag serial number (defaults to the most recently read tag), or null.', tags: ['nfc'] },
      { name: 'isNfcTag', signature: 'isNfcTag(aliasOrSerialNumber, serialNumber)', summary: 'Checks whether the current or supplied serial number matches an alias or raw tag ID. Useful in if statements.', tags: ['alias', 'conditionals'] },
      { name: 'stopNfc', signature: 'stopNfc()', summary: 'Stops active NFC scanning through the internal AbortController.', tags: ['nfc'] }
    ]
  },
  {
    id: 'geo',
    title: 'GPS / Geolocation',
    description: 'Cross-platform geolocation (iOS Safari + Android Chrome over HTTPS) built on navigator.geolocation. Coarse by default; opt into real GPS with setGeoOptions().',
    items: [
      { name: 'enableGeoTap', signature: 'enableGeoTap(message)', summary: 'Starts the GPS watch from a user tap. Requires HTTPS. The first fix can take 5-30s (cold start).', tags: ['geo', 'tap'] },
      { name: 'geoRead', signature: 'function geoRead(position) { ... }', summary: 'Optional sketch callback called on every position update. position has latitude, longitude, accuracy, altitude, altitudeAccuracy, heading, speed, timestamp.', tags: ['callback'] },
      { name: 'onGeoError', signature: 'function onGeoError(error) { ... }', summary: 'Optional sketch callback for stream errors after the watch starts. error.code: 1=PERMISSION_DENIED, 2=POSITION_UNAVAILABLE, 3=TIMEOUT.', tags: ['callback'] },
      { name: 'setGeoOptions', signature: "setGeoOptions({ enableHighAccuracy: true, timeout: 30000, maximumAge: 0 })", summary: 'Tunes accuracy and caching. Call BEFORE enableGeo*. Default is coarse (battery-friendly); enableHighAccuracy: true engages real GPS (~5-10m outdoors).', tags: ['geo'] },
      { name: 'getGeoPosition', signature: 'getGeoPosition()', summary: 'Returns the most recent normalized position synchronously, or null. Same value as window.lastGeoPosition.', tags: ['geo'] },
      { name: 'geoDistance', signature: "geoDistance(lat1, lon1, lat2, lon2, 'm')", summary: 'Great-circle distance between two lat/lon points (Haversine). units: \'m\' (default), \'km\', or \'mi\'.', tags: ['geoDistance'] },
      { name: 'geoInPolygon', signature: 'geoInPolygon([{lat, lon}, ...], {lat, lon})', summary: 'Point-in-geofence test via ray casting. polygon is an array of vertices; point is { lat, lon }. Returns true when the point is inside.', tags: ['geoInPolygon', 'conditionals'] },
      { name: 'stopGeo', signature: 'stopGeo()', summary: 'Stops the GPS watch and releases the position subscription. Also called automatically when the sketch is removed in p5.js 2.x.', tags: ['geo'] }
    ]
  },
  {
    id: 'vibration',
    title: 'Vibration',
    description: 'Android-oriented haptic helpers built on the browser Vibration API.',
    items: [
      { name: 'enableVibrationTap', signature: 'enableVibrationTap(message)', summary: 'Checks vibration support from a tap and sets window.vibrationEnabled.', tags: ['vibration', 'tap'] },
      { name: 'vibrate', signature: 'vibrate(pattern)', summary: 'Triggers vibration. pattern can be a duration number or an array of on/off durations.', tags: ['haptics'] },
      { name: 'stopVibration', signature: 'stopVibration()', summary: 'Stops the current vibration pattern by calling navigator.vibrate(0).', tags: ['haptics'] }
    ]
  },
  {
    id: 'torch',
    title: 'Torch / Flashlight',
    description: 'Flashlight control through the rear camera video track. Works on iPhone (iOS 17.4 or later) and Android Chrome over HTTPS. isTorchSupported() is false on phones with no rear flash and in older browsers.',
    items: [
      { name: 'enableTorchTap', signature: 'enableTorchTap(message)', summary: 'Requests the rear camera stream required for torch control from a tap. Flashlight aliases such as enableFlashlightTap() are also available.', tags: ['torch', 'tap'] },
      { name: 'enablePermissionsTap', signature: "enablePermissionsTap(['torch', 'vibration'], message)", summary: 'To ask for the flashlight together with motion, vibration or anything else from one tap, see Multiple Inputs and Outputs.', tags: ['torch', 'combined'] },
      { name: 'torchOn', signature: 'await torchOn()', summary: 'Turns the flashlight on. Returns true when the browser accepts the torch request.', tags: ['torch'] },
      { name: 'torchOff', signature: 'await torchOff()', summary: 'Turns the flashlight off while keeping the internal camera stream available for later use.', tags: ['torch'] },
      { name: 'toggleTorch', signature: 'await toggleTorch()', summary: 'Switches between on and off using window.torchActive as the current state.', tags: ['torch'] },
      { name: 'setTorch', signature: 'await setTorch(true)', summary: 'Sets the flashlight to a specific boolean state. Aliased as setFlashlight().', tags: ['torch'] },
      { name: 'stopTorch', signature: 'await stopTorch()', summary: 'Turns the flashlight off and releases the internal camera stream.', tags: ['torch'] },
      { name: 'isTorchSupported', signature: 'isTorchSupported()', summary: 'Returns whether the active camera track reports torch support. window.torchCapability holds the raw capability value.', tags: ['torch', 'status'] },
      { name: 'flashlight aliases', signature: 'enableFlashlightTap(), flashlightOn(), flashlightOff(), toggleFlashlight(), setFlashlight(), stopFlashlight()', summary: 'Every torch helper also exists under a flashlight name.', tags: ['torch', 'alias'] },
      { name: 'torch status', signature: 'window.torchEnabled, torchSupported, torchActive, torchError, torchCapability', summary: 'Status values for sketches and diagnostics. Support is device/browser dependent.', tags: ['status'] }
    ]
  },
  {
    id: 'utilities',
    title: 'Utilities',
    description: 'Helpers that are not tied to one piece of hardware: keep the browser from scrolling or zooming, get a sketch from your laptop onto your phone, see errors on the phone itself, and keep the screen on.',
    groups: [
      {
        id: 'gestures',
        title: 'Gestures',
        items: [
          { name: 'lockGestures', signature: 'lockGestures(options?)', summary: 'Disables browser gestures that interfere with mobile sketches. Default fullscreen mode blocks scroll, zoom, pull-to-refresh, context menu, and back-swipe page-wide. Use { mode: "embedded", element: canvas } for canvases inside scrollable multi-page sites. Call it in setup().', tags: ['setup', 'mobile'] },
          { name: 'unlockGestures', signature: 'unlockGestures()', summary: 'Removes gesture blocking listeners and restores saved handlers. Called automatically on p.remove() with p5.js 2.x.', tags: ['setup', 'mobile'] },
          { name: 'gesturesLocked', signature: 'window.gesturesLocked', summary: 'True after lockGestures() has installed the gesture prevention handlers.', tags: ['status'] }
        ]
      },
      {
        id: 'qr',
        title: 'Desktop QR Code',
        items: [
          { name: 'showDesktopQr', signature: "showDesktopQr({ label: 'Scan to open on your phone' })", summary: 'Floating QR code of the current page on desktop only; does nothing on phones, so it can stay in the sketch. In the p5.js Web Editor it encodes the sketch\'s Present link, so save before scanning. After shareSetup() the QR carries the room\'s join link. Options: url, position, size, label, closable, rememberDismiss, share.', tags: ['qr', 'desktop'] },
          { name: 'setQrUrl', signature: 'setQrUrl(url)', summary: 'Points the QR panel at a different URL, showing the panel if it is not already up. Does nothing on phones.', tags: ['qr', 'desktop'] },
          { name: 'hideDesktopQr', signature: 'hideDesktopQr()', summary: 'Removes the QR panel.', tags: ['qr', 'desktop'] },
          { name: 'isMobile / isDesktop', signature: 'window.isMobile, window.isDesktop', summary: 'Best-effort device detection set when the library loads (user agent, touch, and coarse-pointer checks, including iPadOS). Use for desktop-only hints; gate hardware reads on the *Enabled flags.', tags: ['desktop', 'status'] }
        ]
      },
      {
        id: 'debug',
        title: 'Debug Console',
        description: 'On-screen logging for testing on phones, where developer tools are awkward.',
        items: [
          { name: 'showDebug', signature: 'showDebug()', summary: 'Displays the mobile debug panel and captures warnings and errors.', tags: ['debug'] },
          { name: 'debug', signature: 'debug(...args)', summary: 'Writes a normal message to the on-screen debug panel.', tags: ['debug'] },
          { name: 'debugWarn', signature: 'debugWarn(...args)', summary: 'Writes a warning message to the debug panel.', tags: ['debug'] },
          { name: 'debugError', signature: 'debugError(...args)', summary: 'Writes an error message to the debug panel.', tags: ['debug'] },
          { name: 'hideDebug / toggleDebug', signature: 'hideDebug(); toggleDebug()', summary: 'Hide the debug panel, or switch it on and off.', tags: ['debug'] }
        ]
      },
      {
        id: 'wakelock',
        title: 'Screen Wake Lock',
        description: 'Keep the screen from dimming and locking while a sketch runs. Only touches reset the phone\'s auto-lock timer, so motion, sound, GPS, and BLE sketches need this. From 1.16.0, keepScreenOn() wraps the browser\'s Screen Wake Lock API; with 1.15.4 or earlier, call the browser API below directly.',
        relatedApisTitle: 'Browser APIs',
        relatedApis: [
          { label: 'Screen Wake Lock API', href: 'https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API', summary: 'MDN guide and browser support.' },
          { label: 'WakeLockSentinel', href: 'https://developer.mozilla.org/en-US/docs/Web/API/WakeLockSentinel', summary: 'The object request() returns: release(), released, and the release event.' },
          { label: 'visibilitychange', href: 'https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event', summary: 'Fires when the page is hidden or shown. Use it to ask for the lock again.' }
        ],
        items: [
          { name: 'keepScreenOn', signature: 'keepScreenOn(on = true)', summary: 'Keeps the screen on while the page is showing and asks again each time the page comes back. Call it from mouseReleased(): iOS Safari refuses the first request without a tap. Resolves true when the screen is being kept on, false when refused (it does not throw). keepScreenOn(false) lets the screen sleep. Joining a Share room calls it. p5-phone 1.16.0+.', tags: ['wake lock'] },
          { name: 'window.screenAwake', signature: 'if (window.screenAwake) { ... }', summary: 'True while the lock is held. False when the browser drops it (page hidden, low battery) until keepScreenOn() gets it back.', tags: ['wake lock', 'status'] },
          { name: 'navigator.wakeLock.request', signature: "wakeLock = await navigator.wakeLock.request('screen')", summary: 'Keeps the screen on while the page is visible and returns a WakeLockSentinel. Ask from mouseReleased(): iOS Safari refuses the first request without a tap, and a touch only counts once the finger lifts. Wrap it in try/catch, because power saving or a low battery can refuse it.', tags: ['wake lock', 'tap'] },
          { name: 'wakeLock.release', signature: 'await wakeLock.release()', summary: 'Lets the screen sleep again. A released sentinel cannot be reused; request a new one.', tags: ['wake lock'] },
          { name: 'wakeLock.released', signature: 'wakeLock !== null && !wakeLock.released', summary: 'released is true once the lock is gone, whether the sketch released it or the browser did. Check it in draw(), or listen for the release event.', tags: ['wake lock', 'status'] },
          { name: 'ask again on visibilitychange', signature: "document.addEventListener('visibilitychange', ...)", summary: 'The browser drops the lock whenever the page is hidden (another app, another tab, the side button). Request it again when document.visibilityState is visible. On iOS only the first request needs a tap.', tags: ['wake lock', 'callback'] },
          { name: 'support', signature: "'wakeLock' in navigator", summary: 'False without HTTPS or in older browsers. Chrome and Edge, Safari on iOS 16.4+ (Home Screen web apps from 18.4), Firefox 126+. Blocked in the p5.js Web Editor preview, whose iframe lacks allow="screen-wake-lock".', tags: ['wake lock', 'status'] }
        ]
      }
    ]
  },
  {
    id: 'status',
    title: 'Status Variables',
    description: 'Global flags and last-read values that sketches can check in draw().',
    items: [
      { name: 'permission flags', signature: 'window.sensorsEnabled, micEnabled, soundEnabled, speechEnabled, cameraEnabled, vibrationEnabled, torchEnabled, nfcEnabled, geoEnabled', summary: 'Boolean flags for the currently enabled hardware paths.', tags: ['status'] },
      { name: 'micOpen', signature: 'window.micOpen', summary: 'True only while the microphone stream is live. micEnabled only means the request ran: it is also true when the person denies the microphone.', tags: ['audio', 'status'] },
      { name: 'NFC state', signature: 'window.nfcStatus, nfcError, lastNfcMessage, lastNfcSerialNumber, lastNfcAlias, nfcTagAliases', summary: 'NFC diagnostic and tag alias state for sketches and debug screens.', tags: ['nfc', 'status'] },
      { name: 'GPS state', signature: 'window.geoStatus, geoError, lastGeoPosition', summary: 'GPS status string, latest error message, and most recent normalized position for sketches and debug screens.', tags: ['geo', 'status'] },
      { name: 'BLE state', signature: 'window.bleSupported, bleConnected, bleStatus, bleError, bleDeviceName, bleValues', summary: 'Web Bluetooth connection state and latest decoded characteristic values.', tags: ['ble', 'status'] },
      { name: 'Share state', signature: 'window.shareSupported, shareConnected, shareStatus, shareError, shareRoom, shareClientId, shareIsHost, shareKept, shareKeptUntil, shareQuiet, shared, me, guests', summary: 'PartyServer multi-user connection state and live shared objects. shareKept is true when the server keeps this room after the last phone leaves; shareKeptUntil is when the kept copy is deleted if nothing changes (ms), or 0. shareQuiet is true when the server agreed not to send this phone the other phones\' me changes.', tags: ['share', 'status'] }
    ]
  }
];
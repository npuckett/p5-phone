/*!
 * p5-phone v1.17.0
 * Simplified mobile hardware access for p5.js - handle sensors, microphone, touch, and browser gestures with ease
 * https://github.com/npuckett/p5-phone
 * 
 * Copyright (c) 2025 Nick Puckett
 * Released under the MIT License
 * https://opensource.org/licenses/MIT
 */

// ============================================= 
// P5-PHONE - Mobile Hardware Access for p5.js
// Clean API for enabling permissions in p5.js sketches
// =============================================

// Set up global error handling immediately when script loads
(function() {
  // Store original console methods before any overrides
  window._originalConsoleError = console.error;
  window._originalConsoleWarn = console.warn;
  
  // Only set up once
  if (window._debugErrorHandlersSet) return;
  window._debugErrorHandlersSet = true;
  
  // Initialize early error storage
  window._earlyErrors = window._earlyErrors || [];
  
  // Global error handler for JavaScript errors
  window.addEventListener('error', function(event) {
    const errorMsg = event.error?.message || event.message || 'Unknown error';
    const fileName = event.filename ? event.filename.split('/').pop() : 'unknown file';
    const line = event.lineno || 'unknown line';
    
    const fullError = `${errorMsg} (${fileName}:${line})`;
    
    console.error('🚨 Error caught:', fullError);
    if (event.error?.stack) {
      console.error('Stack:', event.error.stack);
    }
    
    // Store error for debug panel
    window._earlyErrors.push({
      type: 'error',
      message: 'JavaScript Error: ' + fullError,
      stack: event.error?.stack
    });
    
    // Auto-show debug panel when an error occurs (if SHOW_DEBUG is true)
    if (window.SHOW_DEBUG !== false && !window._debugVisible) {
      // Try to show debug panel automatically
      if (typeof showDebug === 'function') {
        showDebug();
      }
    }
    
    // If debug panel is already visible, show immediately
    if (window._debugVisible && typeof debugError === 'function') {
      debugError('JavaScript Error:', fullError);
      if (event.error?.stack) {
        debugError('Stack trace:', event.error.stack);
      }
    }
  });
  
  // Global handler for unhandled promise rejections
  window.addEventListener('unhandledrejection', function(event) {
    const errorMsg = event.reason?.message || event.reason || 'Unknown promise rejection';
    
    console.error('🚨 Promise rejection caught:', errorMsg);
    
    window._earlyErrors.push({
      type: 'error',
      message: 'Unhandled Promise Rejection: ' + errorMsg
    });
    
    if (window._debugVisible && typeof debugError === 'function') {
      debugError('Unhandled Promise Rejection:', errorMsg);
    }
  });
})();

// Global state flags
window.sensorsEnabled = false;
window.micEnabled = false;
window.soundEnabled = false;
window.gesturesLocked = false;
window.vibrationEnabled = false;
window.speechEnabled = false;
window.nfcEnabled = false;
window.cameraEnabled = false;
window.torchEnabled = false;
window.torchSupported = false;
window.torchActive = false;
window.torchError = '';
window.torchCapability = undefined;
window.nfcError = '';
window.nfcStatus = 'idle';
window.nfcTagAliases = {};
window.lastNfcMessage = null;
window.lastNfcSerialNumber = null;
window.lastNfcAlias = '';
window.bleSupported = false;
window.bleConnected = false;
window.bleStatus = 'idle';
window.bleError = '';
window.bleDeviceName = '';
window.bleValues = {};
window.shareSupported = false;
window.shareConnected = false;
window.shareStatus = 'idle'; // idle | connecting | connected | error | unsupported
window.shareError = '';
window.shareRoom = '';
window.shareClientId = '';
window.shareIsHost = false;
window.shareKept = false; // true when the server confirmed it keeps this room (the keep option)
window.shareKeptUntil = 0; // ms timestamp when the kept copy is deleted if nothing changes, or 0
window.shareQuiet = false; // true when the server confirmed it will not send other phones' me changes (the quiet option)
window.shareOwned = false; // true in a room that belongs to someone, such as a robot's
window.shareOwner = ''; // the id of that room's owner, or '' while it is not here. Only the owner can have it
window.shared = {};
window.me = {};
window.guests = [];
window.geoEnabled = false;
window.geoStatus = 'idle'; // idle | requesting-permission | active | permission-denied | unsupported | secure-context-required | error | stopped
window.geoError = '';
window.lastGeoPosition = null;

// Internal state
let _micInstance = null;

// window.micOpen: true only while the microphone stream is really live.
// window.micEnabled just means the request ran: p5.sound 0.3.x swallows a denied or
// missing microphone inside mic.start() (it only logs 'mic not open'), so a sketch
// cannot tell a refused microphone from silence with micEnabled alone. A getter
// rather than a polled flag, so it also drops to false when the stream ends.
function _isMicOpen(m) {
  if (!m) return false;
  // p5.sound 0.3.x: Tone.UserMedia reports 'started' only while its stream is active
  if (m.node && typeof m.node.state === 'string') return m.node.state === 'started';
  // Legacy p5.sound (p5.js 1.x): the MediaStream is only set once getUserMedia resolves
  return !!(m.stream && m.stream.active);
}
Object.defineProperty(window, 'micOpen', {
  configurable: true,
  get: function() {
    return _isMicOpen(_micInstance || (typeof mic !== 'undefined' ? mic : null));
  }
});

// Audio unlock. A phone only starts Web Audio inside a tap, so every activation UI that
// asks for sound or the microphone calls _unlockAudioInGesture() before its first
// await (an await on the iOS motion prompt ends the tap). It starts every audio context
// p5-phone can find: p5.sound's, Tone.js's, and any the sketch made with
// new AudioContext() (smplr and the like), which p5-phone sees because it wraps the
// constructor when it loads. After that first tap, any later touch, click or key
// resumes audio the phone put to sleep, unless the sketch paused it on purpose.
const _audioContexts = new Set(); // contexts made after p5-phone loaded
let _audioHeldBySketch = false; // the last suspend()/resume() call was a suspend()
let _audioWakeBound = false;

(function _trackAudioContexts() {
  const NativeAudioContext = window.AudioContext;
  if (window._p5phoneAudioTracked || typeof NativeAudioContext !== 'function' || typeof Proxy !== 'function') return;
  window._p5phoneAudioTracked = true;

  const TrackedAudioContext = new Proxy(NativeAudioContext, {
    construct(target, args, newTarget) {
      // Plain `new AudioContext()` constructs the native class exactly as before;
      // a subclass (class X extends AudioContext) keeps its own prototype.
      const context = Reflect.construct(target, args, newTarget === TrackedAudioContext ? target : newTarget);
      _audioContexts.add(context);
      return context;
    }
  });
  window.AudioContext = TrackedAudioContext;

  // p5.sound's userStopAudio(), Tone.js and raw contexts all end in these native calls.
  const proto = NativeAudioContext.prototype;
  const nativeSuspend = proto.suspend;
  const nativeResume = proto.resume;
  if (typeof nativeSuspend !== 'function' || typeof nativeResume !== 'function') return;
  proto.suspend = function() {
    _audioHeldBySketch = true;
    return nativeSuspend.apply(this, arguments);
  };
  proto.resume = function() {
    _audioHeldBySketch = false;
    return nativeResume.apply(this, arguments);
  };
})();

function _resumeAudioContext(context) {
  if (!context || typeof context.resume !== 'function') return;
  if (context.state === 'running' || context.state === 'closed') return;
  try {
    const result = context.resume();
    if (result && typeof result.catch === 'function') result.catch(function() {});
  } catch (error) {
    // 'interrupted' (iOS) can refuse until the interruption ends; the next touch retries
  }
}

function _resumeAllAudio() {
  // p5.sound, legacy and 0.3.x. In 0.3.x this also creates the context now, inside the
  // tap, when the sketch has not made a p5.sound object yet.
  if (typeof getAudioContext === 'function') {
    try { _resumeAudioContext(getAudioContext()); } catch (error) { /* p5.sound not ready */ }
  }
  // Tone.js loaded on its own (p5.sound 0.3.x bundles its Tone.js privately)
  if (window.Tone && typeof window.Tone.start === 'function') {
    try {
      const toneContext = typeof window.Tone.getContext === 'function' ? window.Tone.getContext() : null;
      if (!toneContext || toneContext.state !== 'running') {
        const started = window.Tone.start();
        if (started && typeof started.catch === 'function') started.catch(function() {});
      }
    } catch (error) { /* Tone.js not ready */ }
  }
  for (const context of _audioContexts) {
    if (context.state === 'closed') {
      _audioContexts.delete(context);
    } else {
      _resumeAudioContext(context);
    }
  }
}

function _wakeAudio() {
  if (_audioHeldBySketch || document.visibilityState === 'hidden') return;
  _resumeAllAudio();
}

// Synchronous on purpose: call it before the first await in an activation handler.
function _unlockAudioInGesture() {
  if (typeof userStartAudio === 'function') {
    try {
      const started = userStartAudio();
      if (started && typeof started.catch === 'function') started.catch(function() {});
    } catch (error) { /* p5.sound not ready */ }
  }
  _resumeAllAudio();

  if (!_audioWakeBound) {
    _audioWakeBound = true;
    // touchend, not touchstart: iOS only starts audio on the end of a touch
    for (const type of ['touchend', 'mousedown', 'keydown']) {
      window.addEventListener(type, _wakeAudio, { capture: true, passive: true });
    }
  }
}

// Since Chrome 153, Chrome suspends a frame's motion sensors unless that frame (or one of
// the same origin) is the focused frame, and resumes them only when an element in the
// newly focused frame takes focus. Keyboard events also only reach the focused frame.
// The p5.js Web Editor runs the sketch in a cross-origin iframe, and a press never moves
// focus there: the permission UIs cancel their touchend and pointerup, and lockGestures()
// makes p5 cancel every press. So focus the canvas from the press instead.
// A top-level page (GitHub Pages) always has focus and is left alone, and so is an element
// the sketch focused itself (an input). Synchronous on purpose, like _unlockAudioInGesture().
function _focusSketchFrame() {
  let inFrame;
  try {
    inFrame = window.top !== window.self;
  } catch (error) {
    inFrame = true;
  }
  if (!inFrame) return;
  const active = document.activeElement;
  if (document.hasFocus() && active && active !== document.body) return;
  const canvas = document.querySelector('canvas');
  try {
    if (!canvas) {
      window.focus();
      return;
    }
    // tabindex -1: focusable from script, still out of the Tab order
    if (!canvas.hasAttribute('tabindex')) canvas.setAttribute('tabindex', '-1');
    canvas.focus({ preventScroll: true, focusVisible: false });
  } catch (error) { /* focus is best effort */ }
}

// In an iframe, every tap or click on the sketch focuses it: the permission taps, and any
// later press after focus moved out (to the editor's code, say). Capture phase, so it runs
// before handlers that cancel the press. A press on an input the sketch made still focuses
// the input: on a touch, the browser moves focus there after this; with a mouse it already has.
(function _focusSketchOnPress() {
  let inFrame;
  try {
    inFrame = window.top !== window.self;
  } catch (error) {
    inFrame = true;
  }
  if (!inFrame || window._p5phoneFocusOnPress) return;
  window._p5phoneFocusOnPress = true;
  window.addEventListener('pointerup', function() { _focusSketchFrame(); }, { capture: true, passive: true });
})();

// The site a camera or microphone permission belongs to. In an iframe the browser asks
// for, and remembers, the top page's permission: in the p5.js Web Editor that is
// editor.p5js.org, shared by every sketch there.
function _permissionSite() {
  try {
    const ancestors = window.location.ancestorOrigins;
    const origin = ancestors && ancestors.length ? ancestors[ancestors.length - 1] : window.location.origin;
    return new URL(origin).host;
  } catch (error) {
    return '';
  }
}

// A refused camera or microphone request, as something a person can act on. Chrome
// gives "Permission denied" when the site is blocked or under embargo (after 3 dismissed
// or 4 unanswered prompts, for 7 days), and then it does not ask at all.
function _mediaPermissionMessage(device, error) {
  const raw = error && error.message ? error.message : String(error);
  if (!error || error.name !== 'NotAllowedError') return raw;
  if (/by system/i.test(raw)) {
    return `The phone does not let the browser use the ${device} (${raw}). Allow the ${device} for the browser in the phone's settings, then reload.`;
  }
  if (/dismissed/i.test(raw)) {
    return `The ${device} prompt was closed without an answer (${raw}). Reload, tap to start, and choose Allow.`;
  }
  const site = _permissionSite() || 'this site';
  const editor = /(^|\.)p5js\.org$/.test(site) ? ' That one setting covers every sketch in the p5.js Web Editor.' : '';
  return `The ${device} is blocked for ${site} (${raw}). If no prompt appeared, the browser is blocking it: ` +
    `open the site settings next to the address (Android Chrome: the icon left of the address, then Permissions; ` +
    `iPhone Safari: aA, then Website Settings), allow the ${device} or reset permissions, then reload.${editor}`;
}

// Speech is left out: recognition does not use Web Audio, and in p5.sound 0.3.x the
// unlock would create an audio context that runs alongside the recognizer.
function _isAudioPermission(permission) {
  return permission === 'mic' || permission === 'sound';
}

let _nfcReader = null;
let _nfcAbortController = null;
let _geoWatchId = null;
// Coarse-by-default (battery-friendly, fast fix). Sketches opt into real GPS via
// setGeoOptions({ enableHighAccuracy: true }) BEFORE calling enableGeo*.
let _geoOpts = { enableHighAccuracy: false, timeout: 30000, maximumAge: 0 };
let _torchStream = null;
let _torchTrack = null;
let _torchVideo = null;
let _bleDevice = null;
let _bleServer = null;
let _bleChars = {};
let _bleProfile = null;
let _bleReconnectTimer = null;
let _bleReconnectAttempt = 0;
let _bleReconnectStopped = false;
let _bleNotifyHandlers = {};
const _BLE_RECONNECT_DELAYS = [1500, 3000, 6000, 12000];
const _BLE_DEFAULT_SERVICE_UUID = '19b10000-e8f2-537e-4f6c-d104768a1214';
const _BLE_VALID_TYPES = new Set([
  'bool', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32',
  'float', 'double', 'string', 'bytes'
]);

// Share (PartyServer multi-user) internals
// v2: 'batch' messages, and the worker echoes shared patches to their sender.
const _SHARE_PROTOCOL_VERSION = 2;
const _SHARE_RECONNECT_DELAYS = [1500, 3000, 6000, 12000];
// Changes are batched and sent at most this often (ms). A drag that writes me.x and
// me.y every frame is then ~20 messages/s per phone instead of ~120, which keeps a
// class inside the Cloudflare free tier (2M incoming WebSocket messages/day).
const _SHARE_DEFAULT_SEND_INTERVAL = 50;
let _shareProfile = null;
let _shareSocket = null;
let _shareReconnectTimer = null;
let _shareReconnectAttempt = 0;
let _shareReconnectStopped = false;
let _shareApplyingRemote = false;
let _shareSharedRoot = {};
let _shareMeRoot = {};
let _shareGuestsById = new Map();
let _shareReadySent = false;
let _shareOutbox = []; // queued {scope, path, value} ops, in order, not yet sent
let _shareFlushTimer = null;
let _sharePending = new Map(); // shared path -> my sent writes the worker has not echoed yet
let _shareHiddenClosed = false; // socket closed because the page was hidden
let _shareVisibilityBound = false;
let _shareKeptSeen = false; // a welcome said this room is kept (cleared by shareSetup)
let _shareDirect = false; // this server can send an event to one member (welcome.direct)
let _shareListeners = []; // shareOn() listeners: { name, fn }

const _gestureLockState = {
  locked: false,
  mode: null,
  target: null,
  listeners: [],
  historyTrapped: false,
  savedHandlers: {},
  appliedStyles: {}
};

function _resetGestureLockState() {
  _gestureLockState.locked = false;
  _gestureLockState.mode = null;
  _gestureLockState.target = null;
  _gestureLockState.listeners = [];
  _gestureLockState.historyTrapped = false;
  _gestureLockState.savedHandlers = {};
  _gestureLockState.appliedStyles = {};
}

function _addTrackedListener(node, type, handler, options) {
  node.addEventListener(type, handler, options);
  _gestureLockState.listeners.push({ node, type, handler, options });
}

function _isPermissionUIElement(target) {
  if (!target) return false;
  if (target.id === 'tapOverlay' ||
      target.closest('#tapOverlay') ||
      target.id === 'minimalOverlay' ||
      target.closest('#minimalOverlay') ||
      target.id === 'permissionButton' ||
      target.id === 'permissionStatus' ||
      target.closest('#permissionButton') ||
      target.closest('#permissionStatus')) {
    return true;
  }
  // Desktop QR panel close control.
  if (target.closest && target.closest('#p5phoneDesktopQr')) return true;
  return false;
}

// A text field, select, checkbox, slider or contenteditable element on the page (p5's
// createInput(), createSelect(), createCheckbox(), createSlider() ...), or a label for one.
// lockGestures() leaves presses on these alone: cancelling one keeps it from taking focus,
// so typing did nothing, and on a phone a checkbox or select did not respond.
function _isFormControl(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return target.isContentEditable === true ||
    target.closest('input, textarea, select, label') !== null;
}

// A form control or a button (p5's createButton(); inputs of type button and submit are
// form controls already). lockGestures() does not cancel a press on one. In p5.js 1.x a
// cancelled touchstart or touchend means the tap sends no click, so a createButton() never
// fired. Long-press on a button stays blocked; only form controls keep their context menu.
function _isPageControl(target) {
  return _isFormControl(target) ||
    (!!target && typeof target.closest === 'function' && target.closest('button') !== null);
}

// lockGestures() lets a second tap within 300 ms through on these, so the browser itself
// must not read it as a double-tap zoom: touch-action: manipulation keeps panning and
// pinch-zoom and drops double-tap zoom. :where() gives the rule no specificity, so the
// page's own touch-action rules still win. unlockGestures() removes it.
const _LOCKED_CONTROLS_STYLE_ID = 'p5phoneLockedControls';

function _addLockedControlsStyle() {
  if (document.getElementById(_LOCKED_CONTROLS_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = _LOCKED_CONTROLS_STYLE_ID;
  style.textContent =
    ':where(button, input, textarea, select, label, [contenteditable]) { touch-action: manipulation; }';
  document.head.appendChild(style);
}

function _removeLockedControlsStyle() {
  const style = document.getElementById(_LOCKED_CONTROLS_STYLE_ID);
  if (style) style.remove();
}

// p5.js version detection (1.x vs 2.x) — evaluated at call time, not script load
function _getP5MajorVersion() {
  return (typeof p5 !== 'undefined' && p5.VERSION)
    ? parseInt(p5.VERSION.split('.')[0], 10)
    : 1;
}
function _isP5v2Runtime() {
  return _getP5MajorVersion() >= 2;
}
if (typeof p5 === 'undefined') {
  console.warn('p5-phone: load p5.js before p5-phone.js for correct version detection and prototype hooks.');
}

// A computer with no tilt sensor still sends one deviceorientation event, with alpha,
// beta and gamma all null (Chrome on a laptop does on every page load). p5 copies those
// into rotationX/Y/Z through _fromDegrees(), which keeps null in angleMode(DEGREES), so
// every map() or round() on rotationX logs a p5.js warning, every frame. Drop the empty
// reading before p5 sees it: rotationX/Y/Z stay 0 until a real reading arrives. Added
// now, in the capture phase, so it runs before p5's listener (added when the sketch starts).
(function _ignoreEmptyOrientation() {
  if (window._p5phoneOrientationGuarded) return;
  window._p5phoneOrientationGuarded = true;
  window.addEventListener('deviceorientation', function(e) {
    if (e.alpha === null && e.beta === null && e.gamma === null) {
      e.stopImmediatePropagation();
    }
  }, true);
})();

// =========================================
// DEVICE DETECTION (mobile vs desktop)
// =========================================

/**
 * Best-effort mobile-device detection. Used to gate desktop-only dev helpers
 * like showDesktopQr() so they never appear on a phone. Combines pointer type,
 * touch capability, and user-agent signals. Evaluated lazily and cached.
 * @returns {boolean}
 */
function _isMobileDevice() {
  if (window._p5phoneIsMobileCached !== undefined) return window._p5phoneIsMobileCached;
  let mobile = false;
  try {
    const ua = (navigator.userAgent || '').toLowerCase();
    // Classic mobile UA tokens.
    if (/android|iphone|ipod|blackberry|iemobile|opera mini|mobile|windows phone/i.test(ua)) {
      mobile = true;
    }
    // iPadOS 13+ reports as Mac desktop UA but has touch.
    if (!mobile && /mac/i.test(ua) && navigator.maxTouchPoints > 1) {
      mobile = true;
    }
    // Coarse primary pointer (finger, not mouse).
    if (!mobile && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      mobile = true;
    }
    // Touch-only device with no fine pointer.
    if (!mobile && navigator.maxTouchPoints > 0 && window.matchMedia &&
        !window.matchMedia('(any-pointer: fine)').matches) {
      mobile = true;
    }
  } catch (e) {
    mobile = false;
  }
  window._p5phoneIsMobileCached = mobile;
  return mobile;
}

function _isDesktopDevice() {
  return !_isMobileDevice();
}

// =========================================
// DESKTOP QR — dev helper, desktop only
// =========================================

/**
 * Lazy-load qrcodejs (dqeefe/qrcodejs) from CDN, then render a QR pointing at
 * the current page into the given container element. Only ever called on
 * desktop, so mobile users never download the dependency.
 * @param {HTMLElement} container - element to render the QR into
 * @param {string} text - URL to encode
 * @param {number} size - pixel size of the QR
 * @param {function} [onFail] - called if the script cannot be loaded (CSP/offline)
 */
function _qrLazyLoadAndRender(container, text, size, onFail) {
  const QRCODE_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';

  const doRender = () => {
    if (typeof window.QRCode !== 'function') {
      if (onFail) onFail();
      return;
    }
    container.innerHTML = '';
    new window.QRCode(container, {
      text: text,
      width: size,
      height: size,
      colorDark: '#171717',
      colorLight: '#ffffff',
      correctLevel: window.QRCode.CorrectLevel ? window.QRCode.CorrectLevel.M : 0
    });
  };

  if (typeof window.QRCode !== 'function') {
    const script = document.createElement('script');
    script.src = QRCODE_SRC;
    script.async = true;
    script.onload = doRender;
    script.onerror = () => { if (onFail) onFail(); };
    document.head.appendChild(script);
  } else {
    doRender();
  }
}

let _qrState = null; // { panel, options } for the active desktop QR panel

/**
 * The Present link of a sketch running in the p5.js Web Editor, or null.
 * The editor runs a sketch from a blob: URL inside preview.p5js.org, which no
 * phone can open. It does put the editor page's path in <base href>
 * (https://preview.p5js.org/<user>/sketches/<id>/, or /full/<id>/ on a share
 * link) and its own origin in window.editorOrigin, so the link can be rebuilt
 * from those: https://editor.p5js.org/<user>/full/<id>. An unsaved sketch has
 * no id in its path, so it gets null.
 * @returns {string|null}
 */
function _webEditorShareUrl() {
  try {
    const base = new URL(document.baseURI);
    const editorOrigin = typeof window.editorOrigin === 'string' &&
      /^https?:\/\//.test(window.editorOrigin) ? window.editorOrigin.replace(/\/+$/, '') : '';
    if (!editorOrigin && !/(^|\.)p5js\.org$/.test(base.hostname)) return null;
    const m = base.pathname.match(/^\/(?:([^/]+)\/)?(?:sketches|full|embed)\/([^/]+)\/?$/);
    if (!m) return null;
    return (editorOrigin || 'https://editor.p5js.org') + '/' +
      (m[1] ? m[1] + '/' : '') + 'full/' + m[2];
  } catch (e) {
    return null;
  }
}

/**
 * The address a phone should open for this page. Normally location.href,
 * unchanged. A blob: page (the p5.js Web Editor) has no address a phone can
 * open, so it gets the Web Editor's Present link, or null if there is none.
 * @returns {string|null}
 */
function _desktopQrPageUrl() {
  const loc = window.location;
  if (!loc) return '';
  if (loc.protocol !== 'blob:') return loc.href;
  return _webEditorShareUrl();
}

/**
 * Show a floating QR code of the current page on DESKTOP ONLY.
 * On mobile this is a no-op (the QR would be useless — you're already on the
 * phone). Designed for the dev workflow of opening a sketch on desktop, then
 * scanning the QR to load it on a phone for testing.
 *
 * When Share has been configured via shareSetup(), the QR (and optionally the
 * address bar) include shareHost / room / app query params so phones join the
 * same PartyServer room without editing code. Opt out with { share: false }.
 *
 * In the p5.js Web Editor (where the sketch runs from a blob: URL) the QR
 * encodes the sketch's Present link, https://editor.p5js.org/<user>/full/<id>,
 * which shows the last saved version; an unsaved sketch shows no QR.
 *
 * @param {Object} [options]
 * @param {string} [options.url] - URL to encode (defaults to location.href, or the Web Editor Present link; then share params may be merged)
 * @param {boolean} [options.share] - include Share join params (default: true when shareSetup() has run)
 * @param {boolean} [options.updateLocation=true] - when share params are included, replaceState the address bar so Copy Link works
 * @param {'top-right'|'top-left'|'bottom-right'|'bottom-left'} [options.position='top-right']
 * @param {number} [options.size=180] - QR pixel size
 * @param {string} [options.label] - caption under the QR (defaults based on share mode)
 * @param {boolean} [options.closable=true] - show a dismiss × (remembers for the session)
 * @param {boolean} [options.rememberDismiss=true] - keep it hidden after closing this browser session
 */
function showDesktopQr(options = {}) {
  // Core rule: never appear on a phone.
  if (_isMobileDevice()) {
    console.log('p5-phone: showDesktopQr() is hidden on mobile.');
    return;
  }

  const includeShare = options.share === true ||
    (options.share !== false && _shareProfile && _shareProfile.host);
  const pageUrl = options.url ? null : _desktopQrPageUrl();
  if (!options.url && !pageUrl) {
    // A blob: page that is not a saved Web Editor sketch: no address a phone can open.
    console.log('p5-phone: showDesktopQr() has no address a phone can open. ' +
      'In the p5.js Web Editor, save the sketch and run it again.');
    return;
  }
  let url = options.url || pageUrl;
  // The Web Editor drops query strings before the sketch sees them, so there a
  // phone joins from the room and host set in shareSetup(), not from the link.
  const inWebEditor = !options.url && window.location && window.location.protocol === 'blob:';
  if (includeShare && _shareProfile && _shareProfile.host && !inWebEditor) {
    url = getShareJoinUrl(url);
    if (options.updateLocation !== false) {
      _shareUpdateLocationFromProfile();
    }
  }

  const position = options.position || 'top-right';
  const size = typeof options.size === 'number' ? options.size : 180;
  const defaultLabel = includeShare
    ? 'Scan to join this shared room'
    : 'Scan to open on your phone';
  const label = options.label != null ? options.label : defaultLabel;
  const closable = options.closable !== false;
  const rememberDismiss = options.rememberDismiss !== false;

  if (rememberDismiss && window.sessionStorage &&
      sessionStorage.getItem('p5phone_qr_dismissed') === '1') {
    return;
  }

  // Replace any existing panel.
  hideDesktopQr();

  const panel = document.createElement('div');
  panel.id = 'p5phoneDesktopQr';
  panel.setAttribute('data-p5phone-role', 'permission-ui');

  const pos = { 'top-right': ['16px', '16px', 'auto', 'auto'],
                'top-left':  ['16px', 'auto', 'auto', '16px'],
                'bottom-right': ['auto', '16px', '16px', 'auto'],
                'bottom-left':  ['auto', 'auto', '16px', '16px'] };
  const sides = pos[position] || pos['top-right'];
  panel.style.cssText = `
    position: fixed;
    top: ${sides[0]};
    right: ${sides[1]};
    bottom: ${sides[2]};
    left: ${sides[3]};
    z-index: 1000000;
    background: #ffffff;
    padding: 12px;
    border-radius: 10px;
    box-shadow: 0 8px 30px rgba(0,0,0,0.25);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    pointer-events: none;
    max-width: ${size + 32}px;
  `;

  if (closable) {
    const close = document.createElement('div');
    close.textContent = '×';
    close.style.cssText = `
      position: absolute;
      top: 2px;
      right: 8px;
      font-size: 20px;
      line-height: 1;
      color: #666;
      cursor: pointer;
      pointer-events: auto;
    `;
    close.title = 'Hide QR for this session';
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      hideDesktopQr();
      if (rememberDismiss && window.sessionStorage) {
        sessionStorage.setItem('p5phone_qr_dismissed', '1');
      }
    });
    panel.appendChild(close);
  }

  const qrBox = document.createElement('div');
  qrBox.style.cssText = `width: ${size}px; height: ${size}px;`;
  panel.appendChild(qrBox);

  if (label) {
    const caption = document.createElement('div');
    caption.textContent = label;
    caption.style.cssText = `
      margin-top: 8px;
      font-size: 11px;
      color: #444;
      text-align: center;
      max-width: ${size}px;
      overflow: hidden;
      text-overflow: ellipsis;
    `;
    panel.appendChild(caption);
  }

  document.body.appendChild(panel);
  _qrState = { panel, options: Object.assign({}, options, { url: url, share: includeShare }) };

  _qrLazyLoadAndRender(qrBox, url, size, () => {
    // CDN blocked (CSP/offline) — remove the empty panel and warn.
    console.warn('p5-phone: could not load qrcodejs (CSP or offline). showDesktopQr() needs network access on desktop.');
    hideDesktopQr();
  });
}

/**
 * Update the URL of an already-visible desktop QR panel. No-op on mobile or
 * when no panel is showing (in which case it creates one).
 * @param {string} url
 */
function setQrUrl(url) {
  if (_isMobileDevice()) return;
  const size = (_qrState && _qrState.options && _qrState.options.size) || 180;
  if (!_qrState || !_qrState.panel || !document.getElementById('p5phoneDesktopQr')) {
    showDesktopQr({ url: url });
    return;
  }
  const qrBox = _qrState.panel.querySelector('div');
  if (!qrBox) return;
  _qrLazyLoadAndRender(qrBox, url, size, () => {
    console.warn('p5-phone: could not refresh QR (qrcodejs unavailable).');
  });
}

/**
 * Remove the desktop QR panel if present.
 */
function hideDesktopQr() {
  const panel = document.getElementById('p5phoneDesktopQr');
  if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
  _qrState = null;
}

// =========================================
// PUBLIC API - CALL THESE FROM YOUR P5 SKETCH
// =========================================

/**
 * Lock mobile gestures to prevent browser interference
 * Call this in your setup() function
 * @param {Object} [options]
 * @param {'fullscreen'|'embedded'} [options.mode='fullscreen']
 * @param {HTMLElement} [options.element] - Canvas or container for embedded mode
 * @param {boolean} [options.warnBeforeLeave=false]
 * @param {boolean} [options.trapHistory] - Defaults to true in fullscreen mode
 */
function lockGestures(options = {}) {
  if (window.gesturesLocked) {
    unlockGestures();
  }

  const mode = options.mode === 'embedded' ? 'embedded' : 'fullscreen';
  const warnBeforeLeave = options.warnBeforeLeave === true;
  const trapHistory = options.trapHistory !== undefined
    ? options.trapHistory
    : mode === 'fullscreen';

  let target = options.element || null;
  if (mode === 'embedded') {
    if (!target) {
      target = document.querySelector('canvas');
    }
    if (!target) {
      console.warn('p5-phone: lockGestures embedded mode requires a canvas element. Falling back to document.');
      target = document;
    }
  }

  console.log(`🔒 Locking mobile gestures (${mode})...`);

  _gestureLockState.locked = true;
  _gestureLockState.mode = mode;
  _gestureLockState.target = target;

  if (mode === 'embedded') {
    _lockGesturesEmbedded(target);
  } else {
    _lockGesturesFullscreen({ warnBeforeLeave, trapHistory });
  }
  _addLockedControlsStyle();

  _initializeP5TouchOverrides();
  window.gesturesLocked = true;
  console.log('✅ Mobile gestures locked');
}

/**
 * Remove gesture blocking listeners and restore saved handlers
 */
function unlockGestures() {
  if (!_gestureLockState.locked && !window.gesturesLocked) return;

  _gestureLockState.listeners.forEach(({ node, type, handler, options }) => {
    node.removeEventListener(type, handler, options);
  });

  if (_gestureLockState.savedHandlers.onpopstate !== undefined) {
    window.onpopstate = _gestureLockState.savedHandlers.onpopstate;
  }

  if (_gestureLockState.savedHandlers.oncontextmenu !== undefined) {
    window.oncontextmenu = _gestureLockState.savedHandlers.oncontextmenu;
  }

  const saved = _gestureLockState.savedHandlers.p5Callbacks || {};
  if (saved.mousePressed !== undefined) window.mousePressed = saved.mousePressed;
  if (saved.mouseDragged !== undefined) window.mouseDragged = saved.mouseDragged;
  if (saved.mouseReleased !== undefined) window.mouseReleased = saved.mouseReleased;
  if (saved.touchStarted !== undefined) window.touchStarted = saved.touchStarted;
  if (saved.touchMoved !== undefined) window.touchMoved = saved.touchMoved;
  if (saved.touchEnded !== undefined) window.touchEnded = saved.touchEnded;

  if (_gestureLockState.target && _gestureLockState.appliedStyles.touchAction !== undefined) {
    _gestureLockState.target.style.touchAction = _gestureLockState.appliedStyles.touchAction;
  }
  _removeLockedControlsStyle();

  _resetGestureLockState();
  window.gesturesLocked = false;
  console.log('🔓 Mobile gestures unlocked');
}

/**
 * Enable gyroscope with a button interface
 * Creates a start button that user must click
 */
function enableGyroButton(buttonText = 'ENABLE MOTION SENSORS', statusText = 'Requesting motion sensors...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestMotionPermissions();
    console.log('✅ Gyroscope enabled via button');
  });
}

/**
 * Enable gyroscope with tap-to-start
 * User taps anywhere on screen to enable
 */
function enableGyroTap(message = 'Tap screen to enable motion sensors') {
  _createTapToEnable(message, async () => {
    await _requestMotionPermissions();
    console.log('✅ Gyroscope enabled via tap');
  });
}

/**
 * Enable microphone with a button interface
 * Creates a start button that user must click
 */
function enableMicButton(buttonText = 'ENABLE MICROPHONE', statusText = 'Requesting microphone access...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestMicrophonePermissions();
    console.log('✅ Microphone enabled via button');
  });
}

/**
 * Enable microphone with tap-to-start
 * User taps anywhere on screen to enable
 */
function enableMicTap(message = 'Tap screen to enable microphone') {
  _createTapToEnable(message, async () => {
    await _requestMicrophonePermissions();
    console.log('✅ Microphone enabled via tap');
  });
}

/**
 * Enable sound output with a button interface
 * Creates a start button that user must click
 * Use this for playing sounds without needing microphone input
 */
function enableSoundButton(buttonText = 'ENABLE SOUND', statusText = 'Enabling audio...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestSoundOutput();
    console.log('✅ Sound output enabled via button');
  });
}

/**
 * Enable sound output with tap-to-start
 * User taps anywhere on screen to enable
 * Use this for playing sounds without needing microphone input
 */
function enableSoundTap(message = 'Tap screen to enable sound') {
  _createTapToEnable(message, async () => {
    await _requestSoundOutput();
    console.log('✅ Sound output enabled via tap');
  });
}

/**
 * Enable speech recognition with tap-to-start
 * User taps anywhere on screen to enable
 * IMPORTANT: This does NOT create a p5.AudioIn object
 * Only activates audio context for Web Speech API
 * You must create your own p5.SpeechRec object after this
 */
function enableSpeechTap(message = 'Tap to enable speech recognition') {
  _createTapToEnable(message, async () => {
    await _requestSpeechPermission();
    console.log('✅ Speech recognition enabled via tap');
  });
}

/**
 * Enable speech recognition with a button interface
 * Creates a start button that user must click
 * IMPORTANT: This does NOT create a p5.AudioIn object
 * Only activates audio context for Web Speech API
 * You must create your own p5.SpeechRec object after this
 */
function enableSpeechButton(buttonText = 'ENABLE SPEECH RECOGNITION', statusText = 'Enabling speech recognition...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestSpeechPermission();
    console.log('✅ Speech recognition enabled via button');
  });
}

/**
 * Enable vibration motor with a button interface
 * Creates a start button that user must click
 * Note: Vibration API is supported on Android, but not iOS
 */
function enableVibrationButton(buttonText = 'ENABLE VIBRATION', statusText = 'Enabling vibration...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestVibrationPermission();
    console.log('✅ Vibration enabled via button');
  });
}

/**
 * Enable vibration motor with tap-to-start
 * User taps anywhere on screen to enable
 * Note: Vibration API is supported on Android, but not iOS
 */
function enableVibrationTap(message = 'Tap screen to enable vibration') {
  _createTapToEnable(message, async () => {
    await _requestVibrationPermission();
    console.log('✅ Vibration enabled via tap');
  });
}

/**
 * Enable camera torch/flashlight with a button interface.
 * Starts the rear camera stream required for torch control.
 * Note: Torch works on iPhone (iOS 17.4+) and Android Chrome, and requires HTTPS.
 */
function enableTorchButton(buttonText = 'ENABLE FLASHLIGHT', statusText = 'Starting flashlight...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestTorchPermission();
    console.log('✅ Torch enabled via button');
  });
}

/**
 * Enable camera torch/flashlight with tap-to-start.
 * Starts the rear camera stream required for torch control.
 */
function enableTorchTap(message = 'Tap screen to enable flashlight') {
  _createTapToEnable(message, async () => {
    await _requestTorchPermission();
    console.log('✅ Torch enabled via tap');
  });
}

const enableFlashlightButton = enableTorchButton;
const enableFlashlightTap = enableTorchTap;

/**
 * Enable NFC tag reading with a button interface
 * Creates a start button that user must click
 * Note: Web NFC is supported on Android Chrome 89+ only, not iOS
 */
function enableNfcButton(buttonText = 'ENABLE NFC', statusText = 'Enabling NFC...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestNfcPermission();
    console.log('✅ NFC enabled via button');
  });
}

/**
 * Enable NFC tag reading with tap-to-start
 * User taps anywhere on screen to enable
 * Note: Web NFC is supported on Android Chrome 89+ only, not iOS
 */
function enableNfcTap(message = 'Tap screen to enable NFC') {
  _createTapToEnable(message, async () => {
    await _requestNfcPermission();
    console.log('✅ NFC enabled via tap');
  });
}

/**
 * Enable GPS/geolocation with a button interface
 * Creates a start button that user must click
 * Works on iOS Safari and Android Chrome (HTTPS required)
 */
function enableGeoButton(buttonText = 'ENABLE LOCATION', statusText = 'Enabling GPS...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestGeoPermission();
    console.log('✅ GPS enabled via button');
  });
}

/**
 * Enable GPS/geolocation with tap-to-start
 * User taps anywhere on screen to enable
 * Works on iOS Safari and Android Chrome (HTTPS required)
 */
function enableGeoTap(message = 'Tap screen to enable GPS') {
  _createTapToEnable(message, async () => {
    await _requestGeoPermission();
    console.log('✅ GPS enabled via tap');
  });
}

/**
 * Enable both motion sensors and microphone with a button interface
 * Creates a start button that user must click to enable both
 */
function enableAllButton(buttonText = 'ENABLE MOTION & MICROPHONE', statusText = 'Requesting permissions...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestPermissionsCore(['sensors', 'mic']); // starts audio before the motion prompt
    _notifySketchReady();
    console.log('✅ Motion sensors and microphone enabled via button');
  });
}

/**
 * Enable both motion sensors and microphone with tap-to-start
 * User taps anywhere on screen to enable both
 */
function enableAllTap(message = 'Tap screen to enable motion sensors & microphone') {
  _createTapToEnable(message, async () => {
    await _requestPermissionsCore(['sensors', 'mic']); // starts audio before the motion prompt
    _notifySketchReady();
    console.log('✅ Motion sensors and microphone enabled via tap');
  });
}

/**
 * Enable any combination of hardware permissions with tap-to-start.
 * @param {string|string[]} permissions - e.g. ['sensors', 'mic', 'camera']
 * @param {string} message - Tap overlay message
 */
function enablePermissionsTap(permissions, message = 'Tap screen to enable hardware') {
  _createTapToEnable(message, async () => {
    const enabledPermissions = await _requestPermissionsCore(permissions);
    _notifySketchReady();
    console.log('Hardware permissions enabled via tap:', enabledPermissions);
  });
}

/**
 * Enable any combination of hardware permissions with a button interface.
 * @param {string|string[]} permissions - e.g. ['sensors', 'mic', 'camera']
 * @param {string} buttonText - Button label
 * @param {string} statusText - Status text shown while enabling
 */
function enablePermissionsButton(permissions, buttonText = 'ENABLE HARDWARE', statusText = 'Requesting permissions...') {
  _createPermissionButton(buttonText, statusText, async () => {
    const enabledPermissions = await _requestPermissionsCore(permissions);
    _notifySketchReady();
    console.log('Hardware permissions enabled via button:', enabledPermissions);
  });
}

// =========================================
// CANVAS-FIRST-TOUCH — enableXxxCanvas()
// Permissions fire on the user's first touch/click on the p5 canvas.
// No overlay or button. Closest thing to "automatic".
// =========================================

/**
 * Enable gyroscope on first canvas touch
 * @param {string|null} message - Optional hint text shown on canvas
 */
function enableGyroCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestMotionPermissions();
    console.log('✅ Gyroscope enabled via canvas touch');
  });
}

/**
 * Enable microphone on first canvas touch
 */
function enableMicCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestMicrophonePermissions();
    console.log('✅ Microphone enabled via canvas touch');
  });
}

/**
 * Enable sound output on first canvas touch
 */
function enableSoundCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestSoundOutput();
    console.log('✅ Sound output enabled via canvas touch');
  });
}

/**
 * Enable speech recognition on first canvas touch
 */
function enableSpeechCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestSpeechPermission();
    console.log('✅ Speech recognition enabled via canvas touch');
  });
}

/**
 * Enable vibration on first canvas touch
 */
function enableVibrationCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestVibrationPermission();
    console.log('✅ Vibration enabled via canvas touch');
  });
}

/**
 * Enable torch/flashlight on first canvas touch
 */
function enableTorchCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestTorchPermission();
    console.log('✅ Torch enabled via canvas touch');
  });
}

const enableFlashlightCanvas = enableTorchCanvas;

/**
 * Enable NFC on first canvas touch
 */
function enableNfcCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestNfcPermission();
    console.log('✅ NFC enabled via canvas touch');
  });
}

/**
 * Enable GPS/geolocation on first canvas touch
 */
function enableGeoCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestGeoPermission();
    console.log('✅ GPS enabled via canvas touch');
  });
}

/**
 * Enable both motion sensors and microphone on first canvas touch
 */
function enableAllCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestPermissionsCore(['sensors', 'mic']); // starts audio before the motion prompt
    _notifySketchReady();
    console.log('✅ Motion sensors and microphone enabled via canvas touch');
  });
}

/**
 * Enable camera on first canvas touch
 */
function enableCameraCanvas(message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    await _requestCameraPermission();
    console.log('✅ Camera enabled via canvas touch');
  });
}

/**
 * Enable any combination of hardware permissions on first canvas touch.
 */
function enablePermissionsCanvas(permissions, message = 'Touch to start') {
  _createCanvasToEnable(message, async () => {
    const enabledPermissions = await _requestPermissionsCore(permissions);
    _notifySketchReady();
    console.log('Hardware permissions enabled via canvas touch:', enabledPermissions);
  });
}

// =========================================
// BANNER UI — enableXxxBanner()
// A slim notification bar at the top or bottom of the screen.
// =========================================

/**
 * Enable gyroscope with a banner notification
 * @param {string} message - Banner text
 * @param {string} position - 'top' or 'bottom' (default: 'top')
 */
function enableGyroBanner(message = 'Tap to enable motion sensors', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestMotionPermissions();
    console.log('✅ Gyroscope enabled via banner');
  });
}

function enableMicBanner(message = 'Tap to enable microphone', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestMicrophonePermissions();
    console.log('✅ Microphone enabled via banner');
  });
}

function enableSoundBanner(message = 'Tap to enable sound', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestSoundOutput();
    console.log('✅ Sound output enabled via banner');
  });
}

function enableSpeechBanner(message = 'Tap to enable speech recognition', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestSpeechPermission();
    console.log('✅ Speech recognition enabled via banner');
  });
}

function enableVibrationBanner(message = 'Tap to enable vibration', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestVibrationPermission();
    console.log('✅ Vibration enabled via banner');
  });
}

function enableTorchBanner(message = 'Tap to enable flashlight', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestTorchPermission();
    console.log('✅ Torch enabled via banner');
  });
}

const enableFlashlightBanner = enableTorchBanner;

function enableNfcBanner(message = 'Tap to enable NFC', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestNfcPermission();
    console.log('✅ NFC enabled via banner');
  });
}

function enableGeoBanner(message = 'Tap to enable GPS', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestGeoPermission();
    console.log('✅ GPS enabled via banner');
  });
}

function enableAllBanner(message = 'Tap to enable sensors & microphone', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestPermissionsCore(['sensors', 'mic']); // starts audio before the motion prompt
    _notifySketchReady();
    console.log('✅ Motion sensors and microphone enabled via banner');
  });
}

function enableCameraBanner(message = 'Tap to enable camera', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    await _requestCameraPermission();
    console.log('✅ Camera enabled via banner');
  });
}

function enablePermissionsBanner(permissions, message = 'Tap to enable hardware', position = 'top') {
  _createBannerToEnable(message, position, async () => {
    const enabledPermissions = await _requestPermissionsCore(permissions);
    _notifySketchReady();
    console.log('Hardware permissions enabled via banner:', enabledPermissions);
  });
}

// =========================================
// MINIMAL UI — enableXxxMinimal()
// A bare semi-transparent full-screen overlay with an optional radiating
// circular icon. Less chrome than the Tap frosted message box.
// Call forms:
//   enableXxxMinimal(message)
//   enableXxxMinimal({ color, opacity, icon, iconColor, iconSize, message })
//   enableXxxMinimal(message, { opacity, icon, ... })
// =========================================

/**
 * Enable gyroscope with the minimal overlay
 * @param {string|Object} [messageOrOpts] - Message string or options object
 * @param {Object} [options] - { color, opacity, icon, iconColor, iconSize }
 */
function enableGyroMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestMotionPermissions();
    console.log('✅ Gyroscope enabled via minimal overlay');
  });
}

function enableMicMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestMicrophonePermissions();
    console.log('✅ Microphone enabled via minimal overlay');
  });
}

function enableSoundMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestSoundOutput();
    console.log('✅ Sound output enabled via minimal overlay');
  });
}

function enableSpeechMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestSpeechPermission();
    console.log('✅ Speech recognition enabled via minimal overlay');
  });
}

function enableVibrationMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestVibrationPermission();
    console.log('✅ Vibration enabled via minimal overlay');
  });
}

function enableTorchMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestTorchPermission();
    console.log('✅ Torch enabled via minimal overlay');
  });
}

const enableFlashlightMinimal = enableTorchMinimal;

function enableNfcMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestNfcPermission();
    console.log('✅ NFC enabled via minimal overlay');
  });
}

function enableGeoMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestGeoPermission();
    console.log('✅ GPS enabled via minimal overlay');
  });
}

function enableAllMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestPermissionsCore(['sensors', 'mic']); // starts audio before the motion prompt
    _notifySketchReady();
    console.log('✅ Motion sensors and microphone enabled via minimal overlay');
  });
}

function enableCameraMinimal(messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    await _requestCameraPermission();
    console.log('✅ Camera enabled via minimal overlay');
  });
}

function enableBleMinimal(options = {}) {
  const message = options.label || options.message;
  _createMinimalToEnable(message, options, () => {
    _bleConnectFromUI('minimal');
  });
}

/**
 * Enable any combination of hardware permissions with the minimal overlay.
 * @param {string|string[]} permissions - e.g. ['sensors', 'mic', 'camera']
 * @param {string|Object} [messageOrOpts] - Message string or options object
 * @param {Object} [options] - { color, opacity, icon, iconColor, iconSize }
 */
function enablePermissionsMinimal(permissions, messageOrOpts, options) {
  _createMinimalToEnable(messageOrOpts, options, async () => {
    const enabledPermissions = await _requestPermissionsCore(permissions);
    _notifySketchReady();
    console.log('Hardware permissions enabled via minimal overlay:', enabledPermissions);
  });
}

// =========================================
// CUSTOM ELEMENT BINDING — enableXxxOn()
// Attach permission trigger to any existing DOM element.
// =========================================

/**
 * Enable gyroscope when a custom DOM element is clicked/tapped
 * @param {string} selector - CSS selector (e.g., '#my-button', '.start-btn')
 */
function enableGyroOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestMotionPermissions();
    console.log('✅ Gyroscope enabled via custom element');
  });
}

function enableMicOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestMicrophonePermissions();
    console.log('✅ Microphone enabled via custom element');
  });
}

function enableSoundOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestSoundOutput();
    console.log('✅ Sound output enabled via custom element');
  });
}

function enableSpeechOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestSpeechPermission();
    console.log('✅ Speech recognition enabled via custom element');
  });
}

function enableVibrationOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestVibrationPermission();
    console.log('✅ Vibration enabled via custom element');
  });
}

function enableTorchOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestTorchPermission();
    console.log('✅ Torch enabled via custom element');
  });
}

const enableFlashlightOn = enableTorchOn;

function enableNfcOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestNfcPermission();
    console.log('✅ NFC enabled via custom element');
  });
}

function enableGeoOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestGeoPermission();
    console.log('✅ GPS enabled via custom element');
  });
}

function _bleConnectFromUI(source) {
  if (!_bleProfile) {
    debugWarn('Call bleSetup() in setup() before connecting.');
    return;
  }
  bleConnect().then(() => {
    console.log('✅ BLE connect initiated via ' + source);
  }).catch(() => {});
}

function enableBleButton(options = {}) {
  const label = options.label || 'Connect device';
  const status = options.statusText || 'Connecting...';
  _createPermissionButton(label, status, () => {
    _bleConnectFromUI('button');
  });
}

function enableBleTap(options = {}) {
  const message = options.label || options.message || 'Tap to connect Bluetooth device';
  _createTapToEnable(message, () => {
    _bleConnectFromUI('tap');
  });
}

function enableBleCanvas(options = {}) {
  const message = options.label || options.message || 'Touch to connect';
  _createCanvasToEnable(message, () => {
    _bleConnectFromUI('canvas');
  });
}

function enableBleBanner(options = {}) {
  const message = options.label || options.message || 'Tap to connect Bluetooth';
  const position = options.position || 'top';
  _createBannerToEnable(message, position, () => {
    _bleConnectFromUI('banner');
  });
}

function enableBleOn(selector) {
  _bindPermissionTo(selector, () => {
    _bleConnectFromUI('custom element');
  });
}

// enableShare*('Tap to join') works like the other enable* helpers; an options object
// ({ label, statusText, position, ... }) is also accepted.
function _shareUiOptions(options) {
  if (typeof options === 'string') return { label: options };
  return options && typeof options === 'object' ? options : {};
}

function _shareConnectFromUI(source) {
  if (!_shareProfile) {
    debugWarn('Call shareSetup() in setup() before connecting.');
    return;
  }
  shareConnect().then(() => {
    console.log('✅ Share connect initiated via ' + source);
  }).catch(() => {});
  // Like every other enable* helper, the join tap runs userSetupComplete().
  _notifySketchReady();
}

function enableShareButton(options = {}) {
  options = _shareUiOptions(options);
  const label = options.label || 'Join room';
  const status = options.statusText || 'Connecting...';
  _createPermissionButton(label, status, () => {
    _shareConnectFromUI('button');
  });
}

function enableShareTap(options = {}) {
  options = _shareUiOptions(options);
  const message = options.label || options.message || 'Tap to join shared room';
  _createTapToEnable(message, () => {
    _shareConnectFromUI('tap');
  });
}

function enableShareCanvas(options = {}) {
  options = _shareUiOptions(options);
  const message = options.label || options.message || 'Touch to join room';
  _createCanvasToEnable(message, () => {
    _shareConnectFromUI('canvas');
  });
}

function enableShareBanner(options = {}) {
  options = _shareUiOptions(options);
  const message = options.label || options.message || 'Tap to join shared room';
  const position = options.position || 'top';
  _createBannerToEnable(message, position, () => {
    _shareConnectFromUI('banner');
  });
}

function enableShareMinimal(options = {}) {
  options = _shareUiOptions(options);
  const message = options.label || options.message;
  _createMinimalToEnable(message, options, () => {
    _shareConnectFromUI('minimal');
  });
}

function enableShareOn(selector) {
  _bindPermissionTo(selector, () => {
    _shareConnectFromUI('custom element');
  });
}

function enableAllOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestPermissionsCore(['sensors', 'mic']); // starts audio before the motion prompt
    _notifySketchReady();
    console.log('✅ Motion sensors and microphone enabled via custom element');
  });
}

function enableCameraOn(selector) {
  _bindPermissionTo(selector, async () => {
    await _requestCameraPermission();
    console.log('✅ Camera enabled via custom element');
  });
}

function enablePermissionsOn(selector, permissions) {
  _bindPermissionTo(selector, async () => {
    const enabledPermissions = await _requestPermissionsCore(permissions);
    _notifySketchReady();
    console.log('Hardware permissions enabled via custom element:', enabledPermissions);
  });
}

/**
 * Trigger vibration on device
 * @param {number|number[]} pattern - Duration in ms or pattern array [vibrate, pause, vibrate, ...]
 * 
 * Examples:
 *   vibrate(200);              // Single 200ms vibration
 *   vibrate([100, 50, 100]);   // Pattern: vibrate 100ms, pause 50ms, vibrate 100ms
 * 
 * Note: Only works if vibrationEnabled is true and device supports vibration
 */
function vibrate(pattern) {
  if (!window.vibrationEnabled) {
    console.warn('⚠️ Vibration not enabled. Call enableVibrationTap() or enableVibrationButton() first.');
    return false;
  }
  
  if (!navigator.vibrate) {
    console.warn('⚠️ Vibration API not supported on this device');
    return false;
  }
  
  return navigator.vibrate(pattern);
}

/**
 * Stop any ongoing vibration
 */
function stopVibration() {
  if (navigator.vibrate) {
    navigator.vibrate(0);
  }
}

/**
 * Check whether the current torch stream reports controllable torch support.
 * Some Android browsers may not report support even when setTorch() works.
 */
function isTorchSupported() {
  return !!window.torchSupported;
}

/**
 * Set camera torch/flashlight state.
 * Starts a rear camera stream if one is not already active.
 * @param {boolean} enabled - true to turn on, false to turn off
 * @returns {Promise<boolean>} true when the browser accepts the torch request
 */
async function setTorch(enabled) {
  try {
    window.torchError = '';

    if (!_torchTrack || _torchTrack.readyState !== 'live') {
      await _requestTorchPermissionCore();
    }

    if (!_torchTrack || _torchTrack.readyState !== 'live') {
      window.torchError = 'No live rear camera track is available for torch control.';
      return false;
    }

    await _torchTrack.applyConstraints({ advanced: [{ torch: !!enabled }] });
    window.torchActive = !!enabled;
    _refreshTorchState();
    return true;
  } catch (error) {
    window.torchError = error && error.message ? error.message : String(error);
    console.warn('⚠️ Torch control failed:', error);
    if (_debugVisible) {
      debugWarn('Torch control failed: ' + window.torchError);
    }
    return false;
  }
}

function torchOn() {
  return setTorch(true);
}

function torchOff() {
  return setTorch(false);
}

function toggleTorch() {
  return setTorch(!window.torchActive);
}

const flashlightOn = torchOn;
const flashlightOff = torchOff;
const toggleFlashlight = toggleTorch;
const setFlashlight = setTorch;

/**
 * Turn the torch off and release the internal camera stream.
 */
async function stopTorch() {
  if (_torchTrack && _torchTrack.readyState === 'live') {
    try {
      await _torchTrack.applyConstraints({ advanced: [{ torch: false }] });
    } catch (error) {
      window.torchError = error && error.message ? error.message : String(error);
    }
  }

  if (_torchStream) {
    _torchStream.getTracks().forEach(track => track.stop());
  }

  if (_torchVideo) {
    _torchVideo.pause();
    _torchVideo.srcObject = null;
  }

  _torchStream = null;
  _torchTrack = null;
  _torchVideo = null;
  window.torchEnabled = false;
  window.torchSupported = false;
  window.torchActive = false;
  window.torchCapability = undefined;
}

const stopFlashlight = stopTorch;

/**
 * Stop NFC scanning
 */
function stopNfc() {
  if (_nfcAbortController) {
    _nfcAbortController.abort();
    _nfcAbortController = null;
  }
  _nfcReader = null;
  window.nfcEnabled = false;
  window.nfcStatus = 'stopped';
  console.log('NFC scanning stopped');
}

// =========================================
// GPS / GEOLOCATION (navigator.geolocation)
// Cross-platform (iOS Safari + Android Chrome). HTTPS required.
// Coarse-by-default; opt into real GPS via setGeoOptions({ enableHighAccuracy: true }).
// =========================================

/**
 * Stop GPS watch and release the position subscription.
 */
function stopGeo() {
  if (_geoWatchId !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    try { navigator.geolocation.clearWatch(_geoWatchId); } catch (e) { /* ignore */ }
  }
  _geoWatchId = null;
  window.geoEnabled = false;
  window.geoStatus = 'stopped';
  console.log('GPS watch stopped');
}

/**
 * Update GPS options. Call BEFORE enableGeo* for the options to apply.
 * Defaults: { enableHighAccuracy: false, timeout: 30000, maximumAge: 0 }
 * Set enableHighAccuracy: true for real GPS (~5-10m outdoors, slower cold start, more battery).
 */
function setGeoOptions(opts) {
  if (opts && typeof opts === 'object') {
    if (typeof opts.enableHighAccuracy === 'boolean') _geoOpts.enableHighAccuracy = opts.enableHighAccuracy;
    if (typeof opts.timeout === 'number') _geoOpts.timeout = opts.timeout;
    if (typeof opts.maximumAge === 'number') _geoOpts.maximumAge = opts.maximumAge;
  }
  return _geoOpts;
}

/**
 * Return the most recent normalized position synchronously, or null.
 * Read this in draw() — position updates arrive via the geoRead() callback.
 */
function getGeoPosition() {
  return window.lastGeoPosition;
}

/**
 * Great-circle distance between two lat/lon points (Haversine).
 * units: 'm' (meters, default), 'km', or 'mi'.
 * Assumes a spherical earth (error < 0.3% vs WGS84 — fine for creative use).
 */
function geoDistance(lat1, lon1, lat2, lon2, units) {
  const R = units === 'km' ? 6371 : (units === 'mi' ? 3959 : 6371000);
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Point-in-geofence test via ray casting (pnpoly).
 * polygon: array of { lat, lon } vertices (first vertex need not repeat).
 * point: { lat, lon }.
 * Planar approximation — accurate for typical geo-fence sizes.
 */
function geoInPolygon(polygon, point) {
  if (!Array.isArray(polygon) || polygon.length < 3 || !point) return false;
  const px = point.lon;
  const py = point.lat;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lon, yi = polygon[i].lat;
    const xj = polygon[j].lon, yj = polygon[j].lat;
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-15) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Normalize a GeolocationPosition DOM object into a plain object that sketches
 * can read synchronously and serialize safely.
 */
function _normalizeGeoPosition(position) {
  const c = position.coords;
  return {
    latitude: c.latitude,
    longitude: c.longitude,
    accuracy: c.accuracy,
    altitude: c.altitude,
    altitudeAccuracy: c.altitudeAccuracy,
    heading: c.heading,
    speed: c.speed,
    timestamp: position.timestamp
  };
}

function _handleGeoPosition(position) {
  const normalized = _normalizeGeoPosition(position);
  window.lastGeoPosition = normalized;
  window.geoStatus = 'active';
  window.geoError = '';
  window.geoEnabled = true;
  if (typeof geoRead === 'function') {
    try { geoRead(normalized); } catch (e) { console.error('geoRead callback error:', e); }
  }
  if (_debugVisible) {
    debug('GPS: ' + normalized.latitude.toFixed(5) + ', ' + normalized.longitude.toFixed(5) + ' ±' + Math.round(normalized.accuracy) + 'm');
  }
}

function _handleGeoError(error, isStream) {
  // PositionError.code: 1=PERMISSION_DENIED, 2=POSITION_UNAVAILABLE, 3=TIMEOUT
  if (error && error.code === 1) {
    window.geoStatus = 'permission-denied';
    window.geoError = 'Location permission denied. Check browser site settings and OS-level Location Services (iOS: Settings → Privacy & Security → Location Services → Safari; Android: Settings → Location).';
    if (_debugVisible) debugWarn('GPS permission denied');
  } else if (error && error.code === 3) {
    // Timeouts are often transient (cold start, indoor use). Don't flip to a hard
    // error status if the watch is already active and we have a last position.
    if (!window.lastGeoPosition) {
      window.geoStatus = 'error';
      window.geoError = 'GPS timeout. Cold start can take 5-30s — try again, preferably outdoors.';
    }
    if (_debugVisible) debugWarn('GPS timeout (cold start can take 5-30s)');
  } else {
    window.geoStatus = 'error';
    window.geoError = (error && error.message)
      ? 'Location unavailable: ' + error.message + '. Move outdoors or retry.'
      : 'Location unavailable. Move outdoors or retry.';
    if (_debugVisible) debugWarn('GPS error: ' + (error && error.message ? error.message : 'unavailable'));
  }
  if (error && error.code !== 3) {
    window.geoEnabled = false;
  }
  if (typeof onGeoError === 'function') {
    try { onGeoError(error); } catch (e) { console.error('onGeoError callback error:', e); }
  }
}

async function _requestGeoPermissionCore() {
  try {
    if (window.geoEnabled && _geoWatchId !== null) {
      return true;
    }
    window.geoError = '';

    // Secure context (HTTPS or localhost) is mandatory.
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      console.warn('⚠️ GPS requires HTTPS (or localhost). Blocked on insecure origins.');
      window.geoEnabled = false;
      window.geoStatus = 'secure-context-required';
      window.geoError = 'GPS requires HTTPS. Serve this sketch from an HTTPS URL, not plain HTTP.';
      if (_debugVisible) debugWarn('GPS requires HTTPS');
      return false;
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      console.warn('⚠️ Geolocation API not supported on this device/browser');
      window.geoEnabled = false;
      window.geoStatus = 'unsupported';
      window.geoError = 'Geolocation is not supported in this browser.';
      if (_debugVisible) debugWarn('Geolocation not supported');
      return false;
    }

    window.geoStatus = 'requesting-permission';

    // Trigger the permission prompt from this user gesture with a one-shot call.
    // More predictable across iOS/Android than relying on watchPosition to prompt.
    await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, _geoOpts);
    }).then(_handleGeoPosition, (err) => { throw err; });

    // Permission granted — start the continuous watch.
    _geoWatchId = navigator.geolocation.watchPosition(_handleGeoPosition, (err) => {
      _handleGeoError(err, true);
    }, _geoOpts);

    console.log('✅ GPS watch active');
    return true;

  } catch (error) {
    _handleGeoError(error, false);
    return false;
  }
}

function _normalizeNfcText(value) {
  return value == null ? '' : String(value).trim();
}

function _normalizeNfcTagId(serialNumber) {
  return _normalizeNfcText(serialNumber).toLowerCase();
}

function _nfcTextMatches(firstValue, secondValue) {
  const firstText = _normalizeNfcText(firstValue).toLowerCase();
  const secondText = _normalizeNfcText(secondValue).toLowerCase();
  return firstText !== '' && firstText === secondText;
}

/**
 * Give an NFC tag a human-friendly alias.
 * Pass an empty alias to remove the stored name for a tag.
 */
function setNfcTagAlias(serialNumber, alias) {
  const tagId = _normalizeNfcTagId(serialNumber);
  const tagAlias = _normalizeNfcText(alias);

  if (!tagId) {
    console.warn('p5-phone: setNfcTagAlias() needs an NFC serial number');
    return '';
  }

  if (!tagAlias) {
    delete window.nfcTagAliases[tagId];
  } else {
    window.nfcTagAliases[tagId] = tagAlias;
  }

  if (_normalizeNfcTagId(window.lastNfcSerialNumber) === tagId) {
    window.lastNfcAlias = tagAlias;
    if (window.lastNfcMessage) {
      window.lastNfcMessage.alias = tagAlias;
    }
  }

  return tagAlias;
}

/**
 * Get the human-friendly alias for an NFC tag serial number.
 */
function getNfcTagAlias(serialNumber = window.lastNfcSerialNumber) {
  const tagId = _normalizeNfcTagId(serialNumber);
  return tagId ? (window.nfcTagAliases[tagId] || '') : '';
}

/**
 * Check whether the most recently read NFC tag matches an alias or serial number.
 * Optionally pass a serial number from nfcRead(message, serialNumber) as the second argument.
 */
function isNfcTag(aliasOrSerialNumber, serialNumber = window.lastNfcSerialNumber) {
  const tagId = _normalizeNfcTagId(serialNumber);
  const targetText = _normalizeNfcText(aliasOrSerialNumber);

  if (!tagId || !targetText) {
    return false;
  }

  if (tagId === _normalizeNfcTagId(targetText)) {
    return true;
  }

  return _nfcTextMatches(getNfcTagAlias(serialNumber), targetText);
}

// =========================================
// INTERNAL PERMISSION HANDLERS
// =========================================

// Core permission logic (without notification) — used by combo functions
async function _requestMotionPermissionsCore() {
  _focusSketchFrame(); // before the first await, while the tap is still running
  try {
    // Request motion sensor permissions (iOS 13+)
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      
      const orientationPermission = await DeviceOrientationEvent.requestPermission();
      console.log('Orientation permission:', orientationPermission);
      
      if (typeof DeviceMotionEvent !== 'undefined' &&
          typeof DeviceMotionEvent.requestPermission === 'function') {
        const motionPermission = await DeviceMotionEvent.requestPermission();
        console.log('Motion permission:', motionPermission);
      }
    }
    
    window.sensorsEnabled = true;
    
  } catch (error) {
    console.error('Motion sensor permission error:', error);
    if (_debugVisible) {
      debugError('Motion sensor permission error:', error);
    }
    // Enable anyway for non-iOS devices (Android doesn't require requestPermission)
    window.sensorsEnabled = true;
  }
}

async function _requestMicrophonePermissionsCore() {
  try {
    _unlockAudioInGesture();

    // Start audio context for p5.sound
    if (typeof userStartAudio !== 'undefined') {
      await userStartAudio();
    }
    
    // If there's a global mic object, start it
    if (typeof mic !== 'undefined' && mic && mic.start) {
      // Legacy p5.sound reports failure through this callback; p5.sound 0.3.x ignores
      // the arguments and swallows the rejection, so check window.micOpen there.
      mic.start(undefined, function(err) {
        console.warn('p5-phone: microphone could not be opened (denied or no input device).', err);
        if (_debugVisible) {
          debugWarn('Microphone could not be opened:', err && err.message ? err.message : err);
        }
      });
      _micInstance = mic;
      // micEnabled means the request ran, not that access was granted. See window.micOpen.
      window.micEnabled = true;
    } else {
      console.warn('No microphone object found. Create one with: mic = new p5.AudioIn();');
    }
    
  } catch (error) {
    console.error('Microphone permission error:', error);
    if (_debugVisible) {
      debugError('Microphone permission error:', error);
    }
  }
}

async function _requestSoundOutputCore() {
  try {
    // p5.sound, Tone.js and the sketch's own audio contexts
    _unlockAudioInGesture();

    // Start audio context for p5.sound (enables sound playback)
    if (typeof userStartAudio !== 'undefined') {
      await userStartAudio();
    }
    
    window.soundEnabled = true;
    
  } catch (error) {
    console.error('Sound output error:', error);
    if (_debugVisible) {
      debugError('Sound output error:', error);
    }
    window.soundEnabled = true; // Enable anyway since no permission needed
  }
}

async function _requestSpeechPermissionCore() {
  try {
    // Start audio context for Web Speech API
    // DO NOT create or start p5.AudioIn - this would conflict with speech recognition
    if (typeof userStartAudio !== 'undefined') {
      await userStartAudio();
    }
    
    window.speechEnabled = true;
    
  } catch (error) {
    console.error('Speech permission error:', error);
    if (_debugVisible) {
      debugError('Speech permission error:', error);
    }
  }
}

async function _requestVibrationPermissionCore() {
  try {
    // Check if Vibration API is supported
    if (!navigator.vibrate) {
      console.warn('⚠️ Vibration API not supported on this device (likely iOS)');
      if (_debugVisible) {
        debugWarn('Vibration API not supported on this device');
      }
      window.vibrationEnabled = false;
      return;
    }
    
    // Test vibration with a short pulse
    const vibrateSuccess = navigator.vibrate(1);
    
    if (vibrateSuccess) {
      window.vibrationEnabled = true;
      console.log('✅ Vibration enabled');
    } else {
      console.warn('⚠️ Vibration API available but vibration failed');
      window.vibrationEnabled = false;
    }
    
  } catch (error) {
    console.error('Vibration permission error:', error);
    if (_debugVisible) {
      debugError('Vibration permission error:', error);
    }
    window.vibrationEnabled = false;
  }
}

async function _requestTorchPermissionCore() {
  try {
    window.torchError = '';

    if (_torchTrack && _torchTrack.readyState === 'live') {
      _refreshTorchState();
      return true;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      window.torchError = 'getUserMedia is not available in this browser.';
      window.torchEnabled = false;
      return false;
    }

    _torchStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 640 },
        height: { ideal: 480 }
      },
      audio: false
    });

    _torchTrack = _torchStream.getVideoTracks()[0] || null;
    if (!_torchTrack) {
      window.torchError = 'No video track was returned for torch control.';
      window.torchEnabled = false;
      return false;
    }

    _torchVideo = document.createElement('video');
    _torchVideo.muted = true;
    _torchVideo.autoplay = true;
    _torchVideo.playsInline = true;
    _torchVideo.srcObject = _torchStream;

    try {
      await _torchVideo.play();
    } catch (error) {
      console.warn('p5-phone: Torch video preview could not play, continuing with live track.', error);
    }

    _refreshTorchState();
    window.torchEnabled = _torchTrack.readyState === 'live';
    console.log('✅ Torch camera stream ready');
    return window.torchEnabled;
  } catch (error) {
    window.torchError = _mediaPermissionMessage('camera', error);
    console.error('Torch permission error:', error);
    if (_debugVisible) {
      debugError('Torch permission error:', error);
    }
    await stopTorch();
    return false;
  }
}

function _refreshTorchState() {
  window.torchSupported = false;
  window.torchCapability = undefined;

  if (!_torchTrack || _torchTrack.readyState !== 'live') {
    window.torchEnabled = false;
    window.torchActive = false;
    return;
  }

  window.torchEnabled = true;

  if (_torchTrack.getCapabilities) {
    try {
      const capabilities = _torchTrack.getCapabilities();
      window.torchCapability = capabilities ? capabilities.torch : undefined;
      window.torchSupported = _canControlTorch(window.torchCapability);
    } catch (error) {
      window.torchError = error && error.message ? error.message : String(error);
    }
  }

  if (_torchTrack.getSettings) {
    try {
      const settings = _torchTrack.getSettings();
      if (typeof settings.torch === 'boolean') {
        window.torchActive = settings.torch;
      }
    } catch (error) {
      window.torchError = error && error.message ? error.message : String(error);
    }
  }
}

function _canControlTorch(value) {
  if (Array.isArray(value)) {
    return value.includes(true) && value.includes(false);
  }

  return value === true;
}

async function _requestNfcPermissionCore() {
  try {
    if (window.nfcEnabled && _nfcReader) {
      return true;
    }

    window.nfcError = '';
    window.nfcStatus = 'starting';

    // Check if Web NFC API is supported
    if (!('NDEFReader' in window)) {
      console.warn('⚠️ Web NFC API not supported on this device/browser (Android Chrome 89+ required)');
      if (_debugVisible) {
        debugWarn('Web NFC not supported on this device/browser');
      }
      window.nfcEnabled = false;
      window.nfcStatus = 'unsupported';
      window.nfcError = window.isSecureContext === false
        ? 'NFC requires HTTPS. Serve this sketch from an HTTPS URL, not plain HTTP.'
        : 'Web NFC is not supported in this browser. Use Android Chrome 89+ over HTTPS.';
      return false;
    }

    // Web NFC only works in a top-level page. In an iframe (the p5.js Web Editor) scan()
    // fails with InvalidStateError, which reads as a generic error. Say what to do instead.
    let inFrame;
    try {
      inFrame = window.top !== window.self;
    } catch (frameError) {
      inFrame = true;
    }
    if (inFrame) {
      console.warn('⚠️ Web NFC only works when the sketch is the whole page, not inside an iframe (the p5.js Web Editor)');
      if (_debugVisible) {
        debugWarn('Web NFC does not work inside an iframe');
      }
      window.nfcEnabled = false;
      window.nfcStatus = 'unsupported';
      window.nfcError = 'NFC only works when the sketch is the whole page. It does not work in the p5.js Web Editor or another iframe: open the sketch on its own page, such as GitHub Pages.';
      return false;
    }

    window.nfcStatus = 'requesting-permission';
    _nfcAbortController = new AbortController();
    _nfcReader = new NDEFReader();

    _nfcReader.onreading = (event) => {
      const serialNumber = event.serialNumber || '';
      const decoder = new TextDecoder();
      const records = [];

      for (const record of event.message.records) {
        const entry = {
          recordType: record.recordType,
          mediaType: record.mediaType || null,
          id: record.id || null,
          data: null,
          raw: record.data
        };

        if (record.recordType === 'text' || record.recordType === 'url') {
          entry.data = decoder.decode(record.data);
        } else if (record.recordType === 'mime' && record.mediaType) {
          try {
            const text = decoder.decode(record.data);
            if (record.mediaType.includes('json')) {
              entry.data = JSON.parse(text);
            } else {
              entry.data = text;
            }
          } catch (e) {
            entry.data = record.data;
          }
        } else {
          entry.data = record.data;
        }

        records.push(entry);
      }

      const alias = getNfcTagAlias(serialNumber);
      const message = { serialNumber: serialNumber, alias: alias, records: records };
      window.lastNfcMessage = message;
      window.lastNfcSerialNumber = serialNumber;
      window.lastNfcAlias = alias;
      window.nfcStatus = 'tag-read';
      window.nfcError = '';

      // Call user-defined callback if it exists
      if (typeof nfcRead === 'function') {
        nfcRead(message, serialNumber);
      }

      console.log('NFC tag read — serial:', serialNumber, 'records:', records.length);
      if (_debugVisible) {
        debug('NFC tag read: ' + serialNumber);
      }
    };

    _nfcReader.onreadingerror = (event) => {
      console.warn('⚠️ NFC read error — tag may be incompatible or out of range');
      window.nfcError = 'NFC read error. Make sure the tag is NDEF formatted and hold it near the phone NFC antenna.';
      if (_debugVisible) {
        debugWarn('NFC read error — tag incompatible or out of range');
      }
    };

    await _nfcReader.scan({ signal: _nfcAbortController.signal });
    window.nfcEnabled = true;
    window.nfcStatus = 'scanning';
    console.log('✅ NFC scanning active');
    return true;

  } catch (error) {
    if (error.name === 'NotAllowedError') {
      console.warn('⚠️ NFC permission denied by user');
      window.nfcStatus = 'permission-denied';
      window.nfcError = 'NFC permission was denied. Reload and tap Allow if Chrome asks.';
      if (_debugVisible) {
        debugWarn('NFC permission denied');
      }
    } else if (error.name === 'NotSupportedError') {
      console.warn('⚠️ NFC not supported on this device');
      window.nfcStatus = 'unsupported';
      window.nfcError = 'NFC is not supported on this device/browser, or this page is not using HTTPS.';
      if (_debugVisible) {
        debugWarn('NFC not supported on this device');
      }
    } else if (error.name === 'SecurityError') {
      console.warn('⚠️ NFC requires a secure HTTPS context');
      window.nfcStatus = 'secure-context-required';
      window.nfcError = 'NFC requires HTTPS. Serve this sketch from an HTTPS URL, not plain HTTP.';
      if (_debugVisible) {
        debugWarn('NFC requires HTTPS');
      }
    } else {
      console.error('NFC permission error:', error);
      window.nfcStatus = 'error';
      window.nfcError = error && error.message ? error.message : 'NFC could not start.';
      if (_debugVisible) {
        debugError('NFC error: ' + error.message);
      }
    }
    window.nfcEnabled = false;
    _nfcReader = null;
    _nfcAbortController = null;
    return false;
  }
}

// =========================================
// BLUETOOTH LOW ENERGY (Web Bluetooth)
// Typed characteristics, little-endian wire format.
// Call bleSetup() in setup(); connect via enableBle* or bleConnect() from a user gesture.
// =========================================

function _bleDeriveUUID(serviceUUID, index) {
  const normalized = String(serviceUUID).toLowerCase();
  const parts = normalized.split('-');
  if (parts.length !== 5 || parts[0].length < 4) {
    return normalized;
  }
  parts[0] = parts[0].slice(0, -4) + index.toString(16).padStart(4, '0');
  return parts.join('-');
}

function isBleSupported() {
  if (window.isSecureContext === false) {
    window.bleSupported = false;
    window.bleStatus = 'unsupported';
    window.bleError = 'Web Bluetooth requires HTTPS. Serve this sketch from an HTTPS URL, not plain HTTP.';
    return false;
  }

  if (!('bluetooth' in navigator)) {
    window.bleSupported = false;
    window.bleStatus = 'unsupported';
    window.bleError =
      'Web Bluetooth is unavailable. Use Chrome/Edge on desktop or Chrome on Android, ' +
      'over HTTPS. On iPhone/iPad, install the free "Bluefy" browser app and open this ' +
      'page there.';
    return false;
  }

  window.bleSupported = true;
  if (window.bleStatus === 'unsupported') {
    window.bleStatus = 'idle';
    window.bleError = '';
  }
  return true;
}

function bleSetup(config) {
  if (!config || !Array.isArray(config.characteristics) || config.characteristics.length === 0) {
    debugError('bleSetup() requires a characteristics array with at least one entry.');
    return false;
  }

  const serviceUUID = (config.serviceUUID || _BLE_DEFAULT_SERVICE_UUID).toLowerCase();
  const characteristics = [];
  const seenNames = new Set();

  const uuidParts = serviceUUID.split('-');
  if (uuidParts.length !== 5 || uuidParts[0].length < 4) {
    debugWarn('bleSetup(): serviceUUID should be a hyphenated 128-bit UUID; auto-derivation requires that format.');
  }

  for (let i = 0; i < config.characteristics.length; i++) {
    const entry = config.characteristics[i];
    const name = entry && entry.name;
    const type = entry && entry.type;

    if (!name || typeof name !== 'string') {
      debugError('bleSetup(): each characteristic needs a name string.');
      return false;
    }
    if (seenNames.has(name)) {
      debugError('bleSetup(): duplicate characteristic name "' + name + '".');
      return false;
    }
    seenNames.add(name);
    if (!_BLE_VALID_TYPES.has(type)) {
      debugError('bleSetup(): unknown type "' + type + '" for "' + name + '".');
      return false;
    }
    if (!entry.read && !entry.write && !entry.notify) {
      debugError('bleSetup(): characteristic "' + name + '" needs read, write, and/or notify.');
      return false;
    }
    if (entry.read && !entry.write && !entry.notify) {
      debugWarn('bleSetup(): "' + name + '" is read-only; call bleRead("' + name + '") to poll values.');
    }

    characteristics.push({
      name: name,
      uuid: (entry.uuid || _bleDeriveUUID(serviceUUID, i + 1)).toLowerCase(),
      type: type,
      read: !!entry.read,
      write: !!entry.write,
      notify: !!entry.notify
    });
  }

  _bleProfile = {
    serviceUUID: serviceUUID,
    namePrefix: config.namePrefix || '',
    autoReconnect: config.autoReconnect === true,
    characteristics: characteristics
  };

  window.bleValues = {};
  window.bleStatus = isBleSupported() ? 'idle' : 'unsupported';
  debug('BLE profile ready: ' + characteristics.length + ' characteristic(s)');
  return true;
}

function _bleEncode(type, value) {
  let view;
  switch (type) {
    case 'bool':
      view = new DataView(new ArrayBuffer(1));
      view.setUint8(0, value ? 1 : 0);
      return view.buffer;
    case 'int8':
      view = new DataView(new ArrayBuffer(1));
      view.setInt8(0, value);
      return view.buffer;
    case 'uint8':
      view = new DataView(new ArrayBuffer(1));
      view.setUint8(0, value);
      return view.buffer;
    case 'int16':
      view = new DataView(new ArrayBuffer(2));
      view.setInt16(0, value, true);
      return view.buffer;
    case 'uint16':
      view = new DataView(new ArrayBuffer(2));
      view.setUint16(0, value, true);
      return view.buffer;
    case 'int32':
      view = new DataView(new ArrayBuffer(4));
      view.setInt32(0, value, true);
      return view.buffer;
    case 'uint32':
      view = new DataView(new ArrayBuffer(4));
      view.setUint32(0, value, true);
      return view.buffer;
    case 'float':
      view = new DataView(new ArrayBuffer(4));
      view.setFloat32(0, value, true);
      return view.buffer;
    case 'double':
      view = new DataView(new ArrayBuffer(8));
      view.setFloat64(0, value, true);
      return view.buffer;
    case 'string':
      return new TextEncoder().encode(String(value));
    case 'bytes':
      if (value instanceof ArrayBuffer) return value;
      if (ArrayBuffer.isView(value)) return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      return value;
    default:
      return new ArrayBuffer(0);
  }
}

function _bleDecode(type, dataView) {
  switch (type) {
    case 'bool':
      return dataView.getUint8(0) !== 0;
    case 'int8':
      return dataView.getInt8(0);
    case 'uint8':
      return dataView.getUint8(0);
    case 'int16':
      return dataView.getInt16(0, true);
    case 'uint16':
      return dataView.getUint16(0, true);
    case 'int32':
      return dataView.getInt32(0, true);
    case 'uint32':
      return dataView.getUint32(0, true);
    case 'float':
      return dataView.getFloat32(0, true);
    case 'double':
      return dataView.getFloat64(0, true);
    case 'string': {
      const decoded = new TextDecoder().decode(dataView);
      if (decoded.length > 20) {
        debugWarn('BLE notified string exceeds 20 bytes; phase 1 may truncate or miss data.');
      }
      return decoded;
    }
    case 'bytes':
      return new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
    default:
      return undefined;
  }
}

function _bleHandleNotify(name, type, event) {
  const value = _bleDecode(type, event.target.value);
  window.bleValues[name] = value;
  debug('BLE ' + name + ' = ' + value);
  if (typeof bleReceive === 'function') {
    bleReceive(name, value);
  }
}

function _bleDetachNotificationListeners() {
  for (const name in _bleNotifyHandlers) {
    const entry = _bleNotifyHandlers[name];
    if (entry && entry.ch && entry.handler) {
      entry.ch.removeEventListener('characteristicvaluechanged', entry.handler);
    }
  }
  _bleNotifyHandlers = {};
}

async function _bleAttachCharacteristics(service) {
  _bleDetachNotificationListeners();
  _bleChars = {};
  for (const c of _bleProfile.characteristics) {
    const ch = await service.getCharacteristic(c.uuid);
    _bleChars[c.name] = { ch: ch, type: c.type };
    if (c.notify) {
      await ch.startNotifications();
      const handler = (e) => {
        _bleHandleNotify(c.name, c.type, e);
      };
      ch.addEventListener('characteristicvaluechanged', handler);
      _bleNotifyHandlers[c.name] = { ch: ch, handler: handler };
    }
  }
}

function _bleScheduleReconnect() {
  if (!_bleProfile || !_bleProfile.autoReconnect || !_bleDevice || _bleReconnectStopped) {
    return;
  }
  if (_bleReconnectTimer) {
    clearTimeout(_bleReconnectTimer);
  }
  const delay = _BLE_RECONNECT_DELAYS[
    Math.min(_bleReconnectAttempt, _BLE_RECONNECT_DELAYS.length - 1)
  ];
  _bleReconnectTimer = setTimeout(async () => {
    _bleReconnectTimer = null;
    if (!_bleDevice || !_bleDevice.gatt || _bleReconnectStopped) {
      return;
    }
    try {
      window.bleStatus = 'connecting';
      _bleServer = await _bleDevice.gatt.connect();
      const service = await _bleServer.getPrimaryService(_bleProfile.serviceUUID);
      await _bleAttachCharacteristics(service);
      window.bleConnected = true;
      window.bleStatus = 'connected';
      _bleReconnectAttempt = 0;
      debug('BLE reconnected: ' + (window.bleDeviceName || 'device'));
      if (typeof bleReady === 'function') {
        bleReady(window.bleDeviceName);
      }
    } catch (e) {
      _bleReconnectAttempt++;
      window.bleStatus = 'disconnected';
      debugWarn('BLE auto-reconnect failed (attempt ' + _bleReconnectAttempt + ')');
      _bleScheduleReconnect();
    }
  }, delay);
}

async function bleConnect() {
  if (!isBleSupported()) {
    debugError(window.bleError || 'Web Bluetooth is not supported.');
    return false;
  }
  if (!_bleProfile) {
    debugError('Call bleSetup() in setup() before bleConnect().');
    return false;
  }

  try {
    if (navigator.bluetooth.getAvailability) {
      const available = await navigator.bluetooth.getAvailability();
      if (!available) {
        window.bleStatus = 'error';
        window.bleError = 'Bluetooth adapter is unavailable or powered off.';
        debugError(window.bleError);
        return false;
      }
    }

    window.bleStatus = 'requesting';
    window.bleError = '';

    const filters = _bleProfile.namePrefix
      ? [{ namePrefix: _bleProfile.namePrefix, services: [_bleProfile.serviceUUID] }]
      : [{ services: [_bleProfile.serviceUUID] }];

    _bleDevice = await navigator.bluetooth.requestDevice({
      filters: filters,
      optionalServices: [_bleProfile.serviceUUID]
    });

    _bleDevice.addEventListener('gattserverdisconnected', _bleOnDisconnected);

    window.bleStatus = 'connecting';
    _bleServer = await _bleDevice.gatt.connect();
    const service = await _bleServer.getPrimaryService(_bleProfile.serviceUUID);
    await _bleAttachCharacteristics(service);

    window.bleConnected = true;
    window.bleStatus = 'connected';
    window.bleDeviceName = _bleDevice.name || 'device';
    _bleReconnectStopped = false;
    _bleReconnectAttempt = 0;
    debug('BLE connected: ' + window.bleDeviceName);
    if (typeof bleReady === 'function') {
      bleReady(window.bleDeviceName);
    }
    return true;
  } catch (err) {
    if (err.name === 'NotFoundError') {
      window.bleStatus = 'idle';
      window.bleError = '';
      debug('BLE device picker cancelled.');
      return false;
    }
    window.bleStatus = 'error';
    window.bleConnected = false;
    window.bleError = err && err.message ? err.message : 'BLE connect failed.';
    debugError('BLE connect failed: ' + window.bleError);
    return false;
  }
}

function _bleOnDisconnected() {
  window.bleConnected = false;
  window.bleStatus = 'disconnected';
  _bleServer = null;
  _bleDetachNotificationListeners();
  _bleChars = {};
  debugWarn('BLE disconnected');
  if (typeof bleClosed === 'function') {
    bleClosed();
  }

  if (_bleProfile && _bleProfile.autoReconnect && _bleDevice && !_bleReconnectStopped) {
    _bleScheduleReconnect();
  }
}

function bleDisconnect() {
  _bleReconnectStopped = true;
  _bleReconnectAttempt = 0;
  if (_bleReconnectTimer) {
    clearTimeout(_bleReconnectTimer);
    _bleReconnectTimer = null;
  }
  if (_bleDevice && _bleDevice.gatt && _bleDevice.gatt.connected) {
    _bleDevice.gatt.disconnect();
  }
  window.bleConnected = false;
  window.bleStatus = 'idle';
  _bleServer = null;
  _bleDetachNotificationListeners();
  _bleChars = {};
  debug('BLE disconnected by sketch');
}

async function bleRead(name) {
  const entry = _bleChars[name];
  if (!entry) {
    debugError('BLE no characteristic named "' + name + '"');
    return undefined;
  }
  const profileEntry = _bleProfile && _bleProfile.characteristics.find((c) => c.name === name);
  if (!profileEntry || !profileEntry.read) {
    debugError('BLE characteristic "' + name + '" is not declared with read: true');
    return undefined;
  }
  try {
    const dataView = await entry.ch.readValue();
    const value = _bleDecode(entry.type, dataView);
    window.bleValues[name] = value;
    debug('BLE read ' + name + ' = ' + value);
    if (typeof bleReceive === 'function') {
      bleReceive(name, value);
    }
    return value;
  } catch (err) {
    debugError('BLE read "' + name + '" failed: ' + (err && err.message ? err.message : err));
    return undefined;
  }
}

async function bleWrite(name, value, opts = {}) {
  const entry = _bleChars[name];
  if (!entry) {
    debugError('BLE no characteristic named "' + name + '"');
    return false;
  }
  if (entry.type === 'string') {
    const byteLength = new TextEncoder().encode(String(value)).byteLength;
    if (byteLength > 20) {
      debugWarn('BLE write string exceeds 20 bytes; many peripherals truncate without MTU negotiation.');
    }
  }
  const data = _bleEncode(entry.type, value);
  try {
    if (opts.ack === false) {
      await entry.ch.writeValueWithoutResponse(data);
    } else {
      await entry.ch.writeValueWithResponse(data);
    }
    return true;
  } catch (err) {
    debugError('BLE write "' + name + '" failed: ' + (err && err.message ? err.message : err));
    return false;
  }
}

// =========================================
// SHARE (PartyServer multi-user shared state)
// Call shareSetup() in setup(); connect via enableShare* or shareConnect() from a user gesture.
// Mutate shared / me like plain objects; read guests in draw().
// =========================================

function _shareIsJsonSerializable(value, depth) {
  if (depth === undefined) depth = 0;
  if (depth > 32) return false;
  if (value === null) return true;
  const t = typeof value;
  if (t === 'string' || t === 'boolean') return true;
  if (t === 'number') return Number.isFinite(value);
  if (t === 'undefined' || t === 'function' || t === 'symbol' || t === 'bigint') return false;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!_shareIsJsonSerializable(value[i], depth + 1)) return false;
    }
    return true;
  }
  if (t === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return false;
    }
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      if (!_shareIsJsonSerializable(value[keys[i]], depth + 1)) return false;
    }
    return true;
  }
  return false;
}

function _shareCloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function _shareParsePath(path) {
  if (typeof path !== 'string' || path.length === 0) return [];
  return path.split('.').filter(function(p) { return p.length > 0; });
}

// Path segments that would walk into Object.prototype. A patch from another phone
// with one of these must never be applied.
const _SHARE_BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function _shareIsSafePath(path) {
  const parts = _shareParsePath(path);
  if (parts.length === 0) return false;
  for (let i = 0; i < parts.length; i++) {
    if (_SHARE_BLOCKED_KEYS.has(parts[i])) return false;
  }
  return true;
}

function _shareGetAtPath(obj, path) {
  const parts = _shareParsePath(path);
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}

function _shareApplyPatchInPlace(obj, path, value) {
  if (!_shareIsSafePath(path)) return false;
  const parts = _shareParsePath(path);

  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    const next = cur[part];
    // Arrays are walked into, so 'list.2' sets an element (array writes send index paths).
    if (next === null || typeof next !== 'object') {
      const created = {};
      cur[part] = created;
      cur = created;
    } else {
      cur = next;
    }
  }

  const leaf = parts[parts.length - 1];
  if (value === undefined) {
    delete cur[leaf];
  } else {
    cur[leaf] = value;
  }
  return true;
}

function _shareRoomKey(app, room) {
  const a = (app && String(app).trim()) || 'default';
  const r = (room && String(room).trim()) || 'main';
  return a + ':' + r;
}

// The keep option: a room that holds on to `shared` after the last phone leaves.
const _SHARE_KEEP_DEFAULT_MS = 7 * 24 * 60 * 60 * 1000;
const _SHARE_KEEP_MAX_MS = 30 * 24 * 60 * 60 * 1000;
const _SHARE_KEEP_MIN_MS = 1000;

// The quiet option: true asks the server not to send this phone the other phones' `me`
// changes. guests then holds who is here and what each had when this phone joined (and at
// each later join and leave), not their live values.
function _shareParseQuiet(value) {
  if (value === undefined || value === null || value === false) return { quiet: false };
  if (value === true) return { quiet: true };
  return { quiet: false, error: 'shareSetup(): quiet must be true or false.' };
}

// A time as milliseconds: a number of ms, or a string like '30m', '24h', '7d', '90s', '500ms'.
// Returns NaN for anything else (including a string with no unit).
function _shareParseDuration(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : NaN;
  if (typeof value !== 'string') return NaN;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)\s*$/i.exec(value);
  if (!m) return NaN;
  const unit = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2].toLowerCase()];
  const ms = parseFloat(m[1]) * unit;
  return ms > 0 ? ms : NaN;
}

// keep: true | ms | '24h' | { expire: ms | '24h' }  ->  { expire, note? } | { error } | null (no keep).
// A time under 1 second or over 30 days is moved to the limit, with a note.
function _shareParseKeep(keep) {
  if (keep === undefined || keep === null || keep === false) return null;
  let expire = _SHARE_KEEP_DEFAULT_MS;
  if (keep === true) {
    // the default
  } else if (typeof keep === 'object' && !Array.isArray(keep)) {
    if (keep.expire !== undefined) expire = _shareParseDuration(keep.expire);
  } else {
    expire = _shareParseDuration(keep);
  }
  if (!(expire > 0)) {
    return {
      error: 'shareSetup(): keep must be true, a number of milliseconds, a string like \'24h\' (s, m, h, d) ' +
        'or { expire: \'24h\' }.'
    };
  }
  expire = Math.round(expire);
  if (expire > _SHARE_KEEP_MAX_MS) {
    return { expire: _SHARE_KEEP_MAX_MS, note: 'shareSetup(): keep is at most 30 days. Using 30 days.' };
  }
  if (expire < _SHARE_KEEP_MIN_MS) {
    return { expire: _SHARE_KEEP_MIN_MS, note: 'shareSetup(): keep is at least 1 second. Using 1 second.' };
  }
  return { expire: expire };
}

/**
 * Read Share join params from the page URL.
 * Accepts: shareHost (or host), shareRoom (or room), shareApp (or app).
 * URL values are intended for workshop link sharing.
 */
function _shareReadUrlParams(search) {
  const out = {};
  if (typeof search !== 'string') {
    if (typeof window === 'undefined' || !window.location) return out;
    search = window.location.search || '';
  }
  let params;
  try {
    params = new URLSearchParams(search.charAt(0) === '?' ? search.slice(1) : search);
  } catch (e) {
    return out;
  }
  const host = params.get('shareHost') || params.get('host');
  const room = params.get('shareRoom') || params.get('room');
  const app = params.get('shareApp') || params.get('app');
  if (host) out.host = String(host).trim();
  if (room) out.room = String(room).trim();
  if (app) out.app = String(app).trim();
  return out;
}

/**
 * Build a sketch URL that carries Share join params so phones need no code edits.
 * @param {string} [baseUrl]
 * @param {{host?: string, room?: string, app?: string}} [profile]
 * @returns {string}
 */
function _shareBuildJoinUrl(baseUrl, profile) {
  const base = baseUrl || (typeof window !== 'undefined' && window.location ? window.location.href : '');
  if (!base) return '';
  let url;
  try {
    url = new URL(base, typeof window !== 'undefined' ? window.location.href : undefined);
  } catch (e) {
    return base;
  }
  const host = profile && profile.host;
  const room = profile && profile.room;
  const app = profile && profile.app;
  if (host) {
    url.searchParams.set('shareHost', String(host).replace(/\/$/, ''));
  }
  if (room) {
    url.searchParams.set('room', String(room));
  }
  if (app && app !== 'default') {
    url.searchParams.set('app', String(app));
  } else {
    url.searchParams.delete('app');
    url.searchParams.delete('shareApp');
  }
  // Prefer canonical names; drop aliases that could confuse scanners.
  url.searchParams.delete('host');
  url.searchParams.delete('shareRoom');
  url.searchParams.delete('shareApp');
  return url.toString();
}

/**
 * Return the current page URL with shareHost / room / app query params from
 * the active shareSetup() profile (or from an explicit profile object).
 */
function getShareJoinUrl(baseUrl, profile) {
  const p = profile || _shareProfile;
  if (!p || !p.host) {
    return baseUrl || (typeof window !== 'undefined' && window.location ? window.location.href : '');
  }
  return _shareBuildJoinUrl(baseUrl, p);
}

function _shareUpdateLocationFromProfile() {
  if (!_shareProfile || !_shareProfile.host) return;
  if (typeof window === 'undefined' || !window.location || !window.history || !window.history.replaceState) {
    return;
  }
  const protocol = window.location.protocol;
  if (protocol !== 'http:' && protocol !== 'https:') return;
  try {
    const next = getShareJoinUrl(window.location.href);
    if (next && next !== window.location.href) {
      window.history.replaceState(null, '', next);
    }
  } catch (e) { /* ignore */ }
}

function _shareRebuildGuestsArray() {
  const list = [];
  _shareGuestsById.forEach(function(data, id) {
    if (id === window.shareClientId) return;
    const entry = data && typeof data === 'object' ? data : {};
    // Expose id for sketches without requiring a nested {id,data} shape.
    if (entry.id !== id) {
      try {
        // Enumerable, so console.log(guests) and JSON.stringify(guests) show who is who.
        Object.defineProperty(entry, 'id', {
          value: id,
          enumerable: true,
          configurable: true,
          writable: false
        });
      } catch (e) {
        entry.id = id;
      }
    }
    list.push(entry);
  });
  window.guests = list;
}

// Objects and arrays are both wrapped, so shared.list.push(3) and shared.list[0] = 9
// sync like shared.score = 1 does (arrays send index paths plus length).
function _shareCreateProxy(target, scope, pathPrefix) {
  return new Proxy(target, {
    get: function(obj, prop) {
      if (prop === '__shareRaw') return obj;
      const val = Reflect.get(obj, prop);
      if (
        val !== null &&
        typeof val === 'object' &&
        typeof prop === 'string' &&
        Object.prototype.hasOwnProperty.call(obj, prop)
      ) {
        const nextPath = pathPrefix ? pathPrefix + '.' + prop : prop;
        return _shareCreateProxy(val, scope, nextPath);
      }
      return val;
    },
    set: function(obj, prop, value) {
      if (typeof prop === 'symbol') {
        obj[prop] = value;
        return true;
      }
      if (_SHARE_BLOCKED_KEYS.has(prop)) {
        debugError('share: "' + prop + '" cannot be used as a key');
        return false;
      }
      if (!_shareApplyingRemote && value !== undefined && !_shareIsJsonSerializable(value)) {
        debugError('share: value for "' + prop + '" must be JSON-serializable');
        return false;
      }
      const isObject = value !== null && typeof value === 'object';
      // me.x = mouseX every frame should cost nothing while the value is unchanged.
      if (!isObject && Object.prototype.hasOwnProperty.call(obj, prop) && Object.is(obj[prop], value)) {
        return true;
      }
      const path = pathPrefix ? pathPrefix + '.' + prop : String(prop);
      // Store a copy: later edits to the sketch's own object (or another shared proxy)
      // must not change shared state without syncing.
      const stored = isObject ? _shareCloneJson(value) : value;
      const ok = Reflect.set(obj, prop, stored);
      if (ok && !_shareApplyingRemote) {
        _shareQueuePatch(scope, path, stored);
      }
      return ok;
    },
    deleteProperty: function(obj, prop) {
      if (typeof prop === 'symbol') {
        return Reflect.deleteProperty(obj, prop);
      }
      if (!Object.prototype.hasOwnProperty.call(obj, prop)) return true;
      const path = pathPrefix ? pathPrefix + '.' + prop : String(prop);
      const ok = Reflect.deleteProperty(obj, prop);
      if (ok && !_shareApplyingRemote) {
        _shareQueuePatch(scope, path, undefined);
      }
      return ok;
    }
  });
}

function _shareBindProxies() {
  window.shared = _shareCreateProxy(_shareSharedRoot, 'shared', '');
  window.me = _shareCreateProxy(_shareMeRoot, 'me', '');
}

function _shareResetLocalState(seedShared, seedMe) {
  _shareSharedRoot = seedShared && typeof seedShared === 'object' && !Array.isArray(seedShared)
    ? _shareCloneJson(seedShared)
    : {};
  _shareMeRoot = seedMe && typeof seedMe === 'object' && !Array.isArray(seedMe)
    ? _shareCloneJson(seedMe)
    : {};
  _shareGuestsById = new Map();
  window.guests = [];
  _shareBindProxies();
}

function isShareSupported() {
  if (typeof WebSocket === 'undefined') {
    window.shareSupported = false;
    window.shareStatus = 'unsupported';
    window.shareError = 'WebSocket is not available in this environment.';
    return false;
  }
  window.shareSupported = true;
  if (window.shareStatus === 'unsupported') {
    window.shareStatus = 'idle';
    window.shareError = '';
  }
  return true;
}

function shareSetup(config) {
  config = config && typeof config === 'object' ? config : {};
  const fromUrl = _shareReadUrlParams();

  // URL params win so a shared / QR link configures every phone without edits.
  const host = (fromUrl.host || config.host || '').trim();
  const room = (fromUrl.room || config.room || '').trim();
  if (fromUrl.room && config.room && fromUrl.room !== config.room) {
    console.info('p5-phone Share: the address has ?room=' + fromUrl.room + ', so it is used instead of ' +
      "room: '" + config.room + "' in shareSetup().");
  }
  if (fromUrl.host && config.host && fromUrl.host.replace(/\/$/, '') !== String(config.host).replace(/\/$/, '')) {
    console.info('p5-phone Share: the address has ?shareHost=' + fromUrl.host + ', so it is used instead of ' +
      'the host in shareSetup().');
  }
  const app = (fromUrl.app || config.app || 'default').trim() || 'default';

  if (!host) {
    debugError(
      'shareSetup() needs a host: pass host in config, or open a link with ?shareHost=https://….workers.dev'
    );
    return false;
  }
  if (!room) {
    debugError(
      'shareSetup() needs a room: pass room in config, or open a link with ?room=demo'
    );
    return false;
  }

  isShareSupported();

  const sharedInit =
    config.shared && typeof config.shared === 'object' && !Array.isArray(config.shared)
      ? config.shared
      : {};
  const meInit =
    config.me && typeof config.me === 'object' && !Array.isArray(config.me)
      ? config.me
      : {};

  if (!_shareIsJsonSerializable(sharedInit) || !_shareIsJsonSerializable(meInit)) {
    debugError('shareSetup(): shared and me must be JSON-serializable plain objects.');
    return false;
  }

  const keepOption = _shareParseKeep(config.keep);
  if (keepOption && keepOption.error) {
    debugError(keepOption.error);
    return false;
  }
  if (keepOption && keepOption.note) debugWarn(keepOption.note);

  const quietOption = _shareParseQuiet(config.quiet);
  if (quietOption.error) {
    debugError(quietOption.error);
    return false;
  }

  _shareProfile = {
    host: String(host).replace(/\/$/, ''),
    room: String(room),
    app: String(app),
    shared: _shareCloneJson(sharedInit),
    me: _shareCloneJson(meInit),
    // Ask the server to keep this room's `shared` after the last phone leaves. Only the
    // first phone to create the room sets this; the welcome says what the room does.
    keep: keepOption ? { expire: keepOption.expire } : null,
    // Ask the server not to send other phones' `me` changes. Every phone chooses for itself.
    quiet: quietOption.quiet,
    autoReconnect: config.autoReconnect !== false,
    sendInterval: Number.isFinite(config.sendInterval) && config.sendInterval >= 0
      ? config.sendInterval
      : _SHARE_DEFAULT_SEND_INTERVAL,
    // A locked or backgrounded phone leaves the room right away instead of lingering
    // in everyone's guests (and possibly as host) until its socket times out.
    disconnectWhenHidden: config.disconnectWhenHidden !== undefined
      ? !!config.disconnectWhenHidden
      : !!window.isMobile,
    // A phone whose screen locks leaves the room, so joining asks for a wake lock.
    keepScreenOn: config.keepScreenOn !== false
  };
  _shareBindVisibility();

  window.shareRoom = _shareRoomKey(_shareProfile.app, _shareProfile.room);
  _shareClearQueues();
  _shareResetLocalState(_shareProfile.shared, _shareProfile.me);
  window.shareStatus = 'idle';
  window.shareError = '';
  window.shareConnected = false;
  window.shareClientId = '';
  window.shareIsHost = false;
  window.shareKept = false;
  window.shareKeptUntil = 0;
  window.shareQuiet = false;
  _shareSetOwner(undefined);
  _shareKeptSeen = false;
  _shareReadySent = false;
  debug(
    'shareSetup room=' + window.shareRoom + ' host=' + _shareProfile.host +
    (fromUrl.host || fromUrl.room ? ' (from URL)' : '')
  );
  return true;
}

function _shareWsUrl() {
  const host = _shareProfile.host;
  const key = encodeURIComponent(_shareRoomKey(_shareProfile.app, _shareProfile.room));
  const wsBase = host.replace(/^http/i, 'ws');
  return wsBase + '/parties/share-room/' + key;
}

function _shareSend(obj) {
  if (!_shareSocket || _shareSocket.readyState !== WebSocket.OPEN) return false;
  try {
    _shareSocket.send(JSON.stringify(obj));
    return true;
  } catch (err) {
    debugError('share send failed: ' + (err && err.message ? err.message : err));
    return false;
  }
}

// Queue a change and send it with the next batch. A queued op that this one overwrites
// (same path, or a path inside it) is dropped; everything else keeps its order.
function _shareQueuePatch(scope, path, value) {
  if (!window.shareConnected) return;
  if (!_shareIsSafePath(path)) {
    debugError('share patch rejected: invalid path ' + path);
    return;
  }
  if (value !== undefined && !_shareIsJsonSerializable(value)) {
    debugError('share patch rejected: non-JSON value at ' + path);
    return;
  }
  const inside = path + '.';
  _shareOutbox = _shareOutbox.filter(function(op) {
    return !(op.scope === scope && (op.path === path || op.path.indexOf(inside) === 0));
  });
  const op = { scope: scope, path: path };
  if (value !== undefined) op.value = _shareCloneJson(value);
  _shareOutbox.push(op);

  const interval = _shareProfile ? _shareProfile.sendInterval : 0;
  if (interval <= 0) {
    _shareFlush();
  } else if (!_shareFlushTimer) {
    _shareFlushTimer = setTimeout(_shareFlush, interval);
  }
}

function _shareFlush() {
  if (_shareFlushTimer) {
    clearTimeout(_shareFlushTimer);
    _shareFlushTimer = null;
  }
  if (_shareOutbox.length === 0) return;
  const ops = _shareOutbox;
  _shareOutbox = [];
  if (!window.shareConnected) return;
  const msg = ops.length === 1
    ? Object.assign({ type: 'patch', v: _SHARE_PROTOCOL_VERSION }, ops[0])
    : { type: 'batch', v: _SHARE_PROTOCOL_VERSION, ops: ops };
  if (!_shareSend(msg)) return;
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].scope === 'shared') {
      _sharePending.set(ops[i].path, (_sharePending.get(ops[i].path) || 0) + 1);
    }
  }
}

function _shareClearQueues() {
  if (_shareFlushTimer) {
    clearTimeout(_shareFlushTimer);
    _shareFlushTimer = null;
  }
  _shareOutbox = [];
  _sharePending = new Map();
}

// Shared paths with a local write the worker has not applied yet: queued or unechoed.
function _shareUnconfirmedPaths() {
  const paths = [];
  _sharePending.forEach(function(count, p) { paths.push(p); });
  for (let i = 0; i < _shareOutbox.length; i++) {
    if (_shareOutbox[i].scope === 'shared') paths.push(_shareOutbox[i].path);
  }
  return paths;
}

function shareSet(path, value) {
  if (typeof path !== 'string' || !_shareIsSafePath(path)) {
    debugError('shareSet(path, value) requires a non-empty path string (no __proto__ / prototype / constructor).');
    return false;
  }
  if (value !== undefined && !_shareIsJsonSerializable(value)) {
    debugError('shareSet(): value must be JSON-serializable.');
    return false;
  }
  _shareApplyingRemote = true;
  try {
    _shareApplyPatchInPlace(_shareSharedRoot, path, value === undefined ? undefined : _shareCloneJson(value));
  } finally {
    _shareApplyingRemote = false;
  }
  _shareQueuePatch('shared', path, value);
  return true;
}

function shareSetMe(path, value) {
  if (typeof path !== 'string' || !_shareIsSafePath(path)) {
    debugError('shareSetMe(path, value) requires a non-empty path string (no __proto__ / prototype / constructor).');
    return false;
  }
  if (value !== undefined && !_shareIsJsonSerializable(value)) {
    debugError('shareSetMe(): value must be JSON-serializable.');
    return false;
  }
  _shareApplyingRemote = true;
  try {
    _shareApplyPatchInPlace(_shareMeRoot, path, value === undefined ? undefined : _shareCloneJson(value));
  } finally {
    _shareApplyingRemote = false;
  }
  _shareQueuePatch('me', path, value);
  return true;
}

/**
 * Send a one-shot event. Everyone else in the room gets it, or one member with { to: id }.
 * @param {string} name
 * @param {*} [data]
 * @param {{to?: string}} [options] to: the id of one guest, such as guests[0].id or shareOwner
 * @returns {boolean} false if it was not sent
 */
function shareEmit(name, data, options) {
  if (!window.shareConnected) {
    debugWarn('shareEmit(): not connected.');
    return false;
  }
  if (typeof name !== 'string' || name.length === 0) {
    debugError('shareEmit(name, data?) requires a non-empty name.');
    return false;
  }
  if (data !== undefined && !_shareIsJsonSerializable(data)) {
    debugError('shareEmit(): data must be JSON-serializable.');
    return false;
  }
  // An event meant for one member is never sent to everyone instead, so { to: undefined } and
  // an older server both refuse it.
  let to = null;
  if (options && typeof options === 'object' && 'to' in options) {
    to = options.to;
    if (typeof to !== 'string' || to.length === 0) {
      debugError('shareEmit(): to must be the id of a guest, such as guests[0].id.');
      return false;
    }
    if (!_shareGuestsById.has(to) || to === window.shareClientId) {
      debugWarn('shareEmit(): nobody else in the room has the id ' + to + '.');
      return false;
    }
    if (!_shareDirect) {
      debugWarn('shareEmit(): this server cannot send to one guest (redeploy P5PhoneShare). Not sent.');
      return false;
    }
  }
  // Send queued changes first, so others see the state the event refers to.
  _shareFlush();
  const msg = {
    type: 'emit',
    v: _SHARE_PROTOCOL_VERSION,
    name: name
  };
  if (data !== undefined) {
    msg.data = _shareCloneJson(data);
  }
  if (to !== null) msg.to = to;
  return _shareSend(msg);
}

/**
 * Listen for one event by name, as many times as you like. The sketch's own shareEvent()
 * still runs, so an add-on can listen without taking it.
 * @param {string} name
 * @param {function(*, string|null)} fn called with (data, from)
 * @returns {function()} call it to stop listening
 */
function shareOn(name, fn) {
  if (typeof name !== 'string' || name.length === 0 || typeof fn !== 'function') {
    debugError('shareOn(name, fn) needs an event name and a function.');
    return function() {};
  }
  const listener = { name: name, fn: fn };
  _shareListeners.push(listener);
  return function() {
    _shareListeners = _shareListeners.filter(function(l) { return l !== listener; });
  };
}

function _shareTellListeners(name, data, from) {
  const listeners = _shareListeners; // a listener may stop itself while this runs
  for (let i = 0; i < listeners.length; i++) {
    if (listeners[i].name !== name) continue;
    try {
      listeners[i].fn(data, from);
    } catch (err) {
      console.error(err); // one add-on's mistake does not stop the others or the sketch
    }
  }
}

// The room's owner, from a welcome or presence message. The server leaves the field out for
// an ordinary room, and sends null while the owner is not here. An older server never has it.
function _shareSetOwner(owner) {
  window.shareOwned = owner !== undefined;
  window.shareOwner = typeof owner === 'string' ? owner : '';
}

// ---- Share helpers -------------------------------------------------------------

// Joining from a tap in enablePermissionsTap(['gyro', 'share']). It does not wait for
// the room, so the other permissions and userSetupComplete() run straight away.
function _requestShareJoinCore() {
  if (!_shareProfile) {
    debugError("'share' in the permission list needs shareSetup() in setup() first.");
    return false;
  }
  shareConnect().catch(function() {});
  return true;
}

/**
 * The guest with this id, or `me` when the id is this phone's own.
 * Use it with the third argument of shareEvent(name, data, from) to find who sent an event.
 * @param {string} id
 * @returns {object|null} that phone's me, or null if it is not in the room
 */
function shareGuest(id) {
  if (!id) return null;
  if (id === window.shareClientId) return window.me;
  return _shareGuestsById.get(id) || null;
}

/**
 * The guests that have a field, or that have it set to a value.
 * guestsWith('value') skips phones that have not sent a value yet.
 * guestsWith('role', 'phone') skips a projector page in the same room.
 * @param {string} field
 * @param {*} [value]
 * @returns {object[]}
 */
function guestsWith(field, value) {
  const list = Array.isArray(window.guests) ? window.guests : [];
  if (arguments.length < 2) {
    return list.filter(function(g) { return g && g[field] !== undefined && g[field] !== null; });
  }
  return list.filter(function(g) { return g && g[field] === value; });
}

/**
 * One plain sentence about the room connection, to draw on the canvas.
 * @returns {string}
 */
function shareStatusText() {
  if (window.shareStatus === 'unsupported' || window.shareSupported === false) {
    return 'This browser cannot join a room.';
  }
  if (!_shareProfile) {
    return 'No room yet. Call shareSetup({ host, room }) in setup().';
  }
  const room = _shareProfile.room;
  if (window.shareConnected) {
    const n = Array.isArray(window.guests) ? window.guests.length : 0;
    return 'In room ' + room + ' · ' + (n === 0 ? 'nobody else here yet' : n === 1 ? '1 other here' : n + ' others here');
  }
  if (window.shareStatus === 'connecting') return 'Joining room ' + room + '…';
  if (window.shareStatus === 'error') {
    const why = window.shareError || 'Share WebSocket error';
    if (/protocol/i.test(why)) return 'The server is a different version of Share. Redeploy it. (' + why + ')';
    return _shareReconnectTimer
      ? 'Cannot reach the room. Trying again. (' + why + ')'
      : 'Cannot reach the room. (' + why + ')';
  }
  return 'Tap to join room ' + room + '.';
}

// ---- Keep the screen on ----------------------------------------------------------
// A phone leaves its Share room when the screen locks. Share asks for a wake lock when
// it joins; keepScreenOn() asks for one in any sketch. The lock is dropped by the
// browser when the page is hidden, so it is asked for again when the page comes back.

let _wakeLockSentinel = null;
let _wakeLockWanted = false;
let _wakeLockBound = false;
window.screenAwake = false;

/**
 * Keep the screen on while the page is showing. Call it from a tap on iPhone.
 * keepScreenOn(false) lets the screen sleep again.
 * @param {boolean} [on=true]
 * @returns {Promise<boolean>} true if the screen is being kept on
 */
function keepScreenOn(on) {
  return _keepScreenOnCore(on !== false);
}

function _keepScreenOnCore(on) {
  if (!on) {
    _wakeLockWanted = false;
    const sentinel = _wakeLockSentinel;
    _wakeLockSentinel = null;
    window.screenAwake = false;
    if (sentinel && !sentinel.released) sentinel.release().catch(function() {});
    return Promise.resolve(false);
  }
  _wakeLockWanted = true;
  if (!_wakeLockBound && typeof document !== 'undefined') {
    _wakeLockBound = true;
    document.addEventListener('visibilitychange', function() {
      if (_wakeLockWanted && document.visibilityState === 'visible') _requestWakeLock();
    });
  }
  return _requestWakeLock();
}

function _requestWakeLock() {
  if (typeof navigator === 'undefined' || !navigator.wakeLock ||
      typeof navigator.wakeLock.request !== 'function') {
    return Promise.resolve(false);
  }
  if (_wakeLockSentinel && !_wakeLockSentinel.released) return Promise.resolve(true);
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return Promise.resolve(false);
  }
  let request;
  try {
    request = navigator.wakeLock.request('screen');
  } catch (err) {
    return Promise.resolve(false);
  }
  return Promise.resolve(request).then(function(sentinel) {
    if (!_wakeLockWanted) {
      sentinel.release().catch(function() {});
      return false;
    }
    _wakeLockSentinel = sentinel;
    window.screenAwake = true;
    sentinel.addEventListener('release', function() {
      if (_wakeLockSentinel === sentinel) {
        _wakeLockSentinel = null;
        window.screenAwake = false;
      }
    });
    return true;
  }).catch(function(err) {
    debug('keepScreenOn: ' + (err && err.message ? err.message : err));
    window.screenAwake = false;
    return false;
  });
}

// Put `shared` back to the value given to shareSetup() (or {}) for everyone in the room, and
// erase the kept copy. Any phone in the room can call it. `me` and guests are not touched.
function shareClear() {
  if (!window.shareConnected) {
    debugWarn('shareClear(): not connected.');
    return false;
  }
  // Changes made just before the clear are sent first, so the clear removes them too.
  _shareFlush();
  return _shareSend({
    type: 'clear',
    v: _SHARE_PROTOCOL_VERSION,
    shared: _shareCloneJson(_shareProfile.shared)
  });
}

// The worker applies patches in one order and sends every shared patch to everyone,
// the sender included. A phone keeps its own unconfirmed writes on screen and skips
// remote writes that one of them will override on the worker, so all phones settle
// on the worker's value even when two write the same key at once.
function _shareApplySharedPatch(path, value, clientId) {
  if (clientId && clientId === window.shareClientId && _sharePending.has(path)) {
    // Echo of my own write: the worker has applied it. Local state already shows it.
    // (An echo with no pending write comes after a reset or an error cleared the list:
    // the room's value was not on screen, so it is applied below.)
    const left = _sharePending.get(path) - 1;
    if (left > 0) _sharePending.set(path, left);
    else _sharePending.delete(path);
    return false;
  }
  const unconfirmed = _shareUnconfirmedPaths();
  const inside = [];
  for (let i = 0; i < unconfirmed.length; i++) {
    const p = unconfirmed[i];
    // My write to this path, or to an object containing it, reaches the worker later.
    if (p === path || path.indexOf(p + '.') === 0) return false;
    if (p.indexOf(path + '.') === 0) inside.push(p);
  }
  // A remote write replaces an object I have unconfirmed writes inside: apply it, then
  // put my writes back on top, as the worker will.
  const keep = inside.map(function(p) {
    const v = _shareGetAtPath(_shareSharedRoot, p);
    return [p, v === undefined ? undefined : _shareCloneJson(v)];
  });
  _shareApplyPatchInPlace(_shareSharedRoot, path, value);
  for (let i = 0; i < keep.length; i++) {
    _shareApplyPatchInPlace(_shareSharedRoot, keep[i][0], keep[i][1]);
  }
  return true;
}

function _shareApplyRemotePatch(msg, fromId) {
  const scope = msg.scope;
  const path = msg.path;
  const value = Object.prototype.hasOwnProperty.call(msg, 'value') ? msg.value : undefined;
  const clientId = fromId || msg.clientId;
  if (!_shareIsSafePath(path)) return;

  _shareApplyingRemote = true;
  try {
    if (scope === 'shared') {
      if (_shareApplySharedPatch(path, value, clientId) && typeof shareReceive === 'function') {
        shareReceive(path, value);
      }
    } else if (scope === 'me') {
      if (clientId && clientId === window.shareClientId) {
        _shareApplyPatchInPlace(_shareMeRoot, path, value);
      } else if (clientId) {
        let guest = _shareGuestsById.get(clientId);
        if (!guest) {
          guest = {};
          _shareGuestsById.set(clientId, guest);
        }
        _shareApplyPatchInPlace(guest, path, value);
        _shareRebuildGuestsArray();
      }
      if (typeof shareReceive === 'function') {
        shareReceive(path, value);
      }
    }
  } finally {
    _shareApplyingRemote = false;
  }
}

// The server's keep status (welcome.keep or a 'kept' message): { expire, remaining } in ms.
// Without it (an older server, or a room that is not kept) shareKept is false.
function _shareSetKept(keep) {
  const remaining = keep && Number.isFinite(keep.remaining) ? Math.max(0, keep.remaining) : null;
  if (keep && typeof keep === 'object' && remaining !== null) {
    window.shareKept = true;
    _shareKeptSeen = true;
    // The server sends time left, not a clock time, so a phone's clock being off does not matter.
    window.shareKeptUntil = Date.now() + remaining;
  } else {
    window.shareKept = false;
    window.shareKeptUntil = 0;
  }
}

// The room's `shared` was replaced as a whole: shareClear(), or the server refused a write
// and sends its real state back. Writes of mine the server has not applied yet come after
// this on the server, so they stay on screen on top of it.
function _shareApplyReset(sharedValue) {
  const unconfirmed = _shareUnconfirmedPaths();
  const keep = unconfirmed.map(function(p) {
    const v = _shareGetAtPath(_shareSharedRoot, p);
    return [p, v === undefined ? undefined : _shareCloneJson(v)];
  });
  _shareApplyingRemote = true;
  try {
    _shareSharedRoot = sharedValue && typeof sharedValue === 'object' && !Array.isArray(sharedValue)
      ? _shareCloneJson(sharedValue)
      : {};
    for (let i = 0; i < keep.length; i++) {
      _shareApplyPatchInPlace(_shareSharedRoot, keep[i][0], keep[i][1]);
    }
    _shareBindProxies();
  } finally {
    _shareApplyingRemote = false;
  }
}

function _shareHandleMessage(raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (e) {
    debugWarn('share: ignoring non-JSON message');
    return;
  }
  if (!msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'welcome': {
      window.shareClientId = msg.clientId || '';
      window.shareIsHost = !!msg.isHost;
      _shareClearQueues();
      _shareApplyingRemote = true;
      try {
        _shareSharedRoot = msg.shared && typeof msg.shared === 'object' ? _shareCloneJson(msg.shared) : {};
        _shareMeRoot = msg.you && typeof msg.you === 'object' ? _shareCloneJson(msg.you) : _shareCloneJson(_shareMeRoot);
        _shareBindProxies();
        _shareGuestsById = new Map();
        const guests = Array.isArray(msg.guests) ? msg.guests : [];
        for (let i = 0; i < guests.length; i++) {
          const g = guests[i];
          if (g && g.id) {
            _shareGuestsById.set(g.id, g.data && typeof g.data === 'object' ? _shareCloneJson(g.data) : {});
          }
        }
        _shareRebuildGuestsArray();
      } finally {
        _shareApplyingRemote = false;
      }
      _shareSetKept(msg.keep);
      if (_shareProfile && _shareProfile.keep && !window.shareKept) {
        debugWarn('share: keep was asked for, but this room is not kept. Either the room was ' +
          'created without keep and is still open, or the server is older (redeploy P5PhoneShare).');
      }
      _shareSetOwner(msg.owner);
      _shareDirect = msg.direct === true;
      // The welcome says whether the server used the quiet option. An older server ignores it.
      window.shareQuiet = msg.quiet === true;
      if (_shareProfile && _shareProfile.quiet && !window.shareQuiet) {
        debugWarn('share: quiet was asked for, but the server does not support it, so it sends ' +
          'everything (redeploy P5PhoneShare). guests will still update live.');
      }
      window.shareConnected = true;
      window.shareStatus = 'connected';
      window.shareError = '';
      if (!_shareReadySent) {
        _shareReadySent = true;
        if (typeof shareReady === 'function') {
          shareReady();
        }
      }
      debug('share welcome id=' + window.shareClientId + ' host=' + window.shareIsHost);
      break;
    }
    case 'patch':
      _shareApplyRemotePatch(msg, msg.clientId);
      break;
    case 'batch': {
      const ops = Array.isArray(msg.ops) ? msg.ops : [];
      for (let i = 0; i < ops.length; i++) {
        if (ops[i] && typeof ops[i] === 'object') _shareApplyRemotePatch(ops[i], msg.clientId);
      }
      break;
    }
    case 'presence': {
      const before = _shareGuestsById;
      _shareGuestsById = new Map();
      const guests = Array.isArray(msg.guests) ? msg.guests : [];
      for (let i = 0; i < guests.length; i++) {
        const g = guests[i];
        if (g && g.id && g.id !== window.shareClientId) {
          _shareGuestsById.set(g.id, g.data && typeof g.data === 'object' ? _shareCloneJson(g.data) : {});
        }
      }
      _shareRebuildGuestsArray();
      _shareSetOwner(msg.owner);
      // The worker names who joined or left. guests is already up to date when these run.
      if (typeof msg.joined === 'string' && msg.joined !== window.shareClientId &&
          _shareGuestsById.has(msg.joined) && typeof shareJoined === 'function') {
        shareJoined(msg.joined, _shareGuestsById.get(msg.joined));
      }
      if (typeof msg.left === 'string' && msg.left !== window.shareClientId &&
          typeof shareLeft === 'function') {
        shareLeft(msg.left, before.get(msg.left) || {});
      }
      break;
    }
    case 'host': {
      const wasHost = window.shareIsHost;
      window.shareIsHost = !!msg.isHost;
      if (wasHost !== window.shareIsHost && typeof shareHostChanged === 'function') {
        shareHostChanged(window.shareIsHost);
      }
      break;
    }
    case 'emit': {
      // The worker stamps every event with the sender's id, so a sketch can tell who sent it.
      const from = typeof msg.clientId === 'string' ? msg.clientId : null;
      _shareTellListeners(msg.name, msg.data, from);
      if (typeof shareEvent === 'function') {
        shareEvent(msg.name, msg.data, from);
      }
      break;
    }
    case 'kept':
      // Each change moves the deadline; the server says where it is now.
      _shareSetKept(msg);
      break;
    case 'reset':
      _shareApplyReset(msg.shared);
      break;
    case 'error':
      // A write the worker rejected is never echoed; stop waiting on pending writes.
      _sharePending = new Map();
      window.shareError = msg.message || 'Share server error';
      // A rejected write leaves the connection up; only a failed join is an error state.
      if (!window.shareConnected) window.shareStatus = 'error';
      debugError('share: ' + window.shareError);
      break;
    default:
      break;
  }
}

function _shareClearReconnect() {
  if (_shareReconnectTimer) {
    clearTimeout(_shareReconnectTimer);
    _shareReconnectTimer = null;
  }
}

function _shareScheduleReconnect() {
  if (!_shareProfile || !_shareProfile.autoReconnect || _shareReconnectStopped) return;
  if (_shareReconnectTimer) return;
  const delay = _SHARE_RECONNECT_DELAYS[
    Math.min(_shareReconnectAttempt, _SHARE_RECONNECT_DELAYS.length - 1)
  ];
  _shareReconnectAttempt += 1;
  debug('share reconnect in ' + delay + 'ms (attempt ' + _shareReconnectAttempt + ')');
  _shareReconnectTimer = setTimeout(function() {
    _shareReconnectTimer = null;
    shareConnect().catch(function() {});
  }, delay);
}

function shareConnect() {
  if (!_shareProfile) {
    debugError('Call shareSetup() before shareConnect().');
    return Promise.reject(new Error('shareSetup required'));
  }
  if (!isShareSupported()) {
    return Promise.reject(new Error(window.shareError || 'WebSocket unsupported'));
  }

  _shareReconnectStopped = false;
  _shareHiddenClosed = false;
  _shareClearReconnect();
  if (_shareProfile.keepScreenOn) _keepScreenOnCore(true);

  if (_shareSocket && (_shareSocket.readyState === WebSocket.OPEN || _shareSocket.readyState === WebSocket.CONNECTING)) {
    return Promise.resolve();
  }

  window.shareStatus = 'connecting';
  window.shareError = '';
  window.shareConnected = false;
  _shareReadySent = false;

  return new Promise(function(resolve, reject) {
    let settled = false;
    const url = _shareWsUrl();
    debug('share connecting ' + url);

    let socket;
    try {
      socket = new WebSocket(url);
    } catch (err) {
      window.shareStatus = 'error';
      window.shareError = err && err.message ? err.message : String(err);
      reject(err);
      return;
    }

    _shareSocket = socket;

    socket.onopen = function() {
      _shareReconnectAttempt = 0;
      const hello = {
        type: 'hello',
        v: _SHARE_PROTOCOL_VERSION,
        app: _shareProfile.app,
        room: _shareProfile.room,
        // Current state, not the shareSetup() seed: me set before joining or before a
        // reconnect survives, and an emptied room is reseeded from where it was. A kept
        // room is the exception: its content must be able to expire, so a phone that
        // comes back to a room that was kept offers only its starting value.
        me: _shareCloneJson(_shareMeRoot),
        shared: _shareCloneJson(_shareKeptSeen ? _shareProfile.shared : _shareSharedRoot)
      };
      if (_shareProfile.keep) hello.keep = { expire: _shareProfile.keep.expire };
      if (_shareProfile.quiet) hello.quiet = true;
      _shareSend(hello);
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    socket.onmessage = function(event) {
      if (_shareSocket !== socket) return; // replaced by a newer connection
      _shareHandleMessage(event.data);
    };

    socket.onerror = function() {
      window.shareStatus = 'error';
      if (!window.shareError) {
        window.shareError = 'Share WebSocket error';
      }
      if (!settled) {
        settled = true;
        reject(new Error(window.shareError));
      }
    };

    socket.onclose = function() {
      if (_shareSocket && _shareSocket !== socket) return; // replaced by a newer connection
      const wasConnected = window.shareConnected;
      window.shareConnected = false;
      if (window.shareStatus !== 'unsupported') {
        window.shareStatus = _shareReconnectStopped || _shareHiddenClosed ? 'idle' : 'error';
      }
      if (_shareSocket === socket) {
        _shareSocket = null;
      }
      _shareClearQueues();
      // A page that is out of the room must not keep counting phones it can no longer see.
      _shareGuestsById = new Map();
      _shareRebuildGuestsArray();
      window.shareOwner = ''; // still an owned room, and nobody is here as far as this page knows
      if (wasConnected && typeof shareClosed === 'function') {
        shareClosed();
      }
      if (!_shareReconnectStopped && !_shareHiddenClosed) {
        _shareScheduleReconnect();
      }
    };
  });
}

// Close with an explicit code. A bare close() sends no status, and PartyServer cannot
// echo the reserved 1005 back, so the socket would sit half-open on the phone.
function _shareCloseSocket(reason) {
  if (!_shareSocket) return;
  try {
    _shareSocket.close(1000, reason || 'bye');
  } catch (e) { /* ignore */ }
}

function shareDisconnect() {
  _shareReconnectStopped = true;
  _shareHiddenClosed = false;
  _shareClearReconnect();
  _shareClearQueues();
  if (_shareSocket) {
    _shareCloseSocket('disconnect');
    _shareSocket = null;
  }
  window.shareConnected = false;
  window.shareStatus = 'idle';
  window.shareIsHost = false;
  window.shareClientId = '';
  window.shareKept = false;
  window.shareKeptUntil = 0;
  window.shareQuiet = false;
  _shareSetOwner(undefined);
  _shareReadySent = false;
  _shareGuestsById = new Map();
  _shareRebuildGuestsArray();
}

function _shareBindVisibility() {
  if (_shareVisibilityBound || typeof document === 'undefined') return;
  _shareVisibilityBound = true;
  document.addEventListener('visibilitychange', function() {
    if (!_shareProfile || !_shareProfile.disconnectWhenHidden || _shareReconnectStopped) return;
    if (document.visibilityState === 'hidden') {
      if (!_shareSocket && !_shareReconnectTimer) return;
      _shareHiddenClosed = true;
      _shareClearReconnect();
      _shareFlush();
      _shareCloseSocket('hidden');
    } else if (_shareHiddenClosed) {
      shareConnect().catch(function() {});
    }
  });
}

function _normalizePermissionList(permissions) {
  const aliasMap = {
    sensor: 'sensors',
    sensors: 'sensors',
    motion: 'sensors',
    orientation: 'sensors',
    gyro: 'sensors',
    gyroscope: 'sensors',
    accelerometer: 'sensors',
    mic: 'mic',
    microphone: 'mic',
    audioin: 'mic',
    sound: 'sound',
    audio: 'sound',
    audiooutput: 'sound',
    output: 'sound',
    speech: 'speech',
    voice: 'speech',
    recognition: 'speech',
    vibration: 'vibration',
    vibrate: 'vibration',
    haptic: 'vibration',
    haptics: 'vibration',
    torch: 'torch',
    flashlight: 'torch',
    flash: 'torch',
    light: 'torch',
    nfc: 'nfc',
    tag: 'nfc',
    tags: 'nfc',
    geo: 'geo',
    gps: 'geo',
    location: 'geo',
    geolocation: 'geo',
    camera: 'camera',
    video: 'camera',
    webcam: 'camera',
    share: 'share',
    room: 'share',
    rooms: 'share'
  };

  const source = Array.isArray(permissions)
    ? permissions
    : (typeof permissions === 'string' ? permissions.split(/[\s,]+/) : []);
  const normalized = [];

  for (const permission of source) {
    const key = String(permission).trim().toLowerCase().replace(/[-_]/g, '');
    if (!key) continue;

    if (key === 'all') {
      for (const defaultPermission of ['sensors', 'mic']) {
        if (!normalized.includes(defaultPermission)) {
          normalized.push(defaultPermission);
        }
      }
      continue;
    }

    const normalizedPermission = aliasMap[key];
    if (!normalizedPermission) {
      console.warn('p5-phone: Unknown permission type:', permission);
      continue;
    }

    if (!normalized.includes(normalizedPermission)) {
      normalized.push(normalizedPermission);
    }
  }

  if (normalized.length === 0) {
    console.warn('p5-phone: No valid permission types provided. Use sensors, mic, sound, speech, vibration, torch, nfc, geo, camera or share.');
  }

  return normalized;
}

async function _requestPermissionsCore(permissions) {
  const normalized = _normalizePermissionList(permissions);

  // Before the loop: the motion prompt's await would otherwise end the tap first
  if (normalized.some(_isAudioPermission)) {
    _unlockAudioInGesture();
  }
  _focusSketchFrame(); // any permission: the sketch should have focus once the tap is done
  // Joining keeps the screen on, and a wake lock is surest asked for inside the tap.
  if (normalized.includes('share') && (!_shareProfile || _shareProfile.keepScreenOn)) _keepScreenOnCore(true);

  for (const permission of normalized) {
    if (permission === 'sensors') {
      await _requestMotionPermissionsCore();
    } else if (permission === 'mic') {
      await _requestMicrophonePermissionsCore();
    } else if (permission === 'sound') {
      await _requestSoundOutputCore();
    } else if (permission === 'speech') {
      await _requestSpeechPermissionCore();
    } else if (permission === 'vibration') {
      await _requestVibrationPermissionCore();
    } else if (permission === 'torch') {
      await _requestTorchPermissionCore();
    } else if (permission === 'nfc') {
      await _requestNfcPermissionCore();
    } else if (permission === 'geo') {
      await _requestGeoPermissionCore();
    } else if (permission === 'camera') {
      await _requestCameraPermissionCore();
    } else if (permission === 'share') {
      _requestShareJoinCore();
    }
  }

  return normalized;
}

// Wrapped versions that notify the sketch (used by single-permission functions)
async function _requestMotionPermissions() {
  await _requestMotionPermissionsCore();
  _notifySketchReady();
}

async function _requestMicrophonePermissions() {
  await _requestMicrophonePermissionsCore();
  _notifySketchReady();
}

async function _requestSoundOutput() {
  await _requestSoundOutputCore();
  _notifySketchReady();
}

async function _requestSpeechPermission() {
  await _requestSpeechPermissionCore();
  _notifySketchReady();
}

async function _requestVibrationPermission() {
  await _requestVibrationPermissionCore();
  _notifySketchReady();
}

async function _requestTorchPermission() {
  const enabled = await _requestTorchPermissionCore();
  _notifySketchReady();
  return enabled;
}

async function _requestNfcPermission() {
  const enabled = await _requestNfcPermissionCore();
  _notifySketchReady();
  return enabled;
}

async function _requestGeoPermission() {
  const enabled = await _requestGeoPermissionCore();
  _notifySketchReady();
  return enabled;
}

function _notifySketchReady() {
  // Call userSetupComplete if it exists
  if (typeof userSetupComplete === 'function') {
    userSetupComplete();
  }
  
  // Trigger a custom event for more advanced use cases
  window.dispatchEvent(new CustomEvent('permissionsReady', {
    detail: {
      sensors: window.sensorsEnabled,
      microphone: window.micEnabled,
      sound: window.soundEnabled,
      speech: window.speechEnabled,
      vibration: window.vibrationEnabled,
      torch: window.torchEnabled,
      nfc: window.nfcEnabled,
      geo: window.geoEnabled,
      camera: window.cameraEnabled,
      gestures: window.gesturesLocked
    }
  }));
}

// =========================================
// UI CREATION HELPERS
// =========================================

// Bind click, touch and pointer activation to a permission UI element.
// Never stopPropagation here: p5 tracks press state on window (touchstart/touchend
// in 1.x, pointerdown/pointerup in 2.x). The press has already reached p5 by the
// time the release arrives, so swallowing the release leaves mouseIsPressed (and
// touches[]) stuck until the next complete tap and mouseReleased()/touchEnded()
// never fire. preventDefault on touchend still suppresses the synthesized click so
// it cannot land on the sketch once the UI is removed; the handler's own guard
// absorbs the click/touchend/pointerup repeat.
function _addActivationListeners(element, handler) {
  element.addEventListener('click', handler);
  element.addEventListener('touchend', function(e) {
    e.preventDefault();
    handler();
  });
  element.addEventListener('pointerup', function(e) {
    e.preventDefault();
    // A touch pointerup is followed by touchend on the same element. A fast handler
    // would remove the element in between, and a touchend dispatched to a detached
    // element never reaches window, so p5 1.x would miss the release. Let touchend
    // activate instead; click still covers browsers without touch events. Pen counts
    // too: Apple Pencil also fires touch events on iPad.
    if (e.pointerType !== 'mouse' && 'ontouchend' in window) return;
    handler();
  });
}

function _createPermissionButton(buttonText, statusText, onClickHandler) {
  // Remove existing button if present
  _removeExistingUI();
  let activating = false;
  
  // Create button
  const button = document.createElement('button');
  button.id = 'permissionButton';
  button.textContent = buttonText;
  button.style.cssText = `
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    padding: 20px 40px;
    font-size: 18px;
    font-weight: bold;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white;
    border: none;
    border-radius: 12px;
    cursor: pointer;
    z-index: 999999;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    box-shadow: 0 4px 15px rgba(0,0,0,0.2);
    transition: transform 0.2s ease;
    touch-action: manipulation;
  `;
  
  // Create status text
  const status = document.createElement('div');
  status.id = 'permissionStatus';
  status.textContent = statusText;
  status.style.cssText = `
    position: fixed;
    top: 60%;
    left: 50%;
    transform: translate(-50%, 0);
    color: white;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    text-align: center;
    z-index: 999998;
    display: none;
  `;
  
  // Add hover effect
  button.addEventListener('mouseenter', () => {
    button.style.transform = 'translate(-50%, -50%) scale(1.05)';
  });
  
  button.addEventListener('mouseleave', () => {
    button.style.transform = 'translate(-50%, -50%) scale(1)';
  });
  
  // Add multiple event handlers to ensure responsiveness
  const handleButtonClick = async () => {
    if (!activating && button.parentNode) {
      activating = true;
      button.style.display = 'none';
      status.style.display = 'block';
      
      await onClickHandler();
      
      status.style.display = 'none';
      _removeExistingUI();
    }
  };
  
  // Add click, touch, and pointer handlers
  _addActivationListeners(button, handleButtonClick);
  
  document.body.appendChild(button);
  document.body.appendChild(status);
}

function _createTapToEnable(message, onTapHandler) {
  // Remove existing UI if present
  _removeExistingUI();
  let activating = false;
  
  // Create overlay
  const overlay = document.createElement('div');
  overlay.id = 'tapOverlay';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.8);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 999999;
    cursor: pointer;
    touch-action: manipulation;
  `;
  
  // Create message
  const messageDiv = document.createElement('div');
  messageDiv.textContent = message;
  messageDiv.style.cssText = `
    color: white;
    font-size: 24px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    text-align: center;
    padding: 40px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.1);
    backdrop-filter: blur(10px);
  `;
  
  overlay.appendChild(messageDiv);
  
  // Add multiple event handlers to ensure responsiveness
  const handleActivation = async () => {
    if (!activating && overlay.parentNode) {
      activating = true;
      messageDiv.textContent = 'Enabling...';
      await onTapHandler();
      if (overlay.parentNode) {
        document.body.removeChild(overlay);
      }
    }
  };
  
  // Add click, touch, and pointer handlers
  _addActivationListeners(overlay, handleActivation);
  
  document.body.appendChild(overlay);
}

function _removeExistingUI() {
  const button = document.getElementById('permissionButton');
  const status = document.getElementById('permissionStatus');
  const overlay = document.getElementById('tapOverlay');
  const banner = document.getElementById('permissionBanner');
  const minimal = document.getElementById('minimalOverlay');

  if (button) button.remove();
  if (status) status.remove();
  if (overlay) overlay.remove();
  if (banner) banner.remove();
  if (minimal) {
    minimal.remove();
    const kf = document.getElementById('p5phoneMinimalKeyframes');
    if (kf) kf.remove();
  }
}

// =========================================
// ALTERNATIVE UI STYLES
// =========================================

/**
 * Canvas-first-touch: Permissions fire on the user's first touch/click on the p5 canvas.
 * No overlay or button UI is shown. Optionally displays a text hint on the canvas.
 * @param {string|null} message - Optional hint text to display on canvas (or null for no hint)
 * @param {function} onActivateHandler - Async permission handler to run on first interaction
 */
function _createCanvasToEnable(message, onActivateHandler) {
  _removeExistingUI();

  let activated = false;
  let hintInterval = null;
  let canvasWaitTimer = null;
  let documentFallbackAttached = false;
  const maxAttempts = 50;
  let attempts = 0;

  const cleanupListeners = () => {
    if (canvasWaitTimer) {
      clearTimeout(canvasWaitTimer);
      canvasWaitTimer = null;
    }
    document.removeEventListener('touchstart', handleFirstInteraction, true);
    document.removeEventListener('mousedown', handleFirstInteraction, true);
  };

  const stopHintInterval = () => {
    if (hintInterval) {
      clearInterval(hintInterval);
      hintInterval = null;
    }
  };

  // Draw hint text on the canvas if message is provided
  if (message) {
    let hintFrames = 0;
    hintInterval = setInterval(() => {
      hintFrames++;
      if (hintFrames > maxAttempts) {
        stopHintInterval();
        return;
      }
      const canvas = document.querySelector('canvas');
      if (canvas && typeof push === 'function') {
        push();
        fill(255, 255, 255, 200);
        noStroke();
        textAlign(CENTER, CENTER);
        textSize(Math.min(canvas.width, canvas.height) * 0.04);
        text(message, (typeof width !== 'undefined' ? width : canvas.width) / 2,
             (typeof height !== 'undefined' ? height : canvas.height) * 0.9);
        pop();
      }
    }, 50);
  }

  const handleFirstInteraction = async (e) => {
    if (activated) return;
    activated = true;

    stopHintInterval();
    cleanupListeners();

    await onActivateHandler();
  };

  const attachDocumentFallback = () => {
    if (documentFallbackAttached) return;
    documentFallbackAttached = true;
    document.addEventListener('touchstart', handleFirstInteraction, { once: true, capture: true });
    document.addEventListener('mousedown', handleFirstInteraction, { once: true, capture: true });
  };

  const waitForCanvas = () => {
    attempts++;
    const canvas = document.querySelector('canvas');
    if (canvas) {
      canvas.addEventListener('touchstart', handleFirstInteraction, { once: true, capture: true });
      canvas.addEventListener('mousedown', handleFirstInteraction, { once: true, capture: true });
    } else if (attempts < maxAttempts) {
      attachDocumentFallback();
      canvasWaitTimer = setTimeout(waitForCanvas, 50);
    } else {
      attachDocumentFallback();
      stopHintInterval();
      debugWarn('p5-phone: canvas not found after waiting; using document fallback for permission tap.');
    }
  };

  waitForCanvas();
}

/**
 * Banner UI: A slim notification-style banner at top or bottom of screen.
 * Less intrusive than full-screen overlay or centered button.
 * @param {string} message - Banner text
 * @param {string} position - 'top' or 'bottom'
 * @param {function} onActivateHandler - Async permission handler
 */
function _createBannerToEnable(message, position, onActivateHandler) {
  _removeExistingUI();
  let activating = false;
  
  const banner = document.createElement('div');
  banner.id = 'permissionBanner';
  
  const isTop = position === 'top';
  banner.style.cssText = `
    position: fixed;
    ${isTop ? 'top: 0;' : 'bottom: 0;'}
    left: 0;
    width: 100%;
    padding: 16px 20px;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white;
    font-size: 16px;
    font-weight: 600;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    text-align: center;
    z-index: 999999;
    cursor: pointer;
    touch-action: manipulation;
    box-shadow: ${isTop ? '0 2px 10px rgba(0,0,0,0.3)' : '0 -2px 10px rgba(0,0,0,0.3)'};
    transition: opacity 0.3s ease, transform 0.3s ease;
    transform: translateY(${isTop ? '-100%' : '100%'});
  `;
  
  banner.textContent = message;
  document.body.appendChild(banner);
  
  // Slide in animation
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      banner.style.transform = 'translateY(0)';
    });
  });
  
  const handleActivation = async () => {
    if (activating || !banner.parentNode) return;
    activating = true;
    
    banner.textContent = 'Enabling...';
    banner.style.pointerEvents = 'none';
    
    await onActivateHandler();
    
    // Slide out animation
    banner.style.transform = `translateY(${isTop ? '-100%' : '100%'})`;
    banner.style.opacity = '0';
    setTimeout(() => {
      if (banner.parentNode) banner.remove();
    }, 300);
  };
  
  _addActivationListeners(banner, handleActivation);
}

/**
 * Minimal UI: A bare semi-transparent full-screen overlay with an optional
 * radiating circular icon in the center. Less visual chrome than the Tap
 * frosted message box — designed to sit cleanly over the sketch.
 *
 * Signature flexibility (mirrors how Tap is called):
 *   _createMinimalToEnable(message, options, onActivateHandler)
 *   _createMinimalToEnable(options, onActivateHandler)        // options may carry message
 *   _createMinimalToEnable(message, onActivateHandler)        // default options
 *
 * @param {string|Object|null} messageOrOpts - Overlay text (string|null) or an options object
 * @param {Object} [options] - { color, opacity, icon, iconColor, iconSize, message }
 * @param {function} onActivateHandler - Async permission handler to run on tap
 */
function _createMinimalToEnable(messageOrOpts, options, onActivateHandler) {
  _removeExistingUI();

  // Normalize the flexible signature into (message, options, handler).
  let message = messageOrOpts;
  if (messageOrOpts && typeof messageOrOpts === 'object') {
    options = options || {};
    message = messageOrOpts.message != null ? messageOrOpts.message : null;
    options = Object.assign({}, messageOrOpts, options);
    delete options.message;
  }
  options = options || {};
  const color = options.color || '#000000';
  const opacity = typeof options.opacity === 'number' ? options.opacity : 0.5;
  const showIcon = options.icon !== false; // default true
  const iconColor = options.iconColor || '#ffffff';
  const iconSize = typeof options.iconSize === 'number' ? options.iconSize : 14;

  // Parse the overlay color into r,g,b so we can apply opacity independently.
  const rgb = _parseColorToRgb(color);
  const bg = rgb
    ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${opacity})`
    : `rgba(0, 0, 0, ${opacity})`;

  let activating = false;

  // Inject the keyframes once.
  if (!document.getElementById('p5phoneMinimalKeyframes')) {
    const style = document.createElement('style');
    style.id = 'p5phoneMinimalKeyframes';
    style.textContent = `
      @keyframes p5phoneMinimalPulse {
        0%   { transform: translate(-50%, -50%) scale(1);   opacity: 0.55; }
        70%  { opacity: 0; }
        100% { transform: translate(-50%, -50%) scale(2.6); opacity: 0; }
      }
      @keyframes p5phoneMinimalCorePulse {
        0%, 100% { transform: translate(-50%, -50%) scale(1);   opacity: 0.9; }
        50%      { transform: translate(-50%, -50%) scale(1.25); opacity: 1; }
      }`;
    document.head.appendChild(style);
  }

  const overlay = document.createElement('div');
  overlay.id = 'minimalOverlay';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: ${bg};
    z-index: 999999;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  `;

  // Center stack for the icon and optional message.
  const center = document.createElement('div');
  center.style.cssText = `
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 22px;
    pointer-events: none;
  `;

  if (showIcon) {
    const iconWrap = document.createElement('div');
    iconWrap.style.cssText = `
      position: relative;
      width: ${iconSize}px;
      height: ${iconSize}px;
    `;
    // Radiating rings.
    for (let i = 0; i < 3; i++) {
      const ring = document.createElement('span');
      ring.style.cssText = `
        position: absolute;
        top: 50%;
        left: 50%;
        width: ${iconSize}px;
        height: ${iconSize}px;
        border-radius: 50%;
        border: 2px solid ${iconColor};
        transform: translate(-50%, -50%) scale(1);
        opacity: 0;
        animation: p5phoneMinimalPulse 2.4s ease-out infinite;
        animation-delay: ${i * 0.8}s;
      `;
      iconWrap.appendChild(ring);
    }
    // Solid core dot.
    const dot = document.createElement('span');
    dot.style.cssText = `
      position: absolute;
      top: 50%;
      left: 50%;
      width: ${iconSize}px;
      height: ${iconSize}px;
      border-radius: 50%;
      background: ${iconColor};
      transform: translate(-50%, -50%) scale(1);
      animation: p5phoneMinimalCorePulse 2.4s ease-in-out infinite;
    `;
    iconWrap.appendChild(dot);
    center.appendChild(iconWrap);
  }

  if (message) {
    const msg = document.createElement('div');
    msg.textContent = message;
    msg.style.cssText = `
      color: ${iconColor};
      font-size: 15px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      text-align: center;
      letter-spacing: 0.02em;
      opacity: 0.9;
      max-width: 80vw;
    `;
    center.appendChild(msg);
  }

  overlay.appendChild(center);

  const removeOverlay = () => {
    if (overlay.parentNode) overlay.remove();
    const kf = document.getElementById('p5phoneMinimalKeyframes');
    // Only drop the keyframes if no other minimal overlay is using them.
    if (kf && !document.getElementById('minimalOverlay')) kf.remove();
  };

  const handleActivation = async () => {
    if (!activating && overlay.parentNode) {
      activating = true;
      overlay.style.cursor = 'wait';
      await onActivateHandler();
      removeOverlay();
    }
  };

  _addActivationListeners(overlay, handleActivation);

  document.body.appendChild(overlay);
}

/**
 * Parse a CSS color string (#hex, rgb(), rgba(), or color name) into {r,g,b}.
 * Returns null if the value cannot be resolved in the current document.
 * @param {string} color
 * @returns {{r:number,g:number,b:number}|null}
 */
function _parseColorToRgb(color) {
  if (!color || typeof color !== 'string') return null;
  const trimmed = color.trim();
  try {
    const probe = document.createElement('span');
    probe.style.color = trimmed;
    // Setting an invalid value leaves color empty.
    if (!probe.style.color) return null;
    document.head.appendChild(probe);
    const computed = window.getComputedStyle(probe).color;
    probe.remove();
    const m = computed.match(/rgba?\(([^)]+)\)/i);
    if (!m) return null;
    const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
    if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
    return { r: parts[0], g: parts[1], b: parts[2] };
  } catch (e) {
    return null;
  }
}

/**
 * Custom element binding: Attach permission trigger to any existing DOM element.
 * Users build their own UI and just bind the permission handler.
 * @param {string} selector - CSS selector for the target element
 * @param {function} onActivateHandler - Async permission handler
 */
function _bindPermissionTo(selector, onActivateHandler) {
  let activated = false;
  
  const attach = () => {
    const element = document.querySelector(selector);
    if (!element) {
      console.warn(`p5-phone: Element "${selector}" not found. Retrying...`);
      setTimeout(attach, 100);
      return;
    }
    
    const handleActivation = async () => {
      if (activated) return;
      activated = true;
      
      await onActivateHandler();
    };
    
    // No stopPropagation: p5 1.x must see this touchend (see _addActivationListeners)
    element.addEventListener('click', handleActivation);
    element.addEventListener('touchend', function(e) {
      e.preventDefault();
      handleActivation();
    });
  };
  
  // Wait for DOM to be ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach);
  } else {
    attach();
  }
}

// =========================================
// GESTURE BLOCKING IMPLEMENTATION
// =========================================

function _lockGesturesEmbedded(target) {
  _gestureLockState.appliedStyles.touchAction = target.style.touchAction;
  target.style.touchAction = 'none';

  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartedOnTarget = false;

  const touchStartHandler = function(e) {
    touchStartedOnTarget = target.contains(e.target);
    if (!touchStartedOnTarget || !e.touches || e.touches.length === 0) return;

    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  };

  const touchMoveHandler = function(e) {
    if (!touchStartedOnTarget || !target.contains(e.target)) return;
    if (!e.touches || e.touches.length === 0) return;

    const currentX = e.touches[0].clientX;
    const currentY = e.touches[0].clientY;
    const deltaY = currentY - touchStartY;

    if (window.pageYOffset === 0 && deltaY > 0) {
      e.preventDefault();
      return;
    }

    if (_isPermissionUIElement(e.target)) return;

    e.preventDefault();
  };

  let lastTouchEnd = 0;
  const touchEndHandler = function(e) {
    if (!touchStartedOnTarget || !target.contains(e.target)) return;
    if (_isPermissionUIElement(e.target) || _isPageControl(e.target)) return;

    const now = Date.now();
    if (now - lastTouchEnd <= 300) {
      e.preventDefault();
    }
    lastTouchEnd = now;
  };

  const gestureHandler = function(e) {
    if (target.contains(e.target)) {
      e.preventDefault();
    }
  };

  const contextMenuHandler = function(e) {
    if (target.contains(e.target) && !_isFormControl(e.target)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const captureOptions = { passive: false, capture: true };
  _addTrackedListener(target, 'touchstart', touchStartHandler, captureOptions);
  _addTrackedListener(target, 'touchmove', touchMoveHandler, captureOptions);
  _addTrackedListener(target, 'touchend', touchEndHandler, false);
  _addTrackedListener(target, 'gesturestart', gestureHandler, false);
  _addTrackedListener(target, 'gesturechange', gestureHandler, false);
  _addTrackedListener(target, 'gestureend', gestureHandler, false);
  _addTrackedListener(target, 'contextmenu', contextMenuHandler, false);
}

function _lockGesturesFullscreen(options) {
  const { warnBeforeLeave, trapHistory } = options;

  if (trapHistory) {
    _gestureLockState.savedHandlers.onpopstate = window.onpopstate;
    window.history.pushState(null, '', window.location.href);
    _gestureLockState.historyTrapped = true;

    const popstateHandler = function() {
      window.history.pushState(null, '', window.location.href);
    };
    window.onpopstate = popstateHandler;
  }

  if (warnBeforeLeave) {
    const beforeUnloadHandler = function(e) {
      e.preventDefault();
      e.returnValue = '';
    };
    _addTrackedListener(window, 'beforeunload', beforeUnloadHandler, false);
  }

  let touchStartX = 0;
  let touchStartY = 0;
  const edgeThreshold = 20;

  const touchStartHandler = function(e) {
    if (e.touches && e.touches.length > 0) {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;

      // A text field or button near the edge still has to take a tap
      if ((touchStartX < edgeThreshold ||
          touchStartX > window.innerWidth - edgeThreshold) &&
          !_isPageControl(e.target)) {
        e.preventDefault();
      }
    }
  };

  const touchMoveHandler = function(e) {
    if (!e.touches || e.touches.length === 0) return;

    const currentX = e.touches[0].clientX;
    const currentY = e.touches[0].clientY;
    const deltaX = currentX - touchStartX;
    const deltaY = currentY - touchStartY;

    if ((touchStartX < edgeThreshold && deltaX > 0) ||
        (touchStartX > window.innerWidth - edgeThreshold && deltaX < 0)) {
      e.preventDefault();
      e.stopPropagation();
    }

    if (window.pageYOffset === 0 && deltaY > 0) {
      e.preventDefault();
    }

    if (e.target && e.target.tagName === 'CANVAS' &&
        !document.getElementById('tapOverlay') &&
        !document.getElementById('permissionButton')) {
      e.preventDefault();
    }
  };

  const captureOptions = { passive: false, capture: true };
  _addTrackedListener(document, 'touchstart', touchStartHandler, captureOptions);
  _addTrackedListener(document, 'touchmove', touchMoveHandler, captureOptions);

  const gestureHandler = function(e) {
    e.preventDefault();
  };
  _addTrackedListener(document, 'gesturestart', gestureHandler, false);
  _addTrackedListener(document, 'gesturechange', gestureHandler, false);
  _addTrackedListener(document, 'gestureend', gestureHandler, false);

  let lastTouchEnd = 0;
  const touchEndHandler = function(e) {
    // A second tap on a form control or button is a word selection, a checkbox toggle or
    // another press, not a zoom (their touch-action: manipulation stops the browser's own)
    if (_isPermissionUIElement(e.target) || _isPageControl(e.target)) return;

    const now = Date.now();
    if (now - lastTouchEnd <= 300) {
      e.preventDefault();
    }
    lastTouchEnd = now;
  };
  _addTrackedListener(document, 'touchend', touchEndHandler, false);

  _gestureLockState.savedHandlers.oncontextmenu = window.oncontextmenu;
  window.oncontextmenu = function(e) {
    // Right-click or long-press in a text field still offers Paste
    if (_isFormControl(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    return false;
  };
}

function _initializeP5TouchOverrides() {
  // Wait for p5 to be ready by checking for a canvas element or p5 instance
  const maxAttempts = 50; // Stop after 5 seconds (50 * 100ms)
  let attempts = 0;
  
  const tryOverride = () => {
    // unlockGestures() (or remove()) ran first: leave the sketch's handlers alone
    if (!_gestureLockState.locked) return;
    attempts++;
    // Check multiple signals that p5 setup has completed
    const p5Ready = (typeof p5 !== 'undefined' && p5.instance) ||
                    document.querySelector('canvas') ||
                    (typeof window.setup === 'function' && typeof window.draw === 'function');
    
    if (p5Ready) {
      _overrideP5Touch();
    } else if (attempts < maxAttempts) {
      setTimeout(tryOverride, 100);
    } else {
      console.warn('p5-phone: Could not detect p5.js setup completion. Touch overrides not applied.');
    }
  };
  
  setTimeout(tryOverride, 100);
}

// What the wrapped handlers return to p5: false makes p5 cancel the press, which keeps the
// page from scrolling or zooming. A press on a form control or button is not cancelled, so
// a field still takes focus and a button still gets its click (p5 listens on window, so it
// sees presses outside the canvas too; p5.js 1.x cancels a tap's touchstart and touchend).
function _lockedPressResult(e) {
  return _isPageControl(e && e.target) ? undefined : false;
}

function _overrideP5Touch() {
  if (_gestureLockState.savedHandlers.p5Callbacks) return;

  const saved = {
    mousePressed: window.mousePressed || function() {},
    mouseDragged: window.mouseDragged || function() {},
    mouseReleased: window.mouseReleased || function() {}
  };

  // In p5.js 2.0, touch and mouse are unified via Pointer API.
  // mousePressed/mouseDragged/mouseReleased fire for ALL pointer types (mouse + touch).
  // In p5.js 1.x, touchStarted/touchMoved/touchEnded are separate from mouse callbacks.
  // We wrap both sets for 1.x, and only mouse callbacks for 2.0.
  if (!_isP5v2Runtime()) {
    saved.touchStarted = window.touchStarted || function() {};
    saved.touchMoved = window.touchMoved || function() {};
    saved.touchEnded = window.touchEnded || function() {};

    window.touchStarted = function(e) {
      saved.touchStarted(e);
      return _lockedPressResult(e);
    };

    window.touchMoved = function(e) {
      saved.touchMoved(e);
      return _lockedPressResult(e);
    };

    window.touchEnded = function(e) {
      saved.touchEnded(e);
      return _lockedPressResult(e);
    };
  }

  window.mousePressed = function(e) {
    saved.mousePressed(e);
    return _lockedPressResult(e);
  };

  window.mouseDragged = function(e) {
    saved.mouseDragged(e);
    return _lockedPressResult(e);
  };

  window.mouseReleased = function(e) {
    saved.mouseReleased(e);
    return _lockedPressResult(e);
  };

  _gestureLockState.savedHandlers.p5Callbacks = saved;
  if (!window._gestureHandlerAssignWarned) {
    window._gestureHandlerAssignWarned = true;
    debugWarn('Assign touch/mouse handlers before lockGestures(); reassigning them afterward may bypass gesture blocking.');
  }
}

// =========================================
// LEGACY COMPATIBILITY
// =========================================

// Initialize gesture blocking on DOM load for backward compatibility
document.addEventListener('DOMContentLoaded', function() {
  // Check for old-style HTML elements
  const startButton = document.getElementById('startButton');
  const statusText = document.getElementById('statusText');
  
  if (startButton && statusText) {
    console.warn('⚠️  Legacy HTML elements detected. Consider using the new API functions instead.');
    // Maintain backward compatibility
    startButton.addEventListener('click', async () => {
      startButton.classList.add('hidden');
      statusText.classList.remove('hidden');
      statusText.textContent = 'Requesting permissions...';
      
      await _requestMotionPermissions();
      await _requestMicrophonePermissions();
      
      statusText.classList.add('hidden');
    });
    
    lockGestures({ mode: 'fullscreen' }); // Auto-lock gestures for legacy mode
  }
});

// =========================================
// DEBUG SYSTEM - ON-SCREEN CONSOLE
// =========================================

// Debug system state
let _debugPanel = null;
let _debugVisible = false;
let _debugMessages = [];
const MAX_DEBUG_MESSAGES = 20;

/**
 * Show the on-screen debug panel
 */
function showDebug() {
  _createDebugPanel();
  _debugPanel.style.display = 'block';
  _debugVisible = true;
  window._debugVisible = true; // Global flag
  
  // Set up console overrides for future calls
  _setupConsoleOverrides();
  
  // Immediately show any early errors that might have been caught
  _displayEarlyErrors();
}

/**
 * Hide the on-screen debug panel
 */
function hideDebug() {
  if (_debugPanel) {
    _debugPanel.style.display = 'none';
    _debugVisible = false;
  }
}

/**
 * Toggle the debug panel visibility
 */
function toggleDebug() {
  if (_debugVisible) {
    hideDebug();
  } else {
    showDebug();
  }
}

/**
 * Debug function - works like console.log but shows on screen
 * Also logs to browser console
 */
function debug(...args) {
  // Also log to browser console
  console.log(...args);
  
  // Format arguments like console.log does
  const message = args.map(arg => {
    if (typeof arg === 'object' && arg !== null) {
      try {
        return JSON.stringify(arg, null, 2);
      } catch (e) {
        return String(arg);
      }
    }
    return String(arg);
  }).join(' ');
  
  _addDebugMessage(message, 'log');
}

/**
 * Error function - shows errors on screen with red styling
 * Also logs to browser console as error
 */
function debugError(...args) {
  // Use original console.error to avoid infinite loop
  const originalError = window._originalConsoleError || console.error;
  originalError.apply(console, args);
  
  // Format arguments like console.log does
  const message = args.map(arg => {
    if (typeof arg === 'object' && arg !== null) {
      try {
        return JSON.stringify(arg, null, 2);
      } catch (e) {
        return String(arg);
      }
    }
    return String(arg);
  }).join(' ');
  
  _addDebugMessage(`❌ ERROR: ${message}`, 'error');
}

/**
 * Warning function - shows warnings on screen with yellow styling
 * Also logs to browser console as warning
 */
function debugWarn(...args) {
  // Use original console.warn to avoid infinite loop
  const originalWarn = window._originalConsoleWarn || console.warn;
  originalWarn.apply(console, args);
  
  // Format arguments like console.log does
  const message = args.map(arg => {
    if (typeof arg === 'object' && arg !== null) {
      try {
        return JSON.stringify(arg, null, 2);
      } catch (e) {
        return String(arg);
      }
    }
    return String(arg);
  }).join(' ');
  
  _addDebugMessage(`⚠️ WARNING: ${message}`, 'warning');
}

/**
 * Internal function to add messages to debug panel
 */
function _addDebugMessage(message, type = 'log') {
  // Add timestamp
  const timestamp = new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3
  });
  
  const timestampedMessage = {
    text: `[${timestamp}] ${message}`,
    type: type
  };
  
  // Add to message history
  _debugMessages.push(timestampedMessage);
  if (_debugMessages.length > MAX_DEBUG_MESSAGES) {
    _debugMessages.shift();
  }
  
  // Update display if panel exists
  if (_debugPanel) {
    _updateDebugDisplay();
  }
}

/**
 * Clear all debug messages
 */
debug.clear = function() {
  _debugMessages = [];
  if (_debugPanel) {
    _updateDebugDisplay();
  }
  console.clear();
};

// Make debug functions globally accessible
window.debug = debug;
window.debugError = debugError;
window.debugWarn = debugWarn;
window.showDebug = showDebug;
window.hideDebug = hideDebug;
window.toggleDebug = toggleDebug;

// Make permission functions globally accessible
window.lockGestures = lockGestures;
window.unlockGestures = unlockGestures;

// Device detection
window.isMobile = _isMobileDevice();
window.isDesktop = !_isMobileDevice();

// Desktop QR dev helper
window.showDesktopQr = showDesktopQr;
window.hideDesktopQr = hideDesktopQr;
window.setQrUrl = setQrUrl;
window.enableGyroTap = enableGyroTap;
window.enableGyroButton = enableGyroButton;
window.enableSensorTap = enableGyroTap;
window.enableSensorButton = enableGyroButton;
window.enableMicTap = enableMicTap;
window.enableMicButton = enableMicButton;
window.enableSoundTap = enableSoundTap;
window.enableSoundButton = enableSoundButton;
window.enableSpeechTap = enableSpeechTap;
window.enableSpeechButton = enableSpeechButton;
window.enableVibrationTap = enableVibrationTap;
window.enableVibrationButton = enableVibrationButton;
window.vibrate = vibrate;
window.stopVibration = stopVibration;
window.enableNfcTap = enableNfcTap;
window.enableNfcButton = enableNfcButton;
window.stopNfc = stopNfc;
window.setNfcTagAlias = setNfcTagAlias;
window.getNfcTagAlias = getNfcTagAlias;
window.isNfcTag = isNfcTag;
window.enableGeoTap = enableGeoTap;
window.enableGeoButton = enableGeoButton;
window.stopGeo = stopGeo;
window.setGeoOptions = setGeoOptions;
window.getGeoPosition = getGeoPosition;
window.geoDistance = geoDistance;
window.geoInPolygon = geoInPolygon;
window.isBleSupported = isBleSupported;
window.bleSetup = bleSetup;
window.bleConnect = bleConnect;
window.bleDisconnect = bleDisconnect;
window.bleRead = bleRead;
window.bleWrite = bleWrite;
window.enableBleTap = enableBleTap;
window.enableBleButton = enableBleButton;
window.isShareSupported = isShareSupported;
window.shareSetup = shareSetup;
window.shareConnect = shareConnect;
window.shareDisconnect = shareDisconnect;
window.shareSet = shareSet;
window.shareSetMe = shareSetMe;
window.shareEmit = shareEmit;
window.shareOn = shareOn;
window.shareClear = shareClear;
window.shareGuest = shareGuest;
window.guestsWith = guestsWith;
window.shareStatusText = shareStatusText;
window.keepScreenOn = keepScreenOn;
window.getShareJoinUrl = getShareJoinUrl;
window.enableShareTap = enableShareTap;
window.enableShareButton = enableShareButton;
window.enableAllTap = enableAllTap;
window.enableAllButton = enableAllButton;
window.enablePermissionsTap = enablePermissionsTap;
window.enablePermissionsButton = enablePermissionsButton;
window.enableHardwareTap = enablePermissionsTap;
window.enableHardwareButton = enablePermissionsButton;

// Canvas-first-touch style
window.enableGyroCanvas = enableGyroCanvas;
window.enableSensorCanvas = enableGyroCanvas;
window.enableMicCanvas = enableMicCanvas;
window.enableSoundCanvas = enableSoundCanvas;
window.enableSpeechCanvas = enableSpeechCanvas;
window.enableVibrationCanvas = enableVibrationCanvas;
window.enableNfcCanvas = enableNfcCanvas;
window.enableGeoCanvas = enableGeoCanvas;
window.enableBleCanvas = enableBleCanvas;
window.enableShareCanvas = enableShareCanvas;
window.enableAllCanvas = enableAllCanvas;
window.enableCameraCanvas = enableCameraCanvas;
window.enablePermissionsCanvas = enablePermissionsCanvas;
window.enableHardwareCanvas = enablePermissionsCanvas;

// Banner style
window.enableGyroBanner = enableGyroBanner;
window.enableSensorBanner = enableGyroBanner;
window.enableMicBanner = enableMicBanner;
window.enableSoundBanner = enableSoundBanner;
window.enableSpeechBanner = enableSpeechBanner;
window.enableVibrationBanner = enableVibrationBanner;
window.enableNfcBanner = enableNfcBanner;
window.enableGeoBanner = enableGeoBanner;
window.enableBleBanner = enableBleBanner;
window.enableShareBanner = enableShareBanner;
window.enableAllBanner = enableAllBanner;
window.enableCameraBanner = enableCameraBanner;
window.enablePermissionsBanner = enablePermissionsBanner;
window.enableHardwareBanner = enablePermissionsBanner;

// Minimal style
window.enableGyroMinimal = enableGyroMinimal;
window.enableSensorMinimal = enableGyroMinimal;
window.enableMicMinimal = enableMicMinimal;
window.enableSoundMinimal = enableSoundMinimal;
window.enableSpeechMinimal = enableSpeechMinimal;
window.enableVibrationMinimal = enableVibrationMinimal;
window.enableNfcMinimal = enableNfcMinimal;
window.enableGeoMinimal = enableGeoMinimal;
window.enableBleMinimal = enableBleMinimal;
window.enableShareMinimal = enableShareMinimal;
window.enableAllMinimal = enableAllMinimal;
window.enableCameraMinimal = enableCameraMinimal;
window.enablePermissionsMinimal = enablePermissionsMinimal;
window.enableHardwareMinimal = enablePermissionsMinimal;
window.enableTorchMinimal = enableTorchMinimal;
window.enableFlashlightMinimal = enableFlashlightMinimal;

// Custom element binding
window.enableGyroOn = enableGyroOn;
window.enableSensorOn = enableGyroOn;
window.enableMicOn = enableMicOn;
window.enableSoundOn = enableSoundOn;
window.enableSpeechOn = enableSpeechOn;
window.enableVibrationOn = enableVibrationOn;
window.enableNfcOn = enableNfcOn;
window.enableGeoOn = enableGeoOn;
window.enableBleOn = enableBleOn;
window.enableShareOn = enableShareOn;
window.enableAllOn = enableAllOn;
window.enableCameraOn = enableCameraOn;
window.enablePermissionsOn = enablePermissionsOn;
window.enableHardwareOn = enablePermissionsOn;

/**
 * Set up console overrides to capture console.error and console.warn
 */
function _setupConsoleOverrides() {
  // Only override once
  if (window._consoleOverrideSet) return;
  window._consoleOverrideSet = true;
  
  // Store original console methods for debug functions to use
  // Verify originals are functions before storing
  if (typeof console.error === 'function') {
    window._originalConsoleError = console.error;
  }
  if (typeof console.warn === 'function') {
    window._originalConsoleWarn = console.warn;
  }
  
  // Override console.error to also show in debug panel
  console.error = function(...args) {
    try {
      window._originalConsoleError.apply(console, args);
    } catch (e) { /* prevent override from breaking error flow */ }
    if (_debugVisible) {
      debugError(...args);
    }
  };
  
  // Override console.warn to also show in debug panel
  console.warn = function(...args) {
    try {
      window._originalConsoleWarn.apply(console, args);
    } catch (e) { /* prevent override from breaking warn flow */ }
    if (_debugVisible) {
      debugWarn(...args);
    }
  };
}

/**
 * Display any errors that were caught before the debug panel was ready
 */
function _displayEarlyErrors() {
  if (window._earlyErrors && window._earlyErrors.length > 0) {
    debugError(`🚨 Found ${window._earlyErrors.length} early error(s):`);
    window._earlyErrors.forEach(error => {
      debugError(error.message);
      if (error.stack) {
        debugError('Stack trace:', error.stack);
      }
    });
    window._earlyErrors = []; // Clear after displaying
  }
}

/**
 * Create the debug panel DOM element
 */
function _createDebugPanel() {
  if (_debugPanel) return;
  
  _debugPanel = document.createElement('div');
  _debugPanel.id = 'mobile-debug-panel';
  _debugPanel.innerHTML = `
    <div id="mobile-debug-header">
      <span>Debug</span>
      <button id="mobile-debug-close">×</button>
    </div>
    <div id="mobile-debug-content"></div>
  `;
  
  // Add styles
  const style = document.createElement('style');
  style.textContent = `
    #mobile-debug-panel {
      position: fixed;
      top: 20px;
      right: 20px;
      width: 350px;
      max-width: calc(100vw - 40px);
      max-height: 400px;
      background: rgba(0, 0, 0, 0.9);
      color: #ffffff;
      font-family: 'Courier New', monospace;
      font-size: 12px;
      border-radius: 8px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
      z-index: 10000;
      display: none;
    }
    
    #mobile-debug-header {
      background: rgba(255, 255, 255, 0.1);
      padding: 8px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.2);
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-radius: 8px 8px 0 0;
    }
    
    #mobile-debug-header span {
      font-weight: bold;
      font-size: 13px;
    }
    
    #mobile-debug-close {
      background: none;
      border: none;
      color: #ffffff;
      font-size: 18px;
      cursor: pointer;
      padding: 0;
      width: 20px;
      height: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    
    #mobile-debug-close:hover {
      background: rgba(255, 255, 255, 0.1);
      border-radius: 4px;
    }
    
    #mobile-debug-content {
      padding: 12px;
      max-height: 340px;
      overflow-y: auto;
      word-wrap: break-word;
      line-height: 1.4;
    }
    
    .debug-message {
      margin-bottom: 4px;
      white-space: pre-wrap;
    }
    
    .debug-message.error {
      color: #ff6b6b;
      background: rgba(255, 107, 107, 0.1);
      padding: 4px;
      border-radius: 3px;
      border-left: 3px solid #ff6b6b;
    }
    
    .debug-message.warning {
      color: #ffd93d;
      background: rgba(255, 217, 61, 0.1);
      padding: 4px;
      border-radius: 3px;
      border-left: 3px solid #ffd93d;
    }
    
    .debug-timestamp {
      color: #888;
      font-size: 10px;
    }
    
    @media (max-width: 480px) {
      #mobile-debug-panel {
        width: calc(100vw - 20px);
        right: 10px;
        top: 10px;
      }
    }
  `;
  
  document.head.appendChild(style);
  document.body.appendChild(_debugPanel);
  
  // Add close button functionality
  document.getElementById('mobile-debug-close').onclick = hideDebug;
  
  // Update display with existing messages
  _updateDebugDisplay();
}

/**
 * Update the debug panel display with current messages
 */
function _updateDebugDisplay() {
  if (!_debugPanel) return;

  const content = document.getElementById('mobile-debug-content');
  if (!content) return;

  content.replaceChildren();
  for (const msg of _debugMessages) {
    const div = document.createElement('div');
    div.className = 'debug-message';
    if (typeof msg === 'object' && msg !== null && msg.type) {
      div.classList.add(msg.type);
      div.textContent = msg.text;
    } else {
      div.textContent = typeof msg === 'string' ? msg : String(msg);
    }
    content.appendChild(div);
  }

  // Auto-scroll to bottom
  content.scrollTop = content.scrollHeight;
}

// =========================================
// PHONE CAMERA - ML5-OPTIMIZED VIDEO CAPTURE
// =========================================

/**
 * PhoneCamera class - Video capture optimized for ML5 integration
 * Handles camera switching, mirroring, display modes, and coordinate mapping
 */
class PhoneCamera {
  constructor(active = 'user', mirror = true, mode = 'fitHeight') {
    this._active = active;
    this._mirror = mirror;
    this._mode = mode;
    this._fixedWidth = 640;
    this._fixedHeight = 480;
    this._video = null;
    this._ready = false;
    this._p5Instance = window;
    this._onReadyCallback = null;
    
    // Store reference to createCapture for later use
    this._createCaptureRef = null;
    
    // Register this camera instance globally
    if (!window._phoneCameras) {
      window._phoneCameras = [];
    }
    window._phoneCameras.push(this);
    
    // Don't initialize immediately - wait for enableCameraTap() or explicit initialization
    // This fixes iOS rotation bug where camera was initialized before permissions granted
  }
  
  // ========================================
  // READ-ONLY PROPERTIES
  // ========================================
  
  get ready() {
    return this._ready;
  }
  
  get video() {
    return this._video;
  }
  
  get videoElement() {
    // Returns the native HTML video element for ML5/other libraries
    return this._video ? this._video.elt : null;
  }
  
  get width() {
    if (!this._ready) return 0;
    const dims = this.getDimensions();
    return dims.width;
  }
  
  get height() {
    if (!this._ready) return 0;
    const dims = this.getDimensions();
    return dims.height;
  }
  
  // ========================================
  // READ-WRITE PROPERTIES
  // ========================================
  
  get active() {
    return this._active;
  }
  
  set active(value) {
    if (value !== 'user' && value !== 'environment') {
      console.error('PhoneCamera: active must be "user" or "environment"');
      return;
    }
    if (this._active !== value) {
      this._active = value;
      if (this._ready) {
        this._switchCamera();
      }
    }
  }
  
  get mirror() {
    return this._mirror;
  }
  
  set mirror(value) {
    this._mirror = !!value;
  }
  
  get mode() {
    return this._mode;
  }
  
  set mode(value) {
    const validModes = ['fitWidth', 'fitHeight', 'cover', 'contain', 'fixed'];
    if (!validModes.includes(value)) {
      console.error('PhoneCamera: mode must be one of:', validModes.join(', '));
      return;
    }
    this._mode = value;
  }
  
  get fixedWidth() {
    return this._fixedWidth;
  }
  
  set fixedWidth(value) {
    this._fixedWidth = Math.max(1, value);
  }
  
  get fixedHeight() {
    return this._fixedHeight;
  }
  
  set fixedHeight(value) {
    this._fixedHeight = Math.max(1, value);
  }
  
  /**
   * Set callback to run when video is fully ready
   * @param {function} callback - Function to call when video is ready for ML5
   */
  onReady(callback) {
    this._onReadyCallback = callback;
    
    // If already ready, call immediately
    if (this._ready && this._video && this._video.elt && this._video.elt.readyState >= 2) {
      callback();
    } else if (this._video) {
      // Video exists but not ready yet - start checking
      this._checkVideoReady();
    }
    // If video doesn't exist yet, callback will fire when _initializeCamera completes
  }
  
  // ========================================
  // INTERNAL METHODS
  // ========================================
  
  _initializeCamera() {
    if (this._ready || this._video) return;
    
    const constraints = {
      video: {
        facingMode: this._active
      },
      audio: false
    };
    
    // Use p5's createCapture. No callback: p5.js 2.2.3 checks the arguments as
    // (type, flipped, callback) and logs "Expected object at the second parameter" for
    // (constraints, callback). p5 calls its callback from its own loadedmetadata listener,
    // and this one is added after it, so it runs at the same point.
    this._video = createCapture(constraints);
    this._video.elt.addEventListener('loadedmetadata', () => {
      this._ready = true;
      this._video.hide(); // Hide default video element
      console.log('✅ PhoneCamera ready');
      this._checkVideoReady();
    });
    
    // Handle load event for older p5 versions
    if (this._video && this._video.elt) {
      this._video.elt.addEventListener('loadeddata', () => {
        this._ready = true;
        this._checkVideoReady();
      });
    }
  }
  
  _checkVideoReady(attempts = 0) {
    const maxAttempts = 100; // 10 seconds (100 * 100ms)
    
    // Check if video element has enough data for ML5
    if (this._video && this._video.elt && this._video.elt.readyState >= 2) {
      if (this._onReadyCallback) {
        const callback = this._onReadyCallback;
        this._onReadyCallback = null;  // Clear callback so it only fires once
        callback();
      }
    } else if (attempts < maxAttempts) {
      // Check again shortly
      setTimeout(() => this._checkVideoReady(attempts + 1), 100);
    } else {
      console.warn('PhoneCamera: Video failed to reach ready state after 10 seconds');
      if (_debugVisible) {
        debugWarn('PhoneCamera: Video not ready after timeout. Check camera permissions.');
      }
    }
  }
  
  _switchCamera() {
    if (!this._video) return;
    
    // Remove old video
    const wasReady = this._ready;
    this._ready = false;
    this._video.remove();
    
    // Create new video with new facing mode
    const constraints = {
      video: {
        facingMode: this._active
      },
      audio: false
    };
    
    // No callback, as in _initializeCamera()
    this._video = createCapture(constraints);
    this._video.elt.addEventListener('loadedmetadata', () => {
      this._ready = true;
      this._video.hide();
      console.log(`✅ PhoneCamera switched to ${this._active} camera`);
    });
    
    // Handle load event for older p5 versions
    if (this._video && this._video.elt) {
      this._video.elt.addEventListener('loadeddata', () => {
        this._ready = true;
      });
    }
  }
  
  // ========================================
  // PUBLIC METHODS
  // ========================================
  
  /**
   * Remove and stop the camera
   */
  remove() {
    if (this._video) {
      this._video.remove();
      this._video = null;
    }
    this._ready = false;
    if (window._phoneCameras && Array.isArray(window._phoneCameras)) {
      const idx = window._phoneCameras.indexOf(this);
      if (idx !== -1) {
        window._phoneCameras.splice(idx, 1);
      }
    }
  }
  
  /**
   * Get dimension information for the current display mode
   * Returns: { x, y, width, height, scaleX, scaleY }
   */
  getDimensions() {
    if (!this._ready || !this._video) {
      return { x: 0, y: 0, width: 0, height: 0, scaleX: 1, scaleY: 1 };
    }
    
    const videoElement = this.videoElement;
    const videoWidth = (videoElement && videoElement.videoWidth) || this._video.width;
    const videoHeight = (videoElement && videoElement.videoHeight) || this._video.height;

    if (!videoWidth || !videoHeight) {
      return { x: 0, y: 0, width: 0, height: 0, scaleX: 1, scaleY: 1 };
    }
    
    // Get actual canvas DISPLAY dimensions (not drawing buffer dimensions)
    // In p5.js, the width/height globals represent the logical canvas size
    // which already accounts for pixel density in recent versions
    const canvasWidth = (typeof width !== 'undefined') ? width : window.innerWidth;
    const canvasHeight = (typeof height !== 'undefined') ? height : window.innerHeight;
    
    let drawWidth, drawHeight, drawX, drawY;
    
    if (this._mode === 'fixed') {
      drawWidth = this._fixedWidth;
      drawHeight = this._fixedHeight;
      drawX = (canvasWidth - drawWidth) / 2;
      drawY = (canvasHeight - drawHeight) / 2;
      
    } else if (this._mode === 'fitWidth') {
      drawWidth = canvasWidth;
      drawHeight = (videoHeight / videoWidth) * drawWidth;
      drawX = 0;
      drawY = (canvasHeight - drawHeight) / 2;
      
    } else if (this._mode === 'fitHeight') {
      drawHeight = canvasHeight;
      drawWidth = (videoWidth / videoHeight) * drawHeight;
      drawX = (canvasWidth - drawWidth) / 2;
      drawY = 0;
      
    } else if (this._mode === 'cover') {
      const scale = Math.max(
        canvasWidth / videoWidth,
        canvasHeight / videoHeight
      );
      drawWidth = videoWidth * scale;
      drawHeight = videoHeight * scale;
      drawX = (canvasWidth - drawWidth) / 2;
      drawY = (canvasHeight - drawHeight) / 2;
      
    } else if (this._mode === 'contain') {
      const scale = Math.min(
        canvasWidth / videoWidth,
        canvasHeight / videoHeight
      );
      drawWidth = videoWidth * scale;
      drawHeight = videoHeight * scale;
      drawX = (canvasWidth - drawWidth) / 2;
      drawY = (canvasHeight - drawHeight) / 2;
    }
    
    return {
      x: drawX,
      y: drawY,
      width: drawWidth,
      height: drawHeight,
      scaleX: drawWidth / videoWidth,
      scaleY: drawHeight / videoHeight
    };
  }
  
  /**
   * Map a simple point (x, y) to display coordinates
   * Handles mirroring automatically
   * @param {number} x - X coordinate in video space
   * @param {number} y - Y coordinate in video space
   * @returns {object} - { x, y } in display space
   */
  mapPoint(x, y) {
    const dims = this.getDimensions();
    
    // Scale the coordinates from video space to display space
    let scaledX = x * dims.scaleX;
    const scaledY = y * dims.scaleY;
    
    // Apply mirroring if enabled
    if (this._mirror) {
      // Mirror the scaled coordinate within the video width
      scaledX = dims.width - scaledX;
    }
    
    // Add offset to position on canvas
    // dims.x and dims.y represent where the video is drawn on the canvas
    // This can be negative when the video is larger than the canvas (fitHeight/fitWidth modes)
    const mappedX = scaledX + dims.x;
    const mappedY = scaledY + dims.y;
    
    return { x: mappedX, y: mappedY };
  }
  
  /**
   * Map an ML5 keypoint object to display coordinates
   * Handles mirroring automatically
   * Preserves z coordinate and any other properties
   * @param {object} keypoint - ML5 keypoint { x, y, z?, ... }
   * @returns {object} - Keypoint with mapped coordinates
   */
  mapKeypoint(keypoint) {
    if (!keypoint || typeof keypoint.x === 'undefined' || typeof keypoint.y === 'undefined') {
      console.warn('PhoneCamera.mapKeypoint: invalid keypoint', keypoint);
      return keypoint;
    }
    
    const mapped = this.mapPoint(keypoint.x, keypoint.y);
    
    // Preserve all properties from original keypoint
    return {
      ...keypoint,
      x: mapped.x,
      y: mapped.y
    };
  }
  
  /**
   * Map an array of ML5 keypoints to display coordinates
   * Handles mirroring automatically
   * @param {array} keypoints - Array of ML5 keypoints
   * @returns {array} - Array of keypoints with mapped coordinates
   */
  mapKeypoints(keypoints) {
    if (!Array.isArray(keypoints)) {
      console.warn('PhoneCamera.mapKeypoints: expected array, got', typeof keypoints);
      return keypoints;
    }
    
    return keypoints.map(kp => this.mapKeypoint(kp));
  }

  /**
   * Map an ML5 bounding box object to display coordinates
   * Handles scaling and mirroring automatically
   * Preserves labels, confidence, and any other detection properties
   * @param {object} box - ML5 box/detection { x, y, width, height, ... }
   * @returns {object} - Box with mapped x, y, width, and height
   */
  mapBox(box) {
    if (!box) {
      console.warn('PhoneCamera.mapBox: invalid box', box);
      return box;
    }

    const boxX = typeof box.x !== 'undefined' ? box.x : box.xMin;
    const boxY = typeof box.y !== 'undefined' ? box.y : box.yMin;
    const boxWidth = typeof box.width !== 'undefined' ? box.width : box.xMax - box.xMin;
    const boxHeight = typeof box.height !== 'undefined' ? box.height : box.yMax - box.yMin;
    const numericX = Number(boxX);
    const numericY = Number(boxY);
    const numericWidth = Number(boxWidth);
    const numericHeight = Number(boxHeight);

    if (!Number.isFinite(numericX) ||
        !Number.isFinite(numericY) ||
        !Number.isFinite(numericWidth) ||
        !Number.isFinite(numericHeight)) {
      console.warn('PhoneCamera.mapBox: invalid box', box);
      return box;
    }

    const topLeft = this.mapPoint(numericX, numericY);
    const bottomRight = this.mapPoint(numericX + numericWidth, numericY + numericHeight);
    const mappedX = Math.min(topLeft.x, bottomRight.x);
    const mappedY = Math.min(topLeft.y, bottomRight.y);
    const mappedWidth = Math.abs(bottomRight.x - topLeft.x);
    const mappedHeight = Math.abs(bottomRight.y - topLeft.y);

    return {
      ...box,
      x: mappedX,
      y: mappedY,
      width: mappedWidth,
      height: mappedHeight,
      xMin: mappedX,
      yMin: mappedY,
      xMax: mappedX + mappedWidth,
      yMax: mappedY + mappedHeight
    };
  }

  /**
   * Map an array of ML5 bounding boxes to display coordinates
   * @param {array} boxes - Array of ML5 boxes/detections
   * @returns {array} - Array of boxes with mapped coordinates
   */
  mapBoxes(boxes) {
    if (!Array.isArray(boxes)) {
      console.warn('PhoneCamera.mapBoxes: expected array, got', typeof boxes);
      return boxes;
    }

    return boxes.map(box => this.mapBox(box));
  }
  
  // ========================================
  // CANVAS DRAWING INTEGRATION
  // ========================================
  
  /**
   * Custom draw method for p5.image() compatibility
   * This allows image(cam, x, y) to work
   */
  _draw(p5Instance = null) {
    const videoElement = this.videoElement;
    if (!this._ready || !this._video || !videoElement || videoElement.readyState < 2) return;
    
    const dims = this.getDimensions();
    
    // Get canvas display dimensions for mirroring
    const canvasWidth = (typeof width !== 'undefined') ? width : window.innerWidth;
    
    // Debug: log what we're drawing (once)
    if (!this._drawDebugLogged) {
      console.log('_draw() params:', {
        x: dims.x,
        y: dims.y,
        width: dims.width,
        height: dims.height,
        canvasWidth: canvasWidth,
        mirror: this._mirror
      });
      this._drawDebugLogged = true;
    }
    
    const context = (p5Instance && p5Instance.drawingContext) ||
      (typeof drawingContext !== 'undefined' ? drawingContext : null);

    if (!context || typeof context.drawImage !== 'function') return;

    const pushState = (p5Instance && p5Instance.push) ? p5Instance.push.bind(p5Instance) :
      (typeof push === 'function' ? push : null);
    const popState = (p5Instance && p5Instance.pop) ? p5Instance.pop.bind(p5Instance) :
      (typeof pop === 'function' ? pop : null);
    const translateCanvas = (p5Instance && p5Instance.translate) ? p5Instance.translate.bind(p5Instance) :
      (typeof translate === 'function' ? translate : null);
    const scaleCanvas = (p5Instance && p5Instance.scale) ? p5Instance.scale.bind(p5Instance) :
      (typeof scale === 'function' ? scale : null);

    if (!pushState || !popState || !translateCanvas || !scaleCanvas) return;

    // Save current drawing state
    pushState();
    
    // Apply mirroring if needed
    if (this._mirror) {
      // Mirror by flipping around the center of the canvas
      translateCanvas(canvasWidth, 0);
      scaleCanvas(-1, 1);
      // Draw at the same logical position
      context.drawImage(videoElement, dims.x, dims.y, dims.width, dims.height);
    } else {
      context.drawImage(videoElement, dims.x, dims.y, dims.width, dims.height);
    }
    
    popState();
  }
}

/**
 * Create a new PhoneCamera instance
 * @param {string} active - 'user' (front) or 'environment' (back) camera
 * @param {boolean} mirror - Whether to mirror the video horizontally
 * @param {string} mode - Display mode: 'fitWidth', 'fitHeight', 'cover', 'contain', 'fixed'
 * @returns {PhoneCamera} - Camera instance
 */
function createPhoneCamera(active = 'user', mirror = true, mode = 'fitHeight') {
  return new PhoneCamera(active, mirror, mode);
}

/**
 * Enable camera with a button interface
 * Creates a start button that user must click
 */
function enableCameraButton(buttonText = 'ENABLE CAMERA', statusText = 'Starting camera...') {
  _createPermissionButton(buttonText, statusText, async () => {
    await _requestCameraPermission();
    console.log('✅ Camera enabled via button');
  });
}

/**
 * Enable camera with tap-to-start
 * User taps anywhere on screen to enable
 */
function enableCameraTap(message = 'Tap screen to enable camera') {
  // Check if camera permission is already granted
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'camera' })
      .then(permissionStatus => {
        if (permissionStatus.state === 'granted') {
          // Permission already granted - skip the tap UI and initialize immediately
          console.log('✅ Camera permission already granted - auto-starting');
          _requestCameraPermission();
        } else {
          // Permission not granted - show tap UI
          _createTapToEnable(message, async () => {
            await _requestCameraPermission();
            console.log('✅ Camera enabled via tap');
          });
        }
      })
      .catch(() => {
        // Permissions API not supported - show tap UI
        _createTapToEnable(message, async () => {
          await _requestCameraPermission();
          console.log('✅ Camera enabled via tap');
        });
      });
  } else {
    // Fallback - show tap UI
    _createTapToEnable(message, async () => {
      await _requestCameraPermission();
      console.log('✅ Camera enabled via tap');
    });
  }
}

async function _requestCameraPermissionCore() {
  try {
    // Initialize any PhoneCamera instances that haven't been initialized yet
    // This happens after user interaction grants camera permission
    let cameraStarted = false;

    if (typeof window._phoneCameras !== 'undefined' && Array.isArray(window._phoneCameras)) {
      for (let cam of window._phoneCameras) {
        if (!cam) continue;

        if (!cam._ready && !cam._video) {
          cam._initializeCamera();
        }

        if (cam._ready || cam._video) {
          cameraStarted = true;
        }
      }
    }

    window.cameraEnabled = cameraStarted;

    if (!cameraStarted) {
      console.warn('p5-phone: No PhoneCamera found. Create one with createPhoneCamera() before enabling camera permissions.');
      return false;
    }
    
    // Call userCameraReady callback if it exists (user-defined function)
    if (typeof userCameraReady === 'function') {
      userCameraReady();
    }
    return true;
    
  } catch (error) {
    console.error('Camera permission error:', error);
    if (_debugVisible) {
      debugError('Camera permission error:', error);
    }
    window.cameraEnabled = false;
    return false;
  }
}

async function _requestCameraPermission() {
  const enabled = await _requestCameraPermissionCore();
  _notifySketchReady();
  return enabled;
}

// Make camera functions globally accessible
window.createPhoneCamera = createPhoneCamera;
window.enableCameraButton = enableCameraButton;
window.enableCameraTap = enableCameraTap;
window.enableTorchButton = enableTorchButton;
window.enableTorchTap = enableTorchTap;
window.enableTorchCanvas = enableTorchCanvas;
window.enableTorchBanner = enableTorchBanner;
window.enableTorchOn = enableTorchOn;
window.enableFlashlightButton = enableFlashlightButton;
window.enableFlashlightTap = enableFlashlightTap;
window.enableFlashlightCanvas = enableFlashlightCanvas;
window.enableFlashlightBanner = enableFlashlightBanner;
window.enableFlashlightOn = enableFlashlightOn;
window.setTorch = setTorch;
window.torchOn = torchOn;
window.torchOff = torchOff;
window.toggleTorch = toggleTorch;
window.stopTorch = stopTorch;
window.isTorchSupported = isTorchSupported;
window.setFlashlight = setFlashlight;
window.flashlightOn = flashlightOn;
window.flashlightOff = flashlightOff;
window.toggleFlashlight = toggleFlashlight;
window.stopFlashlight = stopFlashlight;

// image(cam, ...) draws a PhoneCamera; anything else goes to p5's image()
function _withPhoneCameraImage(image) {
  return function(...args) {
    if (args[0] instanceof PhoneCamera) {
      // Always use auto-positioning for PhoneCamera
      // The camera calculates the correct position based on mode (fitHeight, fitWidth, etc)
      args[0]._draw(this);
      return;
    }
    return image.apply(this, args);
  };
}

if (typeof p5 !== 'undefined' && p5.prototype) {
  p5.prototype.image = _withPhoneCameraImage(p5.prototype.image);

  // p5.js 2.2.3 checks arguments in a decorator it wraps around every p5.prototype method
  // when the first sketch starts, so the check ran before the override above and logged
  // "Expected Image or Element ... at the first parameter in image()" on every frame.
  // Decorators apply in the order they were registered and p5's own registers when p5.js
  // loads, so this one wraps it and draws a PhoneCamera before the check sees it.
  if (typeof p5.registerDecorator === 'function') {
    p5.registerDecorator('p5.prototype.image', function(target, context) {
      return context && context.kind === 'method' ? _withPhoneCameraImage(target) : undefined;
    });
  }
}

// =========================================
// P5.JS NAMESPACE SUPPORT
// =========================================

/**
 * Every p5-phone function a sketch can call on its p5 instance (p.lockGestures()).
 * p5.js 1.x finds them on p5.prototype (below); p5.js 2.x on each sketch, added in
 * the addon's presetup.
 */
const _p5PhoneMethods = {
  // Core permission functions
  lockGestures,
  unlockGestures,
  showDesktopQr,
  hideDesktopQr,
  setQrUrl,
  enableGyroTap,
  enableGyroButton,
  enableSensorTap: enableGyroTap,
  enableSensorButton: enableGyroButton,
  enableMicTap,
  enableMicButton,
  enableSoundTap,
  enableSoundButton,
  enableSpeechTap,
  enableSpeechButton,
  enableVibrationTap,
  enableVibrationButton,
  vibrate,
  stopVibration,
  enableTorchTap,
  enableTorchButton,
  enableFlashlightTap,
  enableFlashlightButton,
  setTorch,
  torchOn,
  torchOff,
  toggleTorch,
  stopTorch,
  isTorchSupported,
  setFlashlight,
  flashlightOn,
  flashlightOff,
  toggleFlashlight,
  stopFlashlight,
  enableNfcTap,
  enableNfcButton,
  stopNfc,
  setNfcTagAlias,
  getNfcTagAlias,
  isNfcTag,
  enableGeoTap,
  enableGeoButton,
  stopGeo,
  setGeoOptions,
  getGeoPosition,
  geoDistance,
  geoInPolygon,
  isBleSupported,
  bleSetup,
  bleConnect,
  bleDisconnect,
  bleRead,
  bleWrite,
  enableBleTap,
  enableBleButton,
  isShareSupported,
  shareSetup,
  shareConnect,
  shareDisconnect,
  shareSet,
  shareSetMe,
  shareEmit,
  shareOn,
  shareClear,
  shareGuest,
  guestsWith,
  shareStatusText,
  keepScreenOn,
  getShareJoinUrl,
  enableShareTap,
  enableShareButton,
  enableAllTap,
  enableAllButton,
  enablePermissionsTap,
  enablePermissionsButton,
  enableHardwareTap: enablePermissionsTap,
  enableHardwareButton: enablePermissionsButton,

  // Canvas-first-touch style
  enableGyroCanvas,
  enableSensorCanvas: enableGyroCanvas,
  enableMicCanvas,
  enableSoundCanvas,
  enableSpeechCanvas,
  enableVibrationCanvas,
  enableTorchCanvas,
  enableFlashlightCanvas,
  enableNfcCanvas,
  enableGeoCanvas,
  enableBleCanvas,
  enableShareCanvas,
  enableAllCanvas,
  enableCameraCanvas,
  enablePermissionsCanvas,
  enableHardwareCanvas: enablePermissionsCanvas,

  // Banner style
  enableGyroBanner,
  enableSensorBanner: enableGyroBanner,
  enableMicBanner,
  enableSoundBanner,
  enableSpeechBanner,
  enableVibrationBanner,
  enableTorchBanner,
  enableFlashlightBanner,
  enableNfcBanner,
  enableGeoBanner,
  enableBleBanner,
  enableShareBanner,
  enableAllBanner,
  enableCameraBanner,
  enablePermissionsBanner,
  enableHardwareBanner: enablePermissionsBanner,

  // Minimal style
  enableGyroMinimal,
  enableSensorMinimal: enableGyroMinimal,
  enableMicMinimal,
  enableSoundMinimal,
  enableSpeechMinimal,
  enableVibrationMinimal,
  enableTorchMinimal,
  enableFlashlightMinimal,
  enableNfcMinimal,
  enableGeoMinimal,
  enableBleMinimal,
  enableShareMinimal,
  enableAllMinimal,
  enableCameraMinimal,
  enablePermissionsMinimal,
  enableHardwareMinimal: enablePermissionsMinimal,

  // Custom element binding
  enableGyroOn,
  enableSensorOn: enableGyroOn,
  enableMicOn,
  enableSoundOn,
  enableSpeechOn,
  enableVibrationOn,
  enableTorchOn,
  enableFlashlightOn,
  enableNfcOn,
  enableGeoOn,
  enableBleOn,
  enableShareOn,
  enableAllOn,
  enableCameraOn,
  enablePermissionsOn,
  enableHardwareOn: enablePermissionsOn,

  // Camera functions
  createPhoneCamera,
  enableCameraButton,
  enableCameraTap,

  // Debug functions
  showDebug,
  hideDebug,
  toggleDebug,
  debug,
  debugError,
  debugWarn
};

/**
 * Add p5-phone's functions to target, non-enumerable. p5.js global mode walks
 * enumerable properties with for...in twice: when it binds the sketch's functions
 * onto window, and in remove(), which deletes each of those names from window (or
 * sets it to undefined when it can't). p5-phone's functions are window globals
 * already, so they have to stay out of both walks:
 * - p5.js 1.x walks p5.prototype. The unminified p5.js logged "p5 had problems
 *   creating the global function" once per name at startup, and remove() cleared
 *   them all from window.
 * - p5.js 2.x's remove() walks the sketch's own properties, where presetup puts
 *   them, and cleared them all from window.
 * Instance mode still finds them (p.lockGestures()).
 */
function _addP5PhoneMethods(target) {
  for (const name of Object.keys(_p5PhoneMethods)) {
    Object.defineProperty(target, name, {
      configurable: true,
      writable: true,
      enumerable: false,
      value: _p5PhoneMethods[name]
    });
  }
}

/**
 * Add functions to p5.js prototype for namespace support in p5.js 1.x.
 * p5.js 2.x uses p5.registerAddon() below; registering in both places
 * creates duplicate globals during p5 2 global-mode binding.
 */
if (typeof p5 !== 'undefined' && p5.prototype && typeof p5.registerAddon !== 'function') {
  _addP5PhoneMethods(p5.prototype);

  console.log('✅ Mobile p5.js Permissions: p5.prototype functions registered');
}

// =========================================
// P5.JS 2.0 ADDON REGISTRATION
// =========================================

// p5.js 2.0 to 2.3.0 release a finger on pointerup but have no pointercancel handler. A
// touch the phone takes back (a system swipe, more fingers than it tracks, a scroll or
// zoom the browser takes over) stays in touches[] until the page reloads, mouseIsPressed
// stays true until another finger lifts, and mouseReleased() never runs for it. Hand the
// cancel to p5's own pointerup handling, so a cancelled finger counts as lifted.
function _releaseCancelledPointers(instance) {
  // p5.js 2.3.1 added its own _onpointercancel (it releases the touch without calling
  // mouseReleased()). Leave the cancel to p5 there, so nothing is released twice.
  if (typeof instance._onpointerup !== 'function' || typeof instance._onpointercancel === 'function') return;
  window.addEventListener('pointercancel', function(e) {
    // A mouse is only cancelled when a native drag starts, and p5 releases it on dragend
    if (e.pointerType === 'mouse') return;
    // Release the finger where p5 last saw it. WebKit sends the pointercancel for a touch
    // that a scroll or zoom takes over at 0, 0, which would jump mouseX/mouseY to the corner.
    const last = instance._activePointers && instance._activePointers.get(e.pointerId);
    instance._onpointerup(last ? new PointerEvent('pointercancel', {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      isPrimary: e.isPrimary,
      clientX: last.clientX,
      clientY: last.clientY,
      screenX: last.screenX,
      screenY: last.screenY
    }) : e);
  }, { signal: instance._removeSignal });
}

/**
 * Register as a p5.js 2.0 addon via p5.registerAddon().
 * This provides the modern lifecycle integration for p5.js 2.0+
 * while the p5.prototype block above handles 1.x compatibility.
 */
if (typeof p5 !== 'undefined' && typeof p5.registerAddon === 'function') {
  p5.registerAddon(function(p5, fn, lifecycles) {
    // In p5.js 2 global mode, p5 binds every prototype property onto window.
    // p5-phone's top-level function declarations already create globals such
    // as lockGestures, so adding those names to p5.prototype before binding
    // causes "Cannot redefine property" errors. Attach instance methods after
    // global binding but before setup() instead, non-enumerable so remove()
    // leaves the globals alone (see _addP5PhoneMethods).
    lifecycles.presetup = function() {
      _addP5PhoneMethods(this);
      _releaseCancelledPointers(this);
    };

    // p5.js 2.x keeps only the hook names in p5.lifecycleHooks (presetup, postsetup,
    // predraw, postdraw, remove) and drops any other name without a warning. remove()
    // runs this after it stops draw(), aborts _removeSignal and removes the elements p5
    // made, and before it clears a global-mode sketch's globals.
    lifecycles.remove = function() {
      unlockGestures();
      // Release the GPS watch so removing/reloading a sketch never leaks the
      // position subscription (fixes the old p5.geolocation shared-watch bug).
      // Only when one is running, or every removed sketch logs "GPS watch stopped".
      if (_geoWatchId !== null) {
        try { stopGeo(); } catch (e) { /* ignore */ }
      }
      try { shareDisconnect(); } catch (e) { /* ignore */ }
    };

    console.log('✅ Mobile p5.js Permissions: registered as p5.js 2.0 addon');
  });
}
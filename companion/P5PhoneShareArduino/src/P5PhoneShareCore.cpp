#include "P5PhoneShareCore.h"

#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// The Share protocol version this file speaks. PROTOCOL.md calls it v2.
#define SHARE_PROTOCOL_VERSION "2"

#define FNV_OFFSET 2166136261u
#define FNV_PRIME 16777619u

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

static uint32_t hashText(const char* s) {
  uint32_t h = FNV_OFFSET;
  while (*s) {
    h = (h ^ (uint8_t)*s++) * FNV_PRIME;
  }
  return h;
}

static void copyText(char* dst, size_t cap, const char* src) {
  size_t n = src ? strlen(src) : 0;
  if (n >= cap) n = cap - 1;
  if (n) memcpy(dst, src, n);
  dst[n] = 0;
}

static bool startsWithNoCase(const char* s, const char* prefix) {
  while (*prefix) {
    char a = *s++;
    char b = *prefix++;
    if (a >= 'A' && a <= 'Z') a = (char)(a + 32);
    if (b >= 'A' && b <= 'Z') b = (char)(b + 32);
    if (a != b) return false;
  }
  return true;
}

// The same rule as p5-phone: these names could change an object's prototype.
static bool badName(const char* path) {
  const char* p = path;
  while (*p) {
    const char* start = p;
    while (*p && *p != '.') p++;
    size_t n = (size_t)(p - start);
    if ((n == 9 && !strncmp(start, "__proto__", 9)) || (n == 9 && !strncmp(start, "prototype", 9)) ||
        (n == 11 && !strncmp(start, "constructor", 11))) {
      return true;
    }
    while (*p == '.') p++;
  }
  return false;
}

// JavaScript's encodeURIComponent, for the room name in the URL.
static size_t encodePart(char* out, size_t cap, size_t pos, const char* s) {
  static const char hex[] = "0123456789ABCDEF";
  for (; *s; s++) {
    uint8_t c = (uint8_t)*s;
    bool plain = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' ||
                 c == '_' || c == '.' || c == '!' || c == '~' || c == '*' || c == '\'' || c == '(' || c == ')';
    if (plain) {
      if (pos + 1 >= cap) return cap;
      out[pos++] = (char)c;
    } else {
      if (pos + 3 >= cap) return cap;
      out[pos++] = '%';
      out[pos++] = hex[c >> 4];
      out[pos++] = hex[c & 15];
    }
  }
  return pos;
}

static void base64(const uint8_t* in, size_t n, char* out) {
  static const char t[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  size_t o = 0;
  for (size_t i = 0; i < n; i += 3) {
    uint32_t v = (uint32_t)in[i] << 16;
    if (i + 1 < n) v |= (uint32_t)in[i + 1] << 8;
    if (i + 2 < n) v |= in[i + 2];
    out[o++] = t[(v >> 18) & 63];
    out[o++] = t[(v >> 12) & 63];
    out[o++] = (i + 1 < n) ? t[(v >> 6) & 63] : '=';
    out[o++] = (i + 2 < n) ? t[v & 63] : '=';
  }
  out[o] = 0;
}

// ---------------------------------------------------------------------------
// Writing JSON by hand into the send buffer
// ---------------------------------------------------------------------------

class JsonOut {
 public:
  JsonOut(uint8_t* buf, size_t cap) : _b((char*)buf), _cap(cap), _n(0) {}
  size_t length() const { return _n; }
  size_t capacity() const { return _cap; }
  bool fits() const { return _n <= _cap; }
  void truncate(size_t n) { _n = n; }
  void put(char c) {
    if (_n < _cap) _b[_n] = c;
    _n++;
  }
  void lit(const char* s) {
    while (*s) put(*s++);
  }
  // A quoted JSON string.
  void str(const char* s) {
    static const char hex[] = "0123456789abcdef";
    put('"');
    for (; *s; s++) {
      uint8_t c = (uint8_t)*s;
      if (c == '"' || c == '\\') {
        put('\\');
        put((char)c);
      } else if (c < 0x20) {
        lit("\\u00");
        put(hex[c >> 4]);
        put(hex[c & 15]);
      } else {
        put((char)c);
      }
    }
    put('"');
  }
  void integer(long v) {
    char t[12];
    int n = 0;
    bool neg = v < 0;
    unsigned long u = neg ? (unsigned long)(-(v + 1)) + 1UL : (unsigned long)v;
    do {
      t[n++] = (char)('0' + (u % 10));
      u /= 10;
    } while (u && n < 11);
    if (neg) put('-');
    while (n) put(t[--n]);
  }
  // A number with up to four decimals. JSON has no NaN or infinity, so those become null.
  void number(float v) {
    if (!(v == v) || v > 1e15f || v < -1e15f) {
      lit("null");
      return;
    }
    bool neg = v < 0;
    if (neg) v = -v;
    unsigned long long ip = (unsigned long long)v;
    float frac = v - (float)ip;
    unsigned long scaled = (unsigned long)(frac * 10000.0f + 0.5f);
    if (scaled >= 10000) {
      ip += 1;
      scaled -= 10000;
    }
    if (neg && (ip != 0 || scaled != 0)) put('-');
    char t[24];
    int n = 0;
    do {
      t[n++] = (char)('0' + (ip % 10));
      ip /= 10;
    } while (ip && n < 23);
    while (n) put(t[--n]);
    if (scaled) {
      put('.');
      char d[4] = {(char)('0' + (scaled / 1000) % 10), (char)('0' + (scaled / 100) % 10),
                   (char)('0' + (scaled / 10) % 10), (char)('0' + scaled % 10)};
      int len = 4;
      while (len > 1 && d[len - 1] == '0') len--;
      for (int i = 0; i < len; i++) put(d[i]);
    }
  }

 private:
  char* _b;
  size_t _cap;
  size_t _n;
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

P5PhoneShareCore::P5PhoneShareCore()
    : _t(0),
      _log(0),
      _state(STATE_IDLE),
      _configured(false),
      _wantOnline(false),
      _secure(true),
      _port(443),
      _selfHash(0),
      _isHost(false),
      _quietWanted(false),
      _quietConfirmed(false),
      _sendMs(P5PHONE_SHARE_SEND_MS),
      _pingMs(P5PHONE_SHARE_PING_MS),
      _retryAt(0),
      _joinDeadline(0),
      _lastSend(0),
      _lastPing(0),
      _lastRxAt(0),
      _lastLinkCheck(0),
      _budgetStart(0),
      _attempt(0),
      _rxCount(0),
      _rxBytes(0),
      _txCount(0),
      _reconnects(0),
      _rng(2463534242u),
      _rbPos(0),
      _rbLen(0),
      _ioFail(false),
      _ioReason(""),
      _curMaskIdx(0),
      _curLeft(0),
      _pushback(-2),
      _ppLen(0),
      _badCount(0),
      _sbufLen(0),
      _sbufCut(false),
      _sbufHash(FNV_OFFSET),
      _keyCount(0),
      _gCount(0),
      _gTruncated(false),
      _curGuest(0),
      _sCount(0),
      _pendingOpCount(0),
      _pendingLeafCount(0),
      _onConnect(0),
      _onDisconnect(0),
      _onEvent(0) {
  _host[0] = 0;
  _hostHeader[0] = 0;
  _pathPrefix[0] = 0;
  _app[0] = 0;
  _room[0] = 0;
  _path[0] = 0;
  _clientId[0] = 0;
  _lastError[0] = 0;
  _eventText[0] = 0;
  _pp[0] = 0;
  _sbuf[0] = 0;
  memset(&_cur, 0, sizeof(_cur));
  memset(&_m, 0, sizeof(_m));
  memset(_keys, 0, sizeof(_keys));
  memset(_guests, 0, sizeof(_guests));
  memset(_shared, 0, sizeof(_shared));
  memset(_pendingOps, 0, sizeof(_pendingOps));
  memset(_pendingLeaves, 0, sizeof(_pendingLeaves));
  memset(_me, 0, sizeof(_me));
  memset(_out, 0, sizeof(_out));
  _hProjector = hashText("projector");
  _hBoard = hashText("board");
  // Every board says what it is, so phones and projector pages can leave it out.
  setMe("role", "board");
}

bool P5PhoneShareCore::configure(const char* host, const char* room, const char* app) {
  if (_t && (_state == STATE_JOINING || _state == STATE_ONLINE)) _t->close();  // begin() again starts over
  _configured = false;
  _state = STATE_IDLE;
  if (!host || !*host) {
    copyText(_lastError, sizeof(_lastError), "host is empty");
    return false;
  }
  const char* p = host;
  bool secure = true;
  if (startsWithNoCase(p, "https://")) {
    p += 8;
  } else if (startsWithNoCase(p, "wss://")) {
    p += 6;
  } else if (startsWithNoCase(p, "http://")) {
    p += 7;
    secure = false;
  } else if (startsWithNoCase(p, "ws://")) {
    p += 5;
    secure = false;
  }

  size_t n = 0;
  while (p[n] && p[n] != ':' && p[n] != '/') n++;
  if (n == 0 || n >= sizeof(_host)) {
    copyText(_lastError, sizeof(_lastError), "host name is empty or too long");
    return false;
  }
  memcpy(_host, p, n);
  _host[n] = 0;
  p += n;

  unsigned long port = 0;
  if (*p == ':') {
    p++;
    while (*p >= '0' && *p <= '9') {
      port = port * 10 + (unsigned long)(*p - '0');
      p++;
    }
    if (port == 0 || port > 65535) {
      copyText(_lastError, sizeof(_lastError), "bad port in host");
      return false;
    }
  }
  // A path after the host is kept, the way p5-phone keeps it.
  _pathPrefix[0] = 0;
  if (*p == '/') {
    size_t len = strlen(p);
    while (len > 0 && p[len - 1] == '/') len--;
    if (len >= sizeof(_pathPrefix)) {
      copyText(_lastError, sizeof(_lastError), "path in host is too long");
      return false;
    }
    memcpy(_pathPrefix, p, len);
    _pathPrefix[len] = 0;
  }

  _secure = secure;
  uint16_t defaultPort = secure ? 443 : 80;
  _port = port ? (uint16_t)port : defaultPort;
  if (_port == defaultPort) {
    copyText(_hostHeader, sizeof(_hostHeader), _host);
  } else {
    snprintf(_hostHeader, sizeof(_hostHeader), "%s:%u", _host, (unsigned)_port);
  }

  // The room key is "app:room". An empty app is "default", an empty room is "main".
  while (app && *app == ' ') app++;
  while (room && *room == ' ') room++;
  const char* useApp = (app && *app) ? app : "default";
  const char* useRoom = (room && *room) ? room : "main";
  if (strlen(useApp) >= sizeof(_app) || strlen(useRoom) >= sizeof(_room)) {
    copyText(_lastError, sizeof(_lastError), "room or app name is too long");
    return false;
  }
  copyText(_app, sizeof(_app), useApp);
  copyText(_room, sizeof(_room), useRoom);

  // /parties/share-room/<encodeURIComponent("app:room")>
  size_t pos = 0;
  size_t cap = sizeof(_path);
  const char* head = _pathPrefix;
  while (*head && pos + 1 < cap) _path[pos++] = *head++;
  const char* mid = "/parties/share-room/";
  while (*mid && pos + 1 < cap) _path[pos++] = *mid++;
  pos = encodePart(_path, cap, pos, _app);
  pos = encodePart(_path, cap, pos, ":");
  pos = encodePart(_path, cap, pos, _room);
  if (pos >= cap) {
    copyText(_lastError, sizeof(_lastError), "room name is too long");
    return false;
  }
  _path[pos] = 0;

  _configured = true;
  _wantOnline = true;
  _state = STATE_IDLE;
  _retryAt = 0;
  _attempt = 0;
  if (_t) _rng ^= (uint32_t)_t->now() * 2654435761u;
  if (_rng == 0) _rng = 2463534242u;
  return true;
}

void P5PhoneShareCore::setTransport(P5PhoneShareTransport* transport) {
  _t = transport;
  if (_t) {
    _rng ^= (uint32_t)_t->now() * 2654435761u;
    if (_rng == 0) _rng = 2463534242u;
  }
}

void P5PhoneShareCore::setSendInterval(unsigned long ms) { _sendMs = ms; }
void P5PhoneShareCore::setPingInterval(unsigned long ms) { _pingMs = ms ? ms : 1; }
void P5PhoneShareCore::setLogger(P5ShareLogger logger) { _log = logger; }

void P5PhoneShareCore::logf(const char* fmt, ...) {
  if (!_log) return;
  char line[112];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(line, sizeof(line), fmt, ap);
  va_end(ap);
  _log(line);
}

const char* P5PhoneShareCore::status() const {
  switch (_state) {
    case STATE_WAITING: return "waiting";
    case STATE_JOINING: return "joining";
    case STATE_ONLINE: return "connected";
    default: return "idle";
  }
}

uint32_t P5PhoneShareCore::random32() {
  // xorshift32. The numbers only need to differ from one message to the next.
  _rng ^= _rng << 13;
  _rng ^= _rng >> 17;
  _rng ^= _rng << 5;
  return _rng;
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

void P5PhoneShareCore::loop() {
  if (!_configured || !_t || !_wantOnline) return;
  unsigned long now = _t->now();

  if (_state == STATE_IDLE || _state == STATE_WAITING) {
    if ((long)(now - _retryAt) >= 0) connectNow();
    return;
  }

  pollRx(now);
  if (_state != STATE_JOINING && _state != STATE_ONLINE) return;

  now = _t->now();
  if (_state == STATE_JOINING) {
    if ((long)(now - _joinDeadline) >= 0) fail("no welcome from the server");
    return;
  }
  flushOut(now, false);
  keepAlive(now);
}

void P5PhoneShareCore::end() {
  _wantOnline = false;
  if (_t && (_state == STATE_JOINING || _state == STATE_ONLINE)) {
    uint8_t reason[5] = {0x03, 0xE8, 'b', 'y', 'e'};  // 1000, "bye"
    sendControl(8, reason, sizeof(reason));
    bool wasOnline = _state == STATE_ONLINE;
    _t->close();
    _state = STATE_IDLE;
    _isHost = false;
    if (wasOnline && _onDisconnect) _onDisconnect();
  } else {
    _state = STATE_IDLE;
  }
}

void P5PhoneShareCore::resetRx() {
  _rbPos = 0;
  _rbLen = 0;
  _ioFail = false;
  _ioReason = "connection lost";
  _curLeft = 0;
  memset(&_cur, 0, sizeof(_cur));
  _cur.fin = true;
  _pushback = -2;
}

void P5PhoneShareCore::scheduleRetry(unsigned long now) {
  static const unsigned long delays[] = {1500, 3000, 6000, 12000, 20000};
  uint8_t i = _attempt;
  if (i > 4) i = 4;
  _retryAt = now + delays[i];
  if (_attempt < 255) _attempt++;
}

void P5PhoneShareCore::fail(const char* reason) {
  copyText(_lastError, sizeof(_lastError), reason);
  logf("%s", reason);
  bool wasOnline = _state == STATE_ONLINE;
  if (_t) {
    _t->close();
    scheduleRetry(_t->now());
  }
  _state = STATE_WAITING;
  _isHost = false;
  resetRx();
  _reconnects++;
  if (wasOnline && _onDisconnect) _onDisconnect();
}

void P5PhoneShareCore::connectNow() {
  _state = STATE_JOINING;
  resetRx();
  logf("opening %s:%u%s", _host, (unsigned)_port, _secure ? " (TLS)" : "");
  _lastRxAt = _t->now();
  if (!_t->open(_host, _port, _secure)) {
    fail("could not open the connection");
    return;
  }
  if (!sendUpgrade()) {
    fail("could not send the handshake");
    return;
  }
  if (!readHandshake()) return;  // it has already called fail()
  unsigned long now = _t->now();
  _lastRxAt = now;
  _lastPing = now;
  _lastLinkCheck = now;
  _joinDeadline = now + P5PHONE_SHARE_JOIN_TIMEOUT_MS;
  if (!sendHello()) return;  // it has already called fail()
  logf("hello sent for %s:%s", _app, _room);
}

bool P5PhoneShareCore::sendUpgrade() {
  uint8_t raw[16];
  for (int i = 0; i < 16; i += 4) {
    uint32_t r = random32();
    raw[i] = (uint8_t)r;
    raw[i + 1] = (uint8_t)(r >> 8);
    raw[i + 2] = (uint8_t)(r >> 16);
    raw[i + 3] = (uint8_t)(r >> 24);
  }
  char key[28];
  base64(raw, sizeof(raw), key);

  // Two writes keep each one well inside the send buffer.
  char* b = (char*)_tx;
  size_t cap = sizeof(_tx);
  int n = snprintf(b, cap, "GET %s HTTP/1.1\r\nHost: %s\r\n", _path, _hostHeader);
  if (n <= 0 || (size_t)n >= cap) return false;
  if (_t->write(_tx, (size_t)n) != (size_t)n) return false;
  n = snprintf(b, cap,
               "User-Agent: P5PhoneShareArduino\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n",
               key);
  if (n <= 0 || (size_t)n >= cap) return false;
  return _t->write(_tx, (size_t)n) == (size_t)n;
}

// Read the HTTP answer up to the blank line. Only the status matters.
bool P5PhoneShareCore::readHandshake() {
  char line[16];
  size_t ln = 0;
  bool firstLine = true;
  int term = 0;
  for (int count = 0; count < 4096; count++) {
    int c = rawByte(true);
    if (c < 0) {
      fail("no answer to the handshake");
      return false;
    }
    if (firstLine) {
      if (c == '\n') {
        firstLine = false;
      } else if (ln < sizeof(line) - 1) {
        line[ln++] = (char)c;
      }
    }
    if (c == '\r' && (term == 0 || term == 2)) {
      term++;
    } else if (c == '\n' && (term == 1 || term == 3)) {
      term++;
    } else {
      term = (c == '\r') ? 1 : 0;
    }
    if (term == 4) {
      line[ln] = 0;
      int code = (ln >= 12 && !strncmp(line, "HTTP/1.", 7)) ? atoi(line + 9) : 0;
      if (code != 101) {
        char why[40];
        snprintf(why, sizeof(why), "server answered HTTP %d", code);
        fail(why);
        return false;
      }
      return true;
    }
  }
  fail("handshake answer was too long");
  return false;
}

bool P5PhoneShareCore::sendHello() {
  JsonOut j(_tx + 8, P5PHONE_SHARE_TX_BUFFER);
  j.lit("{\"type\":\"hello\",\"v\":" SHARE_PROTOCOL_VERSION ",\"app\":");
  j.str(_app);
  j.lit(",\"room\":");
  j.str(_room);
  j.lit(",\"me\":{");
  bool first = true;
  for (int i = 0; i < P5PHONE_SHARE_MAX_ME; i++) {
    OutField& f = _me[i];
    if (f.kind == P5S_NONE) continue;
    if (strchr(f.key, '.')) {
      f.dirty = true;  // names with dots are sent as changes once the board has joined
      continue;
    }
    if (!first) j.put(',');
    first = false;
    j.str(f.key);
    j.put(':');
    if (f.kind == P5S_STR) j.str(f.v.s);
    else if (f.kind == P5S_BOOL) j.lit(f.v.b ? "true" : "false");
    else if (f.isFloat) j.number(f.v.f);
    else j.integer(f.v.i);
    f.dirty = false;
  }
  // The board never starts the room's shared object. A room starts from the
  // first phone or page that joins it.
  j.lit("},\"shared\":{}");
  if (_quietWanted) j.lit(",\"quiet\":true");
  j.put('}');
  if (!j.fits()) {
    fail("hello is too big for the send buffer");
    return false;
  }
  if (!sendFrame(1, j.length())) {
    fail("could not send hello");
    return false;
  }
  _txCount++;
  return true;
}

void P5PhoneShareCore::keepAlive(unsigned long now) {
  if ((long)(now - _lastPing) >= (long)_pingMs) {
    _lastPing = now;
    if (!sendControl(9, 0, 0)) {
      fail("could not send a ping");
      return;
    }
  }
  if ((long)(now - _lastRxAt) > (long)(3 * _pingMs)) {
    fail("the server stopped answering");
    return;
  }
  if ((long)(now - _lastLinkCheck) >= 1000) {
    _lastLinkCheck = now;
    if (!_t->isOpen()) fail("the connection closed");
  }
}

// ---------------------------------------------------------------------------
// WebSocket frames
// ---------------------------------------------------------------------------

// The next byte from the network, or -1. With wait, it waits for a byte, and a
// wait that runs out marks the connection as failed.
int P5PhoneShareCore::rawByte(bool wait) {
  if (_rbPos < _rbLen) return _rb[_rbPos++];
  unsigned long start = _t->now();
  for (;;) {
    int n = _t->read(_rb, sizeof(_rb));
    if (n > 0) {
      _rbLen = (uint8_t)n;
      _rbPos = 0;
      _rxBytes += (unsigned long)n;
      _lastRxAt = _t->now();
      return _rb[_rbPos++];
    }
    if (!wait) return -1;
    if ((long)(_t->now() - start) >= (long)P5PHONE_SHARE_READ_TIMEOUT_MS) {
      _ioFail = true;
      _ioReason = "timed out waiting for data";
      return -1;
    }
    _t->idle();
  }
}

// Read the rest of a frame header. b0 is its first byte.
bool P5PhoneShareCore::readFrame(Frame& f, int b0) {
  int b1 = rawByte(true);
  if (b1 < 0) return false;
  f.op = (uint8_t)(b0 & 0x0f);
  f.fin = (b0 & 0x80) != 0;
  f.masked = (b1 & 0x80) != 0;
  uint32_t len = (uint32_t)(b1 & 0x7f);
  if (len == 126) {
    int a = rawByte(true);
    int b = rawByte(true);
    if (a < 0 || b < 0) return false;
    len = ((uint32_t)a << 8) | (uint32_t)b;
  } else if (len == 127) {
    uint32_t hi = 0;
    for (int i = 0; i < 4; i++) {
      int c = rawByte(true);
      if (c < 0) return false;
      hi |= (uint32_t)c;
    }
    len = 0;
    for (int i = 0; i < 4; i++) {
      int c = rawByte(true);
      if (c < 0) return false;
      len = (len << 8) | (uint32_t)c;
    }
    if (hi != 0) {  // 4 GB or more
      _ioFail = true;
      _ioReason = "frame is too big";
      return false;
    }
  }
  if (len > 4194304UL) {  // nothing in a Share room is anywhere near this
    _ioFail = true;
    _ioReason = "frame is too big";
    return false;
  }
  f.len = len;
  if (f.masked) {
    for (int i = 0; i < 4; i++) {
      int c = rawByte(true);
      if (c < 0) return false;
      f.mask[i] = (uint8_t)c;
    }
  }
  return true;
}

void P5PhoneShareCore::pollRx(unsigned long now) {
  _budgetStart = now;
  for (;;) {
    int b0 = rawByte(false);
    if (b0 < 0) break;
    Frame f;
    memset(&f, 0, sizeof(f));
    if (!readFrame(f, b0)) {
      fail(_ioFail ? _ioReason : "bad data from the server");
      return;
    }
    handleFrame(f);
    if (_state != STATE_JOINING && _state != STATE_ONLINE) return;
    if ((long)(_t->now() - _budgetStart) >= (long)P5PHONE_SHARE_POLL_BUDGET_MS) break;
  }
}

void P5PhoneShareCore::handleFrame(const Frame& f) {
  switch (f.op) {
    case 1:  // text: a Share message
      handleText(f);
      break;
    case 8:
    case 9:
    case 10:
      handleControl(f);
      break;
    default: {
      // binary or something unexpected: read it and ignore it
      for (uint32_t i = 0; i < f.len; i++) {
        if (rawByte(true) < 0) break;
      }
      break;
    }
  }
  if (_ioFail) fail(_ioReason);
}

// Close, ping and pong. They are short (125 bytes at most).
void P5PhoneShareCore::handleControl(const Frame& f) {
  uint8_t buf[125];
  uint32_t n = f.len;
  for (uint32_t i = 0; i < n; i++) {
    int c = rawByte(true);
    if (c < 0) return;
    if (i < sizeof(buf)) buf[i] = (uint8_t)(f.masked ? (c ^ f.mask[i & 3]) : c);
  }
  if (n > sizeof(buf)) n = sizeof(buf);
  if (f.op == 9) {  // ping: answer with the same bytes
    if (!sendControl(10, buf, n)) {
      _ioFail = true;
      _ioReason = "could not answer a ping";
    }
  } else if (f.op == 8) {  // close: answer, then the connection is over
    sendControl(8, buf, n >= 2 ? 2 : 0);
    _ioFail = true;
    _ioReason = "the server closed the connection";
  }
}

// One byte of the text message being read, across frames. -1 at the end.
int P5PhoneShareCore::msgByte() {
  for (;;) {
    if (_curLeft > 0) {
      int b = rawByte(true);
      if (b < 0) return -1;
      _curLeft--;
      if (_cur.masked) b ^= _cur.mask[_curMaskIdx++ & 3];
      return b;
    }
    if (_cur.fin) return -1;
    if (!nextDataFrame()) return -1;
  }
}

// A long message can arrive as several frames. Pings may sit between them.
bool P5PhoneShareCore::nextDataFrame() {
  for (;;) {
    int b0 = rawByte(true);
    if (b0 < 0) return false;
    Frame f;
    memset(&f, 0, sizeof(f));
    if (!readFrame(f, b0)) return false;
    if (f.op == 8 || f.op == 9 || f.op == 10) {
      handleControl(f);
      if (_ioFail) return false;
      continue;
    }
    if (f.op != 0) {
      _ioFail = true;
      _ioReason = "bad frame order from the server";
      return false;
    }
    _cur = f;
    _curLeft = f.len;
    _curMaskIdx = 0;
    return true;
  }
}

void P5PhoneShareCore::handleText(const Frame& f) {
  _cur = f;
  _curLeft = f.len;
  _curMaskIdx = 0;
  bool big = f.len > (uint32_t)P5PHONE_SHARE_MAX_MESSAGE;

  // Read the message as it arrives. jvalue() calls item() for every value in it.
  memset(&_m, 0, sizeof(_m));
  _m.isHost = -1;
  _m.curOp = 0;
  _m.pendingOp = -1;
  _m.minimal = big;
  _pendingOpCount = 0;
  _pendingLeafCount = 0;
  _curGuest = 0;
  _ppLen = 0;
  _pp[0] = 0;
  _badCount = 0;
  _pushback = -2;

  bool ok = jvalue(0);
  while (msgByte() >= 0) {
    // read to the end of the message, so the next one starts in the right place
  }
  if (_ioFail) return;  // handleFrame() reports it
  _rxCount++;
  if (ok) {
    finishMessage();
  } else {
    logf("could not read a message");
  }
}

bool P5PhoneShareCore::sendFrame(uint8_t op, size_t len) {
  if (len > P5PHONE_SHARE_TX_BUFFER) return false;
  uint8_t* payload = _tx + 8;
  uint8_t headerLen = (len < 126) ? 6 : 8;
  uint8_t* h = payload - headerLen;
  h[0] = (uint8_t)(0x80 | op);
  uint32_t r = random32();
  uint8_t mask[4] = {(uint8_t)r, (uint8_t)(r >> 8), (uint8_t)(r >> 16), (uint8_t)(r >> 24)};
  if (len < 126) {
    h[1] = (uint8_t)(0x80 | len);
    memcpy(h + 2, mask, 4);
  } else {
    h[1] = (uint8_t)(0x80 | 126);
    h[2] = (uint8_t)(len >> 8);
    h[3] = (uint8_t)len;
    memcpy(h + 4, mask, 4);
  }
  for (size_t i = 0; i < len; i++) payload[i] ^= mask[i & 3];
  size_t total = (size_t)headerLen + len;
  return _t->write(h, total) == total;
}

bool P5PhoneShareCore::sendControl(uint8_t op, const uint8_t* payload, size_t len) {
  if (len > 125) len = 125;
  if (len) memcpy(_tx + 8, payload, len);
  return sendFrame(op, len);
}

// ---------------------------------------------------------------------------
// Reading JSON, one byte at a time
//
// This reads a value and calls item() for every part of it, with the path to that
// part: {"shared":{"average":{"x":0.5}}} gives the path shared.average.x. Nothing is
// built in memory. Names and text are cut to fit the buffers. A part that does not
// fit is skipped, along with everything inside it.
// ---------------------------------------------------------------------------

int P5PhoneShareCore::jget() {
  if (_pushback != -2) {
    int c = _pushback;
    _pushback = -2;
    return c;
  }
  return msgByte();
}

void P5PhoneShareCore::junget(int c) { _pushback = c; }

int P5PhoneShareCore::jskipSpace() {
  int c;
  do {
    c = jget();
  } while (c == ' ' || c == '\t' || c == '\n' || c == '\r');
  return c;
}

void P5PhoneShareCore::emitItem(bool isEnter, uint8_t kind, float num) {
  if (_badCount) return;
  item(isEnter, kind, num);
}

// Names can nest this deep and still be read. Deeper parts are skipped, and
// anything deeper than JSON_MAX_DEPTH is a message the board gives up on.
#define JSON_PATH_DEPTH 10
#define JSON_MAX_DEPTH 16

bool P5PhoneShareCore::jvalue(int depth) {
  if (depth > JSON_MAX_DEPTH) return false;
  int c = jskipSpace();
  if (c < 0) return false;
  if (c == '{') return jobject(depth);
  if (c == '[') return jarray(depth);
  if (c == '"') {
    if (!jstring()) return false;
    emitItem(false, P5S_STR, 0);
    return true;
  }
  if (c == '-' || (c >= '0' && c <= '9')) {
    float f;
    if (!jnumber(c, &f)) return false;
    emitItem(false, P5S_NUM, f);
    return true;
  }
  if (c == 't' || c == 'f' || c == 'n') {
    uint8_t kind;
    float v;
    if (!jliteral(c, &kind, &v)) return false;
    emitItem(false, kind, v);
    return true;
  }
  return false;
}

bool P5PhoneShareCore::jobject(int depth) {
  emitItem(true, P5S_NONE, 0);
  int c = jskipSpace();
  if (c == '}') return true;
  for (;;) {
    if (c != '"') return false;
    if (!jstring()) return false;  // the name is now in _sbuf
    c = jskipSpace();
    if (c != ':') return false;
    jpush(_sbuf, -1, depth);
    if (!jvalue(depth + 1)) return false;
    jpop(depth);
    c = jskipSpace();
    if (c == ',') {
      c = jskipSpace();
      continue;
    }
    return c == '}';
  }
}

bool P5PhoneShareCore::jarray(int depth) {
  emitItem(true, P5S_NONE, 0);
  int c = jskipSpace();
  if (c == ']') return true;
  int index = 0;
  for (;;) {
    junget(c);
    jpush(0, index, depth);
    if (!jvalue(depth + 1)) return false;
    jpop(depth);
    index++;
    c = jskipSpace();
    if (c == ',') {
      c = jskipSpace();
      continue;
    }
    return c == ']';
  }
}

// Add a name (or an array index) to the end of the path.
void P5PhoneShareCore::jpush(const char* key, int index, int depth) {
  if (depth >= JSON_PATH_DEPTH) {  // too deep to keep a path for: skip what is inside
    _badCount++;
    return;
  }
  _ppMark[depth] = _ppLen;
  _ppBad[depth] = 0;
  char tmp[12];
  const char* name = key;
  if (!key) {
    snprintf(tmp, sizeof(tmp), "%d", index);
    name = tmp;
  }
  size_t n = strlen(name);
  size_t dot = _ppLen > 0 ? 1 : 0;
  if (_badCount > 0 || (key && _sbufCut) || (size_t)_ppLen + dot + n >= sizeof(_pp)) {
    _ppBad[depth] = 1;
    _badCount++;
    return;
  }
  if (dot) _pp[_ppLen++] = '.';
  memcpy(_pp + _ppLen, name, n);
  _ppLen = (uint8_t)(_ppLen + n);
  _pp[_ppLen] = 0;
}

void P5PhoneShareCore::jpop(int depth) {
  if (depth >= JSON_PATH_DEPTH) {
    _badCount--;
    return;
  }
  _ppLen = _ppMark[depth];
  _pp[_ppLen] = 0;
  if (_ppBad[depth]) _badCount--;
}

void P5PhoneShareCore::sbufAdd(uint8_t b) {
  _sbufHash = (_sbufHash ^ b) * FNV_PRIME;
  if (_sbufLen < sizeof(_sbuf) - 1) _sbuf[_sbufLen++] = (char)b;
  else _sbufCut = true;
}

// Read a string (the opening quote has been read). The text goes in _sbuf, its
// hash in _sbufHash. The hash covers the whole string even when _sbuf had to cut it.
bool P5PhoneShareCore::jstring() {
  _sbufLen = 0;
  _sbufCut = false;
  _sbufHash = FNV_OFFSET;
  for (;;) {
    int c = jget();
    if (c < 0) return false;
    if (c == '"') break;
    if (c != '\\') {
      sbufAdd((uint8_t)c);
      continue;
    }
    c = jget();
    switch (c) {
      case 'b': sbufAdd(8); break;
      case 'f': sbufAdd(12); break;
      case 'n': sbufAdd(10); break;
      case 'r': sbufAdd(13); break;
      case 't': sbufAdd(9); break;
      case '"':
      case '\\':
      case '/': sbufAdd((uint8_t)c); break;
      case 'u': {
        // \uXXXX, written out as UTF-8. The server writes characters outside the
        // basic range as themselves, so a lone half of a pair is all that can
        // arrive this way. It becomes the replacement character.
        uint32_t cp = 0;
        for (int i = 0; i < 4; i++) {
          int h = jget();
          if (h >= '0' && h <= '9') h -= '0';
          else if (h >= 'a' && h <= 'f') h = h - 'a' + 10;
          else if (h >= 'A' && h <= 'F') h = h - 'A' + 10;
          else return false;
          cp = (cp << 4) | (uint32_t)h;
        }
        if (cp == 0 || (cp >= 0xD800 && cp <= 0xDFFF)) cp = 0xFFFD;
        if (cp < 0x80) {
          sbufAdd((uint8_t)cp);
        } else if (cp < 0x800) {
          sbufAdd((uint8_t)(0xC0 | (cp >> 6)));
          sbufAdd((uint8_t)(0x80 | (cp & 63)));
        } else {
          sbufAdd((uint8_t)(0xE0 | (cp >> 12)));
          sbufAdd((uint8_t)(0x80 | ((cp >> 6) & 63)));
          sbufAdd((uint8_t)(0x80 | (cp & 63)));
        }
        break;
      }
      default:
        return false;
    }
  }
  _sbuf[_sbufLen] = 0;
  return true;
}

bool P5PhoneShareCore::jnumber(int first, float* out) {
  char buf[24];
  size_t n = 0;
  buf[n++] = (char)first;
  for (;;) {
    int c = jget();
    if (c >= '0' && c <= '9') {
    } else if (c == '.' || c == 'e' || c == 'E' || c == '+' || c == '-') {
    } else {
      junget(c);
      break;
    }
    if (n < sizeof(buf) - 1) buf[n++] = (char)c;
  }
  buf[n] = 0;
  char* end = 0;
  double v = strtod(buf, &end);
  if (end == buf) return false;
  *out = (float)v;
  return true;
}

bool P5PhoneShareCore::jliteral(int first, uint8_t* kind, float* num) {
  char w[6];
  size_t n = 0;
  w[n++] = (char)first;
  for (;;) {
    int c = jget();
    if (c >= 'a' && c <= 'z') {
      if (n < sizeof(w) - 1) w[n++] = (char)c;
      else n = sizeof(w);  // too long to be a word we know
    } else {
      junget(c);
      break;
    }
  }
  if (n >= sizeof(w)) return false;
  w[n] = 0;
  *num = 0;
  if (!strcmp(w, "true")) {
    *kind = P5S_BOOL;
    *num = 1;
    return true;
  }
  if (!strcmp(w, "false")) {
    *kind = P5S_BOOL;
    return true;
  }
  if (!strcmp(w, "null")) {
    *kind = P5S_NULL;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Understanding messages
//
// item() is called for every part of a message. isEnter is true when an object or
// array starts, and false for a plain value. _pp is the path to the part, _sbuf and
// _sbufHash hold the text when the value is a string.
//
// The server writes these messages with fixed key order:
//   welcome   type, v, clientId, isHost, shared, guests, you, keep, quiet
//   presence  type, v, guests, joined, left
//   patch     type, v, scope, path, value, clientId
//   batch     type, v, ops[{scope, path, value}], clientId
//   emit      type, v, name, data, clientId
// The sender's clientId comes last, so a guest's changes are held until it arrives.
// Shared changes do not need the sender, so they are applied straight away.
// ---------------------------------------------------------------------------

// If path starts with name followed by a dot (or ends there), return the rest.
const char* P5PhoneShareCore::after(const char* path, const char* name) {
  size_t n = strlen(name);
  if (strncmp(path, name, n) != 0) return 0;
  if (path[n] == 0) return path + n;
  if (path[n] == '.') return path + n + 1;
  return 0;
}

void P5PhoneShareCore::item(bool isEnter, uint8_t kind, float num) {
  const char* p = _pp;
  Msg& m = _m;

  // The three things a minimal (oversize) message still gives.
  if (!isEnter) {
    if (!strcmp(p, "type")) {
      if (kind == P5S_STR) copyText(m.type, sizeof(m.type), _sbuf);
      return;
    }
    if (!strcmp(p, "clientId")) {
      if (kind == P5S_STR) {
        copyText(m.clientId, sizeof(m.clientId), _sbuf);
        m.clientHash = _sbufHash;
        m.hasClientId = true;
      }
      return;
    }
    if (!strcmp(p, "isHost")) {
      if (kind == P5S_BOOL) m.isHost = num != 0 ? 1 : 0;
      return;
    }
    // welcome.quiet: only present, and true, when the server is quiet for this board.
    if (!strcmp(p, "quiet")) {
      if (kind == P5S_BOOL) m.quiet = num != 0;
      return;
    }
  }
  if (m.minimal) return;

  const char* r;

  // welcome: the room's shared object. It replaces what the board had.
  if ((r = after(p, "shared"))) {
    if (isEnter && !*r) {
      sharedClear();
    } else if (!isEnter && *r) {
      sharedSet(r, kind, num, _sbuf);
    }
    return;
  }

  // welcome and presence: the guests. They replace what the board had.
  if ((r = after(p, "guests"))) {
    if (isEnter && !*r) {
      _gCount = 0;
      _gTruncated = false;
      _curGuest = 0;
      m.sawGuests = true;
      return;
    }
    const char* q = r;
    while (*q >= '0' && *q <= '9') q++;
    if (q == r) return;
    if (*q == 0) {
      if (isEnter) {  // a new guest starts
        if (_gCount < P5PHONE_SHARE_MAX_GUESTS) {
          _curGuest = &_guests[_gCount++];
          memset(_curGuest, 0, sizeof(*_curGuest));
        } else {
          _curGuest = 0;
          _gTruncated = true;
        }
      }
      return;
    }
    q++;  // the dot
    if (!_curGuest) return;
    if (!strcmp(q, "id")) {
      if (kind == P5S_STR) _curGuest->id = _sbufHash;
    } else if (!isEnter && !strncmp(q, "data.", 5)) {
      int k = keyIndex(q + 5, true);
      if (k >= 0) guestSet(_curGuest, k, kind, num, _sbufHash);
    }
    return;
  }

  // patch and batch: the changes
  int opIdx = 0;
  const char* field = p;
  if ((r = after(p, "ops"))) {
    const char* q = r;
    int idx = 0;
    while (*q >= '0' && *q <= '9') {
      idx = idx * 10 + (*q - '0');
      q++;
    }
    if (q == r) return;
    opIdx = idx;
    if (*q != '.') return;  // the op object itself
    field = q + 1;
  }
  if (!strcmp(field, "scope")) {
    if (kind == P5S_STR) {
      selectOp(opIdx);
      if (!strcmp(_sbuf, "shared")) m.scope = 1;
      else if (!strcmp(_sbuf, "me")) m.scope = 2;
      else m.scope = 0;
    }
    return;
  }
  if (!strcmp(field, "path")) {
    if (kind == P5S_STR) {
      selectOp(opIdx);
      m.opPathOk = !_sbufCut && _sbufLen > 0 && _sbufLen < sizeof(m.opPath) && !badName(_sbuf);
      if (m.opPathOk) copyText(m.opPath, sizeof(m.opPath), _sbuf);
      else m.overflow = true;
    }
    return;
  }
  if ((r = after(field, "value"))) {
    selectOp(opIdx);
    valueItem(r, isEnter, kind, num);
    return;
  }

  // emit: the data that came with the event
  if (!strcmp(p, "name")) {
    if (kind == P5S_STR) copyText(m.text, sizeof(m.text), _sbuf);
    return;
  }
  if (!strcmp(p, "data")) {
    if (!isEnter) {
      m.dataKind = kind;
      m.dataNum = num;
      if (kind == P5S_STR) copyText(m.dataStr, sizeof(m.dataStr), _sbuf);
    }
    return;
  }

  // error
  if (!strcmp(p, "message")) {
    if (kind == P5S_STR) copyText(m.text, sizeof(m.text), _sbuf);
    return;
  }
}

// Start reading op number idx. The op before it is finished.
void P5PhoneShareCore::selectOp(int idx) {
  if (idx == _m.curOp) return;
  finishOp();
  _m.curOp = idx;
}

// An op with a scope and a path but no value deletes that path.
void P5PhoneShareCore::finishOp() {
  Msg& m = _m;
  if (m.scope != 0 && m.opPathOk && !m.opValueSeen) {
    if (m.scope == 1) {
      sharedRemove(m.opPath);
    } else if (_pendingOpCount < P5PHONE_SHARE_MAX_PENDING_OPS) {
      PendingOp& op = _pendingOps[_pendingOpCount++];
      copyText(op.prefix, sizeof(op.prefix), m.opPath);
      op.first = _pendingLeafCount;
      op.count = 0;
    } else {
      m.overflow = true;
    }
  }
  m.scope = 0;
  m.opPath[0] = 0;
  m.opPathOk = false;
  m.opValueSeen = false;
  m.pendingOp = -1;
}

// A part of the value of the current op. sub is the path inside the value.
void P5PhoneShareCore::valueItem(const char* sub, bool isEnter, uint8_t kind, float num) {
  Msg& m = _m;
  if (m.scope == 0 || !m.opPathOk) return;
  if (!m.opValueSeen) {
    m.opValueSeen = true;
    // A new value replaces everything that was at that path.
    if (m.scope == 1) {
      sharedRemove(m.opPath);
    } else if (_pendingOpCount < P5PHONE_SHARE_MAX_PENDING_OPS) {
      m.pendingOp = _pendingOpCount++;
      PendingOp& op = _pendingOps[m.pendingOp];
      copyText(op.prefix, sizeof(op.prefix), m.opPath);
      op.first = _pendingLeafCount;
      op.count = 0;
    } else {
      m.overflow = true;
    }
  }
  if (isEnter) return;

  char key[P5PHONE_SHARE_KEY_LEN];
  if (*sub) {
    if (snprintf(key, sizeof(key), "%s.%s", m.opPath, sub) >= (int)sizeof(key)) {
      m.overflow = true;
      return;
    }
  } else {
    copyText(key, sizeof(key), m.opPath);
  }
  if (m.scope == 1) {
    sharedSet(key, kind, num, _sbuf);
  } else if (m.pendingOp >= 0) {
    int k = keyIndex(key, true);
    if (k < 0 || _pendingLeafCount >= P5PHONE_SHARE_MAX_PENDING) {
      m.overflow = true;
      return;
    }
    Entry& e = _pendingLeaves[_pendingLeafCount++];
    e.key = (uint8_t)k;
    e.kind = kind;
    if (kind == P5S_STR) e.v.hash = _sbufHash;
    else e.v.num = num;
    _pendingOps[m.pendingOp].count++;
  }
}

// A message has been read completely. Act on it.
void P5PhoneShareCore::finishMessage() {
  finishOp();
  Msg& m = _m;
  if (m.overflow) logf("message had more than the board can keep");

  if (!strcmp(m.type, "welcome")) {
    onWelcome();
  } else if (!strcmp(m.type, "presence")) {
    if (m.minimal) _gTruncated = true;
    // The list includes the board itself. Take it out.
    for (int i = 0; i < _gCount; i++) {
      if (_guests[i].id == _selfHash) {
        memmove(&_guests[i], &_guests[i + 1], sizeof(Guest) * (size_t)(_gCount - i - 1));
        _gCount--;
        break;
      }
    }
  } else if (!strcmp(m.type, "patch") || !strcmp(m.type, "batch")) {
    applyPending();
  } else if (!strcmp(m.type, "host")) {
    if (m.isHost >= 0) _isHost = m.isHost == 1;
  } else if (!strcmp(m.type, "emit")) {
    if (_onEvent && m.text[0]) {
      copyText(_eventText, sizeof(_eventText), m.dataKind == P5S_STR ? m.dataStr : "");
      float v = (m.dataKind == P5S_NUM || m.dataKind == P5S_BOOL) ? m.dataNum : 0;
      _onEvent(m.text, v);
    }
  } else if (!strcmp(m.type, "error")) {
    copyText(_lastError, sizeof(_lastError), m.text);
    logf("server error: %s", m.text);
    // A failed join is fatal. A refused write leaves the connection up.
    if (_state == STATE_JOINING) fail(_lastError);
  }
}

void P5PhoneShareCore::onWelcome() {
  Msg& m = _m;
  if (_state != STATE_JOINING) return;
  if (m.minimal) {  // too big to read: the board has no guest list and no shared object
    _gCount = 0;
    _gTruncated = true;
    sharedClear();
  }
  copyText(_clientId, sizeof(_clientId), m.clientId);
  _selfHash = m.clientHash;
  _isHost = m.isHost == 1;
  _quietConfirmed = m.quiet;
  for (int i = 0; i < _gCount; i++) {
    if (_guests[i].id == _selfHash) {
      memmove(&_guests[i], &_guests[i + 1], sizeof(Guest) * (size_t)(_gCount - i - 1));
      _gCount--;
      break;
    }
  }
  _state = STATE_ONLINE;
  _attempt = 0;
  unsigned long now = _t->now();
  _lastRxAt = now;
  _lastSend = now - _sendMs;  // anything waiting can go straight away
  logf("joined as %s%s, %d guests%s", _clientId, _isHost ? " (host)" : "", (int)_gCount,
       _quietConfirmed ? ", quiet" : "");
  if (_quietWanted && !_quietConfirmed) {
    logf("quiet was asked for, but the server does not support it (it is older), so it sends everything");
  }
  if (_onConnect) _onConnect();
}

// Apply the guest changes a patch or batch carried, now that the sender is known.
void P5PhoneShareCore::applyPending() {
  Msg& m = _m;
  if (_pendingOpCount == 0) return;
  if (!m.hasClientId || m.clientHash == _selfHash) return;
  Guest* g = guestFind(m.clientHash);
  if (!g) g = guestAdd(m.clientHash);
  if (!g) return;
  for (int i = 0; i < _pendingOpCount; i++) {
    PendingOp& op = _pendingOps[i];
    guestRemove(g, op.prefix);
    for (int j = 0; j < op.count; j++) {
      Entry& e = _pendingLeaves[op.first + j];
      guestSet(g, e.key, e.kind, e.v.num, e.v.hash);
    }
  }
}

// ---------------------------------------------------------------------------
// The stores: value names, the shared object, the guests
// ---------------------------------------------------------------------------

// Names are kept once in a table. Each value only holds the table position.
int P5PhoneShareCore::keyIndex(const char* s, bool create) {
  for (int i = 0; i < _keyCount; i++) {
    if (!strcmp(_keys[i], s)) return i;
  }
  if (!create || strlen(s) >= P5PHONE_SHARE_KEY_LEN || _keyCount >= P5PHONE_SHARE_MAX_KEYS) return -1;
  copyText(_keys[_keyCount], P5PHONE_SHARE_KEY_LEN, s);
  return _keyCount++;
}

// Does key equal prefix, or sit inside it ("average.x" is inside "average")?
bool P5PhoneShareCore::keyMatches(const char* key, const char* prefix) {
  size_t n = strlen(prefix);
  return strncmp(key, prefix, n) == 0 && (key[n] == 0 || key[n] == '.');
}

void P5PhoneShareCore::sharedClear() { _sCount = 0; }

void P5PhoneShareCore::sharedRemove(const char* prefix) {
  for (int i = 0; i < _sCount;) {
    if (keyMatches(_keys[_shared[i].key], prefix)) {
      _shared[i] = _shared[--_sCount];
    } else {
      i++;
    }
  }
}

void P5PhoneShareCore::sharedSet(const char* key, uint8_t kind, float num, const char* str) {
  int k = keyIndex(key, true);
  if (k < 0) return;
  SharedEntry* e = 0;
  for (int i = 0; i < _sCount; i++) {
    if (_shared[i].key == k) {
      e = &_shared[i];
      break;
    }
  }
  if (!e) {
    if (_sCount >= P5PHONE_SHARE_MAX_SHARED) return;
    e = &_shared[_sCount++];
  }
  e->key = (uint8_t)k;
  e->kind = kind;
  if (kind == P5S_STR) copyText(e->v.str, sizeof(e->v.str), str);
  else e->v.num = num;
}

const P5PhoneShareCore::SharedEntry* P5PhoneShareCore::sharedFind(const char* name) const {
  for (int k = 0; k < _keyCount; k++) {
    if (strcmp(_keys[k], name) != 0) continue;
    for (int i = 0; i < _sCount; i++) {
      if (_shared[i].key == k) return &_shared[i];
    }
    return 0;
  }
  return 0;
}

P5PhoneShareCore::Guest* P5PhoneShareCore::guestFind(uint32_t id) {
  for (int i = 0; i < _gCount; i++) {
    if (_guests[i].id == id) return &_guests[i];
  }
  return 0;
}

P5PhoneShareCore::Guest* P5PhoneShareCore::guestAdd(uint32_t id) {
  if (_gCount >= P5PHONE_SHARE_MAX_GUESTS) {
    _gTruncated = true;
    return 0;
  }
  Guest* g = &_guests[_gCount++];
  memset(g, 0, sizeof(*g));
  g->id = id;
  return g;
}

void P5PhoneShareCore::guestRemove(Guest* g, const char* prefix) {
  for (int i = 0; i < g->count;) {
    if (keyMatches(_keys[g->e[i].key], prefix)) {
      g->e[i] = g->e[--g->count];
    } else {
      i++;
    }
  }
}

void P5PhoneShareCore::guestSet(Guest* g, int key, uint8_t kind, float num, uint32_t hash) {
  Entry* e = 0;
  for (int i = 0; i < g->count; i++) {
    if (g->e[i].key == key) {
      e = &g->e[i];
      break;
    }
  }
  if (!e) {
    if (g->count >= P5PHONE_SHARE_MAX_FIELDS) return;
    e = &g->e[g->count++];
  }
  e->key = (uint8_t)key;
  e->kind = kind;
  if (kind == P5S_STR) e->v.hash = hash;
  else e->v.num = num;
}

// ---------------------------------------------------------------------------
// Reading the room
// ---------------------------------------------------------------------------

float P5PhoneShareCore::sharedNumber(const char* name, float fallback) const {
  const SharedEntry* e = sharedFind(name);
  if (e && (e->kind == P5S_NUM || e->kind == P5S_BOOL)) return e->v.num;
  return fallback;
}

bool P5PhoneShareCore::sharedBool(const char* name, bool fallback) const {
  const SharedEntry* e = sharedFind(name);
  if (e && (e->kind == P5S_NUM || e->kind == P5S_BOOL)) return e->v.num != 0;
  return fallback;
}

const char* P5PhoneShareCore::sharedString(const char* name, const char* fallback) const {
  const SharedEntry* e = sharedFind(name);
  if (e && e->kind == P5S_STR) return e->v.str;
  return fallback;
}

bool P5PhoneShareCore::hasShared(const char* name) const {
  const SharedEntry* e = sharedFind(name);
  return e && e->kind != P5S_NULL;
}

const P5PhoneShareCore::Entry* P5PhoneShareCore::guestEntry(int i, const char* name) const {
  if (i < 0 || i >= _gCount) return 0;
  for (int k = 0; k < _keyCount; k++) {
    if (strcmp(_keys[k], name) != 0) continue;
    const Guest& g = _guests[i];
    for (int j = 0; j < g.count; j++) {
      if (g.e[j].key == k) return &g.e[j];
    }
    return 0;
  }
  return 0;
}

float P5PhoneShareCore::guestNumber(int i, const char* name, float fallback) const {
  const Entry* e = guestEntry(i, name);
  if (e && (e->kind == P5S_NUM || e->kind == P5S_BOOL)) return e->v.num;
  return fallback;
}

bool P5PhoneShareCore::guestBool(int i, const char* name, bool fallback) const {
  const Entry* e = guestEntry(i, name);
  if (e && (e->kind == P5S_NUM || e->kind == P5S_BOOL)) return e->v.num != 0;
  return fallback;
}

bool P5PhoneShareCore::guestHas(int i, const char* name) const {
  const Entry* e = guestEntry(i, name);
  return e && e->kind != P5S_NULL;
}

bool P5PhoneShareCore::guestIs(int i, const char* name, const char* text) const {
  const Entry* e = guestEntry(i, name);
  return e && e->kind == P5S_STR && e->v.hash == hashText(text);
}

bool P5PhoneShareCore::countsAsPhone(const Guest& g, const char* onlyRole) const {
  int roleKey = -1;
  for (int k = 0; k < _keyCount; k++) {
    if (!strcmp(_keys[k], "role")) {
      roleKey = k;
      break;
    }
  }
  const Entry* role = 0;
  if (roleKey >= 0) {
    for (int j = 0; j < g.count; j++) {
      if (g.e[j].key == roleKey) role = &g.e[j];
    }
  }
  bool hasText = role && role->kind == P5S_STR;
  if (onlyRole) return hasText && role->v.hash == hashText(onlyRole);
  if (hasText && (role->v.hash == _hProjector || role->v.hash == _hBoard)) return false;
  return true;
}

int P5PhoneShareCore::phoneCount(const char* onlyRole) const {
  int n = 0;
  for (int i = 0; i < _gCount; i++) {
    if (countsAsPhone(_guests[i], onlyRole)) n++;
  }
  return n;
}

float P5PhoneShareCore::averageGuests(const char* name, float fallback, const char* onlyRole) const {
  float sum = 0;
  int n = 0;
  for (int i = 0; i < _gCount; i++) {
    if (!countsAsPhone(_guests[i], onlyRole)) continue;
    const Entry* e = guestEntry(i, name);
    if (e && e->kind == P5S_NUM) {
      sum += e->v.num;
      n++;
    }
  }
  return n ? sum / (float)n : fallback;
}

// ---------------------------------------------------------------------------
// Writing: the board's own values
// ---------------------------------------------------------------------------

bool P5PhoneShareCore::setField(bool shared, const char* name, uint8_t kind, long i, float f, bool b, const char* s,
                                bool isFloat) {
  if (!name || !*name || strlen(name) >= P5PHONE_SHARE_KEY_LEN || badName(name)) return false;
  OutField* list = shared ? _out : _me;
  int count = shared ? P5PHONE_SHARE_MAX_OUT : P5PHONE_SHARE_MAX_ME;

  // Find the slot for this name. A shared slot is free again once it has been sent.
  OutField* slot = 0;
  for (int n = 0; n < count; n++) {
    if (list[n].kind != P5S_NONE && !strcmp(list[n].key, name)) {
      slot = &list[n];
      break;
    }
  }
  bool existed = slot != 0;
  if (!slot) {
    for (int n = 0; n < count; n++) {
      if (list[n].kind == P5S_NONE || (shared && !list[n].dirty)) {
        slot = &list[n];
        break;
      }
    }
  }
  if (!slot && shared && _state == STATE_ONLINE) {
    flushOut(_t->now(), true);  // make room by sending what is waiting
    for (int n = 0; n < count; n++) {
      if (!list[n].dirty) {
        slot = &list[n];
        break;
      }
    }
  }
  if (!slot) return false;

  // For the board's own values, nothing is sent when the value is the one sent last.
  char text[P5PHONE_SHARE_STR_LEN];
  if (kind == P5S_STR) copyText(text, sizeof(text), s ? s : "");
  if (!shared && existed && slot->kind == kind && slot->isFloat == isFloat) {
    bool same = false;
    if (kind == P5S_BOOL) same = slot->v.b == b;
    else if (kind == P5S_NUM) same = isFloat ? slot->v.f == f : slot->v.i == i;
    else if (kind == P5S_STR) same = !strcmp(slot->v.s, text);
    if (same) return true;
  }

  copyText(slot->key, sizeof(slot->key), name);
  slot->kind = kind;
  slot->isFloat = isFloat;
  slot->dirty = true;
  if (kind == P5S_BOOL) slot->v.b = b;
  else if (kind == P5S_NUM) {
    if (isFloat) slot->v.f = f;
    else slot->v.i = i;
  } else if (kind == P5S_STR) {
    copyText(slot->v.s, sizeof(slot->v.s), text);
  }

  if (shared) {
    // The board sees its own write straight away. Same name written again with the
    // same value as the room already has: nothing to send.
    const SharedEntry* cur = sharedFind(name);
    bool alreadyThere = false;
    if (cur) {
      if (kind == P5S_STR) alreadyThere = cur->kind == P5S_STR && !strcmp(cur->v.str, slot->v.s);
      else {
        float want = (kind == P5S_BOOL) ? (b ? 1.0f : 0.0f) : (isFloat ? f : (float)i);
        alreadyThere = (cur->kind == P5S_NUM || cur->kind == P5S_BOOL) && cur->kind == kind && cur->v.num == want;
      }
    }
    if (alreadyThere) {
      slot->dirty = false;
    } else {
      sharedRemove(name);
      if (kind == P5S_STR) sharedSet(name, kind, 0, slot->v.s);
      else sharedSet(name, kind, (kind == P5S_BOOL) ? (b ? 1.0f : 0.0f) : (isFloat ? f : (float)i), 0);
    }
  }
  return true;
}

bool P5PhoneShareCore::anyDirty() const {
  for (int n = 0; n < P5PHONE_SHARE_MAX_ME; n++) {
    if (_me[n].kind != P5S_NONE && _me[n].dirty) return true;
  }
  for (int n = 0; n < P5PHONE_SHARE_MAX_OUT; n++) {
    if (_out[n].kind != P5S_NONE && _out[n].dirty) return true;
  }
  return false;
}

// Send everything that changed, packed into as few batch messages as will fit.
void P5PhoneShareCore::flushOut(unsigned long now, bool force) {
  if (_state != STATE_ONLINE || !anyDirty()) return;
  if (!force && (long)(now - _lastSend) < (long)_sendMs) return;

  JsonOut j(_tx + 8, P5PHONE_SHARE_TX_BUFFER);
  bool open = false;
  int count = 0;
  int total = P5PHONE_SHARE_MAX_ME + P5PHONE_SHARE_MAX_OUT;
  int idx = 0;
  while (idx < total) {
    bool shared = idx >= P5PHONE_SHARE_MAX_ME;
    OutField& f = shared ? _out[idx - P5PHONE_SHARE_MAX_ME] : _me[idx];
    if (f.kind == P5S_NONE || !f.dirty) {
      idx++;
      continue;
    }
    if (!open) {
      j.truncate(0);
      j.lit("{\"type\":\"batch\",\"v\":" SHARE_PROTOCOL_VERSION ",\"ops\":[");
      open = true;
      count = 0;
    }
    size_t mark = j.length();
    if (count) j.put(',');
    j.lit(shared ? "{\"scope\":\"shared\",\"path\":" : "{\"scope\":\"me\",\"path\":");
    j.str(f.key);
    j.lit(",\"value\":");
    if (f.kind == P5S_STR) j.str(f.v.s);
    else if (f.kind == P5S_BOOL) j.lit(f.v.b ? "true" : "false");
    else if (f.isFloat) j.number(f.v.f);
    else j.integer(f.v.i);
    j.put('}');
    if (j.length() + 2 > j.capacity()) {  // this one does not fit with the closing "]}"
      j.truncate(mark);
      if (count == 0) {
        f.dirty = false;  // too big to ever send
        logf("value %s is too big to send", f.key);
        idx++;
        open = false;
        continue;
      }
      j.lit("]}");
      if (!sendFrame(1, j.length())) {
        fail("could not send changes");
        return;
      }
      _txCount++;
      open = false;
      continue;  // try this one again in a fresh message
    }
    f.dirty = false;
    count++;
    idx++;
  }
  if (open && count) {
    j.lit("]}");
    if (!sendFrame(1, j.length())) {
      fail("could not send changes");
      return;
    }
    _txCount++;
  }
  _lastSend = now;
}

bool P5PhoneShareCore::sendEmit(const char* name, uint8_t kind, long i, float f, bool b, const char* s, bool isFloat) {
  if (_state != STATE_ONLINE || !name || !*name) return false;
  flushOut(_t->now(), true);  // changes sent before the event arrive before it
  if (_state != STATE_ONLINE) return false;
  JsonOut j(_tx + 8, P5PHONE_SHARE_TX_BUFFER);
  j.lit("{\"type\":\"emit\",\"v\":" SHARE_PROTOCOL_VERSION ",\"name\":");
  j.str(name);
  if (kind == P5S_STR) {
    j.lit(",\"data\":");
    j.str(s ? s : "");
  } else if (kind == P5S_BOOL) {
    j.lit(b ? ",\"data\":true" : ",\"data\":false");
  } else if (kind == P5S_NUM) {
    j.lit(",\"data\":");
    if (isFloat) j.number(f);
    else j.integer(i);
  }
  j.put('}');
  if (!j.fits()) return false;
  if (!sendFrame(1, j.length())) {
    fail("could not send an event");
    return false;
  }
  _txCount++;
  return true;
}

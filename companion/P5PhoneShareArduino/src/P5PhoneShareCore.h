#ifndef P5PHONE_SHARE_CORE_H
#define P5PHONE_SHARE_CORE_H

// P5PhoneShareCore: the Share protocol (v2), with no Arduino code in it.
//
// It speaks the same WebSocket messages as p5-phone's shareSetup(), so a board
// can sit in a Share room with phones and a projector page. The messages are
// written down in companion/P5PhoneShare/PROTOCOL.md.
//
// The core only needs a "transport": something that can open a connection, send
// bytes and read bytes. On a board that is a WiFiSSLClient (see P5PhoneShare.h).
// The test program in test/ uses a plain socket. That is how this file is tested
// without a board.
//
// Students use the P5PhoneShare class in P5PhoneShare.h. It is this class plus
// the Wi-Fi and TLS parts.
//
// Memory: there is no malloc in here and no JSON library. The room is kept in
// fixed arrays sized in P5PhoneShareConfig.h. Messages are read one byte at a
// time as they arrive, so a big message never has to fit in memory.

#include <stddef.h>
#include <stdint.h>
#include "P5PhoneShareConfig.h"

#define P5PHONE_SHARE_MAX_PENDING_OPS (P5PHONE_SHARE_MAX_PENDING / 2 > 4 ? P5PHONE_SHARE_MAX_PENDING / 2 : 4)

// What the core needs from a network connection.
class P5PhoneShareTransport {
 public:
  virtual ~P5PhoneShareTransport() {}
  // Open a connection. secure means TLS (wss://). Return true when it is open.
  virtual bool open(const char* host, uint16_t port, bool secure) = 0;
  // Send bytes. Return how many were sent.
  virtual size_t write(const uint8_t* data, size_t len) = 0;
  // Read what has arrived, up to len bytes. Return 0 when nothing is waiting.
  virtual int read(uint8_t* buf, size_t len) = 0;
  // Is the connection still open?
  virtual bool isOpen() = 0;
  virtual void close() = 0;
  // Milliseconds, like millis().
  virtual unsigned long now() = 0;
  // Called while the core waits for bytes. A board can delay(1) here.
  virtual void idle() {}
};

typedef void (*P5ShareCallback)();
typedef void (*P5ShareEventCallback)(const char* name, float value);
typedef void (*P5ShareLogger)(const char* line);

// What kind of value something is.
enum {
  P5S_NONE = 0,
  P5S_NUM = 1,
  P5S_BOOL = 2,
  P5S_STR = 3,
  P5S_NULL = 4
};

class P5PhoneShareCore {
 public:
  P5PhoneShareCore();

  // ---- Setup ----
  // Get ready to join. Nothing touches the network until loop() runs.
  // host can be https://name.workers.dev, wss://name.workers.dev or a bare name.
  // http:// and ws:// mean no TLS. They are for trying a server on your own
  // computer.
  bool configure(const char* host, const char* room, const char* app = "default");
  void setTransport(P5PhoneShareTransport* transport);
  void setSendInterval(unsigned long ms);   // default 100: at most 10 sends a second
  void setPingInterval(unsigned long ms);   // default 15000
  void setLogger(P5ShareLogger logger);     // 0 turns logging off
  // Ask the server not to send this board the other guests' me changes. Call it
  // before begin(). It goes out in the hello, so it takes effect each time the board
  // joins. A board that reads only shared (the class average, say) should do this:
  // otherwise every change from every phone goes over the board's slow link to its
  // Wi-Fi chip. With it on, guestCount(), phoneCount() and the roles stay right,
  // but guestNumber(), averageGuests() and the like give the values the guests had
  // when the board joined (and when anyone last joined or left), not live values.
  // An older server ignores the request and sends everything.
  void setQuiet(bool on) { _quietWanted = on; }

  // ---- Run ----
  void loop();     // call this every time round loop()
  void update() { loop(); }
  void end();      // leave the room and stop. loop() will not reconnect.

  // ---- Status ----
  bool connected() const { return _state == STATE_ONLINE; }
  bool isHost() const { return _isHost; }
  const char* clientId() const { return _clientId; }
  // True when the server has agreed not to send the other guests' me changes.
  // False before joining, when setQuiet() was not called, and with an older server.
  bool isQuiet() const { return _state == STATE_ONLINE && _quietConfirmed; }
  // "idle", "joining", "connected" or "waiting" (to try again)
  const char* status() const;
  const char* lastError() const { return _lastError; }
  unsigned long messagesReceived() const { return _rxCount; }
  unsigned long messagesSent() const { return _txCount; }
  // Bytes read from the network so far (WebSocket headers and all).
  unsigned long bytesReceived() const { return _rxBytes; }
  unsigned long reconnects() const { return _reconnects; }

  // ---- Read the room's shared object ----
  // A name like "average.x" reads x inside the object average.
  float sharedNumber(const char* name, float fallback = 0) const;
  bool sharedBool(const char* name, bool fallback = false) const;
  // The text lives inside the library. Copy it if you need it after the next loop().
  const char* sharedString(const char* name, const char* fallback = "") const;
  bool hasShared(const char* name) const;

  // ---- Read the guests (everyone else in the room) ----
  int guestCount() const { return _gCount; }
  // Guests who are not a projector or a board. With onlyRole, only that role.
  int phoneCount(const char* onlyRole = 0) const;
  // True when the room had more guests than the board can keep.
  bool guestsTruncated() const { return _gTruncated; }
  float guestNumber(int i, const char* name, float fallback = 0) const;
  bool guestBool(int i, const char* name, bool fallback = false) const;
  bool guestHas(int i, const char* name) const;
  // Is this guest's text value equal to text? Guests' text is compared, not stored.
  bool guestIs(int i, const char* name, const char* text) const;
  // The average of one number across the guests that have it. Guests whose role
  // is "projector" or "board" are skipped. With onlyRole, only guests with that
  // role count.
  float averageGuests(const char* name, float fallback = 0, const char* onlyRole = 0) const;

  // ---- Write this board's own values (the me object) ----
  // Sent at most 10 times a second, and only when the value changed.
  // Returns false when the name is bad or the board has no room for another value.
  bool setMe(const char* name, bool value) { return setField(false, name, P5S_BOOL, 0, 0, value, 0, false); }
  bool setMe(const char* name, int value) { return setField(false, name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool setMe(const char* name, unsigned int value) { return setField(false, name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool setMe(const char* name, long value) { return setField(false, name, P5S_NUM, value, 0, false, 0, false); }
  bool setMe(const char* name, unsigned long value) { return setField(false, name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool setMe(const char* name, float value) { return setField(false, name, P5S_NUM, 0, value, false, 0, true); }
  bool setMe(const char* name, double value) { return setField(false, name, P5S_NUM, 0, (float)value, false, 0, true); }
  bool setMe(const char* name, const char* value) { return setField(false, name, P5S_STR, 0, 0, false, value, false); }

  // ---- Write the room's shared object ----
  // Last write wins. If a phone writes the same name at the same moment, one of
  // you loses. The board should normally use setMe() instead.
  bool setShared(const char* name, bool value) { return setField(true, name, P5S_BOOL, 0, 0, value, 0, false); }
  bool setShared(const char* name, int value) { return setField(true, name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool setShared(const char* name, unsigned int value) { return setField(true, name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool setShared(const char* name, long value) { return setField(true, name, P5S_NUM, value, 0, false, 0, false); }
  bool setShared(const char* name, unsigned long value) { return setField(true, name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool setShared(const char* name, float value) { return setField(true, name, P5S_NUM, 0, value, false, 0, true); }
  bool setShared(const char* name, double value) { return setField(true, name, P5S_NUM, 0, (float)value, false, 0, true); }
  bool setShared(const char* name, const char* value) { return setField(true, name, P5S_STR, 0, 0, false, value, false); }

  // ---- Events ----
  // A one-shot message to everyone else in the room. It is not stored.
  bool emit(const char* name) { return sendEmit(name, P5S_NONE, 0, 0, false, 0, false); }
  bool emit(const char* name, bool value) { return sendEmit(name, P5S_BOOL, 0, 0, value, 0, false); }
  bool emit(const char* name, int value) { return sendEmit(name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool emit(const char* name, unsigned int value) { return sendEmit(name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool emit(const char* name, long value) { return sendEmit(name, P5S_NUM, value, 0, false, 0, false); }
  bool emit(const char* name, unsigned long value) { return sendEmit(name, P5S_NUM, (long)value, 0, false, 0, false); }
  bool emit(const char* name, float value) { return sendEmit(name, P5S_NUM, 0, value, false, 0, true); }
  bool emit(const char* name, double value) { return sendEmit(name, P5S_NUM, 0, (float)value, false, 0, true); }
  bool emit(const char* name, const char* value) { return sendEmit(name, P5S_STR, 0, 0, false, value, false); }

  // ---- Callbacks (they all run inside loop()) ----
  void onConnect(P5ShareCallback fn) { _onConnect = fn; }
  void onDisconnect(P5ShareCallback fn) { _onDisconnect = fn; }
  // value is the number that came with the event. It is 1 for true, and 0 for
  // false and for anything that is not a number. For text, call eventText().
  void onEvent(P5ShareEventCallback fn) { _onEvent = fn; }
  const char* eventText() const { return _eventText; }

 private:
  enum State { STATE_IDLE, STATE_WAITING, STATE_JOINING, STATE_ONLINE };

  // ---- the board's own values, waiting to be sent ----
  struct OutField {
    char key[P5PHONE_SHARE_KEY_LEN];
    uint8_t kind;   // P5S_NONE means this slot is free
    bool dirty;     // changed since it was last sent
    bool isFloat;
    union {
      long i;
      float f;
      bool b;
      char s[P5PHONE_SHARE_STR_LEN];
    } v;
  };

  // ---- what the board remembers about guests and the shared object ----
  struct Entry {            // one value of one guest
    uint8_t key;            // index into _keys
    uint8_t kind;           // P5S_NUM, P5S_BOOL, P5S_STR (the hash) or P5S_NULL
    union {
      float num;
      uint32_t hash;
    } v;
  };
  struct Guest {
    uint32_t id;            // hash of the guest's id
    uint8_t count;
    Entry e[P5PHONE_SHARE_MAX_FIELDS];
  };
  struct SharedEntry {
    uint8_t key;
    uint8_t kind;
    union {
      float num;
      char str[P5PHONE_SHARE_STR_LEN];
    } v;
  };
  struct PendingOp {        // a guest's change, held until the sender's id arrives
    char prefix[P5PHONE_SHARE_KEY_LEN];
    uint8_t first;
    uint8_t count;
  };

  // ---- a WebSocket frame ----
  struct Frame {
    uint8_t op;
    bool fin;
    bool masked;
    uint8_t mask[4];
    uint32_t len;
  };

  // ---- the message being read ----
  struct Msg {
    char type[12];
    char text[64];          // the event name, or an error message
    char clientId[40];
    uint32_t clientHash;
    bool hasClientId;
    int8_t isHost;          // -1 when the message did not say
    bool sawGuests;
    bool quiet;             // the welcome said the server is quiet for this board
    bool minimal;           // oversize message: only take type, clientId, isHost
    bool overflow;
    // the op being read (a patch is one op, a batch is several)
    int curOp;
    uint8_t scope;          // 0 none, 1 shared, 2 me
    char opPath[P5PHONE_SHARE_KEY_LEN];
    bool opPathOk;
    bool opValueSeen;
    int pendingOp;          // index in _pendingOps for the current me op, or -1
    // event data
    uint8_t dataKind;
    float dataNum;
    char dataStr[P5PHONE_SHARE_STR_LEN];
  };

  // connection
  void connectNow();
  void fail(const char* reason);
  void scheduleRetry(unsigned long now);
  bool sendUpgrade();
  bool readHandshake();
  bool sendHello();
  void keepAlive(unsigned long now);
  void resetRx();
  void logf(const char* fmt, ...);

  // frames
  int rawByte(bool wait);
  bool readFrame(Frame& f, int b0);
  void pollRx(unsigned long now);
  void handleFrame(const Frame& f);
  void handleControl(const Frame& f);
  void handleText(const Frame& f);
  int msgByte();
  bool nextDataFrame();
  bool sendFrame(uint8_t op, size_t payloadLen);
  bool sendControl(uint8_t op, const uint8_t* payload, size_t len);

  // reading JSON
  int jget();
  void junget(int c);
  int jskipSpace();
  bool jvalue(int depth);
  bool jobject(int depth);
  bool jarray(int depth);
  bool jstring();
  bool jnumber(int first, float* out);
  bool jliteral(int first, uint8_t* kind, float* num);
  void jpush(const char* key, int index, int depth);
  void jpop(int depth);
  void sbufAdd(uint8_t b);
  void emitItem(bool isEnter, uint8_t kind, float num);

  // understanding messages
  void item(bool isEnter, uint8_t kind, float num);
  void valueItem(const char* sub, bool isEnter, uint8_t kind, float num);
  void selectOp(int idx);
  void finishOp();
  void finishMessage();
  void applyPending();
  void onWelcome();
  static const char* after(const char* path, const char* name);

  // the stores
  int keyIndex(const char* s, bool create);
  static bool keyMatches(const char* key, const char* prefix);
  void sharedClear();
  void sharedRemove(const char* prefix);
  void sharedSet(const char* key, uint8_t kind, float num, const char* str);
  const SharedEntry* sharedFind(const char* name) const;
  Guest* guestFind(uint32_t id);
  Guest* guestAdd(uint32_t id);
  void guestRemove(Guest* g, const char* prefix);
  void guestSet(Guest* g, int key, uint8_t kind, float num, uint32_t hash);
  const Entry* guestEntry(int i, const char* name) const;
  bool countsAsPhone(const Guest& g, const char* onlyRole) const;

  // sending
  bool setField(bool shared, const char* name, uint8_t kind, long i, float f, bool b, const char* s, bool isFloat);
  bool sendEmit(const char* name, uint8_t kind, long i, float f, bool b, const char* s, bool isFloat);
  void flushOut(unsigned long now, bool force);
  bool anyDirty() const;
  uint32_t random32();

  // ---- state ----
  P5PhoneShareTransport* _t;
  P5ShareLogger _log;
  State _state;
  bool _configured;
  bool _wantOnline;
  bool _secure;
  uint16_t _port;
  char _host[80];
  char _hostHeader[88];
  char _pathPrefix[48];
  char _app[32];
  char _room[32];
  char _path[256];

  char _clientId[40];
  uint32_t _selfHash;
  bool _isHost;
  bool _quietWanted;
  bool _quietConfirmed;
  char _lastError[64];

  unsigned long _sendMs;
  unsigned long _pingMs;
  unsigned long _retryAt;
  unsigned long _joinDeadline;
  unsigned long _lastSend;
  unsigned long _lastPing;
  unsigned long _lastRxAt;
  unsigned long _lastLinkCheck;
  unsigned long _budgetStart;
  uint8_t _attempt;
  unsigned long _rxCount;
  unsigned long _rxBytes;
  unsigned long _txCount;
  unsigned long _reconnects;
  uint32_t _rng;

  // reading
  uint8_t _rb[128];
  uint8_t _rbPos;
  uint8_t _rbLen;
  bool _ioFail;
  const char* _ioReason;
  Frame _cur;               // the data frame being read
  uint8_t _curMaskIdx;
  uint32_t _curLeft;        // bytes of the current frame still to read
  int _pushback;
  char _pp[64];             // path of the JSON value being read, dots between names
  uint8_t _ppLen;
  uint8_t _ppMark[10];      // length of _pp before each name was added (JSON_PATH_DEPTH of them)
  uint8_t _ppBad[10];       // 1 when the name at this depth did not fit
  uint8_t _badCount;
  char _sbuf[64];           // the string being read
  uint8_t _sbufLen;
  bool _sbufCut;
  uint32_t _sbufHash;
  Msg _m;

  // the room as the board sees it
  char _keys[P5PHONE_SHARE_MAX_KEYS][P5PHONE_SHARE_KEY_LEN];
  uint8_t _keyCount;
  Guest _guests[P5PHONE_SHARE_MAX_GUESTS];
  uint8_t _gCount;
  bool _gTruncated;
  Guest* _curGuest;
  SharedEntry _shared[P5PHONE_SHARE_MAX_SHARED];
  uint8_t _sCount;
  PendingOp _pendingOps[P5PHONE_SHARE_MAX_PENDING_OPS];
  uint8_t _pendingOpCount;
  Entry _pendingLeaves[P5PHONE_SHARE_MAX_PENDING];
  uint8_t _pendingLeafCount;
  uint32_t _hProjector;
  uint32_t _hBoard;

  // what the board sends
  OutField _me[P5PHONE_SHARE_MAX_ME];
  OutField _out[P5PHONE_SHARE_MAX_OUT];
  uint8_t _tx[8 + P5PHONE_SHARE_TX_BUFFER];

  P5ShareCallback _onConnect;
  P5ShareCallback _onDisconnect;
  P5ShareEventCallback _onEvent;
  char _eventText[P5PHONE_SHARE_STR_LEN];
};

#endif

#ifndef P5PHONE_SHARE_CONFIG_H
#define P5PHONE_SHARE_CONFIG_H

// P5PhoneShare size limits.
//
// The board has very little memory (an Uno R4 WiFi has 32 KB). Everything the
// library keeps lives in fixed arrays that are sized here, so the compiler's
// "Global variables use ... bytes" line already includes it. Nothing grows while
// the sketch runs.
//
// To change a limit, edit this file, or pass -DNAME=value to the compiler.
// All the numbers below are per board.

// ---- What the board remembers about the room ----

// Guests kept. A room with more guests than this still works. The extra guests
// are left out, and guestsTruncated() says so.
#ifndef P5PHONE_SHARE_MAX_GUESTS
#define P5PHONE_SHARE_MAX_GUESTS 40
#endif

// Values kept for each guest (role, x, y, name and so on each use one).
#ifndef P5PHONE_SHARE_MAX_FIELDS
#define P5PHONE_SHARE_MAX_FIELDS 8
#endif

// Values kept from the room's shared object.
#ifndef P5PHONE_SHARE_MAX_SHARED
#define P5PHONE_SHARE_MAX_SHARED 16
#endif

// Different value names kept, counted across shared and all the guests.
#ifndef P5PHONE_SHARE_MAX_KEYS
#define P5PHONE_SHARE_MAX_KEYS 32
#endif

// Longest value name, with the end-of-string byte, so 24 means 23 characters.
// A dot path such as "average.x" counts as one name.
#ifndef P5PHONE_SHARE_KEY_LEN
#define P5PHONE_SHARE_KEY_LEN 24
#endif

// Longest text value kept from shared and from events, with the end byte.
// Text from guests is only kept to compare (see guestIs). It is not stored.
#ifndef P5PHONE_SHARE_STR_LEN
#define P5PHONE_SHARE_STR_LEN 24
#endif

// ---- What the board sends ----

// Values the board writes into its own me object. One of them is the role.
#ifndef P5PHONE_SHARE_MAX_ME
#define P5PHONE_SHARE_MAX_ME 8
#endif

// Shared values waiting to be sent.
#ifndef P5PHONE_SHARE_MAX_OUT
#define P5PHONE_SHARE_MAX_OUT 4
#endif

// Biggest message the board sends, in bytes. Changes are packed into one
// message until it is full, then the rest go in the next one.
#ifndef P5PHONE_SHARE_TX_BUFFER
#define P5PHONE_SHARE_TX_BUFFER 512
#endif

// ---- Reading ----

// Messages bigger than this are skipped. The one exception is a welcome, where
// the board still takes its own id and nothing else. Most messages in a room are
// under 200 bytes. A list of 40 guests is about 4000 bytes.
#ifndef P5PHONE_SHARE_MAX_MESSAGE
#define P5PHONE_SHARE_MAX_MESSAGE 8192
#endif

// The id of the guest who sent a change comes last in the message, so the
// changes are held until the message ends. This many held values fit in one
// message. A message with more than this loses the extra ones.
#ifndef P5PHONE_SHARE_MAX_PENDING
#define P5PHONE_SHARE_MAX_PENDING 16
#endif

// ---- Timing (milliseconds) ----

// The board sends its changes at most this often, and only when something changed.
#ifndef P5PHONE_SHARE_SEND_MS
#define P5PHONE_SHARE_SEND_MS 100
#endif

// How often the board pings the server to keep the connection alive. It gives
// up and reconnects when nothing at all has arrived for three times this long.
#ifndef P5PHONE_SHARE_PING_MS
#define P5PHONE_SHARE_PING_MS 15000
#endif

// loop() reads for at most this long each time it is called, so the rest of the
// sketch keeps running even in a busy room.
#ifndef P5PHONE_SHARE_POLL_BUDGET_MS
#define P5PHONE_SHARE_POLL_BUDGET_MS 20
#endif

// Wait this long for the rest of a message that has started to arrive.
#ifndef P5PHONE_SHARE_READ_TIMEOUT_MS
#define P5PHONE_SHARE_READ_TIMEOUT_MS 2000
#endif

// Wait this long for the server to answer the handshake and the hello.
#ifndef P5PHONE_SHARE_JOIN_TIMEOUT_MS
#define P5PHONE_SHARE_JOIN_TIMEOUT_MS 8000
#endif

// Checks, so a wrong number fails to compile and does not fail on the board.
#if P5PHONE_SHARE_MAX_GUESTS > 255 || P5PHONE_SHARE_MAX_KEYS > 255 || P5PHONE_SHARE_MAX_FIELDS > 255 || \
    P5PHONE_SHARE_MAX_SHARED > 255 || P5PHONE_SHARE_MAX_PENDING > 255 || P5PHONE_SHARE_MAX_ME > 255
#error "P5PhoneShare: the counts in P5PhoneShareConfig.h must be 255 or less."
#endif
#if P5PHONE_SHARE_TX_BUFFER < 256 || P5PHONE_SHARE_TX_BUFFER > 60000
#error "P5PhoneShare: P5PHONE_SHARE_TX_BUFFER must be between 256 and 60000."
#endif

#endif

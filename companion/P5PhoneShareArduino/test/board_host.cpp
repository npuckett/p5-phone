// A "board" that runs on a computer, for testing P5PhoneShareCore without hardware.
//
// It is the same protocol code the Uno R4 runs (src/P5PhoneShareCore.cpp), with a
// plain TCP socket in place of the board's TLS client. So it can talk to a local
// "wrangler dev" server (ws://), but it cannot test TLS.
//
// Build (from the library folder):
//   clang++ -std=c++11 -Wall -Wextra -g -fsanitize=address,undefined -Isrc \
//     test/board_host.cpp src/P5PhoneShareCore.cpp -o /path/to/board_host
//
// Run:
//   board_host http://127.0.0.1:8792 my-room [app] [--chop N] [--ping MS] [--quiet]
//              [--early] [--share-quiet]
//   --chop N   send the board's bytes N at a time, to test slow links
//   --ping MS  ping every MS milliseconds (the default is 15000)
//   --quiet    no LOG lines
//   --early    set some me values before joining
//   --share-quiet  setQuiet(true): ask the server not to send other guests' me changes
//
// It reads commands from standard input, one per line, and prints one line for
// everything that happens:
//   setme <name> <value>        set a me value (a number, true, false, or text)
//   setshared <name> <value>    write a shared value
//   emit <name> [value]
//   state                       print the connection and counts
//   shared <name>               print a shared number or text
//   guest <i> <name>            print one guest's number
//   avg <name> [role]           print the average of a number across guests
//   phones [role]               print the number of phones
//   is <i> <name> <text>        print whether a guest's text equals text
//   sleep <ms>                  keep running for ms
//   quit
// Lines it prints start with TX (sent), EV (event), LOG, ST (state) or OUT (answer).

#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#include "P5PhoneShareCore.h"

static unsigned long nowMs() {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (unsigned long)(ts.tv_sec * 1000UL + ts.tv_nsec / 1000000UL);
}

// A plain TCP connection. It also prints every message the core sends.
class SocketTransport : public P5PhoneShareTransport {
 public:
  SocketTransport() : _fd(-1), _chop(0) {}
  // If chop is more than 0, the core's bytes are sent in pieces of that size.
  void setChop(int n) { _chop = n; }

  bool open(const char* host, uint16_t port, bool secure) {
    close();
    if (secure) {
      fprintf(stderr, "this test program has no TLS\n");
      return false;
    }
    struct addrinfo hints, *res = 0;
    memset(&hints, 0, sizeof(hints));
    hints.ai_family = AF_INET;
    hints.ai_socktype = SOCK_STREAM;
    char p[8];
    snprintf(p, sizeof(p), "%u", (unsigned)port);
    if (getaddrinfo(host, p, &hints, &res) != 0 || !res) return false;
    int fd = socket(res->ai_family, res->ai_socktype, res->ai_protocol);
    if (fd < 0 || connect(fd, res->ai_addr, res->ai_addrlen) != 0) {
      if (fd >= 0) ::close(fd);
      freeaddrinfo(res);
      return false;
    }
    freeaddrinfo(res);
    int one = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL, 0) | O_NONBLOCK);
    _fd = fd;
    return true;
  }

  size_t write(const uint8_t* data, size_t len) {
    if (_fd < 0) return 0;
    show(data, len);
    size_t sent = 0;
    while (sent < len) {
      size_t piece = len - sent;
      if (_chop > 0 && piece > (size_t)_chop) piece = (size_t)_chop;
      ssize_t n = ::send(_fd, data + sent, piece, 0);
      if (n < 0) {
        if (errno == EAGAIN || errno == EINTR) {
          usleep(1000);
          continue;
        }
        return sent;
      }
      sent += (size_t)n;
      if (_chop > 0) usleep(2000);
    }
    return sent;
  }

  int read(uint8_t* buf, size_t len) {
    if (_fd < 0) return 0;
    ssize_t n = ::recv(_fd, buf, len, 0);
    if (n > 0) return (int)n;
    if (n == 0) {
      ::close(_fd);
      _fd = -1;
    }
    return 0;
  }

  bool isOpen() { return _fd >= 0; }
  void close() {
    if (_fd >= 0) ::close(_fd);
    _fd = -1;
  }
  unsigned long now() { return nowMs(); }
  void idle() { usleep(1000); }

 private:
  // Print what the core sent: the handshake, or a frame with its payload unmasked.
  void show(const uint8_t* d, size_t len) {
    if (len >= 4 && !memcmp(d, "GET ", 4)) {
      const char* eol = (const char*)memchr(d, '\r', len);
      printf("TX-HTTP %.*s\n", (int)(eol ? eol - (const char*)d : (long)len), (const char*)d);
      return;
    }
    if (len < 6 || !(d[1] & 0x80)) {
      if (len >= 4 && !memcmp(d, "User", 4)) return;
      printf("TX-RAW %zu bytes\n", len);
      return;
    }
    int op = d[0] & 0x0f;
    size_t plen = d[1] & 0x7f;
    size_t off = 2;
    if (plen == 126) {
      plen = ((size_t)d[2] << 8) | d[3];
      off = 4;
    }
    const uint8_t* mask = d + off;
    const uint8_t* body = d + off + 4;
    if (off + 4 + plen != len) {
      printf("TX-BAD frame length %zu vs %zu\n", off + 4 + plen, len);
      return;
    }
    if (op == 1) {
      char* s = (char*)malloc(plen + 1);
      for (size_t i = 0; i < plen; i++) s[i] = (char)(body[i] ^ mask[i & 3]);
      s[plen] = 0;
      printf("TX %s\n", s);
      free(s);
    } else {
      printf("TX-CTRL op=%d len=%zu\n", op, plen);
    }
  }

  int _fd;
  int _chop;
};

static P5PhoneShareCore* core = 0;

static void logLine(const char* line) { printf("LOG %s\n", line); }
static void onJoin() { printf("EV connect\n"); }
static void onLeave() { printf("EV disconnect\n"); }
static void onEvent(const char* name, float value) {
  printf("EV event %s %g text=%s\n", name, value, core->eventText());
}

static void printState() {
  printf("ST status=%s connected=%d host=%d id=%s guests=%d phones=%d truncated=%d in=%lu out=%lu bytes=%lu reconnects=%lu quiet=%d err=%s\n",
         core->status(), core->connected(), core->isHost(), core->clientId(), core->guestCount(), core->phoneCount(),
         core->guestsTruncated(), core->messagesReceived(), core->messagesSent(), core->bytesReceived(), core->reconnects(),
         core->isQuiet(), core->lastError());
}

// Run the core for ms milliseconds.
static void runFor(unsigned long ms) {
  unsigned long end = nowMs() + ms;
  while ((long)(nowMs() - end) < 0) {
    core->loop();
    usleep(1000);
  }
}

static bool isNumber(const char* s) {
  char* end = 0;
  strtod(s, &end);
  return end != s && *end == 0;
}

int main(int argc, char** argv) {
  if (argc < 3) {
    fprintf(stderr, "usage: board_host <host> <room> [app] [--chop N] [--ping MS] [--quiet] [--early] [--share-quiet]\n");
    return 2;
  }
  const char* app = "default";
  int chop = 0;
  int ping = 0;
  bool quiet = false;
  bool early = false;
  bool shareQuiet = false;
  for (int i = 3; i < argc; i++) {
    if (!strcmp(argv[i], "--chop") && i + 1 < argc) chop = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--ping") && i + 1 < argc) ping = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--quiet")) quiet = true;
    else if (!strcmp(argv[i], "--early")) early = true;
    else if (!strcmp(argv[i], "--share-quiet")) shareQuiet = true;
    else if (argv[i][0] != '-') app = argv[i];
  }
  setvbuf(stdout, 0, _IOLBF, 0);

  static P5PhoneShareCore board;
  core = &board;
  SocketTransport transport;
  transport.setChop(chop);
  board.setTransport(&transport);
  if (ping > 0) board.setPingInterval((unsigned long)ping);
  if (shareQuiet) board.setQuiet(true);
  if (!quiet) board.setLogger(logLine);
  board.onConnect(onJoin);
  board.onDisconnect(onLeave);
  board.onEvent(onEvent);
  if (early) {  // values set before joining go in the hello
    board.setMe("early", 5);
    board.setMe("tag", "set early");
    board.setMe("pos.x", 1);
  }
  if (!board.configure(argv[1], argv[2], app)) {
    printf("OUT configure failed: %s\n", board.lastError());
    return 1;
  }

  // Commands are read straight from the descriptor, not through stdio, so that
  // several lines sent together are all seen.
  char inbuf[2048];
  size_t inlen = 0;
  bool running = true;
  struct pollfd pfd;
  pfd.fd = 0;
  pfd.events = POLLIN;
  while (running) {
    board.loop();
    if (poll(&pfd, 1, 1) > 0 && (pfd.revents & (POLLIN | POLLHUP))) {
      ssize_t n = read(0, inbuf + inlen, sizeof(inbuf) - inlen - 1);
      if (n <= 0 && inlen == 0) {
        running = false;
        break;
      }
      if (n > 0) inlen += (size_t)n;
    }
    char* nl;
    inbuf[inlen] = 0;
    while (running && (nl = (char*)memchr(inbuf, '\n', inlen)) != 0) {
      *nl = 0;
      char line[512];
      strncpy(line, inbuf, sizeof(line) - 1);
      line[sizeof(line) - 1] = 0;
      inlen -= (size_t)(nl - inbuf) + 1;
      memmove(inbuf, nl + 1, inlen);
      inbuf[inlen] = 0;
      char* cmd = strtok(line, " ");
      if (!cmd) continue;
      char* a = strtok(0, " ");
      char* b = strtok(0, "");  // the rest of the line
      if (!strcmp(cmd, "quit")) {
        running = false;
      } else if (!strcmp(cmd, "state")) {
        printState();
      } else if (!strcmp(cmd, "sleep")) {
        runFor((unsigned long)atol(a ? a : "0"));
      } else if (!strcmp(cmd, "setme") || !strcmp(cmd, "setshared")) {
        bool shared = cmd[3] == 's';
        if (!a || !b) continue;
        bool ok;
        if (!strcmp(b, "true") || !strcmp(b, "false")) {
          bool v = !strcmp(b, "true");
          ok = shared ? board.setShared(a, v) : board.setMe(a, v);
        } else if (isNumber(b)) {
          if (strchr(b, '.')) {
            float v = (float)atof(b);
            ok = shared ? board.setShared(a, v) : board.setMe(a, v);
          } else {
            long v = atol(b);
            ok = shared ? board.setShared(a, v) : board.setMe(a, v);
          }
        } else {
          ok = shared ? board.setShared(a, (const char*)b) : board.setMe(a, (const char*)b);
        }
        printf("OUT %s %s ok=%d\n", cmd, a, ok);
      } else if (!strcmp(cmd, "emit")) {
        bool ok;
        if (!b) ok = board.emit(a);
        else if (isNumber(b)) ok = board.emit(a, (float)atof(b));
        else ok = board.emit(a, (const char*)b);
        printf("OUT emit ok=%d\n", ok);
      } else if (!strcmp(cmd, "shared")) {
        printf("OUT shared %s number=%g bool=%d text=%s has=%d\n", a, board.sharedNumber(a, -999),
               board.sharedBool(a), board.sharedString(a, "(none)"), board.hasShared(a));
      } else if (!strcmp(cmd, "guest")) {
        int i = atoi(a);
        printf("OUT guest %d %s number=%g has=%d\n", i, b, board.guestNumber(i, b, -999), board.guestHas(i, b));
      } else if (!strcmp(cmd, "is")) {
        int i = atoi(a);
        char* name = strtok(b, " ");
        char* text = strtok(0, "");
        printf("OUT is %d %s %s = %d\n", i, name, text, board.guestIs(i, name, text));
      } else if (!strcmp(cmd, "avg")) {
        printf("OUT avg %s %s = %g\n", a, b ? b : "-", board.averageGuests(a, -999, b));
      } else if (!strcmp(cmd, "phones")) {
        printf("OUT phones %s = %d\n", a ? a : "-", board.phoneCount(a));
      } else if (!strcmp(cmd, "end")) {
        board.end();
        printf("OUT ended\n");
      }
    }
  }
  board.end();
  return 0;
}

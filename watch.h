#define _POSIX_C_SOURCE 200809L
#include <ctype.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern uint32_t z_run(const uint8_t *data, uint64_t length);

enum Kind { GAP, POLL, BROKEN, SILENCE, TX, RX };
typedef struct {
  enum Kind kind;
  uint64_t time, slot, length, lost, line;
  char *channel;
  uint8_t bytes[256];
  bool invalid, crcOk;
} Event;

static bool take(char **cursor, const char *token) {
  size_t n = strlen(token);
  if (strncmp(*cursor, token, n)) return false;
  *cursor += n;
  return true;
}

static bool number(char **cursor, uint64_t *value) {
  if (!isdigit((unsigned char)**cursor)) return false;
  *value = strtoull(*cursor, cursor, 10);
  return true;
}

static bool word(char c) {
  return isalnum((unsigned char)c) || c == '_';
}

static bool take_separator(char **cursor) {
  // ECMAScript \s in UTF-8, excluding the line terminators consumed by readline.
  static const char *const spaces[] = {
    "\u00a0", "\u1680", "\u2000", "\u2001", "\u2002", "\u2003", "\u2004",
    "\u2005", "\u2006", "\u2007", "\u2008", "\u2009", "\u200a",
    "\u202f", "\u205f", "\u3000", "\ufeff"
  };
  char *start = *cursor;
  for (;;) {
    *cursor += strspn(*cursor, " \t\v\f");
    if ((unsigned char)**cursor < 0x80) break;
    char *before = *cursor;
    for (size_t i = 0; i < sizeof(spaces) / sizeof(spaces[0]); i++) {
      if (take(cursor, spaces[i])) break;
    }
    if (*cursor == before) break;
  }
  return *cursor != start;
}

static bool parse(char *line, Event *event) {
  char *p = line;
  if (take(&p, "watch: dropped=")) {
    event->kind = GAP;
    return number(&p, &event->lost) && !word(*p);
  }
  if (!take(&p, "watch ")) return false;
  event->kind = BROKEN;
  bool timed = number(&p, &event->time);
  if (timed && !take(&p, "ms ")) return true;
  if (!take(&p, "CH")) return true;
  char *channel = p;
  while (isdigit((unsigned char)*p)) p++;
  if (p == channel || word(*p)) return true;
  bool slash = *p == '/';
  *p = 0;
  event->channel = channel;
  if (!slash) return true;
  p++;
  if (!take(&p, "slot") || !number(&p, &event->slot)) return true;
  if (!timed) {
    if (take(&p, " POLL ")) event->kind = POLL;
    return true;
  }
  bool tx = take(&p, " TX ");
  if (!tx && !take(&p, " RX ")) return true;
  if (!take(&p, "len=") || !number(&p, &event->length)) return true;
  if (!take_separator(&p)) return true;
  if (!tx && !event->length && !strcmp(p, "(무응답)")) {
    event->kind = SILENCE;
    return true;
  }
  event->kind = tx ? TX : RX;
  event->invalid = true;
  if (event->length < 4 || event->length > 256) return true;
  for (size_t i = 0; i < event->length; i++) {
    if (i && !take(&p, " ")) return true;
    if (!isxdigit((unsigned char)p[0]) || !isxdigit((unsigned char)p[1])) return true;
    char pair[] = {p[0], p[1], 0};
    event->bytes[i] = (uint8_t)strtoul(pair, NULL, 16);
    p += 2;
  }
  if (*p) return true;
  event->invalid = false;
  event->crcOk = z_run(event->bytes, event->length) == 0;
  return true;
}

typedef struct Channel {
  struct Channel *next;
  char *name;
  State state;
} Channel;

static Channel *channels;
static State unassigned;

static State *lookup(const char *name) {
  if (!name) return &unassigned;
  for (Channel *c = channels; c; c = c->next) {
    if (!strcmp(name, c->name)) return &c->state;
  }
  Channel *c = calloc(1, sizeof(*c));
  if (!c || !(c->name = strdup(name))) exit(2);
  c->next = channels;
  channels = c;
  return &c->state;
}

static void reset(const char *name) {
  if (name) {
    *lookup(name) = (State){0};
    return;
  }
  while (channels) {
    Channel *next = channels->next;
    free(channels->name);
    free(channels);
    channels = next;
  }
  unassigned = (State){0};
}

// Matches JavaScript number formatting for the finite, nonnegative values a ratio can produce.
static inline void put_ratio(double value) {
  char text[32];
  int digits = 0;
  for (;; digits++) {
    snprintf(text, sizeof(text), "%.*e", digits, value);
    if (strtod(text, NULL) == value || digits == 16) break;
    // Above a power of two the rounding interval is wider, so the next digit up can be the shortest match.
    char *last = strchr(text, 'e') - 1;
    if (*last == '9') continue;
    ++*last;
    if (strtod(text, NULL) == value) break;
  }
  char *mark = strchr(text, 'e');
  int exponent = atoi(mark + 1);
  if (value && exponent < -6) {
    *mark = 0;
    printf("%se%d", text, exponent);
    return;
  }
  printf("%.*f", digits > exponent ? digits - exponent : 0, value);
}

static void process(Event e, State *state);
static void report(void);

int main(int argc, char **argv) {
  if (argc != 2) {
    fputs("Expected a watch log path\n", stderr);
    return 2;
  }
  FILE *file = fopen(argv[1], "r");
  if (!file) {
    perror(argv[1]);
    return 2;
  }
  char *line = NULL;
  size_t capacity = 0;
  uint64_t index = 0;
  ssize_t size;
  while ((size = getline(&line, &capacity, file)) >= 0) {
    // Keep embedded NULs inside the record without letting them terminate C strings.
    for (ssize_t i = 0; i < size; i++) {
      if (line[i] == '\0') line[i] = '\x01';
    }
    char *start = line;
    while (start < line + size) {
      char *end = start;
      while (*end && *end != '\r' && *end != '\n') {
        if ((unsigned char)*end == 0xe2 &&
            (!strncmp(end, "\u2028", 3) || !strncmp(end, "\u2029", 3))) break;
        end++;
      }
      size_t width = 1;
      if (*end == '\r' && end[1] == '\n') width = 2;
      if ((unsigned char)*end == 0xe2) width = 3;
      *end = 0;
      Event event = {.line = ++index};
      if (parse(start, &event)) process(event, lookup(event.channel));
      if (end == line + size) break;
      start = end + width;
    }
  }
  bool failed = !feof(file);
  if (failed) perror(argv[1]);
  free(line);
  fclose(file);
  reset(NULL);
  if (failed) return 2;
  report();
  return 0;
}

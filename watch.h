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

typedef union {
  uint64_t number;
  const char *text;
} Key;

typedef struct {
  uint64_t line;
  uint64_t *old, *values;
  Key keys[];
} Row;

typedef struct {
  const char *name, *types;
  size_t keys, values, limit, count, capacity;
  Row **rows;
} Table;

// Channel numbers can exceed 64 bits, so digits are compared without converting them.
static inline int compare_text(const char *a, const char *b) {
  if (!a || !b) return (a != NULL) - (b != NULL);
  const char *x = a + strspn(a, "0");
  const char *y = b + strspn(b, "0");
  size_t m = strlen(x), n = strlen(y);
  if (m != n) return m < n ? -1 : 1;
  int order = strcmp(x, y);
  if (order) return order;
  m = strlen(a);
  n = strlen(b);
  return (m > n) - (m < n);
}

static inline int compare_keys(const Table *table, const Key *a, const Key *b) {
  for (size_t i = 0; i < table->keys; i++) {
    int order = table->types[i] == 't' ? compare_text(a[i].text, b[i].text)
                                       : (a[i].number > b[i].number) - (a[i].number < b[i].number);
    if (order) return order;
  }
  return 0;
}

static inline Row *select_row(Table *table, uint64_t line, const Key *key) {
  size_t low = 0, high = table->count;
  while (low < high) {
    size_t middle = low + (high - low) / 2;
    Row *row = table->rows[middle];
    int order = compare_keys(table, key, row->keys);
    if (!order) {
      // An event can select a row more than once, but reads must see its values from before the event.
      if (row->line != line) {
        memcpy(row->old, row->values, table->values * sizeof(*row->old));
        row->line = line;
      }
      return row;
    }
    if (order < 0) high = middle;
    else low = middle + 1;
  }
  if (table->count == table->limit) {
    fprintf(stderr, "line %" PRIu64 ": table %s exceeds limit %zu\n", line, table->name, table->limit);
    exit(2);
  }
  if (table->count == table->capacity) {
    size_t capacity = table->capacity ? table->capacity * 2 : 16;
    Row **rows = realloc(table->rows, capacity * sizeof(*rows));
    if (!rows) exit(2);
    table->rows = rows;
    table->capacity = capacity;
  }
  Row *row = calloc(1, sizeof(*row) + table->keys * sizeof(Key) + 2 * table->values * sizeof(uint64_t));
  if (!row) exit(2);
  row->line = line;
  row->old = (uint64_t *)(row->keys + table->keys);
  row->values = row->old + table->values;
  for (size_t i = 0; i < table->keys; i++) {
    row->keys[i] = key[i];
    // The event's channel points into the line buffer.
    if (table->types[i] == 't' && key[i].text && !(row->keys[i].text = strdup(key[i].text))) exit(2);
  }
  memmove(table->rows + low + 1, table->rows + low, (table->count - low) * sizeof(*table->rows));
  table->rows[low] = row;
  table->count++;
  return row;
}

static inline void put_text(const char *text) {
  if (text) printf("\"%s\"", text);
  else fputs("null", stdout);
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

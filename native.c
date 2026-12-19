#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern uint32_t z_run(const uint8_t *data, uint64_t length);

static int digit(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

int main(int argc, char **argv) {
  if (argc != 2 || strlen(argv[1]) % 2) {
    fputs("Expected hexadecimal byte pairs\n", stderr);
    return 2;
  }
  size_t length = strlen(argv[1]) / 2;
  uint8_t *data = malloc(length ? length : 1);
  if (!data) return 2;
  for (size_t i = 0; i < length; i++) {
    int high = digit(argv[1][2 * i]);
    int low = digit(argv[1][2 * i + 1]);
    if (high < 0 || low < 0) {
      free(data);
      fputs("Expected hexadecimal byte pairs\n", stderr);
      return 2;
    }
    data[i] = (uint8_t)((high << 4) | low);
  }
  printf("0x%04X\n", (unsigned)z_run(data, length));
  free(data);
  return 0;
}

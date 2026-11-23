#include "data/note_store.h"

#include <Arduino.h>
#include <dirent.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include "platform/note_fs.h"

namespace data {

namespace {

constexpr char kNotesDir[] = "/ffat/notes";
constexpr char kTempPath[] = "/ffat/notes/.capture";
constexpr uint32_t kMagicWord = 0x4F5A4F42;  // "BOZO"
constexpr uint8_t kHeaderBytes = 36;
constexpr uint8_t kFormatVersion = 1;
constexpr uint8_t kCodecImaAdpcm = 1;

const int8_t kIndexTable[16] = {-1, -1, -1, -1, 2, 4, 6, 8,
                                -1, -1, -1, -1, 2, 4, 6, 8};
const int16_t kStepTable[89] = {
    7,     8,     9,     10,    11,    12,    13,    14,    16,    17,
    19,    21,    23,    25,    28,    31,    34,    37,    41,    45,
    50,    55,    60,    66,    73,    80,    88,    97,    107,   118,
    130,   143,   157,   173,   190,   209,   230,   253,   279,   307,
    337,   371,   408,   449,   494,   544,   598,   658,   724,   796,
    876,   963,   1060,  1166,  1282,  1411,  1552,  1707,  1878,  2066,
    2272,  2499,  2749,  3024,  3327,  3660,  4026,  4428,  4871,  5358,
    5894,  6484,  7132,  7845,  8630,  9493,  10442, 11487, 12635, 13899,
    15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767};

FILE *g_file = nullptr;
uint32_t g_note_id = 0;
uint32_t g_sample_count = 0;
uint32_t g_payload_len = 0;
uint32_t g_crc = 0xFFFFFFFFu;
int32_t g_predictor = 0;
int g_step_index = 0;
uint8_t g_pending_nibble = 0;
bool g_have_pending = false;
NoteInfo g_last = {};
uint32_t g_saved_serial = 0;

uint32_t rd32(const uint8_t *p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) |
         ((uint32_t)p[3] << 24);
}

uint32_t crc32_update(uint32_t crc, const uint8_t *data, size_t len) {
  for (size_t i = 0; i < len; ++i) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; ++bit)
      crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
  }
  return crc;
}

void put_u16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

void put_u32(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
  p[2] = (uint8_t)(v >> 16);
  p[3] = (uint8_t)(v >> 24);
}

uint32_t next_note_id() {
  char path[48];
  for (uint32_t id = 1; id < 1000000u; ++id) {
    snprintf(path, sizeof(path), "%s/note_%06lu.adp", kNotesDir,
             (unsigned long)id);
    struct stat st;
    if (stat(path, &st) != 0) return id;
  }
  return 1;
}

bool note_path(char *path, size_t cap, uint32_t id) {
  const int n = snprintf(path, cap, "%s/note_%06lu.adp", kNotesDir,
                         (unsigned long)id);
  return n > 0 && (size_t)n < cap;
}

bool parse_note_name(const char *name, uint32_t *id) {
  if (name == nullptr || strlen(name) != 15 || strncmp(name, "note_", 5) != 0)
    return false;
  uint32_t value = 0;
  for (int i = 5; i < 11; ++i) {
    if (name[i] < '0' || name[i] > '9') return false;
    value = value * 10u + (uint32_t)(name[i] - '0');
  }
  if (value == 0 || strcmp(name + 11, ".adp") != 0) return false;
  *id = value;
  return true;
}

bool read_header(const char *path, uint8_t *header) {
  FILE *f = fopen(path, "rb");
  if (f == nullptr) return false;
  const size_t got = fread(header, 1, kHeaderBytes, f);
  fclose(f);
  return got == kHeaderBytes;
}

bool header_valid(const uint8_t *header) {
  return rd32(header) == kMagicWord && header[4] == kFormatVersion &&
         header[5] == kCodecImaAdpcm;
}

struct PendingScan {
  uint32_t count;
  uint32_t oldest;
  bool has_last;
};

/* Assumes the volume is already mounted. */
bool scan_pending(PendingScan *out) {
  out->count = 0;
  out->oldest = 0;
  out->has_last = false;

  DIR *dir = opendir(kNotesDir);
  if (dir == nullptr) return true;  // no directory yet means no notes

  while (struct dirent *ent = readdir(dir)) {
    uint32_t id = 0;
    if (!parse_note_name(ent->d_name, &id)) continue;
    out->count++;
    if (out->oldest == 0 || id < out->oldest) out->oldest = id;
    if (g_last.id != 0 && id == g_last.id) out->has_last = true;
  }
  closedir(dir);
  return true;
}

bool emit_byte(uint8_t byte) {
  if (g_payload_len >= kNoteMaxPayload) return false;
  if (fwrite(&byte, 1, 1, g_file) != 1) return false;
  g_payload_len++;
  g_crc = crc32_update(g_crc, &byte, 1);
  return true;
}

uint8_t encode_sample(int16_t sample) {
  const int step = kStepTable[g_step_index];
  int diff = (int)sample - g_predictor;
  uint8_t nibble = 0;

  if (diff < 0) {
    nibble = 8;
    diff = -diff;
  }
  if (diff >= step) {
    nibble |= 4;
    diff -= step;
  }
  if (diff >= (step >> 1)) {
    nibble |= 2;
    diff -= step >> 1;
  }
  if (diff >= (step >> 2)) nibble |= 1;

  // Update predictor exactly as the decoder will, so the phone reconstructs
  // this stream rather than a slightly different one.
  int delta = step >> 3;
  if (nibble & 4) delta += step;
  if (nibble & 2) delta += step >> 1;
  if (nibble & 1) delta += step >> 2;
  if (nibble & 8)
    g_predictor -= delta;
  else
    g_predictor += delta;
  if (g_predictor > 32767) g_predictor = 32767;
  if (g_predictor < -32768) g_predictor = -32768;

  g_step_index += kIndexTable[nibble & 7];
  if (g_step_index < 0) g_step_index = 0;
  if (g_step_index > 88) g_step_index = 88;
  return nibble;
}

void reset_encoder() {
  g_sample_count = 0;
  g_payload_len = 0;
  g_crc = 0xFFFFFFFFu;
  g_predictor = 0;
  g_step_index = 0;
  g_pending_nibble = 0;
  g_have_pending = false;
}

void close_file() {
  if (g_file != nullptr) {
    fclose(g_file);
    g_file = nullptr;
  }
}

}  // namespace

bool note_store_begin_capture() {
  note_store_abort_capture();

  if (!platform::note_fs_mount()) return false;

  struct stat st;
  if (stat(kNotesDir, &st) != 0) {
    if (mkdir(kNotesDir, 0777) != 0) {
      Serial.println("[notes] could not create /ffat/notes");
      return false;
    }
  }

  g_file = fopen(kTempPath, "wb");
  if (g_file == nullptr) {
    Serial.println("[notes] could not open temp capture");
    return false;
  }

  const uint8_t header[kHeaderBytes] = {};
  if (fwrite(header, 1, sizeof(header), g_file) != sizeof(header)) {
    close_file();
    remove(kTempPath);
    return false;
  }

  reset_encoder();
  g_note_id = next_note_id();
  Serial.printf("[notes] capture %lu started (max %lums)\n",
                (unsigned long)g_note_id, (unsigned long)kNoteMaxMs);
  return true;
}

bool note_store_write_pcm(const int16_t *samples, size_t count) {
  if (g_file == nullptr || samples == nullptr) return false;

  for (size_t i = 0; i < count && g_sample_count < kNoteMaxSamples; ++i) {
    const uint8_t nibble = encode_sample(samples[i]);
    if (!g_have_pending) {
      g_pending_nibble = nibble;
      g_have_pending = true;
    } else {
      if (!emit_byte((uint8_t)((g_pending_nibble & 0x0F) | (nibble << 4)))) {
        close_file();
        remove(kTempPath);
        return false;
      }
      g_have_pending = false;
    }
    g_sample_count++;
  }
  return true;
}

bool note_store_finish_capture(uint32_t epoch) {
  if (g_file == nullptr) {
    remove(kTempPath);
    return false;
  }

  // A lone trailing sample still needs its low nibble committed.
  if (g_have_pending) {
    if (!emit_byte((uint8_t)(g_pending_nibble & 0x0F))) {
      close_file();
      remove(kTempPath);
      return false;
    }
    g_have_pending = false;
  }

  uint8_t header[kHeaderBytes] = {};
  put_u32(&header[0], kMagicWord);
  header[4] = kFormatVersion;
  header[5] = kCodecImaAdpcm;
  header[6] = 1;  // channels
  header[7] = 0;
  put_u16(&header[8], (uint16_t)kNoteSampleRate);
  put_u16(&header[10], 0);
  put_u32(&header[12], g_sample_count);
  put_u32(&header[16], g_payload_len);
  put_u32(&header[20], (uint32_t)((uint64_t)g_sample_count * 1000u /
                                 kNoteSampleRate));
  put_u32(&header[24], epoch);
  put_u32(&header[28], g_crc ^ 0xFFFFFFFFu);
  put_u16(&header[32], 0);  // initial predictor
  header[34] = 0;           // initial step index
  header[35] = 0;

  bool ok = fseek(g_file, 0, SEEK_SET) == 0 &&
            fwrite(header, 1, sizeof(header), g_file) == sizeof(header);
  if (ok) ok = fflush(g_file) == 0 && fsync(fileno(g_file)) == 0;
  close_file();

  char path[48];
  snprintf(path, sizeof(path), "%s/note_%06lu.adp", kNotesDir,
           (unsigned long)g_note_id);

  if (!ok || g_payload_len == 0) {
    remove(kTempPath);
    return false;
  }
  if (rename(kTempPath, path) != 0) {
    Serial.printf("[notes] rename to %s failed\n", path);
    remove(kTempPath);
    return false;
  }

  g_last.id = g_note_id;
  g_last.duration_ms = (uint32_t)((uint64_t)g_sample_count * 1000u /
                                  kNoteSampleRate);
  g_last.payload_len = g_payload_len;
  g_last.total_bytes = kHeaderBytes + g_payload_len;
  g_last.epoch = epoch;
  g_last.payload_crc = g_crc ^ 0xFFFFFFFFu;
  g_saved_serial++;

  Serial.printf("[notes] saved %s (~%lums, ~%lub)\n", path,
                (unsigned long)g_last.duration_ms,
                (unsigned long)g_last.total_bytes);
  return true;
}

void note_store_abort_capture() {
  const bool had_file = g_file != nullptr;
  close_file();
  if (had_file) remove(kTempPath);
  g_have_pending = false;
}

bool note_store_last(NoteInfo *out) {
  if (out == nullptr || g_last.id == 0) return false;
  *out = g_last;
  return true;
}

uint32_t note_store_saved_serial() { return g_saved_serial; }

bool note_store_next_pending(NoteManifestInfo *out) {
  if (out == nullptr || !platform::note_fs_mount()) return false;

  PendingScan scan;
  scan_pending(&scan);
  if (scan.count == 0) {
    if (g_file == nullptr) platform::note_fs_unmount();
    return false;
  }

  const uint32_t id = scan.has_last ? g_last.id : scan.oldest;
  char path[48];
  uint8_t header[kHeaderBytes] = {};
  if (!note_path(path, sizeof(path), id) || !read_header(path, header) ||
      !header_valid(header)) {
    Serial.printf("[notes] pending note %lu is unreadable\n", (unsigned long)id);
    return false;
  }

  const uint32_t payload_len = rd32(header + 16);
  if (payload_len > kNoteMaxPayload) {
    Serial.printf("[notes] pending note %lu has an oversized payload\n",
                  (unsigned long)id);
    return false;
  }

  out->pending_count = scan.count > 0xFFFFu ? 0xFFFFu : (uint16_t)scan.count;
  out->note_id = id;
  out->total_bytes = (uint32_t)kHeaderBytes + payload_len;
  out->duration_ms = rd32(header + 20);
  out->epoch_utc = rd32(header + 24);
  out->payload_crc = rd32(header + 28);
  return true;
}

int note_store_read_chunk(uint32_t note_id, uint32_t offset, uint8_t *buf,
                          size_t max_len) {
  if (note_id == 0 || buf == nullptr || max_len == 0) return -1;
  if (!platform::note_fs_mount()) return -1;

  char path[48];
  if (!note_path(path, sizeof(path), note_id)) return -1;

  FILE *f = fopen(path, "rb");
  if (f == nullptr) return -1;
  if (fseek(f, (long)offset, SEEK_SET) != 0) {
    fclose(f);
    return -1;
  }
  const size_t got = fread(buf, 1, max_len, f);
  fclose(f);
  return (int)got;
}

bool note_store_ack_delete(uint32_t note_id, uint32_t crc32) {
  if (note_id == 0 || !platform::note_fs_mount()) return false;

  char path[48];
  if (!note_path(path, sizeof(path), note_id)) return false;

  uint8_t header[kHeaderBytes] = {};
  if (!read_header(path, header) || !header_valid(header)) {
    Serial.printf("[notes] ACK for missing or invalid note %lu\n",
                  (unsigned long)note_id);
    return false;
  }
  const uint32_t stored_crc = rd32(header + 28);
  if (stored_crc != crc32) {
    Serial.printf("[notes] ACK CRC mismatch for note %lu (got %08lx want %08lx)\n",
                  (unsigned long)note_id, (unsigned long)crc32,
                  (unsigned long)stored_crc);
    return false;
  }
  if (remove(path) != 0) {
    Serial.printf("[notes] could not delete %s\n", path);
    return false;
  }

  Serial.printf("[notes] acknowledged and deleted %s\n", path);
  // A capture can still have the volume open; leave it mounted in that case.
  if (g_file == nullptr) platform::note_fs_unmount();
  return true;
}

}  // namespace data

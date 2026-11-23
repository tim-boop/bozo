#include "platform/note_fs.h"

#include <Arduino.h>
#include <Preferences.h>
#include <esp_vfs_fat.h>
#include <wear_levelling.h>

namespace platform {

namespace {

constexpr char kBasePath[] = "/ffat";
constexpr char kPartition[] = "ffat";
constexpr char kPrefsNamespace[] = "notes";
constexpr char kFormattedKey[] = "formatted";

wl_handle_t s_wl = WL_INVALID_HANDLE;
bool s_mounted = false;

}  // namespace

bool note_fs_mount() {
  if (s_mounted) return true;

  Preferences prefs;
  const bool prefs_ok = prefs.begin(kPrefsNamespace, false);
  const bool formatted = prefs_ok && prefs.getBool(kFormattedKey, false);

  esp_vfs_fat_mount_config_t cfg = {};
  cfg.format_if_mount_failed = !formatted;
  cfg.max_files = 4;

  const esp_err_t err =
      esp_vfs_fat_spiflash_mount_rw_wl(kBasePath, kPartition, &cfg, &s_wl);
  if (err != ESP_OK) {
    Serial.printf("[notes] ffat mount failed (%d)\n", (int)err);
    if (prefs_ok) prefs.end();
    return false;
  }

  s_mounted = true;
  if (prefs_ok && !formatted) prefs.putBool(kFormattedKey, true);
  if (prefs_ok) prefs.end();
  return true;
}

void note_fs_unmount() {
  if (!s_mounted) return;
  esp_vfs_fat_spiflash_unmount_rw_wl(kBasePath, s_wl);
  s_wl = WL_INVALID_HANDLE;
  s_mounted = false;
}

bool note_fs_mounted() { return s_mounted; }

}  // namespace platform

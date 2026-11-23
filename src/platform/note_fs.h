#ifndef PLATFORM_NOTE_FS_H
#define PLATFORM_NOTE_FS_H

namespace platform {

/* Wear-levelled FAT volume on the internal `ffat` partition, mounted at
 * `/ffat`. Mounted on demand by the note store and unmounted before sleep.
 *
 * The volume is formatted only on the very first use (tracked in NVS); an
 * already-mountable volume is never wiped. */
bool note_fs_mount();
void note_fs_unmount();
bool note_fs_mounted();

}  // namespace platform

#endif  // PLATFORM_NOTE_FS_H

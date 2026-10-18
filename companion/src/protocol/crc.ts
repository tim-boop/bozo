/* CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no final xor).
 *
 * BLE already checks each PDU, so this is not about radio corruption: it guards
 * the REASSEMBLY. A dropped or reordered frame yields a structurally valid but
 * wrong message, and the failure mode we care about is a board silently wearing
 * a mangled day for three hours until the next wake. Cheap to compute on a C6. */
export function crc16(data: Uint8Array): number {
  let crc = 0xffff;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc & 0xffff;
}

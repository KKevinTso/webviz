// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Magic bytes from the public MCAP spec: 0x89, 'M', 'C', 'A', 'P', 0x30, '\r', '\n'
export const MCAP_MAGIC: Uint8Array = Uint8Array.from([0x89, 0x4d, 0x43, 0x41, 0x50, 0x30, 0x0d, 0x0a]);

export function hasLeadingMcapMagic(bytes: Uint8Array): boolean {
  if (bytes.length < MCAP_MAGIC.length) {
    return false;
  }
  for (let i = 0; i < MCAP_MAGIC.length; i++) {
    if (bytes[i] !== MCAP_MAGIC[i]) {
      return false;
    }
  }
  return true;
}

export const Opcode = {
  HEADER: 0x01,
  FOOTER: 0x02,
  SCHEMA: 0x03,
  CHANNEL: 0x04,
  MESSAGE: 0x05,
  CHUNK: 0x06,
  MESSAGE_INDEX: 0x07,
  CHUNK_INDEX: 0x08,
  ATTACHMENT: 0x09,
  ATTACHMENT_INDEX: 0x0a,
  STATISTICS: 0x0b,
  METADATA: 0x0c,
  METADATA_INDEX: 0x0d,
  SUMMARY_OFFSET: 0x0e,
  DATA_END: 0x0f,
};

export const RECORD_PREFIX_LENGTH = 9; // opcode (1) + content length uint64 (8)
export const FOOTER_CONTENT_LENGTH = 20; // summary_start + summary_offset_start + summary_crc
export const FOOTER_RECORD_LENGTH = RECORD_PREFIX_LENGTH + FOOTER_CONTENT_LENGTH;

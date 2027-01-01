// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import ByteCursor, { McapReadError } from "webviz-core/src/mcap/ByteCursor";
import { Opcode, RECORD_PREFIX_LENGTH } from "webviz-core/src/mcap/constants";
import { crc32 } from "webviz-core/src/mcap/crc32";
import { uint64ToNumber, type Uint64 } from "webviz-core/src/mcap/uint64";

export type Header = {|
  profile: string,
  library: string,
|};

export type Footer = {|
  summaryStart: Uint64,
  summaryOffsetStart: Uint64,
  summaryCrc: number,
|};

export type Schema = {|
  id: number,
  name: string,
  encoding: string,
  data: Uint8Array,
|};

export type Channel = {|
  id: number,
  schemaId: number,
  topic: string,
  messageEncoding: string,
  metadata: { [key: string]: string },
|};

export type Message = {|
  channelId: number,
  sequence: number,
  logTime: Uint64,
  publishTime: Uint64,
  data: Uint8Array,
|};

export type Chunk = {|
  messageStartTime: Uint64,
  messageEndTime: Uint64,
  uncompressedSize: Uint64,
  uncompressedCrc: number,
  compression: string,
  records: Uint8Array,
|};

export type MessageIndex = {|
  channelId: number,
  records: Array<{ logTime: Uint64, offset: Uint64 }>,
|};

export type ChunkIndex = {|
  messageStartTime: Uint64,
  messageEndTime: Uint64,
  chunkStartOffset: Uint64,
  chunkLength: Uint64,
  messageIndexOffsets: Map<number, Uint64>,
  messageIndexLength: Uint64,
  compression: string,
  compressedSize: Uint64,
  uncompressedSize: Uint64,
|};

export type Attachment = {|
  logTime: Uint64,
  createTime: Uint64,
  name: string,
  mediaType: string,
  data: Uint8Array,
  crc: number,
|};

export type Metadata = {|
  name: string,
  metadata: { [key: string]: string },
|};

export type DataEnd = {|
  dataSectionCrc: number,
|};

export type AttachmentIndex = {|
  offset: Uint64,
  length: Uint64,
  logTime: Uint64,
  createTime: Uint64,
  dataSize: Uint64,
  name: string,
  mediaType: string,
|};

export type MetadataIndex = {|
  offset: Uint64,
  length: Uint64,
  name: string,
|};

export type Statistics = {|
  messageCount: Uint64,
  schemaCount: number,
  channelCount: number,
  attachmentCount: number,
  metadataCount: number,
  chunkCount: number,
  messageStartTime: Uint64,
  messageEndTime: Uint64,
  channelMessageCounts: Map<number, Uint64>,
|};

export type SummaryOffset = {|
  groupOpcode: number,
  groupStart: Uint64,
  groupLength: Uint64,
|};

export type RecordPrefix = {|
  opcode: number,
  contentLength: Uint64,
  contentOffset: number,
  recordOffset: number,
  recordLength: number,
|};

function cursorFor(content: Uint8Array): ByteCursor {
  return new ByteCursor(content);
}

export function readRecordPrefix(bytes: Uint8Array, offset: number, end: number = bytes.length): RecordPrefix {
  if (offset + RECORD_PREFIX_LENGTH > end) {
    throw new McapReadError(`Truncated MCAP record prefix at offset ${offset}`);
  }
  const cursor = new ByteCursor(bytes, offset, end);
  const opcode = cursor.readUint8();
  if (opcode === 0) {
    throw new McapReadError(`Invalid MCAP opcode 0x00 at offset ${offset}`);
  }
  const contentLengthBig = cursor.readUint64();
  let contentLength;
  try {
    contentLength = uint64ToNumber(contentLengthBig, `record length at offset ${offset}`);
  } catch (error) {
    throw new McapReadError(error.message);
  }
  if (offset + RECORD_PREFIX_LENGTH + contentLength > end) {
    throw new McapReadError(`Truncated MCAP record content at offset ${offset}`);
  }
  return {
    opcode,
    contentLength: contentLengthBig,
    contentOffset: offset + RECORD_PREFIX_LENGTH,
    recordOffset: offset,
    recordLength: RECORD_PREFIX_LENGTH + contentLength,
  };
}

export function parseHeader(content: Uint8Array): Header {
  const cursor = cursorFor(content);
  return { profile: cursor.readString(), library: cursor.readString() };
}

export function parseFooter(content: Uint8Array): Footer {
  const cursor = cursorFor(content);
  return {
    summaryStart: cursor.readUint64(),
    summaryOffsetStart: cursor.readUint64(),
    summaryCrc: cursor.readUint32(),
  };
}

export function parseSchema(content: Uint8Array): ?Schema {
  const cursor = cursorFor(content);
  const id = cursor.readUint16();
  const name = cursor.readString();
  const encoding = cursor.readString();
  const data = cursor.readPrefixedBytes32();
  // Spec: a Schema record with an id of zero is invalid and should be ignored by readers.
  if (id === 0) {
    return undefined;
  }
  return { id, name, encoding, data };
}

export function parseChannel(content: Uint8Array): Channel {
  const cursor = cursorFor(content);
  return {
    id: cursor.readUint16(),
    schemaId: cursor.readUint16(),
    topic: cursor.readString(),
    messageEncoding: cursor.readString(),
    metadata: cursor.readStringMap(),
  };
}

export function parseMessage(content: Uint8Array): Message {
  const cursor = cursorFor(content);
  const channelId = cursor.readUint16();
  const sequence = cursor.readUint32();
  const logTime = cursor.readUint64();
  const publishTime = cursor.readUint64();
  // Message data is the remainder of the record; Message records are not extended.
  const data = cursor.readBytes(cursor.remaining());
  return { channelId, sequence, logTime, publishTime, data };
}

export function parseChunk(content: Uint8Array): Chunk {
  const cursor = cursorFor(content);
  return {
    messageStartTime: cursor.readUint64(),
    messageEndTime: cursor.readUint64(),
    uncompressedSize: cursor.readUint64(),
    uncompressedCrc: cursor.readUint32(),
    compression: cursor.readString(),
    records: cursor.readPrefixedBytes64(),
  };
}

export function parseMessageIndex(content: Uint8Array): MessageIndex {
  const cursor = cursorFor(content);
  return {
    channelId: cursor.readUint16(),
    records: cursor.readTimestampOffsetPairs(),
  };
}

export function parseChunkIndex(content: Uint8Array): ChunkIndex {
  const cursor = cursorFor(content);
  return {
    messageStartTime: cursor.readUint64(),
    messageEndTime: cursor.readUint64(),
    chunkStartOffset: cursor.readUint64(),
    chunkLength: cursor.readUint64(),
    messageIndexOffsets: cursor.readUint16ToUint64Map(),
    messageIndexLength: cursor.readUint64(),
    compression: cursor.readString(),
    compressedSize: cursor.readUint64(),
    uncompressedSize: cursor.readUint64(),
  };
}

export function parseAttachment(content: Uint8Array, validateCrc: boolean): Attachment {
  const cursor = cursorFor(content);
  const start = cursor.offset();
  const logTime = cursor.readUint64();
  const createTime = cursor.readUint64();
  const name = cursor.readString();
  const mediaType = cursor.readString();
  const data = cursor.readPrefixedBytes64();
  const crcOffset = cursor.offset();
  const crc = cursor.readUint32();
  if (validateCrc && crc !== 0) {
    const actual = crc32(content.subarray(start, crcOffset));
    if (actual !== crc) {
      throw new McapReadError(`Attachment "${name}" CRC mismatch: expected ${crc}, got ${actual}`);
    }
  }
  return { logTime, createTime, name, mediaType, data, crc };
}

export function parseMetadata(content: Uint8Array): Metadata {
  const cursor = cursorFor(content);
  return {
    name: cursor.readString(),
    metadata: cursor.readStringMap(),
  };
}

export function parseDataEnd(content: Uint8Array): DataEnd {
  const cursor = cursorFor(content);
  return { dataSectionCrc: cursor.readUint32() };
}

export function parseAttachmentIndex(content: Uint8Array): AttachmentIndex {
  const cursor = cursorFor(content);
  return {
    offset: cursor.readUint64(),
    length: cursor.readUint64(),
    logTime: cursor.readUint64(),
    createTime: cursor.readUint64(),
    dataSize: cursor.readUint64(),
    name: cursor.readString(),
    mediaType: cursor.readString(),
  };
}

export function parseMetadataIndex(content: Uint8Array): MetadataIndex {
  const cursor = cursorFor(content);
  return {
    offset: cursor.readUint64(),
    length: cursor.readUint64(),
    name: cursor.readString(),
  };
}

export function parseStatistics(content: Uint8Array): Statistics {
  const cursor = cursorFor(content);
  return {
    messageCount: cursor.readUint64(),
    schemaCount: cursor.readUint16(),
    channelCount: cursor.readUint32(),
    attachmentCount: cursor.readUint32(),
    metadataCount: cursor.readUint32(),
    chunkCount: cursor.readUint32(),
    messageStartTime: cursor.readUint64(),
    messageEndTime: cursor.readUint64(),
    channelMessageCounts: cursor.readUint16ToUint64Map(),
  };
}

export function parseSummaryOffset(content: Uint8Array): SummaryOffset {
  const cursor = cursorFor(content);
  return {
    groupOpcode: cursor.readUint8(),
    groupStart: cursor.readUint64(),
    groupLength: cursor.readUint64(),
  };
}

export function opcodeName(opcode: number): string {
  const found = Object.keys(Opcode).find((key) => Opcode[key] === opcode);
  return found ?? `0x${opcode.toString(16)}`;
}

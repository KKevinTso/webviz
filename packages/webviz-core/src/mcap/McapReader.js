// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { McapReadError } from "webviz-core/src/mcap/ByteCursor";
import {
  FOOTER_CONTENT_LENGTH,
  FOOTER_RECORD_LENGTH,
  MCAP_MAGIC,
  Opcode,
  RECORD_PREFIX_LENGTH,
} from "webviz-core/src/mcap/constants";
import { crc32 } from "webviz-core/src/mcap/crc32";
import decompressChunk from "webviz-core/src/mcap/decompress";
import {
  parseAttachment,
  parseAttachmentIndex,
  parseChannel,
  parseChunk,
  parseChunkIndex,
  parseDataEnd,
  parseFooter,
  parseHeader,
  parseMessage,
  parseMessageIndex,
  parseMetadata,
  parseMetadataIndex,
  parseSchema,
  parseStatistics,
  parseSummaryOffset,
  readRecordPrefix,
  type Attachment,
  type AttachmentIndex,
  type Channel,
  type ChunkIndex,
  type Footer,
  type Header,
  type Message,
  type MessageIndex,
  type Metadata,
  type MetadataIndex,
  type Schema,
  type Statistics,
  type SummaryOffset,
} from "webviz-core/src/mcap/records";
import { compareUint64, UINT64_ZERO, uint64ToNumber, type Uint64 } from "webviz-core/src/mcap/uint64";

export type ReadMessagesOptions = {
  startTime?: Uint64,
  endTime?: Uint64,
  topics?: $ReadOnlyArray<string>,
  channelIds?: $ReadOnlyArray<number>,
};

export type McapSummary = {|
  schemas: Schema[],
  channels: Channel[],
  chunkIndexes: ChunkIndex[],
  attachmentIndexes: AttachmentIndex[],
  metadataIndexes: MetadataIndex[],
  statistics: ?Statistics,
  summaryOffsets: SummaryOffset[],
|};

function magicEquals(bytes: Uint8Array, offset: number): boolean {
  if (offset < 0 || offset + MCAP_MAGIC.length > bytes.length) {
    return false;
  }
  for (let i = 0; i < MCAP_MAGIC.length; i++) {
    if (bytes[offset + i] !== MCAP_MAGIC[i]) {
      return false;
    }
  }
  return true;
}

function toUint8Array(data: Uint8Array | Buffer | ArrayBuffer): Uint8Array {
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function mapsEqual(a: { [key: string]: string }, b: { [key: string]: string }): boolean {
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  return aKeys.every((key, index) => key === bKeys[index] && a[key] === b[key]);
}

function schemasEqual(a: Schema, b: Schema): boolean {
  return a.id === b.id && a.name === b.name && a.encoding === b.encoding && bytesEqual(a.data, b.data);
}

function channelsEqual(a: Channel, b: Channel): boolean {
  return (
    a.id === b.id &&
    a.schemaId === b.schemaId &&
    a.topic === b.topic &&
    a.messageEncoding === b.messageEncoding &&
    mapsEqual(a.metadata, b.metadata)
  );
}

function compareMessages(a: Message, b: Message): number {
  const timeOrder = compareUint64(a.logTime, b.logTime);
  return timeOrder !== 0 ? timeOrder : a.channelId - b.channelId;
}

function inTimeRange(logTime: Uint64, startTime: ?Uint64, endTime: ?Uint64): boolean {
  if (startTime != null && compareUint64(logTime, startTime) < 0) {
    return false;
  }
  if (endTime != null && compareUint64(logTime, endTime) > 0) {
    return false;
  }
  return true;
}

export default class McapReader {
  _bytes: Uint8Array;
  _header: ?Header;
  _footer: ?Footer;
  _summary: ?McapSummary;
  _opened: boolean;

  constructor(data: Uint8Array | Buffer | ArrayBuffer) {
    this._bytes = toUint8Array(data);
    this._header = undefined;
    this._footer = undefined;
    this._summary = undefined;
    this._opened = false;
  }

  open(): void {
    if (this._opened) {
      return;
    }
    this._validateMagic();
    this._header = this._readHeaderRecord();
    const footer = this._readFooterRecord();
    this._footer = footer;
    // CRC 0 means validation is unavailable. summary_start 0 means there is no summary section.
    if (footer.summaryCrc !== 0 && footer.summaryStart !== UINT64_ZERO) {
      this._validateSummaryCrc(footer);
    }
    this._summary = footer.summaryStart === UINT64_ZERO ? this._emptySummary() : this._readSummarySection();
    this._opened = true;
  }

  readHeader(): Header {
    this.open();
    if (!this._header) {
      throw new McapReadError("MCAP header is missing");
    }
    return this._header;
  }

  readFooter(): Footer {
    this.open();
    if (!this._footer) {
      throw new McapReadError("MCAP footer is missing");
    }
    return this._footer;
  }

  readSummary(): McapSummary {
    this.open();
    if (!this._summary) {
      throw new McapReadError("MCAP summary is missing");
    }
    return this._summary;
  }

  hasChunkIndex(): boolean {
    return this.readSummary().chunkIndexes.length > 0;
  }

  getSchemas(): Schema[] {
    const summary = this.readSummary();
    if (summary.schemas.length > 0) {
      return summary.schemas;
    }
    return this._scanDataSection().schemas;
  }

  getChannels(): Channel[] {
    const summary = this.readSummary();
    if (summary.channels.length > 0) {
      return summary.channels;
    }
    return this._scanDataSection().channels;
  }

  listTopics(): Array<{|
    topic: string,
    channelId: number,
    schemaId: number,
    messageEncoding: string,
    schemaName: ?string,
    schemaEncoding: ?string,
  |}> {
    const schemasById = new Map(this.getSchemas().map((schema) => [schema.id, schema]));
    return this.getChannels().map((channel) => {
      const schema = channel.schemaId === 0 ? undefined : schemasById.get(channel.schemaId);
      return {
        topic: channel.topic,
        channelId: channel.id,
        schemaId: channel.schemaId,
        messageEncoding: channel.messageEncoding,
        schemaName: schema?.name,
        schemaEncoding: schema?.encoding,
      };
    });
  }

  readMessages(options?: ReadMessagesOptions): Message[] {
    const readOptions = options ?? {};
    this.open();
    if (this.hasChunkIndex()) {
      return this._readMessagesIndexed(readOptions);
    }
    return this._readMessagesSequential(readOptions);
  }

  listAttachments(): Array<AttachmentIndex | Attachment> {
    const summary = this.readSummary();
    if (summary.attachmentIndexes.length > 0) {
      // $FlowFixMe - Flow does not widen AttachmentIndex[] to the union array
      return summary.attachmentIndexes;
    }
    // $FlowFixMe - Flow does not widen Attachment[] to the union array
    return this._scanDataSection().attachments;
  }

  readAttachment(name: string): Attachment {
    const listed = this.listAttachments().find((attachment) => attachment.name === name);
    if (!listed) {
      throw new McapReadError(`Attachment not found: ${name}`);
    }
    if (listed.data) {
      return listed;
    }
    if (listed.offset == null) {
      throw new McapReadError(`Attachment "${name}" is missing both data and an index offset`);
    }
    const offset = uint64ToNumber(listed.offset, "attachment offset");
    const prefix = readRecordPrefix(this._bytes, offset);
    if (prefix.opcode !== Opcode.ATTACHMENT) {
      throw new McapReadError(`Attachment index for "${name}" does not point at an Attachment record`);
    }
    return parseAttachment(this._recordContent(prefix), true);
  }

  listMetadata(): Array<MetadataIndex | Metadata> {
    const summary = this.readSummary();
    if (summary.metadataIndexes.length > 0) {
      // $FlowFixMe - Flow does not widen MetadataIndex[] to the union array
      return summary.metadataIndexes;
    }
    // $FlowFixMe - Flow does not widen Metadata[] to the union array
    return this._scanDataSection().metadata;
  }

  readMetadata(name: string): Metadata {
    const listed = this.listMetadata().find((entry) => entry.name === name);
    if (!listed) {
      throw new McapReadError(`Metadata not found: ${name}`);
    }
    if (listed.metadata) {
      return listed;
    }
    if (listed.offset == null) {
      throw new McapReadError(`Metadata "${name}" is missing both values and an index offset`);
    }
    const offset = uint64ToNumber(listed.offset, "metadata offset");
    const prefix = readRecordPrefix(this._bytes, offset);
    if (prefix.opcode !== Opcode.METADATA) {
      throw new McapReadError(`Metadata index for "${name}" does not point at a Metadata record`);
    }
    return parseMetadata(this._recordContent(prefix));
  }

  readMessageIndexesForChunk(chunkIndex: ChunkIndex): MessageIndex[] {
    const indexes = [];
    for (const offset of chunkIndex.messageIndexOffsets.values()) {
      const prefix = readRecordPrefix(this._bytes, uint64ToNumber(offset, "message index offset"));
      if (prefix.opcode !== Opcode.MESSAGE_INDEX) {
        throw new McapReadError(`Chunk index message_index_offsets pointed at opcode ${prefix.opcode}`);
      }
      indexes.push(parseMessageIndex(this._recordContent(prefix)));
    }
    return indexes;
  }

  _validateMagic(): void {
    if (this._bytes.length < MCAP_MAGIC.length * 2 + RECORD_PREFIX_LENGTH) {
      throw new McapReadError("File is too small to be a valid MCAP");
    }
    if (!magicEquals(this._bytes, 0)) {
      throw new McapReadError("Invalid MCAP leading magic bytes");
    }
    if (!magicEquals(this._bytes, this._bytes.length - MCAP_MAGIC.length)) {
      throw new McapReadError("Invalid or truncated MCAP trailing magic bytes");
    }
  }

  _readHeaderRecord(): Header {
    const prefix = readRecordPrefix(this._bytes, MCAP_MAGIC.length);
    if (prefix.opcode !== Opcode.HEADER) {
      throw new McapReadError("First MCAP record after magic must be Header");
    }
    return parseHeader(this._recordContent(prefix));
  }

  _readFooterRecord(): Footer {
    const footerOffset = this._bytes.length - MCAP_MAGIC.length - FOOTER_RECORD_LENGTH;
    if (footerOffset < MCAP_MAGIC.length) {
      throw new McapReadError("Truncated MCAP footer");
    }
    const prefix = readRecordPrefix(this._bytes, footerOffset, this._bytes.length - MCAP_MAGIC.length);
    if (prefix.opcode !== Opcode.FOOTER) {
      throw new McapReadError("Last MCAP record before trailing magic must be Footer");
    }
    if (uint64ToNumber(prefix.contentLength, "footer length") < FOOTER_CONTENT_LENGTH) {
      throw new McapReadError("MCAP Footer record is shorter than the required fields");
    }
    // Footer is not extended by the spec; extra bytes, if present, are ignored by reading only known fields.
    return parseFooter(this._recordContent(prefix).subarray(0, FOOTER_CONTENT_LENGTH));
  }

  _validateSummaryCrc(footer: Footer): void {
    const summaryStart = uint64ToNumber(footer.summaryStart, "summary_start");
    const footerOffset = this._bytes.length - MCAP_MAGIC.length - FOOTER_RECORD_LENGTH;
    // CRC covers summary bytes through the Footer summary_offset_start field.
    const crcEnd = footerOffset + RECORD_PREFIX_LENGTH + 16;
    if (summaryStart <= 0 || crcEnd > this._bytes.length) {
      throw new McapReadError("MCAP summary CRC range is invalid");
    }
    const actual = crc32(this._bytes.subarray(summaryStart, crcEnd));
    if (actual !== footer.summaryCrc) {
      throw new McapReadError(`MCAP summary CRC mismatch: expected ${footer.summaryCrc}, got ${actual}`);
    }
  }

  _emptySummary(): McapSummary {
    return {
      schemas: [],
      channels: [],
      chunkIndexes: [],
      attachmentIndexes: [],
      metadataIndexes: [],
      statistics: undefined,
      summaryOffsets: [],
    };
  }

  _readSummarySection(): McapSummary {
    const footer = this._footer;
    if (!footer) {
      throw new McapReadError("MCAP footer is missing");
    }
    const summaryStart = uint64ToNumber(footer.summaryStart, "summary_start");
    const footerOffset = this._bytes.length - MCAP_MAGIC.length - FOOTER_RECORD_LENGTH;
    if (summaryStart < MCAP_MAGIC.length || summaryStart > footerOffset) {
      throw new McapReadError("MCAP Footer summary_start is out of range");
    }

    const summary = this._emptySummary();
    const schemasById = new Map();
    const channelsById = new Map();
    let offset = summaryStart;
    let lastOpcode = 0;
    const seenOpcodes = new Set();
    let enteredSummaryOffsets = false;

    while (offset < footerOffset) {
      const prefix = readRecordPrefix(this._bytes, offset, footerOffset);
      const content = this._recordContent(prefix);
      if (prefix.opcode === Opcode.SUMMARY_OFFSET) {
        enteredSummaryOffsets = true;
        summary.summaryOffsets.push(parseSummaryOffset(content));
      } else {
        if (enteredSummaryOffsets) {
          throw new McapReadError("MCAP summary offset records must follow the summary section");
        }
        if (seenOpcodes.has(prefix.opcode) && prefix.opcode !== lastOpcode) {
          throw new McapReadError("MCAP summary records must be grouped by opcode");
        }
        seenOpcodes.add(prefix.opcode);
        lastOpcode = prefix.opcode;
        this._ingestSummaryRecord(prefix.opcode, content, summary, schemasById, channelsById);
      }
      offset += prefix.recordLength;
    }

    if (footer.summaryOffsetStart !== UINT64_ZERO) {
      const declared = uint64ToNumber(footer.summaryOffsetStart, "summary_offset_start");
      if (declared < summaryStart || declared > footerOffset) {
        throw new McapReadError("MCAP Footer summary_offset_start is out of range");
      }
    }

    return summary;
  }

  _ingestSummaryRecord(
    opcode: number,
    content: Uint8Array,
    summary: McapSummary,
    schemasById: Map<number, Schema>,
    channelsById: Map<number, Channel>
  ): void {
    switch (opcode) {
      case Opcode.SCHEMA: {
        const schema = parseSchema(content);
        if (schema) {
          this._rememberSchema(schemasById, schema);
          summary.schemas = Array.from(schemasById.values());
        }
        break;
      }
      case Opcode.CHANNEL: {
        const channel = parseChannel(content);
        this._rememberChannel(channelsById, channel);
        summary.channels = Array.from(channelsById.values());
        break;
      }
      case Opcode.CHUNK_INDEX:
        summary.chunkIndexes.push(parseChunkIndex(content));
        break;
      case Opcode.ATTACHMENT_INDEX:
        summary.attachmentIndexes.push(parseAttachmentIndex(content));
        break;
      case Opcode.METADATA_INDEX:
        summary.metadataIndexes.push(parseMetadataIndex(content));
        break;
      case Opcode.STATISTICS:
        if (summary.statistics) {
          throw new McapReadError("MCAP file contains more than one Statistics record");
        }
        summary.statistics = parseStatistics(content);
        break;
      default:
        // Unknown summary opcodes are skipped using the record length prefix.
        break;
    }
  }

  _readMessagesIndexed(options: ReadMessagesOptions): Message[] {
    const summary = this.readSummary();
    if (summary.channels.length === 0) {
      throw new McapReadError("Indexed MCAP summary is missing Channel records");
    }
    const channelIds = this._resolveChannelIds(summary.channels, options);
    const messages = [];
    for (const chunkIndex of summary.chunkIndexes) {
      if (!this._chunkOverlaps(chunkIndex, channelIds, options.startTime, options.endTime)) {
        continue;
      }
      const chunkMessages = this._readChunkMessages(
        uint64ToNumber(chunkIndex.chunkStartOffset, "chunk_start_offset"),
        uint64ToNumber(chunkIndex.chunkLength, "chunk_length")
      );
      for (const message of chunkMessages) {
        if (channelIds && !channelIds.has(message.channelId)) {
          continue;
        }
        if (!inTimeRange(message.logTime, options.startTime, options.endTime)) {
          continue;
        }
        messages.push(message);
      }
    }
    messages.sort(compareMessages);
    return messages;
  }

  _readMessagesSequential(options: ReadMessagesOptions): Message[] {
    const scanned = this._scanDataSection();
    const channelIds = this._resolveChannelIds(scanned.channels, options);
    const messages = scanned.messages.filter((message) => {
      if (channelIds && !channelIds.has(message.channelId)) {
        return false;
      }
      return inTimeRange(message.logTime, options.startTime, options.endTime);
    });
    messages.sort(compareMessages);
    return messages;
  }

  _chunkOverlaps(chunkIndex: ChunkIndex, channelIds: ?Set<number>, startTime: ?Uint64, endTime: ?Uint64): boolean {
    if (
      endTime != null &&
      compareUint64(chunkIndex.messageStartTime, endTime) > 0 &&
      chunkIndex.messageStartTime !== UINT64_ZERO
    ) {
      return false;
    }
    if (
      startTime != null &&
      compareUint64(chunkIndex.messageEndTime, startTime) < 0 &&
      chunkIndex.messageEndTime !== UINT64_ZERO
    ) {
      return false;
    }
    if (!channelIds) {
      return true;
    }
    if (chunkIndex.messageIndexOffsets.size === 0) {
      return true;
    }
    for (const channelId of chunkIndex.messageIndexOffsets.keys()) {
      if (channelIds.has(channelId)) {
        return true;
      }
    }
    return false;
  }

  _resolveChannelIds(channels: Channel[], options: ReadMessagesOptions): ?Set<number> {
    if (!options.topics && !options.channelIds) {
      return undefined;
    }
    const ids = new Set();
    if (options.channelIds) {
      for (const id of options.channelIds) {
        ids.add(id);
      }
    }
    if (options.topics) {
      const wanted = new Set(options.topics);
      for (const channel of channels) {
        if (wanted.has(channel.topic)) {
          ids.add(channel.id);
        }
      }
    }
    return ids;
  }

  _scanDataSection(): {|
    schemas: Schema[],
    channels: Channel[],
    messages: Message[],
    attachments: Attachment[],
    metadata: Metadata[],
    dataEnd: ?{ dataSectionCrc: number },
  |} {
    const headerPrefix = readRecordPrefix(this._bytes, MCAP_MAGIC.length);
    let offset = headerPrefix.recordOffset + headerPrefix.recordLength;
    const footerOffset = this._bytes.length - MCAP_MAGIC.length - FOOTER_RECORD_LENGTH;
    const footer = this._footer;
    const dataEndLimit =
      footer && footer.summaryStart !== UINT64_ZERO
        ? uint64ToNumber(footer.summaryStart, "summary_start")
        : footerOffset;

    const schemasById = new Map();
    const channelsById = new Map();
    const messages = [];
    const attachments = [];
    const metadata = [];
    let dataEnd;

    while (offset < dataEndLimit) {
      const prefix = readRecordPrefix(this._bytes, offset, dataEndLimit);
      const content = this._recordContent(prefix);
      switch (prefix.opcode) {
        case Opcode.SCHEMA: {
          const schema = parseSchema(content);
          if (schema) {
            this._rememberSchema(schemasById, schema);
          }
          break;
        }
        case Opcode.CHANNEL:
          this._rememberChannel(channelsById, parseChannel(content));
          break;
        case Opcode.MESSAGE:
          messages.push(parseMessage(content));
          break;
        case Opcode.CHUNK: {
          const chunkMessages = this._readChunkMessages(
            prefix.recordOffset,
            prefix.recordLength,
            schemasById,
            channelsById
          );
          messages.push(...chunkMessages);
          break;
        }
        case Opcode.MESSAGE_INDEX:
          parseMessageIndex(content);
          break;
        case Opcode.ATTACHMENT:
          attachments.push(parseAttachment(content, true));
          break;
        case Opcode.METADATA:
          metadata.push(parseMetadata(content));
          break;
        case Opcode.DATA_END:
          dataEnd = parseDataEnd(content);
          if (dataEnd.dataSectionCrc !== 0) {
            const actual = crc32(this._bytes.subarray(0, prefix.recordOffset));
            if (actual !== dataEnd.dataSectionCrc) {
              throw new McapReadError(
                `MCAP data section CRC mismatch: expected ${dataEnd.dataSectionCrc}, got ${actual}`
              );
            }
          }
          offset = prefix.recordOffset + prefix.recordLength;
          return {
            schemas: Array.from(schemasById.values()),
            channels: Array.from(channelsById.values()),
            messages,
            attachments,
            metadata,
            dataEnd,
          };
        default:
          break;
      }
      offset += prefix.recordLength;
    }

    if (!dataEnd) {
      throw new McapReadError("MCAP data section is missing the required Data End record");
    }
    return {
      schemas: Array.from(schemasById.values()),
      channels: Array.from(channelsById.values()),
      messages,
      attachments,
      metadata,
      dataEnd,
    };
  }

  _readChunkMessages(
    chunkRecordOffset: number,
    chunkRecordLength: number,
    schemasById?: Map<number, Schema>,
    channelsById?: Map<number, Channel>
  ): Message[] {
    const prefix = readRecordPrefix(this._bytes, chunkRecordOffset);
    if (prefix.opcode !== Opcode.CHUNK) {
      throw new McapReadError(`Expected Chunk record at offset ${chunkRecordOffset}`);
    }
    if (chunkRecordLength && prefix.recordLength !== chunkRecordLength) {
      throw new McapReadError(`Chunk length mismatch at offset ${chunkRecordOffset}`);
    }
    const chunk = parseChunk(this._recordContent(prefix));
    const records = decompressChunk(chunk.compression, chunk.records, chunk.uncompressedSize);
    if (chunk.uncompressedCrc !== 0) {
      const actual = crc32(records);
      if (actual !== chunk.uncompressedCrc) {
        throw new McapReadError(`MCAP chunk CRC mismatch: expected ${chunk.uncompressedCrc}, got ${actual}`);
      }
    }

    const messages = [];
    let offset = 0;
    while (offset < records.length) {
      const inner = readRecordPrefix(records, offset, records.length);
      const content = records.subarray(inner.contentOffset, inner.contentOffset + Number(inner.contentLength));
      switch (inner.opcode) {
        case Opcode.SCHEMA: {
          const schema = parseSchema(content);
          if (schema && schemasById) {
            this._rememberSchema(schemasById, schema);
          }
          break;
        }
        case Opcode.CHANNEL:
          if (channelsById) {
            this._rememberChannel(channelsById, parseChannel(content));
          }
          break;
        case Opcode.MESSAGE:
          messages.push(parseMessage(content));
          break;
        case Opcode.ATTACHMENT:
          throw new McapReadError("Attachment records must not appear within a Chunk");
        default:
          break;
      }
      offset += inner.recordLength;
    }
    return messages;
  }

  _rememberSchema(schemasById: Map<number, Schema>, schema: Schema): void {
    const existing = schemasById.get(schema.id);
    if (existing && !schemasEqual(existing, schema)) {
      throw new McapReadError(`Conflicting Schema records for id ${schema.id}`);
    }
    schemasById.set(schema.id, schema);
  }

  _rememberChannel(channelsById: Map<number, Channel>, channel: Channel): void {
    const existing = channelsById.get(channel.id);
    if (existing && !channelsEqual(existing, channel)) {
      throw new McapReadError(`Conflicting Channel records for id ${channel.id}`);
    }
    channelsById.set(channel.id, channel);
  }

  _recordContent(prefix: { contentOffset: number, contentLength: Uint64 }): Uint8Array {
    const length = uint64ToNumber(prefix.contentLength, "record content length");
    return this._bytes.subarray(prefix.contentOffset, prefix.contentOffset + length);
  }
}

export { McapReadError };

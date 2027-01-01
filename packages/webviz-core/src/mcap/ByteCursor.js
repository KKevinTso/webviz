// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { uint64FromBytes, uint64ToNumber, type Uint64 } from "webviz-core/src/mcap/uint64";

export class McapReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McapReadError";
  }
}

function decodeUtf8(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8");
  }
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(bytes);
  }
  throw new McapReadError("No UTF-8 decoder is available in this environment");
}

export default class ByteCursor {
  _bytes: Uint8Array;
  _view: DataView;
  _offset: number;
  _end: number;

  constructor(bytes: Uint8Array, start: number = 0, end: number = bytes.length) {
    this._bytes = bytes;
    this._view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this._offset = start;
    this._end = end;
  }

  offset(): number {
    return this._offset;
  }

  remaining(): number {
    return this._end - this._offset;
  }

  slice(start: number, end: number): Uint8Array {
    return this._bytes.subarray(start, end);
  }

  require(length: number, what: string): void {
    if (this.remaining() < length) {
      throw new McapReadError(`Truncated MCAP ${what}: need ${length} bytes, have ${this.remaining()}`);
    }
  }

  skip(length: number): void {
    this.require(length, "skip");
    this._offset += length;
  }

  readUint8(): number {
    this.require(1, "uint8");
    const value = this._view.getUint8(this._offset);
    this._offset += 1;
    return value;
  }

  readUint16(): number {
    this.require(2, "uint16");
    const value = this._view.getUint16(this._offset, true);
    this._offset += 2;
    return value;
  }

  readUint32(): number {
    this.require(4, "uint32");
    const value = this._view.getUint32(this._offset, true);
    this._offset += 4;
    return value;
  }

  readUint64(): Uint64 {
    const low = this.readUint32();
    const high = this.readUint32();
    return uint64FromBytes(high, low);
  }

  readBytes(length: number): Uint8Array {
    this.require(length, "bytes");
    const value = this._bytes.subarray(this._offset, this._offset + length);
    this._offset += length;
    return value;
  }

  readString(): string {
    const length = this.readUint32();
    const bytes = this.readBytes(length);
    return decodeUtf8(bytes);
  }

  readPrefixedBytes32(): Uint8Array {
    const length = this.readUint32();
    return this.readBytes(length);
  }

  readPrefixedBytes64(): Uint8Array {
    const length = this.readUint64();
    try {
      return this.readBytes(uint64ToNumber(length, "byte field length"));
    } catch (error) {
      throw new McapReadError(error.message);
    }
  }

  readStringMap(): { [key: string]: string } {
    const byteLength = this.readUint32();
    const end = this._offset + byteLength;
    this.require(byteLength, "map");
    const result = {};
    while (this._offset < end) {
      const key = this.readString();
      const value = this.readString();
      result[key] = value;
    }
    if (this._offset !== end) {
      throw new McapReadError("Malformed MCAP map: entries overrun declared length");
    }
    return result;
  }

  readUint16ToUint64Map(): Map<number, Uint64> {
    const byteLength = this.readUint32();
    const end = this._offset + byteLength;
    this.require(byteLength, "map");
    const result = new Map();
    while (this._offset < end) {
      const key = this.readUint16();
      const value = this.readUint64();
      result.set(key, value);
    }
    if (this._offset !== end) {
      throw new McapReadError("Malformed MCAP map: entries overrun declared length");
    }
    return result;
  }

  readTimestampOffsetPairs(): Array<{ logTime: Uint64, offset: Uint64 }> {
    const byteLength = this.readUint32();
    if (byteLength % 16 !== 0) {
      throw new McapReadError("Malformed MCAP message index: records length is not a multiple of 16");
    }
    const end = this._offset + byteLength;
    this.require(byteLength, "array");
    const result = [];
    while (this._offset < end) {
      result.push({ logTime: this.readUint64(), offset: this.readUint64() });
    }
    return result;
  }
}

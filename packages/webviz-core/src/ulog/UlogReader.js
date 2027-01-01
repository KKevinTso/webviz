// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { concatMsgDefinitions, decodeUtf8 } from "webviz-core/src/encodings/rosMsgText";

export const ULOG_MAGIC: Uint8Array = Uint8Array.from([0x55, 0x4c, 0x6f, 0x67, 0x01, 0x12, 0x35]);

export function hasLeadingUlogMagic(bytes: Uint8Array): boolean {
  if (bytes.length < ULOG_MAGIC.length) {
    return false;
  }
  for (let i = 0; i < ULOG_MAGIC.length; i++) {
    if (bytes[i] !== ULOG_MAGIC[i]) {
      return false;
    }
  }
  return true;
}

type Field = {| type: string, name: string, arrayLength: ?number |};
type Format = {| name: string, fields: Field[] |};

const ULOG_TO_ROS = {
  int8_t: "int8",
  uint8_t: "uint8",
  int16_t: "int16",
  uint16_t: "uint16",
  int32_t: "int32",
  uint32_t: "uint32",
  int64_t: "int64",
  uint64_t: "uint64",
  float: "float32",
  double: "float64",
  bool: "bool",
  char: "uint8",
};

function parseFormat(text: string): Format {
  const [name, rest] = text.split(":");
  const fields = [];
  for (const part of (rest || "").split(";")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const pieces = trimmed.split(/\s+/);
    if (pieces.length < 2) {
      continue;
    }
    const rawType = pieces[0];
    const fieldName = pieces[1];
    const array = /\[(\d+)\]$/.exec(rawType);
    fields.push({
      type: array ? rawType.replace(/\[\d+\]$/, "") : rawType,
      name: fieldName,
      arrayLength: array ? Number(array[1]) : null,
    });
  }
  return { name, fields };
}

function rosType(type: string): string {
  return ULOG_TO_ROS[type] || `ulog/${type}`;
}

export function formatToMsgDefinition(format: Format, formats: Map<string, Format>): string {
  const nested = [];
  const seen = new Set();
  const fieldsToText = (entry: Format) =>
    entry.fields
      .filter((field) => !field.name.startsWith("_padding"))
      .map((field) => {
        const array = field.arrayLength != null && field.type !== "char" ? `[${field.arrayLength}]` : "";
        if (field.type === "char" && field.arrayLength != null) {
          return `string ${field.name}`;
        }
        return `${rosType(field.type)}${array} ${field.name}`;
      })
      .join("\n");
  const visit = (entry: Format) => {
    for (const field of entry.fields) {
      if (ULOG_TO_ROS[field.type] || seen.has(field.type) || !formats.has(field.type)) {
        continue;
      }
      seen.add(field.type);
      const nestedFormat = formats.get(field.type);
      if (nestedFormat) {
        nested.push({ name: `ulog/${field.type}`, fields: fieldsToText(nestedFormat) });
        visit(nestedFormat);
      }
    }
  };
  visit(format);
  return concatMsgDefinitions(fieldsToText(format) || "string dummy", nested);
}

class Cursor {
  bytes: Uint8Array;
  view: DataView;
  offset: number;
  constructor(bytes: Uint8Array, offset: number = 0) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.offset = offset;
  }
  remaining(): number {
    return this.bytes.byteLength - this.offset;
  }
  u8() {
    const value = this.view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }
  u16() {
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }
  read(size: number): Uint8Array {
    const slice = this.bytes.subarray(this.offset, this.offset + size);
    this.offset += size;
    return slice;
  }
}

function readPrimitive(cursor: Cursor, type: string): any {
  switch (type) {
    case "int8_t":
      return cursor.view.getInt8(cursor.offset++);
    case "uint8_t":
    case "char":
      return cursor.u8();
    case "bool":
      return cursor.u8() !== 0;
    case "int16_t": {
      const value = cursor.view.getInt16(cursor.offset, true);
      cursor.offset += 2;
      return value;
    }
    case "uint16_t":
      return cursor.u16();
    case "int32_t": {
      const value = cursor.view.getInt32(cursor.offset, true);
      cursor.offset += 4;
      return value;
    }
    case "uint32_t": {
      const value = cursor.view.getUint32(cursor.offset, true);
      cursor.offset += 4;
      return value;
    }
    case "int64_t": {
      const value = Number(cursor.view.getBigInt64(cursor.offset, true));
      cursor.offset += 8;
      return value;
    }
    case "uint64_t": {
      const value = Number(cursor.view.getBigUint64(cursor.offset, true));
      cursor.offset += 8;
      return value;
    }
    case "float": {
      const value = cursor.view.getFloat32(cursor.offset, true);
      cursor.offset += 4;
      return value;
    }
    case "double": {
      const value = cursor.view.getFloat64(cursor.offset, true);
      cursor.offset += 8;
      return value;
    }
    default:
      throw new Error(`Unsupported ULog type ${type}`);
  }
}

function readField(cursor: Cursor, field: Field, formats: Map<string, Format>, end: number): any {
  if (field.type === "char" && field.arrayLength != null) {
    const length = Math.min(field.arrayLength, Math.max(0, end - cursor.offset));
    return decodeUtf8(cursor.read(length)).replace(/\0+$/, "");
  }
  const readOne = () => {
    if (ULOG_TO_ROS[field.type]) {
      return readPrimitive(cursor, field.type);
    }
    const nested = formats.get(field.type);
    if (!nested) {
      throw new Error(`Missing ULog nested format ${field.type}`);
    }
    return readFormat(cursor, nested, formats, end);
  };
  if (field.arrayLength == null) {
    return readOne();
  }
  const values = [];
  for (let i = 0; i < field.arrayLength; i++) {
    if (cursor.offset >= end) {
      break;
    }
    values.push(readOne());
  }
  return values;
}

function readFormat(cursor: Cursor, format: Format, formats: Map<string, Format>, end: number): any {
  const message = {};
  for (const field of format.fields) {
    if (cursor.offset >= end) {
      break;
    }
    const value = readField(cursor, field, formats, end);
    if (!field.name.startsWith("_padding")) {
      message[field.name] = value;
    }
  }
  return message;
}

export type UlogMessage = {| topic: string, timestampUs: number, message: any, datatype: string |};

export default class UlogReader {
  _bytes: Uint8Array;
  formats: Map<string, Format>;
  definitionsByTopic: { [string]: string };
  datatypeByTopic: { [string]: string };
  messages: UlogMessage[];

  constructor(bytes: Uint8Array) {
    this._bytes = bytes;
    this.formats = new Map();
    this.definitionsByTopic = {};
    this.datatypeByTopic = {};
    this.messages = [];
  }

  open() {
    if (!hasLeadingUlogMagic(this._bytes) || this._bytes.byteLength < 16) {
      throw new Error("Invalid ULog header");
    }
    const subscriptions = new Map();
    let offset = 16;
    while (offset + 3 <= this._bytes.byteLength) {
      const cursor = new Cursor(this._bytes, offset);
      const size = cursor.u16();
      const type = String.fromCharCode(cursor.u8());
      const payload = this._bytes.subarray(offset + 3, offset + 3 + size);
      offset += 3 + size;
      if (type === "F") {
        const format = parseFormat(decodeUtf8(payload));
        this.formats.set(format.name, format);
      } else if (type === "A" && payload.byteLength >= 3) {
        const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
        const multiId = payload[0];
        const msgId = view.getUint16(1, true);
        const name = decodeUtf8(payload.subarray(3));
        const topic = `/${name}_${multiId}`;
        subscriptions.set(msgId, { topic, name });
        const format = this.formats.get(name);
        if (format) {
          this.definitionsByTopic[topic] = formatToMsgDefinition(format, this.formats);
          this.datatypeByTopic[topic] = name;
        }
      } else if (type === "D" && payload.byteLength >= 2) {
        const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
        const msgId = view.getUint16(0, true);
        const subscription = subscriptions.get(msgId);
        if (!subscription) {
          continue;
        }
        const format = this.formats.get(subscription.name);
        if (!format) {
          continue;
        }
        const data = payload.subarray(2);
        const decoded = readFormat(new Cursor(data), format, this.formats, data.byteLength);
        const timestampUs = typeof decoded.timestamp === "number" ? decoded.timestamp : 0;
        this.messages.push({
          topic: subscription.topic,
          timestampUs,
          message: decoded,
          datatype: subscription.name,
        });
      }
    }
    this.messages.sort((a, b) => a.timestampUs - b.timestampUs);
  }
}

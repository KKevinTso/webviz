// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { parseMessageDefinition, type RosMsgDefinition, type RosMsgField } from "rosbag";

import { decodeUtf8, normalizeRos2MsgDefinition } from "webviz-core/src/encodings/rosMsgText";

class CdrCursor {
  _view: DataView;
  _bytes: Uint8Array;
  _origin: number;
  offset: number;
  littleEndian: boolean;

  constructor(bytes: Uint8Array, origin: number, littleEndian: boolean) {
    this._bytes = bytes;
    this._view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this._origin = origin;
    this.offset = origin;
    this.littleEndian = littleEndian;
  }

  align(size: number) {
    const relative = this.offset - this._origin;
    const aligned = (relative + size - 1) & ~(size - 1);
    this.offset = this._origin + aligned;
  }

  require(size: number) {
    if (this.offset + size > this._bytes.byteLength) {
      throw new Error("CDR payload is truncated");
    }
  }

  readUint8(): number {
    this.require(1);
    const value = this._view.getUint8(this.offset);
    this.offset += 1;
    return value;
  }

  readInt8(): number {
    this.require(1);
    const value = this._view.getInt8(this.offset);
    this.offset += 1;
    return value;
  }

  readUint16(): number {
    this.align(2);
    this.require(2);
    const value = this._view.getUint16(this.offset, this.littleEndian);
    this.offset += 2;
    return value;
  }

  readInt16(): number {
    this.align(2);
    this.require(2);
    const value = this._view.getInt16(this.offset, this.littleEndian);
    this.offset += 2;
    return value;
  }

  readUint32(): number {
    this.align(4);
    this.require(4);
    const value = this._view.getUint32(this.offset, this.littleEndian);
    this.offset += 4;
    return value;
  }

  readInt32(): number {
    this.align(4);
    this.require(4);
    const value = this._view.getInt32(this.offset, this.littleEndian);
    this.offset += 4;
    return value;
  }

  readFloat32(): number {
    this.align(4);
    this.require(4);
    const value = this._view.getFloat32(this.offset, this.littleEndian);
    this.offset += 4;
    return value;
  }

  readFloat64(): number {
    this.align(8);
    this.require(8);
    const value = this._view.getFloat64(this.offset, this.littleEndian);
    this.offset += 8;
    return value;
  }

  readUint64(): number {
    this.align(8);
    this.require(8);
    const value = this.littleEndian
      ? Number(this._view.getBigUint64(this.offset, true))
      : Number(this._view.getBigUint64(this.offset, false));
    this.offset += 8;
    return value;
  }

  readInt64(): number {
    this.align(8);
    this.require(8);
    const value = this.littleEndian
      ? Number(this._view.getBigInt64(this.offset, true))
      : Number(this._view.getBigInt64(this.offset, false));
    this.offset += 8;
    return value;
  }

  readBytes(length: number): Uint8Array {
    this.require(length);
    const slice = this._bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }
}

function findDefinition(definitions: RosMsgDefinition[], typeName: string): RosMsgDefinition {
  const match = definitions.find((definition) => definition.name === typeName);
  if (match) {
    return match;
  }
  const unnamed = definitions.find((definition) => !definition.name);
  if (unnamed && definitions.length === 1) {
    return unnamed;
  }
  const suffix = typeName.includes("/") ? typeName : `/${typeName}`;
  const matches = definitions.filter((definition) => (definition.name || "").endsWith(suffix));
  if (matches.length === 1) {
    return matches[0];
  }
  throw new Error(`Missing CDR type definition for ${typeName}`);
}

function readPrimitive(cursor: CdrCursor, type: string): any {
  switch (type) {
    case "bool":
      return cursor.readUint8() !== 0;
    case "int8":
    case "byte":
      return cursor.readInt8();
    case "uint8":
    case "char":
      return cursor.readUint8();
    case "int16":
      return cursor.readInt16();
    case "uint16":
      return cursor.readUint16();
    case "int32":
      return cursor.readInt32();
    case "uint32":
      return cursor.readUint32();
    case "int64":
      return cursor.readInt64();
    case "uint64":
      return cursor.readUint64();
    case "float32":
      return cursor.readFloat32();
    case "float64":
      return cursor.readFloat64();
    case "string":
    case "wstring": {
      const length = cursor.readUint32();
      if (length === 0) {
        return "";
      }
      const bytes = cursor.readBytes(length);
      const textBytes = bytes[bytes.length - 1] === 0 ? bytes.subarray(0, bytes.length - 1) : bytes;
      return decodeUtf8(textBytes);
    }
    case "time":
    case "duration":
      return { sec: cursor.readUint32(), nsec: cursor.readUint32() };
    default:
      throw new Error(`Unsupported CDR primitive ${type}`);
  }
}

function primitiveAlign(type: string): number {
  switch (type) {
    case "int16":
    case "uint16":
      return 2;
    case "int32":
    case "uint32":
    case "float32":
    case "string":
    case "wstring":
      return 4;
    case "int64":
    case "uint64":
    case "float64":
    case "time":
    case "duration":
      return 8;
    default:
      return 1;
  }
}

function structAlign(
  definition: RosMsgDefinition,
  definitions: RosMsgDefinition[],
  seen: Set<string> = new Set()
): number {
  let maxAlign = 1;
  const key = definition.name || "";
  if (seen.has(key)) {
    return 1;
  }
  seen.add(key);
  for (const field of definition.definitions) {
    if (field.isConstant) {
      continue;
    }
    if (field.isArray && field.arrayLength == null) {
      maxAlign = Math.max(maxAlign, 4);
    }
    if (field.isComplex) {
      maxAlign = Math.max(maxAlign, structAlign(findDefinition(definitions, field.type), definitions, seen));
    } else {
      maxAlign = Math.max(maxAlign, primitiveAlign(field.type));
    }
  }
  return maxAlign;
}

function readField(cursor: CdrCursor, field: RosMsgField, definitions: RosMsgDefinition[]): any {
  if (field.isConstant) {
    return undefined;
  }
  const readOne = () => {
    if (!field.isComplex) {
      return readPrimitive(cursor, field.type);
    }
    const nested = findDefinition(definitions, field.type);
    cursor.align(structAlign(nested, definitions));
    return readMessage(cursor, nested, definitions);
  };
  if (!field.isArray) {
    return readOne();
  }
  const length = field.arrayLength == null ? cursor.readUint32() : field.arrayLength;
  const values = [];
  for (let i = 0; i < length; i++) {
    values.push(readOne());
  }
  return values;
}

function readMessage(cursor: CdrCursor, definition: RosMsgDefinition, definitions: RosMsgDefinition[]): any {
  const message = {};
  let serializedFields = 0;
  for (const field of definition.definitions) {
    if (field.isConstant) {
      continue;
    }
    serializedFields += 1;
    message[field.name] = readField(cursor, field, definitions);
  }
  // Empty ROS 2 structs still occupy one byte in CDR samples from rosbag2.
  if (serializedFields === 0) {
    cursor.readUint8();
  }
  // Constructed types are padded to their maximum member alignment.
  cursor.align(structAlign(definition, definitions));
  return message;
}

export function parseRosMsgDefinitions(text: string): RosMsgDefinition[] {
  return parseMessageDefinition(normalizeRos2MsgDefinition(text));
}

export function decodeCdr(bytes: Uint8Array, definitionText: string): any {
  if (bytes.byteLength < 4) {
    throw new Error("CDR message is missing the encapsulation header");
  }
  const representation = (bytes[0] << 8) | bytes[1];
  // 0x0000 CDR_BE, 0x0001 CDR_LE. Parameter-list representations are not used by ROS 2 samples.
  const littleEndian = representation === 0x0001 || representation === 0x0003;
  if (
    representation !== 0x0000 &&
    representation !== 0x0001 &&
    representation !== 0x0002 &&
    representation !== 0x0003
  ) {
    throw new Error(`Unsupported CDR representation identifier 0x${representation.toString(16)}`);
  }
  const cursor = new CdrCursor(bytes, 4, littleEndian);
  const definitions = parseRosMsgDefinitions(definitionText);
  const root = definitions.find((definition) => !definition.name) || definitions[0];
  return readMessage(cursor, root, definitions);
}

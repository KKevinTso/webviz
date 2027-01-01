// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { concatMsgDefinitions, decodeUtf8 } from "webviz-core/src/encodings/rosMsgText";

type ProtoField = {|
  name: string,
  number: number,
  label: number,
  type: number,
  typeName: string,
|};

type ProtoMessage = {|
  name: string,
  fullName: string,
  fields: ProtoField[],
|};

class ProtoCursor {
  bytes: Uint8Array;
  offset: number;
  view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.offset = 0;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  eof(): boolean {
    return this.offset >= this.bytes.byteLength;
  }

  readVarint(): number {
    let result = 0;
    let shift = 0;
    while (this.offset < this.bytes.byteLength) {
      const byte = this.bytes[this.offset++];
      result += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) {
        return result;
      }
      shift += 7;
    }
    throw new Error("Truncated protobuf varint");
  }

  readBytes(length: number): Uint8Array {
    if (this.offset + length > this.bytes.byteLength) {
      throw new Error("Truncated protobuf bytes");
    }
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  readFixed32(): number {
    if (this.offset + 4 > this.bytes.byteLength) {
      throw new Error("Truncated protobuf fixed32");
    }
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  readFixed64(): number {
    if (this.offset + 8 > this.bytes.byteLength) {
      throw new Error("Truncated protobuf fixed64");
    }
    const low = this.view.getUint32(this.offset, true);
    const high = this.view.getUint32(this.offset + 4, true);
    this.offset += 8;
    return high * 2 ** 32 + low;
  }

  readFloat32(): number {
    if (this.offset + 4 > this.bytes.byteLength) {
      throw new Error("Truncated protobuf float");
    }
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }

  readFloat64(): number {
    if (this.offset + 8 > this.bytes.byteLength) {
      throw new Error("Truncated protobuf double");
    }
    const value = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return value;
  }
}

function skipField(cursor: ProtoCursor, wireType: number) {
  if (wireType === 0) {
    cursor.readVarint();
  } else if (wireType === 1) {
    cursor.readFixed64();
  } else if (wireType === 2) {
    cursor.readBytes(cursor.readVarint());
  } else if (wireType === 5) {
    cursor.readFixed32();
  } else {
    throw new Error(`Unsupported protobuf wire type ${wireType}`);
  }
}

function readLengthDelimited(cursor: ProtoCursor): Uint8Array {
  return cursor.readBytes(cursor.readVarint());
}

function parseFieldDescriptor(bytes: Uint8Array): ProtoField {
  const cursor = new ProtoCursor(bytes);
  const field: ProtoField = { name: "", number: 0, label: 1, type: 0, typeName: "" };
  while (!cursor.eof()) {
    const key = cursor.readVarint();
    const fieldNumber = key >>> 3;
    const wireType = key & 7;
    if (fieldNumber === 1 && wireType === 2) {
      field.name = decodeUtf8(readLengthDelimited(cursor));
    } else if (fieldNumber === 3 && wireType === 0) {
      field.number = cursor.readVarint();
    } else if (fieldNumber === 4 && wireType === 0) {
      field.label = cursor.readVarint();
    } else if (fieldNumber === 5 && wireType === 0) {
      field.type = cursor.readVarint();
    } else if (fieldNumber === 6 && wireType === 2) {
      field.typeName = decodeUtf8(readLengthDelimited(cursor));
    } else {
      skipField(cursor, wireType);
    }
  }
  return field;
}

function parseDescriptor(bytes: Uint8Array, prefix: string, messages: ProtoMessage[]) {
  const cursor = new ProtoCursor(bytes);
  let name = "";
  const nested = [];
  const fields = [];
  while (!cursor.eof()) {
    const key = cursor.readVarint();
    const fieldNumber = key >>> 3;
    const wireType = key & 7;
    if (fieldNumber === 1 && wireType === 2) {
      name = decodeUtf8(readLengthDelimited(cursor));
    } else if (fieldNumber === 2 && wireType === 2) {
      fields.push(parseFieldDescriptor(readLengthDelimited(cursor)));
    } else if (fieldNumber === 3 && wireType === 2) {
      nested.push(readLengthDelimited(cursor));
    } else {
      skipField(cursor, wireType);
    }
  }
  const fullName = prefix ? `${prefix}.${name}` : name;
  messages.push({ name, fullName, fields });
  for (const nestedBytes of nested) {
    parseDescriptor(nestedBytes, fullName, messages);
  }
}

function parseFileDescriptor(bytes: Uint8Array, messages: ProtoMessage[]) {
  const cursor = new ProtoCursor(bytes);
  let pkg = "";
  const rawMessages = [];
  while (!cursor.eof()) {
    const key = cursor.readVarint();
    const fieldNumber = key >>> 3;
    const wireType = key & 7;
    if (fieldNumber === 2 && wireType === 2) {
      pkg = decodeUtf8(readLengthDelimited(cursor));
    } else if (fieldNumber === 4 && wireType === 2) {
      rawMessages.push(readLengthDelimited(cursor));
    } else {
      skipField(cursor, wireType);
    }
  }
  for (const messageBytes of rawMessages) {
    parseDescriptor(messageBytes, pkg, messages);
  }
}

export function parseFileDescriptorSet(bytes: Uint8Array): Map<string, ProtoMessage> {
  const cursor = new ProtoCursor(bytes);
  const messages: ProtoMessage[] = [];
  while (!cursor.eof()) {
    const key = cursor.readVarint();
    const fieldNumber = key >>> 3;
    const wireType = key & 7;
    if (fieldNumber === 1 && wireType === 2) {
      parseFileDescriptor(readLengthDelimited(cursor), messages);
    } else {
      skipField(cursor, wireType);
    }
  }
  const byName = new Map();
  for (const message of messages) {
    byName.set(message.fullName, message);
    byName.set(`.${message.fullName}`, message);
    byName.set(message.name, message);
  }
  return byName;
}

function protoTypeToRos(field: ProtoField, _messages: Map<string, ProtoMessage>): string {
  switch (field.type) {
    case 1:
    case 2:
      return "float64";
    case 3:
    case 4:
    case 5:
    case 6:
    case 7:
    case 13:
    case 15:
    case 16:
    case 17:
    case 18:
      return "int64";
    case 8:
      return "bool";
    case 9:
      return "string";
    case 12:
      return "uint8[]";
    case 14:
      return "int32";
    case 11: {
      const typeName = field.typeName.replace(/^\./, "");
      if (typeName === "google.protobuf.Timestamp" || typeName === "google.protobuf.Duration") {
        return "time";
      }
      return sanitizeTypeName(typeName);
    }
    default:
      return "string";
  }
}

function sanitizeTypeName(name: string): string {
  return `protobuf/${name.replace(/^\./, "").replace(/\./g, "_")}`;
}

function defaultValue(field: ProtoField, messages: Map<string, ProtoMessage>): any {
  if (field.label === 3) {
    return [];
  }
  const rosType = protoTypeToRos(field, messages);
  if (rosType === "bool") {
    return false;
  }
  if (rosType === "string") {
    return "";
  }
  if (rosType === "uint8[]") {
    return [];
  }
  if (rosType === "time") {
    return { sec: 0, nsec: 0 };
  }
  if (rosType === "float64" || rosType === "int64" || rosType === "int32") {
    return 0;
  }
  return {};
}

function decodeScalar(
  cursor: ProtoCursor,
  field: ProtoField,
  wireType: number,
  messages: Map<string, ProtoMessage>
): any {
  switch (field.type) {
    case 1:
      return cursor.readFloat64();
    case 2:
      return cursor.readFloat32();
    case 3:
    case 4:
    case 16:
    case 18:
      return cursor.readVarint();
    case 5:
    case 15:
    case 17: {
      const value = cursor.readVarint();
      return value > 0x7fffffff ? value - 2 ** 32 : value;
    }
    case 6:
    case 7:
      return cursor.readFixed64();
    case 8:
      return cursor.readVarint() !== 0;
    case 9:
      return decodeUtf8(readLengthDelimited(cursor));
    case 12:
      return Array.from(readLengthDelimited(cursor));
    case 13:
    case 14:
      return cursor.readVarint();
    case 11: {
      const nestedBytes = readLengthDelimited(cursor);
      const typeName = field.typeName.replace(/^\./, "");
      if (typeName === "google.protobuf.Timestamp" || typeName === "google.protobuf.Duration") {
        const nested = decodeProtobufMessage(nestedBytes, typeName, messages);
        return { sec: nested.seconds || nested.sec || 0, nsec: nested.nanos || nested.nsec || 0 };
      }
      return decodeProtobufMessage(nestedBytes, typeName, messages);
    }
    default:
      skipField(cursor, wireType);
      return undefined;
  }
}

function decodeFieldValue(
  cursor: ProtoCursor,
  field: ProtoField,
  wireType: number,
  messages: Map<string, ProtoMessage>
): any {
  return decodeScalar(cursor, field, wireType, messages);
}

export function decodeProtobufMessage(bytes: Uint8Array, schemaName: string, messages: Map<string, ProtoMessage>): any {
  const descriptor =
    messages.get(schemaName) || messages.get(schemaName.replace(/^\./, "")) || messages.get(`.${schemaName}`);
  if (!descriptor) {
    throw new Error(`Protobuf schema ${schemaName} was not found in the FileDescriptorSet`);
  }
  const fieldsByNumber = new Map(descriptor.fields.map((field) => [field.number, field]));
  const message = {};
  for (const field of descriptor.fields) {
    message[field.name] = defaultValue(field, messages);
  }
  const cursor = new ProtoCursor(bytes);
  while (!cursor.eof()) {
    const key = cursor.readVarint();
    const fieldNumber = key >>> 3;
    const wireType = key & 7;
    const field = fieldsByNumber.get(fieldNumber);
    if (!field) {
      skipField(cursor, wireType);
      continue;
    }
    if (field.label === 3 && wireType === 2 && field.type !== 9 && field.type !== 11 && field.type !== 12) {
      const packed = new ProtoCursor(readLengthDelimited(cursor));
      const values = [];
      while (!packed.eof()) {
        values.push(
          decodeFieldValue(packed, field, field.type === 1 || field.type === 6 || field.type === 7 ? 1 : 0, messages)
        );
      }
      message[field.name] = (message[field.name] || []).concat(values);
      continue;
    }
    const value = decodeFieldValue(cursor, field, wireType, messages);
    if (field.label === 3) {
      message[field.name] = (message[field.name] || []).concat([value]);
    } else {
      message[field.name] = value;
    }
  }
  return message;
}

function messageToFields(descriptor: ProtoMessage, messages: Map<string, ProtoMessage>): string {
  return descriptor.fields
    .map((field) => {
      const rosType = protoTypeToRos(field, messages);
      const array = field.label === 3 && rosType !== "uint8[]" ? "[]" : "";
      return `${rosType}${array} ${field.name}`;
    })
    .join("\n");
}

export function protobufSchemaToMsgDefinition(schemaName: string, schemaData: Uint8Array): string {
  const messages = parseFileDescriptorSet(schemaData);
  const root =
    messages.get(schemaName) || messages.get(schemaName.replace(/^\./, "")) || Array.from(messages.values())[0];
  if (!root) {
    throw new Error("Protobuf FileDescriptorSet contained no messages");
  }
  const nested = [];
  const seen = new Set([root.fullName, "google.protobuf.Timestamp", "google.protobuf.Duration"]);
  const visit = (descriptor: ProtoMessage) => {
    for (const field of descriptor.fields) {
      if (field.type !== 11) {
        continue;
      }
      const typeName = field.typeName.replace(/^\./, "");
      if (seen.has(typeName)) {
        continue;
      }
      const nestedDescriptor = messages.get(typeName);
      if (!nestedDescriptor) {
        continue;
      }
      seen.add(typeName);
      nested.push({ name: sanitizeTypeName(typeName), fields: messageToFields(nestedDescriptor, messages) });
      visit(nestedDescriptor);
    }
  };
  visit(root);
  return concatMsgDefinitions(messageToFields(root, messages) || "string dummy", nested);
}

export function decodeProtobuf(bytes: Uint8Array, schemaName: string, schemaData: Uint8Array): any {
  return decodeProtobufMessage(bytes, schemaName, parseFileDescriptorSet(schemaData));
}

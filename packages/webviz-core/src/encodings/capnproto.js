// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { concatMsgDefinitions, decodeUtf8 } from "webviz-core/src/encodings/rosMsgText";

// Public Foxglove / Cap'n Proto limits:
// - C++ traversal default 64 MiB and pointer depth 64 (encoding spec)
// - Foxglove: a list with more than about two million items can exceed the decode limit
export const CAPNP_TRAVERSAL_LIMIT_BYTES = 64 * 1024 * 1024;
export const CAPNP_POINTER_DEPTH_LIMIT = 64;
export const CAPNP_LIST_ITEM_LIMIT = 2000000;

const NODE_STRUCT = 1;
const NODE_ENUM = 2;
const NODE_INTERFACE = 3;

const FIELD_SLOT = 0;
const FIELD_GROUP = 1;
const NO_DISCRIMINANT = 0xffff;

const TYPE_VOID = 0;
const TYPE_BOOL = 1;
const TYPE_INT8 = 2;
const TYPE_INT16 = 3;
const TYPE_INT32 = 4;
const TYPE_INT64 = 5;
const TYPE_UINT8 = 6;
const TYPE_UINT16 = 7;
const TYPE_UINT32 = 8;
const TYPE_UINT64 = 9;
const TYPE_FLOAT32 = 10;
const TYPE_FLOAT64 = 11;
const TYPE_TEXT = 12;
const TYPE_DATA = 13;
const TYPE_LIST = 14;
const TYPE_ENUM = 15;
const TYPE_STRUCT = 16;
const TYPE_INTERFACE = 17;
const TYPE_ANY_POINTER = 18;

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

type CapnpType = {|
  which: number,
  elementType: ?CapnpType,
  typeId: string,
|};

type CapnpField = {|
  name: string,
  discriminantValue: number,
  which: number,
  offset: number,
  type: ?CapnpType,
  defaultValue: ?any,
  groupTypeId: string,
|};

type CapnpNode = {|
  id: string,
  displayName: string,
  which: number,
  dataWordCount: number,
  pointerCount: number,
  isGroup: boolean,
  discriminantCount: number,
  discriminantOffset: number,
  fields: CapnpField[],
  enumerants: string[],
|};

type CapnpSchema = {|
  nodesById: Map<string, CapnpNode>,
  root: CapnpNode,
|};

type Pointer = {|
  segment: number,
  word: number,
  kind: "struct" | "list",
  dataWords: number,
  pointerCount: number,
  listSize: number,
  listElement: number,
  bytes: number,
|};

class CapnpMessage {
  segments: Uint8Array[];
  views: DataView[];
  traversal: number;
  depth: number;

  constructor(bytes: Uint8Array) {
    this.segments = parseStream(bytes);
    this.views = this.segments.map((segment) => new DataView(segment.buffer, segment.byteOffset, segment.byteLength));
    this.traversal = 0;
    this.depth = 0;
  }

  view(segment: number): DataView {
    if (segment < 0 || segment >= this.views.length) {
      throw new Error("Cap'n Proto segment index is out of range");
    }
    return this.views[segment];
  }

  need(segment: number, byteOffset: number, size: number) {
    const data = this.segments[segment];
    if (!data || byteOffset < 0 || byteOffset + size > data.byteLength) {
      throw new Error("Cap'n Proto pointer is outside its segment");
    }
  }

  addTraversal(bytes: number) {
    this.traversal += Math.max(bytes, 8);
    if (this.traversal > CAPNP_TRAVERSAL_LIMIT_BYTES) {
      throw new Error("Cap'n Proto message exceeds the decode size limit");
    }
  }
}

function parseStream(bytes: Uint8Array): Uint8Array[] {
  if (bytes.byteLength < 8) {
    throw new Error("Cap'n Proto message is too small for stream framing");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const segmentCount = view.getUint32(0, true) + 1;
  if (segmentCount < 1 || segmentCount > 512) {
    throw new Error("Cap'n Proto segment count is invalid");
  }
  const tableBytes = 4 + segmentCount * 4;
  const padded = tableBytes + (tableBytes % 8 === 0 ? 0 : 4);
  if (bytes.byteLength < padded) {
    throw new Error("Cap'n Proto segment table is truncated");
  }
  const sizes = [];
  let total = 0;
  for (let i = 0; i < segmentCount; i++) {
    const words = view.getUint32(4 + i * 4, true);
    sizes.push(words);
    total += words * 8;
  }
  if (padded + total > bytes.byteLength) {
    throw new Error("Cap'n Proto segment contents are truncated");
  }
  const segments = [];
  let offset = padded;
  for (const words of sizes) {
    segments.push(bytes.subarray(offset, offset + words * 8));
    offset += words * 8;
  }
  return segments;
}

function signedOffset(wordLow: number): number {
  let offset = wordLow >>> 2;
  if (offset & 0x20000000) {
    offset -= 0x40000000;
  }
  return offset;
}

function readWord(msg: CapnpMessage, segment: number, word: number): { low: number, high: number } {
  const byteOffset = word * 8;
  msg.need(segment, byteOffset, 8);
  const view = msg.view(segment);
  return { low: view.getUint32(byteOffset, true), high: view.getUint32(byteOffset + 4, true) };
}

function followPointer(msg: CapnpMessage, segment: number, word: number, depth: number): ?Pointer {
  if (depth > CAPNP_POINTER_DEPTH_LIMIT) {
    throw new Error("Cap'n Proto message exceeds the pointer depth limit");
  }
  const pointer = readWord(msg, segment, word);
  if (pointer.low === 0 && pointer.high === 0) {
    return null;
  }
  const kind = pointer.low & 3;
  if (kind === 0) {
    const offset = signedOffset(pointer.low);
    const dataWords = pointer.high & 0xffff;
    const pointerCount = pointer.high >>> 16;
    const target = word + 1 + offset;
    const bytes = (dataWords + pointerCount) * 8;
    msg.need(segment, target * 8, bytes);
    msg.addTraversal(bytes);
    return {
      segment,
      word: target,
      kind: "struct",
      dataWords,
      pointerCount,
      listSize: 0,
      listElement: 0,
      bytes,
    };
  }
  if (kind === 1) {
    const offset = signedOffset(pointer.low);
    // List pointer: A and B fill the low 32 bits; C (element size) and D start in the high 32 bits.
    const elementCode = pointer.high & 7;
    const count = pointer.high >>> 3;
    const target = word + 1 + offset;
    if (elementCode === 7) {
      const tag = readWord(msg, segment, target);
      const elements = (tag.low >>> 2) & 0x3fffffff;
      const dataWords = tag.high & 0xffff;
      const pointerCount = tag.high >>> 16;
      const words = count;
      if (elements > CAPNP_LIST_ITEM_LIMIT) {
        throw new Error("Cap'n Proto list exceeds the decode item limit");
      }
      msg.need(segment, target * 8, (1 + words) * 8);
      msg.addTraversal(Math.max(elements, 1) * Math.max((dataWords + pointerCount) * 8, 8));
      return {
        segment,
        word: target + 1,
        kind: "list",
        dataWords,
        pointerCount,
        listSize: elements,
        listElement: 7,
        bytes: words * 8,
      };
    }
    if (count > CAPNP_LIST_ITEM_LIMIT) {
      throw new Error("Cap'n Proto list exceeds the decode item limit");
    }
    const bytes = listByteLength(elementCode, count);
    msg.need(segment, target * 8, Math.ceil(bytes / 8) * 8);
    msg.addTraversal(elementCode === 0 ? count * 8 : bytes);
    return {
      segment,
      word: target,
      kind: "list",
      dataWords: 0,
      pointerCount: 0,
      listSize: count,
      listElement: elementCode,
      bytes,
    };
  }
  if (kind === 2) {
    const doubleFar = (pointer.low & 4) !== 0;
    const landing = pointer.low >>> 3;
    const targetSegment = pointer.high;
    if (!doubleFar) {
      return followPointer(msg, targetSegment, landing, depth + 1);
    }
    const far = readWord(msg, targetSegment, landing);
    if ((far.low & 3) !== 2) {
      throw new Error("Cap'n Proto double-far landing pad is invalid");
    }
    const contentSegment = far.high;
    const contentWord = far.low >>> 3;
    const tag = readWord(msg, targetSegment, landing + 1);
    const tagKind = tag.low & 3;
    if (tagKind === 0) {
      const dataWords = tag.high & 0xffff;
      const pointerCount = tag.high >>> 16;
      const bytes = (dataWords + pointerCount) * 8;
      msg.need(contentSegment, contentWord * 8, bytes);
      msg.addTraversal(bytes);
      return {
        segment: contentSegment,
        word: contentWord,
        kind: "struct",
        dataWords,
        pointerCount,
        listSize: 0,
        listElement: 0,
        bytes,
      };
    }
    throw new Error("Cap'n Proto double-far list tags are not supported");
  }
  throw new Error("Cap'n Proto capability pointers cannot be decoded");
}

function listByteLength(elementCode: number, count: number): number {
  switch (elementCode) {
    case 0:
      return 0;
    case 1:
      return Math.ceil(count / 8);
    case 2:
      return count;
    case 3:
      return count * 2;
    case 4:
      return count * 4;
    case 5:
    case 6:
      return count * 8;
    default:
      return 0;
  }
}

function rootStruct(msg: CapnpMessage): Pointer {
  const pointer = followPointer(msg, 0, 0, 1);
  if (!pointer || pointer.kind !== "struct") {
    throw new Error("Cap'n Proto message root is not a struct");
  }
  return pointer;
}

function dataView(msg: CapnpMessage, structPointer: Pointer): DataView {
  return msg.view(structPointer.segment);
}

function structDataOffset(structPointer: Pointer): number {
  return structPointer.word * 8;
}

function readBool(msg: CapnpMessage, structPointer: Pointer, bitOffset: number, defaultValue: boolean): boolean {
  if (bitOffset >= structPointer.dataWords * 64) {
    return defaultValue;
  }
  const byte = dataView(msg, structPointer).getUint8(structDataOffset(structPointer) + (bitOffset >> 3));
  const value = (byte & (1 << (bitOffset & 7))) !== 0;
  return defaultValue ? !value : value;
}

function readInt(
  msg: CapnpMessage,
  structPointer: Pointer,
  byteOffset: number,
  size: number,
  signed: boolean,
  defaultBytes: ?Uint8Array
): number {
  if (byteOffset + size > structPointer.dataWords * 8) {
    return defaultBytes ? bytesToNumber(defaultBytes, signed) : 0;
  }
  const start = structDataOffset(structPointer) + byteOffset;
  msg.need(structPointer.segment, start, size);
  const raw = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const stored = msg.segments[structPointer.segment][start + i];
    raw[i] = defaultBytes ? stored ^ defaultBytes[i] : stored;
  }
  return bytesToNumber(raw, signed);
}

function bytesToNumber(bytes: Uint8Array, signed: boolean): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength === 1) {
    return signed ? view.getInt8(0) : view.getUint8(0);
  }
  if (bytes.byteLength === 2) {
    return signed ? view.getInt16(0, true) : view.getUint16(0, true);
  }
  if (bytes.byteLength === 4) {
    return signed ? view.getInt32(0, true) : view.getUint32(0, true);
  }
  const value = signed ? view.getBigInt64(0, true) : view.getBigUint64(0, true);
  if (value > BigInt(MAX_SAFE)) {
    return MAX_SAFE;
  }
  if (value < BigInt(-MAX_SAFE)) {
    return -MAX_SAFE;
  }
  return Number(value);
}

function numberToBytes(value: number, size: number, float: boolean): Uint8Array {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  if (float && size === 4) {
    view.setFloat32(0, value, true);
  } else if (float && size === 8) {
    view.setFloat64(0, value, true);
  } else if (size === 1) {
    view.setUint8(0, value);
  } else if (size === 2) {
    view.setUint16(0, value, true);
  } else if (size === 4) {
    view.setUint32(0, value >>> 0, true);
  } else {
    view.setBigUint64(0, BigInt(value), true);
  }
  return bytes;
}

function readFloat(
  msg: CapnpMessage,
  structPointer: Pointer,
  byteOffset: number,
  size: number,
  defaultValue: number
): number {
  if (byteOffset + size > structPointer.dataWords * 8) {
    return defaultValue;
  }
  const start = structDataOffset(structPointer) + byteOffset;
  const stored = new Uint8Array(size);
  const def = numberToBytes(defaultValue, size, true);
  for (let i = 0; i < size; i++) {
    stored[i] = msg.segments[structPointer.segment][start + i] ^ def[i];
  }
  const view = new DataView(stored.buffer);
  return size === 4 ? view.getFloat32(0, true) : view.getFloat64(0, true);
}

function pointerWord(structPointer: Pointer, index: number): ?number {
  if (index >= structPointer.pointerCount) {
    return null;
  }
  return structPointer.word + structPointer.dataWords + index;
}

function readText(msg: CapnpMessage, structPointer: Pointer, index: number, depth: number, fallback: string): string {
  const word = pointerWord(structPointer, index);
  if (word == null) {
    return fallback;
  }
  const pointer = followPointer(msg, structPointer.segment, word, depth);
  if (!pointer) {
    return fallback;
  }
  if (pointer.kind !== "list" || (pointer.listElement !== 2 && pointer.listElement !== 7)) {
    throw new Error("Cap'n Proto text field is not a byte list");
  }
  const length = Math.max(pointer.listSize - 1, 0);
  const start = pointer.word * 8;
  msg.need(pointer.segment, start, length);
  return decodeUtf8(msg.segments[pointer.segment].subarray(start, start + length));
}

function readData(msg: CapnpMessage, structPointer: Pointer, index: number, depth: number): number[] {
  const word = pointerWord(structPointer, index);
  if (word == null) {
    return [];
  }
  const pointer = followPointer(msg, structPointer.segment, word, depth);
  if (!pointer) {
    return [];
  }
  const start = pointer.word * 8;
  msg.need(pointer.segment, start, pointer.listSize);
  return Array.from(msg.segments[pointer.segment].subarray(start, start + pointer.listSize));
}

function idKey(msg: CapnpMessage, structPointer: Pointer, byteOffset: number): string {
  const start = structDataOffset(structPointer) + byteOffset;
  msg.need(structPointer.segment, start, 8);
  const view = msg.view(structPointer.segment);
  const low = view.getUint32(start, true);
  const high = view.getUint32(start + 4, true);
  return `${high.toString(16).padStart(8, "0")}${low.toString(16).padStart(8, "0")}`;
}

// Compiled schema.capnp offsets from the public schema, as emitted by capnpc.
// Node: 5 data words, 6 pointers. Field: 3/4. Type: 3/1. Value: 2/1.
function parseSchemaNodes(schemaBytes: Uint8Array): Map<string, CapnpNode> {
  const msg = new CapnpMessage(schemaBytes);
  const root = rootStruct(msg);
  const nodesWord = pointerWord(root, 0);
  if (nodesWord == null) {
    throw new Error("Cap'n Proto schema has no nodes list");
  }
  const list = followPointer(msg, root.segment, nodesWord, 1);
  if (!list || list.kind !== "list") {
    throw new Error("Cap'n Proto schema nodes list is missing");
  }
  const nodes = new Map();
  for (let i = 0; i < list.listSize; i++) {
    const nodePointer = structElement(msg, list, i);
    const node = readNode(msg, nodePointer);
    nodes.set(node.id, node);
  }
  return nodes;
}

function structElement(msg: CapnpMessage, list: Pointer, index: number): Pointer {
  if (list.listElement === 7) {
    const stride = list.dataWords + list.pointerCount;
    const word = list.word + index * stride;
    const bytes = stride * 8;
    msg.need(list.segment, word * 8, bytes);
    return {
      segment: list.segment,
      word,
      kind: "struct",
      dataWords: list.dataWords,
      pointerCount: list.pointerCount,
      listSize: 0,
      listElement: 0,
      bytes,
    };
  }
  // Evolution path: a list of pointers.
  if (list.listElement === 6) {
    const pointer = followPointer(msg, list.segment, list.word + index, 2);
    if (!pointer || pointer.kind !== "struct") {
      throw new Error("Cap'n Proto struct list element is missing");
    }
    return pointer;
  }
  throw new Error("Cap'n Proto schema list is not a struct list");
}

function readNode(msg: CapnpMessage, pointer: Pointer): CapnpNode {
  const which = readInt(msg, pointer, 12, 2, false, null);
  const fields = [];
  const enumerants = [];
  if (which === NODE_STRUCT) {
    const fieldsWord = pointerWord(pointer, 3);
    if (fieldsWord != null) {
      const list = followPointer(msg, pointer.segment, fieldsWord, 2);
      if (list) {
        for (let i = 0; i < list.listSize; i++) {
          fields.push(readField(msg, structElement(msg, list, i)));
        }
      }
    }
  } else if (which === NODE_ENUM) {
    const enumWord = pointerWord(pointer, 3);
    if (enumWord != null) {
      const list = followPointer(msg, pointer.segment, enumWord, 2);
      if (list) {
        for (let i = 0; i < list.listSize; i++) {
          const enumerant = structElement(msg, list, i);
          enumerants.push(readText(msg, enumerant, 0, 3, ""));
        }
      }
    }
  }
  return {
    id: idKey(msg, pointer, 0),
    displayName: readText(msg, pointer, 0, 2, ""),
    which,
    dataWordCount: which === NODE_STRUCT ? readInt(msg, pointer, 14, 2, false, null) : 0,
    pointerCount: which === NODE_STRUCT ? readInt(msg, pointer, 24, 2, false, null) : 0,
    isGroup: which === NODE_STRUCT ? readBool(msg, pointer, 224, false) : false,
    discriminantCount: which === NODE_STRUCT ? readInt(msg, pointer, 30, 2, false, null) : 0,
    discriminantOffset: which === NODE_STRUCT ? readInt(msg, pointer, 32, 4, false, null) : 0,
    fields,
    enumerants,
  };
}

function readField(msg: CapnpMessage, pointer: Pointer): CapnpField {
  const stored = readInt(msg, pointer, 2, 2, false, null);
  const discriminantValue = stored ^ NO_DISCRIMINANT;
  const which = readInt(msg, pointer, 8, 2, false, null);
  let type = null;
  let defaultValue = null;
  let offset = 0;
  let groupTypeId = "";
  if (which === FIELD_SLOT) {
    offset = readInt(msg, pointer, 4, 4, false, null);
    const typeWord = pointerWord(pointer, 2);
    if (typeWord != null) {
      const typePointer = followPointer(msg, pointer.segment, typeWord, 3);
      if (typePointer) {
        type = readType(msg, typePointer);
      }
    }
    const defaultWord = pointerWord(pointer, 3);
    if (defaultWord != null) {
      const defaultPointer = followPointer(msg, pointer.segment, defaultWord, 3);
      if (defaultPointer) {
        defaultValue = readSchemaValue(msg, defaultPointer);
      }
    }
  } else if (which === FIELD_GROUP) {
    groupTypeId = idKey(msg, pointer, 16);
  }
  return {
    name: readText(msg, pointer, 0, 3, ""),
    discriminantValue,
    which,
    offset,
    type,
    defaultValue,
    groupTypeId,
  };
}

function readType(msg: CapnpMessage, pointer: Pointer): CapnpType {
  const which = readInt(msg, pointer, 0, 2, false, null);
  let elementType = null;
  let typeId = "";
  if (which === TYPE_LIST) {
    const elementWord = pointerWord(pointer, 0);
    if (elementWord != null) {
      const elementPointer = followPointer(msg, pointer.segment, elementWord, 4);
      if (elementPointer) {
        elementType = readType(msg, elementPointer);
      }
    }
  } else if (which === TYPE_ENUM || which === TYPE_STRUCT || which === TYPE_INTERFACE) {
    typeId = idKey(msg, pointer, 8);
  }
  return { which, elementType, typeId };
}

function readSchemaValue(msg: CapnpMessage, pointer: Pointer): any {
  const which = readInt(msg, pointer, 0, 2, false, null);
  switch (which) {
    case TYPE_BOOL:
      return readBool(msg, pointer, 16, false);
    case TYPE_INT8:
      return readInt(msg, pointer, 2, 1, true, null);
    case TYPE_UINT8:
      return readInt(msg, pointer, 2, 1, false, null);
    case TYPE_INT16:
    case TYPE_UINT16:
    case TYPE_ENUM:
      return readInt(msg, pointer, 2, 2, which === TYPE_INT16, null);
    case TYPE_INT32:
    case TYPE_UINT32:
      return readInt(msg, pointer, 4, 4, which === TYPE_INT32, null);
    case TYPE_FLOAT32:
      return readFloat(msg, pointer, 4, 4, 0);
    case TYPE_INT64:
    case TYPE_UINT64:
      return readInt(msg, pointer, 8, 8, which === TYPE_INT64, null);
    case TYPE_FLOAT64:
      return readFloat(msg, pointer, 8, 8, 0);
    case TYPE_TEXT:
      return readText(msg, pointer, 0, 4, "");
    case TYPE_DATA:
      return readData(msg, pointer, 0, 4);
    default:
      return null;
  }
}

function findRoot(nodes: Map<string, CapnpNode>, schemaName: string): CapnpNode {
  const matches = [];
  for (const node of nodes.values()) {
    if (node.which === NODE_STRUCT && !node.isGroup && node.displayName === schemaName) {
      matches.push(node);
    }
  }
  if (matches.length !== 1) {
    throw new Error(`Cap'n Proto schema name ${schemaName} must match exactly one root struct displayName`);
  }
  return matches[0];
}

function reachableProblem(schema: CapnpSchema, node: CapnpNode, seen: Set<string>): ?string {
  if (seen.has(node.id)) {
    return null;
  }
  seen.add(node.id);
  if (node.which === NODE_INTERFACE) {
    return "root struct can reach an interface field";
  }
  for (const field of node.fields) {
    if (field.which === FIELD_GROUP) {
      const group = schema.nodesById.get(field.groupTypeId);
      if (group) {
        const problem = reachableProblem(schema, group, seen);
        if (problem) {
          return problem;
        }
      }
      continue;
    }
    if (!field.type) {
      continue;
    }
    const problem = typeProblem(schema, field.type, seen);
    if (problem) {
      return problem;
    }
  }
  return null;
}

function typeProblem(schema: CapnpSchema, type: CapnpType, seen: Set<string>): ?string {
  if (type.which === TYPE_INTERFACE) {
    return "root struct can reach an interface field";
  }
  if (type.which === TYPE_ANY_POINTER) {
    return "root struct can reach an unresolved AnyPointer field";
  }
  if (type.which === TYPE_LIST && type.elementType) {
    return typeProblem(schema, type.elementType, seen);
  }
  if (type.which === TYPE_STRUCT || type.which === TYPE_ENUM) {
    const node = schema.nodesById.get(type.typeId);
    if (!node) {
      return type.which === TYPE_STRUCT ? "root struct can reach an unresolved struct field" : null;
    }
    if (node.which === NODE_STRUCT) {
      return reachableProblem(schema, node, seen);
    }
  }
  return null;
}

function measureDefaults(schemaBytes: Uint8Array) {
  // Re-parse so pointer defaults count against the same traversal budget used at playback.
  const msg = new CapnpMessage(schemaBytes);
  rootStruct(msg);
  if (msg.traversal > CAPNP_TRAVERSAL_LIMIT_BYTES) {
    throw new Error("Cap'n Proto schema pointer defaults exceed the decode size limit");
  }
}

export function loadCapnpSchema(schemaName: string, schemaData: Uint8Array): CapnpSchema {
  const nodesById = parseSchemaNodes(schemaData);
  const root = findRoot(nodesById, schemaName);
  const schema = { nodesById, root };
  const problem = reachableProblem(schema, root, new Set());
  if (problem) {
    throw new Error(`Cap'n Proto channel cannot be loaded: ${problem}`);
  }
  measureDefaults(schemaData);
  return schema;
}

function sanitizeTypeName(name: string): string {
  return `capnproto/${name.replace(/[^A-Za-z0-9_]/g, "_")}`;
}

function rosType(
  schema: CapnpSchema,
  type: ?CapnpType,
  nested: Array<{ name: string, fields: string }>,
  seen: Set<string>
): string {
  if (!type) {
    return "string";
  }
  switch (type.which) {
    case TYPE_BOOL:
      return "bool";
    case TYPE_INT8:
    case TYPE_INT16:
    case TYPE_INT32:
    case TYPE_INT64:
      return "int64";
    case TYPE_UINT8:
    case TYPE_UINT16:
    case TYPE_UINT32:
    case TYPE_UINT64:
      return "uint64";
    case TYPE_FLOAT32:
      return "float32";
    case TYPE_FLOAT64:
      return "float64";
    case TYPE_TEXT:
    case TYPE_ENUM:
      return "string";
    case TYPE_DATA:
      return "uint8[]";
    case TYPE_LIST: {
      const element = rosType(schema, type.elementType, nested, seen);
      return element.endsWith("[]") ? "string[]" : `${element}[]`;
    }
    case TYPE_STRUCT: {
      const node = schema.nodesById.get(type.typeId);
      if (!node) {
        return "string";
      }
      collectNode(schema, node, nested, seen);
      return sanitizeTypeName(node.displayName);
    }
    default:
      return "string";
  }
}

function nodeFields(
  schema: CapnpSchema,
  node: CapnpNode,
  nested: Array<{ name: string, fields: string }>,
  seen: Set<string>
): string {
  const lines = [];
  if (node.discriminantCount > 0) {
    lines.push("uint16 which");
  }
  for (const field of node.fields) {
    if (field.which === FIELD_GROUP) {
      const group = schema.nodesById.get(field.groupTypeId);
      if (group) {
        collectNode(schema, group, nested, seen);
        lines.push(`${sanitizeTypeName(group.displayName)} ${field.name}`);
      }
      continue;
    }
    lines.push(`${rosType(schema, field.type, nested, seen)} ${field.name}`);
  }
  return lines.join("\n");
}

function collectNode(
  schema: CapnpSchema,
  node: CapnpNode,
  nested: Array<{ name: string, fields: string }>,
  seen: Set<string>
) {
  if (seen.has(node.id)) {
    return;
  }
  seen.add(node.id);
  nested.push({ name: sanitizeTypeName(node.displayName), fields: nodeFields(schema, node, nested, seen) });
}

export function capnpSchemaToMsgDefinition(schemaName: string, schemaData: Uint8Array): string {
  const schema = loadCapnpSchema(schemaName, schemaData);
  const nested = [];
  const seen = new Set([schema.root.id]);
  return concatMsgDefinitions(nodeFields(schema, schema.root, nested, seen) || "string dummy", nested);
}

function defaultFor(type: ?CapnpType, explicit: any): any {
  if (explicit != null && explicit !== "") {
    return explicit;
  }
  if (!type) {
    return "";
  }
  if (type.which === TYPE_BOOL) {
    return false;
  }
  if (type.which === TYPE_TEXT || type.which === TYPE_ENUM) {
    return explicit || "";
  }
  if (type.which === TYPE_DATA || type.which === TYPE_LIST) {
    return [];
  }
  if (type.which === TYPE_STRUCT) {
    return {};
  }
  if (type.which === TYPE_FLOAT32 || type.which === TYPE_FLOAT64) {
    return explicit || 0;
  }
  return explicit || 0;
}

function primitiveSize(which: number): number {
  switch (which) {
    case TYPE_BOOL:
      return 0;
    case TYPE_INT8:
    case TYPE_UINT8:
      return 1;
    case TYPE_INT16:
    case TYPE_UINT16:
    case TYPE_ENUM:
      return 2;
    case TYPE_INT32:
    case TYPE_UINT32:
    case TYPE_FLOAT32:
      return 4;
    case TYPE_INT64:
    case TYPE_UINT64:
    case TYPE_FLOAT64:
      return 8;
    default:
      return 0;
  }
}

function isPointerType(which: number): boolean {
  return (
    which === TYPE_TEXT ||
    which === TYPE_DATA ||
    which === TYPE_LIST ||
    which === TYPE_STRUCT ||
    which === TYPE_ANY_POINTER ||
    which === TYPE_INTERFACE
  );
}

function decodeStructValue(
  msg: CapnpMessage,
  schema: CapnpSchema,
  pointer: Pointer,
  node: CapnpNode,
  depth: number
): any {
  const message = {};
  let discriminant = 0;
  if (node.discriminantCount > 0) {
    discriminant = readInt(msg, pointer, node.discriminantOffset * 2, 2, false, null);
    message.which = discriminant;
  }
  for (const field of node.fields) {
    if (field.discriminantValue !== NO_DISCRIMINANT && field.discriminantValue !== discriminant) {
      continue;
    }
    if (field.which === FIELD_GROUP) {
      const group = schema.nodesById.get(field.groupTypeId);
      message[field.name] = group ? decodeStructValue(msg, schema, pointer, group, depth) : {};
      continue;
    }
    message[field.name] = decodeField(msg, schema, pointer, field, depth);
  }
  // Keep inactive union fields present so the ROS definition stays stable.
  for (const field of node.fields) {
    if (message[field.name] === undefined) {
      message[field.name] = field.which === FIELD_GROUP ? {} : defaultFor(field.type, field.defaultValue);
    }
  }
  return message;
}

function decodeField(msg: CapnpMessage, schema: CapnpSchema, pointer: Pointer, field: CapnpField, depth: number): any {
  const type = field.type;
  if (!type) {
    return "";
  }
  if (!isPointerType(type.which)) {
    const value = decodePrimitive(msg, pointer, field, type);
    return type.which === TYPE_ENUM ? enumLabel(schema, type, Number(value)) : value;
  }
  const word = pointerWord(pointer, field.offset);
  if (word == null) {
    return defaultFor(type, field.defaultValue);
  }
  const target = followPointer(msg, pointer.segment, word, depth + 1);
  if (!target) {
    return defaultFor(type, field.defaultValue);
  }
  return decodePointerValue(msg, schema, target, type, depth + 1);
}

function decodePrimitive(msg: CapnpMessage, pointer: Pointer, field: CapnpField, type: CapnpType): any {
  const fallback = defaultFor(type, field.defaultValue);
  if (type.which === TYPE_VOID) {
    return 0;
  }
  if (type.which === TYPE_BOOL) {
    return readBool(msg, pointer, field.offset, Boolean(field.defaultValue));
  }
  if (type.which === TYPE_FLOAT32) {
    return readFloat(msg, pointer, field.offset * 4, 4, Number(fallback) || 0);
  }
  if (type.which === TYPE_FLOAT64) {
    return readFloat(msg, pointer, field.offset * 8, 8, Number(fallback) || 0);
  }
  const size = primitiveSize(type.which);
  const signed =
    type.which === TYPE_INT8 || type.which === TYPE_INT16 || type.which === TYPE_INT32 || type.which === TYPE_INT64;
  const defaultBytes = field.defaultValue != null ? numberToBytes(Number(field.defaultValue) || 0, size, false) : null;
  const value = readInt(msg, pointer, field.offset * size, size, signed, defaultBytes);
  return value;
}

function enumLabel(schema: CapnpSchema, type: CapnpType, value: number): string {
  const node = schema.nodesById.get(type.typeId);
  if (node && node.enumerants[value]) {
    return node.enumerants[value];
  }
  return String(value);
}

function decodePointerValue(
  msg: CapnpMessage,
  schema: CapnpSchema,
  pointer: Pointer,
  type: CapnpType,
  depth: number
): any {
  if (type.which === TYPE_TEXT) {
    if (pointer.kind !== "list") {
      throw new Error("Cap'n Proto text value is not a list");
    }
    const length = Math.max(pointer.listSize - 1, 0);
    const start = pointer.word * 8;
    return decodeUtf8(msg.segments[pointer.segment].subarray(start, start + length));
  }
  if (type.which === TYPE_DATA) {
    const start = pointer.word * 8;
    return Array.from(msg.segments[pointer.segment].subarray(start, start + pointer.listSize));
  }
  if (type.which === TYPE_STRUCT) {
    const node = schema.nodesById.get(type.typeId);
    if (!node || pointer.kind !== "struct") {
      throw new Error("Cap'n Proto struct field could not be decoded");
    }
    return decodeStructValue(msg, schema, pointer, node, depth);
  }
  if (type.which === TYPE_LIST) {
    return decodeList(msg, schema, pointer, type.elementType, depth);
  }
  return "";
}

function decodeList(
  msg: CapnpMessage,
  schema: CapnpSchema,
  pointer: Pointer,
  elementType: ?CapnpType,
  depth: number
): any[] {
  if (pointer.kind !== "list" || !elementType) {
    return [];
  }
  if (pointer.listSize > CAPNP_LIST_ITEM_LIMIT) {
    throw new Error("Cap'n Proto list exceeds the decode item limit");
  }
  const values = [];
  if (elementType.which === TYPE_STRUCT || pointer.listElement === 7) {
    const node = elementType.which === TYPE_STRUCT ? schema.nodesById.get(elementType.typeId) : null;
    for (let i = 0; i < pointer.listSize; i++) {
      const element = structElement(msg, pointer, i);
      values.push(node ? decodeStructValue(msg, schema, element, node, depth) : {});
    }
    return values;
  }
  for (let i = 0; i < pointer.listSize; i++) {
    values.push(decodeListElement(msg, schema, pointer, elementType, i, depth));
  }
  return values;
}

function decodeListElement(
  msg: CapnpMessage,
  schema: CapnpSchema,
  list: Pointer,
  elementType: CapnpType,
  index: number,
  depth: number
): any {
  if (elementType.which === TYPE_BOOL) {
    const byte = msg.segments[list.segment][list.word * 8 + (index >> 3)];
    return ((byte >> (index & 7)) & 1) !== 0;
  }
  if (isPointerType(elementType.which)) {
    const target = followPointer(msg, list.segment, list.word + index, depth + 1);
    if (!target) {
      return defaultFor(elementType, null);
    }
    return decodePointerValue(msg, schema, target, elementType, depth + 1);
  }
  const size = primitiveSize(elementType.which) || 1;
  const start = list.word * 8 + index * size;
  msg.need(list.segment, start, size);
  const bytes = msg.segments[list.segment].subarray(start, start + size);
  if (elementType.which === TYPE_FLOAT32 || elementType.which === TYPE_FLOAT64) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return size === 4 ? view.getFloat32(0, true) : view.getFloat64(0, true);
  }
  const signed =
    elementType.which === TYPE_INT8 ||
    elementType.which === TYPE_INT16 ||
    elementType.which === TYPE_INT32 ||
    elementType.which === TYPE_INT64;
  const value = bytesToNumber(bytes, signed);
  return elementType.which === TYPE_ENUM ? enumLabel(schema, elementType, value) : value;
}

export function decodeCapnp(bytes: Uint8Array, schemaName: string, schemaData: Uint8Array): any {
  const schema = loadCapnpSchema(schemaName, schemaData);
  const msg = new CapnpMessage(bytes);
  const root = rootStruct(msg);
  return decodeStructValue(msg, schema, root, schema.root, 1);
}

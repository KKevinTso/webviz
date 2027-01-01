// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { concatMsgDefinitions, decodeUtf8 } from "webviz-core/src/encodings/rosMsgText";

// FlatBuffers reflection BaseType values from the public reflection.fbs schema.
const BT_NONE = 0;
const BT_UTYPE = 1;
const BT_BOOL = 2;
const BT_BYTE = 3;
const BT_UBYTE = 4;
const BT_SHORT = 5;
const BT_USHORT = 6;
const BT_INT = 7;
const BT_UINT = 8;
const BT_LONG = 9;
const BT_ULONG = 10;
const BT_FLOAT = 11;
const BT_DOUBLE = 12;
const BT_STRING = 13;
const BT_VECTOR = 14;
const BT_OBJ = 15;
const BT_UNION = 16;
const BT_ARRAY = 17;
const BT_VECTOR64 = 18;

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

type FbType = {|
  baseType: number,
  element: number,
  index: number,
  fixedLength: number,
|};

type FbField = {|
  name: string,
  type: FbType,
  id: number,
  offset: number,
  defaultInteger: number,
  defaultReal: number,
  deprecated: boolean,
|};

type FbObject = {|
  name: string,
  fields: FbField[],
  isStruct: boolean,
|};

type FbEnum = {|
  name: string,
  values: Array<{ name: string, value: number }>,
  isUnion: boolean,
|};

type FbSchema = {|
  objects: FbObject[],
  enums: FbEnum[],
  rootTable: ?FbObject,
|};

class FbView {
  bytes: Uint8Array;
  view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  need(offset: number, size: number) {
    if (offset < 0 || offset + size > this.bytes.byteLength) {
      throw new Error("FlatBuffers offset is outside the buffer");
    }
  }

  u8(offset: number): number {
    this.need(offset, 1);
    return this.view.getUint8(offset);
  }

  i8(offset: number): number {
    this.need(offset, 1);
    return this.view.getInt8(offset);
  }

  u16(offset: number): number {
    this.need(offset, 2);
    return this.view.getUint16(offset, true);
  }

  i16(offset: number): number {
    this.need(offset, 2);
    return this.view.getInt16(offset, true);
  }

  u32(offset: number): number {
    this.need(offset, 4);
    return this.view.getUint32(offset, true);
  }

  i32(offset: number): number {
    this.need(offset, 4);
    return this.view.getInt32(offset, true);
  }

  i64(offset: number): number {
    this.need(offset, 8);
    return clampInt(this.view.getBigInt64(offset, true));
  }

  u64(offset: number): number {
    this.need(offset, 8);
    return clampInt(this.view.getBigUint64(offset, true));
  }

  f32(offset: number): number {
    this.need(offset, 4);
    return this.view.getFloat32(offset, true);
  }

  f64(offset: number): number {
    this.need(offset, 8);
    return this.view.getFloat64(offset, true);
  }
}

function clampInt(value: bigint): number {
  if (value > BigInt(MAX_SAFE)) {
    return MAX_SAFE;
  }
  if (value < BigInt(-MAX_SAFE)) {
    return -MAX_SAFE;
  }
  return Number(value);
}

function indirect(buf: FbView, offset: number): number {
  return offset + buf.u32(offset);
}

function rootTable(buf: FbView): number {
  if (buf.bytes.byteLength < 8) {
    throw new Error("FlatBuffers buffer is too small");
  }
  // Size-prefixed buffers store the payload size first. Prefer a normal root.
  const root = buf.u32(0);
  if (root >= 4 && root < buf.bytes.byteLength) {
    return root;
  }
  if (buf.bytes.byteLength >= 8) {
    const size = buf.u32(0);
    const nested = 4 + buf.u32(4);
    if (size + 4 <= buf.bytes.byteLength && nested < buf.bytes.byteLength) {
      return nested;
    }
  }
  throw new Error("FlatBuffers root offset is invalid");
}

function fieldSlot(buf: FbView, table: number, fieldId: number): number {
  const vtable = table - buf.i32(table);
  const vtableSize = buf.u16(vtable);
  const slot = 4 + fieldId * 2;
  if (slot + 2 > vtableSize) {
    return 0;
  }
  return buf.u16(vtable + slot);
}

function readString(buf: FbView, offset: number): string {
  const start = indirect(buf, offset);
  const length = buf.u32(start);
  buf.need(start + 4, length);
  return decodeUtf8(buf.bytes.subarray(start + 4, start + 4 + length));
}

function vectorStart(buf: FbView, offset: number, wide: boolean): { start: number, length: number } {
  const start = indirect(buf, offset);
  if (wide) {
    const length = buf.u64(start);
    return { start: start + 8, length };
  }
  return { start: start + 4, length: buf.u32(start) };
}

function scalarSize(baseType: number): number {
  switch (baseType) {
    case BT_BOOL:
    case BT_BYTE:
    case BT_UBYTE:
    case BT_UTYPE:
      return 1;
    case BT_SHORT:
    case BT_USHORT:
      return 2;
    case BT_INT:
    case BT_UINT:
    case BT_FLOAT:
      return 4;
    case BT_LONG:
    case BT_ULONG:
    case BT_DOUBLE:
      return 8;
    default:
      return 0;
  }
}

function readScalar(buf: FbView, offset: number, baseType: number): any {
  switch (baseType) {
    case BT_BOOL:
      return buf.u8(offset) !== 0;
    case BT_BYTE:
      return buf.i8(offset);
    case BT_UBYTE:
    case BT_UTYPE:
      return buf.u8(offset);
    case BT_SHORT:
      return buf.i16(offset);
    case BT_USHORT:
      return buf.u16(offset);
    case BT_INT:
      return buf.i32(offset);
    case BT_UINT:
      return buf.u32(offset);
    case BT_LONG:
      return buf.i64(offset);
    case BT_ULONG:
      return buf.u64(offset);
    case BT_FLOAT:
      return buf.f32(offset);
    case BT_DOUBLE:
      return buf.f64(offset);
    default:
      throw new Error(`Unsupported FlatBuffers scalar type ${baseType}`);
  }
}

function defaultScalar(field: FbField): any {
  const base = field.type.baseType;
  if (base === BT_BOOL) {
    return field.defaultInteger !== 0;
  }
  if (base === BT_FLOAT || base === BT_DOUBLE) {
    return field.defaultReal;
  }
  if (base === BT_STRING) {
    return "";
  }
  return field.defaultInteger;
}

function parseType(buf: FbView, table: number): FbType {
  const baseOff = fieldSlot(buf, table, 0);
  const elementOff = fieldSlot(buf, table, 1);
  const indexOff = fieldSlot(buf, table, 2);
  const fixedOff = fieldSlot(buf, table, 3);
  return {
    baseType: baseOff ? buf.u8(table + baseOff) : BT_NONE,
    element: elementOff ? buf.u8(table + elementOff) : BT_NONE,
    index: indexOff ? buf.i32(table + indexOff) : -1,
    fixedLength: fixedOff ? buf.u16(table + fixedOff) : 0,
  };
}

function parseField(buf: FbView, table: number): FbField {
  const nameOff = fieldSlot(buf, table, 0);
  const typeOff = fieldSlot(buf, table, 1);
  if (!nameOff || !typeOff) {
    throw new Error("FlatBuffers reflection field is missing a name or type");
  }
  const idOff = fieldSlot(buf, table, 2);
  const offsetOff = fieldSlot(buf, table, 3);
  const defaultIntOff = fieldSlot(buf, table, 4);
  const defaultRealOff = fieldSlot(buf, table, 5);
  const deprecatedOff = fieldSlot(buf, table, 6);
  return {
    name: readString(buf, table + nameOff),
    type: parseType(buf, indirect(buf, table + typeOff)),
    id: idOff ? buf.u16(table + idOff) : 0,
    offset: offsetOff ? buf.u16(table + offsetOff) : 0,
    defaultInteger: defaultIntOff ? buf.i64(table + defaultIntOff) : 0,
    defaultReal: defaultRealOff ? buf.f64(table + defaultRealOff) : 0,
    deprecated: deprecatedOff ? buf.u8(table + deprecatedOff) !== 0 : false,
  };
}

function parseObject(buf: FbView, table: number): FbObject {
  const nameOff = fieldSlot(buf, table, 0);
  const fieldsOff = fieldSlot(buf, table, 1);
  if (!nameOff || !fieldsOff) {
    throw new Error("FlatBuffers reflection object is missing a name or fields");
  }
  const isStructOff = fieldSlot(buf, table, 2);
  const fieldsVec = vectorStart(buf, table + fieldsOff, false);
  const fields = [];
  for (let i = 0; i < fieldsVec.length; i++) {
    fields.push(parseField(buf, indirect(buf, fieldsVec.start + i * 4)));
  }
  return {
    name: readString(buf, table + nameOff),
    fields,
    isStruct: isStructOff ? buf.u8(table + isStructOff) !== 0 : false,
  };
}

function parseEnum(buf: FbView, table: number): FbEnum {
  const nameOff = fieldSlot(buf, table, 0);
  const valuesOff = fieldSlot(buf, table, 1);
  if (!nameOff || !valuesOff) {
    throw new Error("FlatBuffers reflection enum is missing a name or values");
  }
  const unionOff = fieldSlot(buf, table, 2);
  const valuesVec = vectorStart(buf, table + valuesOff, false);
  const values = [];
  for (let i = 0; i < valuesVec.length; i++) {
    const valueTable = indirect(buf, valuesVec.start + i * 4);
    const valueNameOff = fieldSlot(buf, valueTable, 0);
    const valueOff = fieldSlot(buf, valueTable, 1);
    values.push({
      name: valueNameOff ? readString(buf, valueTable + valueNameOff) : "",
      value: valueOff ? buf.i64(valueTable + valueOff) : i,
    });
  }
  return {
    name: readString(buf, table + nameOff),
    values,
    isUnion: unionOff ? buf.u8(table + unionOff) !== 0 : false,
  };
}

export function parseBfbs(schemaData: Uint8Array): FbSchema {
  const buf = new FbView(schemaData);
  if (schemaData.byteLength < 8 || decodeUtf8(schemaData.subarray(4, 8)) !== "BFBS") {
    throw new Error("FlatBuffers schema is not a .bfbs reflection buffer");
  }
  const schemaTable = rootTable(buf);
  const objectsOff = fieldSlot(buf, schemaTable, 0);
  const enumsOff = fieldSlot(buf, schemaTable, 1);
  if (!objectsOff || !enumsOff) {
    throw new Error("FlatBuffers schema is missing objects or enums");
  }
  const objectsVec = vectorStart(buf, schemaTable + objectsOff, false);
  const enumsVec = vectorStart(buf, schemaTable + enumsOff, false);
  const objects = [];
  for (let i = 0; i < objectsVec.length; i++) {
    objects.push(parseObject(buf, indirect(buf, objectsVec.start + i * 4)));
  }
  const enums = [];
  for (let i = 0; i < enumsVec.length; i++) {
    enums.push(parseEnum(buf, indirect(buf, enumsVec.start + i * 4)));
  }
  const rootOff = fieldSlot(buf, schemaTable, 4);
  return {
    objects,
    enums,
    rootTable: rootOff ? parseObject(buf, indirect(buf, schemaTable + rootOff)) : null,
  };
}

function findObject(schema: FbSchema, name: string): FbObject {
  const exact = schema.objects.find((object) => object.name === name);
  if (exact) {
    return exact;
  }
  if (schema.rootTable && (schema.rootTable.name === name || !name)) {
    return schema.rootTable;
  }
  throw new Error(`FlatBuffers schema has no object named ${name}`);
}

function enumName(schema: FbSchema, index: number, value: number): string {
  const entry = schema.enums[index];
  if (!entry) {
    return String(value);
  }
  const match = entry.values.find((item) => item.value === value);
  return match ? match.name : String(value);
}

function sanitizeTypeName(name: string): string {
  return `flatbuffer/${name.replace(/[^A-Za-z0-9_]/g, "_")}`;
}

function rosScalar(baseType: number): string {
  switch (baseType) {
    case BT_BOOL:
      return "bool";
    case BT_FLOAT:
      return "float32";
    case BT_DOUBLE:
      return "float64";
    case BT_STRING:
      return "string";
    case BT_BYTE:
    case BT_SHORT:
    case BT_INT:
    case BT_LONG:
      return "int64";
    default:
      return "uint64";
  }
}

function fieldRosType(
  schema: FbSchema,
  field: FbField,
  nested: Array<{ name: string, fields: string }>,
  seen: Set<string>
): string {
  const type = field.type;
  if (type.baseType === BT_VECTOR || type.baseType === BT_VECTOR64 || type.baseType === BT_ARRAY) {
    if (type.element === BT_OBJ && type.index >= 0) {
      const object = schema.objects[type.index];
      collectObject(schema, object, nested, seen);
      return `${sanitizeTypeName(object.name)}[]`;
    }
    if (type.element === BT_STRING) {
      return "string[]";
    }
    if (type.element === BT_UNION) {
      return "string[]";
    }
    if (type.element === BT_UBYTE || type.element === BT_BYTE) {
      return "uint8[]";
    }
    return `${rosScalar(type.element)}[]`;
  }
  if (type.baseType === BT_OBJ && type.index >= 0) {
    const object = schema.objects[type.index];
    collectObject(schema, object, nested, seen);
    return sanitizeTypeName(object.name);
  }
  if (
    type.baseType === BT_UNION ||
    (type.index >= 0 && schema.enums[type.index] && !schema.enums[type.index].isUnion)
  ) {
    return type.baseType === BT_UNION ? "string" : "string";
  }
  return rosScalar(type.baseType);
}

function objectFields(
  schema: FbSchema,
  object: FbObject,
  nested: Array<{ name: string, fields: string }>,
  seen: Set<string>
): string {
  return object.fields
    .filter((field) => !field.deprecated)
    .map((field) => `${fieldRosType(schema, field, nested, seen)} ${field.name}`)
    .join("\n");
}

function collectObject(
  schema: FbSchema,
  object: FbObject,
  nested: Array<{ name: string, fields: string }>,
  seen: Set<string>
) {
  if (seen.has(object.name)) {
    return;
  }
  seen.add(object.name);
  nested.push({ name: sanitizeTypeName(object.name), fields: objectFields(schema, object, nested, seen) });
}

export function flatbufferSchemaToMsgDefinition(schemaName: string, schemaData: Uint8Array): string {
  const schema = parseBfbs(schemaData);
  const root = findObject(schema, schemaName);
  const nested = [];
  const seen = new Set([root.name]);
  const rootFields = objectFields(schema, root, nested, seen);
  return concatMsgDefinitions(rootFields || "string dummy", nested);
}

function decodeElement(
  buf: FbView,
  schema: FbSchema,
  offset: number,
  baseType: number,
  index: number,
  objectIsStruct: boolean
): any {
  if (baseType === BT_STRING) {
    return readString(buf, offset);
  }
  if (baseType === BT_OBJ) {
    const object = schema.objects[index];
    if (!object) {
      throw new Error("FlatBuffers object index is out of range");
    }
    if (objectIsStruct || object.isStruct) {
      return decodeStruct(buf, schema, offset, object);
    }
    return decodeTable(buf, schema, indirect(buf, offset), object);
  }
  if (baseType === BT_UNION) {
    return "";
  }
  if (index >= 0 && schema.enums[index] && !schema.enums[index].isUnion) {
    return enumName(schema, index, Number(readScalar(buf, offset, baseType)));
  }
  return readScalar(buf, offset, baseType);
}

function decodeVector(buf: FbView, schema: FbSchema, offset: number, field: FbField): any[] {
  const wide = field.type.baseType === BT_VECTOR64;
  const vec = vectorStart(buf, offset, wide);
  const element = field.type.element;
  const values = [];
  if (element === BT_STRING || element === BT_OBJ || element === BT_UNION) {
    for (let i = 0; i < vec.length; i++) {
      const object = element === BT_OBJ ? schema.objects[field.type.index] : null;
      if (element === BT_OBJ && object && object.isStruct) {
        const size = structSize(object);
        values.push(decodeStruct(buf, schema, vec.start + i * size, object));
      } else {
        values.push(decodeElement(buf, schema, vec.start + i * 4, element, field.type.index, false));
      }
    }
    return values;
  }
  const size = scalarSize(element);
  for (let i = 0; i < vec.length; i++) {
    values.push(decodeElement(buf, schema, vec.start + i * size, element, field.type.index, false));
  }
  return values;
}

function structSize(object: FbObject): number {
  let size = 0;
  for (const field of object.fields) {
    const end = field.offset + fieldSize(field);
    if (end > size) {
      size = end;
    }
  }
  return size;
}

function fieldSize(field: FbField): number {
  if (field.type.baseType === BT_ARRAY) {
    const elementSize = field.type.element === BT_OBJ ? 0 : scalarSize(field.type.element);
    return elementSize * field.type.fixedLength;
  }
  if (field.type.baseType === BT_OBJ) {
    return 0;
  }
  return scalarSize(field.type.baseType) || 4;
}

function decodeStruct(buf: FbView, schema: FbSchema, pos: number, object: FbObject): any {
  const message = {};
  for (const field of object.fields) {
    if (field.deprecated) {
      continue;
    }
    message[field.name] = readStructField(buf, schema, pos, field);
  }
  return message;
}

function readStructField(buf: FbView, schema: FbSchema, pos: number, field: FbField): any {
  const offset = pos + field.offset;
  if (field.type.baseType === BT_ARRAY) {
    const values = [];
    const elementSize = scalarSize(field.type.element);
    for (let i = 0; i < field.type.fixedLength; i++) {
      values.push(decodeElement(buf, schema, offset + i * elementSize, field.type.element, field.type.index, false));
    }
    return values;
  }
  if (field.type.baseType === BT_OBJ) {
    const nested = schema.objects[field.type.index];
    return decodeStruct(buf, schema, offset, nested);
  }
  if (field.type.baseType === BT_UNION) {
    return "";
  }
  return decodeElement(buf, schema, offset, field.type.baseType, field.type.index, true);
}

function decodeTable(buf: FbView, schema: FbSchema, table: number, object: FbObject): any {
  const message = {};
  const typeFields = new Map();
  for (const field of object.fields) {
    if (field.name.endsWith("_type")) {
      const slot = fieldSlot(buf, table, field.id);
      typeFields.set(field.name.slice(0, -5), slot ? buf.u8(table + slot) : field.defaultInteger);
    }
  }
  for (const field of object.fields) {
    if (field.deprecated) {
      continue;
    }
    const slot = fieldSlot(buf, table, field.id);
    if (!slot) {
      if (
        field.type.baseType === BT_VECTOR ||
        field.type.baseType === BT_VECTOR64 ||
        field.type.baseType === BT_ARRAY
      ) {
        message[field.name] = [];
      } else if (field.type.baseType === BT_OBJ) {
        message[field.name] = emptyObject(schema, field.type.index);
      } else if (field.type.baseType === BT_UNION) {
        message[field.name] = "";
      } else {
        message[field.name] = defaultScalar(field);
      }
      continue;
    }
    const offset = table + slot;
    if (field.type.baseType === BT_VECTOR || field.type.baseType === BT_VECTOR64) {
      message[field.name] = decodeVector(buf, schema, offset, field);
    } else if (field.type.baseType === BT_STRING) {
      message[field.name] = readString(buf, offset);
    } else if (field.type.baseType === BT_OBJ) {
      const nested = schema.objects[field.type.index];
      message[field.name] = nested.isStruct
        ? decodeStruct(buf, schema, offset, nested)
        : decodeTable(buf, schema, indirect(buf, offset), nested);
    } else if (field.type.baseType === BT_UNION) {
      const unionEnum = schema.enums[field.type.index];
      const typeValue = typeFields.has(field.name) ? typeFields.get(field.name) : 0;
      const selected = unionEnum && unionEnum.values.find((item) => item.value === typeValue);
      if (!selected || typeValue === 0) {
        message[field.name] = "";
      } else {
        const nested = schema.objects.find(
          (item) => item.name === selected.name || item.name.endsWith(`.${selected.name}`)
        );
        message[field.name] = nested ? decodeTable(buf, schema, indirect(buf, offset), nested) : selected.name;
      }
    } else {
      message[field.name] = decodeElement(buf, schema, offset, field.type.baseType, field.type.index, false);
    }
  }
  return message;
}

function emptyObject(schema: FbSchema, index: number): any {
  const object = schema.objects[index];
  if (!object) {
    return {};
  }
  const message = {};
  for (const field of object.fields) {
    if (field.deprecated) {
      continue;
    }
    if (field.type.baseType === BT_VECTOR || field.type.baseType === BT_VECTOR64 || field.type.baseType === BT_ARRAY) {
      message[field.name] = [];
    } else if (field.type.baseType === BT_OBJ) {
      message[field.name] = emptyObject(schema, field.type.index);
    } else if (field.type.baseType === BT_STRING || field.type.baseType === BT_UNION) {
      message[field.name] = "";
    } else {
      message[field.name] = defaultScalar(field);
    }
  }
  return message;
}

export function decodeFlatbuffer(bytes: Uint8Array, schemaName: string, schemaData: Uint8Array): any {
  const schema = parseBfbs(schemaData);
  const root = findObject(schema, schemaName);
  const buf = new FbView(bytes);
  const table = rootTable(buf);
  if (root.isStruct) {
    return decodeStruct(buf, schema, table, root);
  }
  return decodeTable(buf, schema, table, root);
}

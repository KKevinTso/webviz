// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { parseMessageDefinition, type RosMsgDefinition, type RosMsgField } from "rosbag";

import { concatMsgDefinitions, decodeUtf8 } from "webviz-core/src/encodings/rosMsgText";

function sanitizeName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `f_${cleaned}`;
}

function nestedTypeName(name: string): string {
  return `json/${sanitizeName(name)}`;
}

function inferType(value: any, name: string, nested: Array<{ name: string, fields: string }>): string {
  if (value == null) {
    return "string";
  }
  if (typeof value === "boolean") {
    return "bool";
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? "int64" : "float64";
  }
  if (typeof value === "string") {
    return "string";
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return "string[]";
    }
    return `${inferType(value[0], name, nested)}[]`;
  }
  if (typeof value === "object") {
    const typeName = nestedTypeName(name);
    nested.push({ name: typeName, fields: objectToMsgFields(value, nested) });
    return typeName;
  }
  return "string";
}

function objectToMsgFields(value: { [string]: any }, nested: Array<{ name: string, fields: string }>): string {
  const keys = Object.keys(value);
  if (keys.length === 0) {
    return "string dummy";
  }
  return keys.map((key) => `${inferType(value[key], key, nested)} ${sanitizeName(key)}`).join("\n");
}

function schemaType(schema: any, name: string, nested: Array<{ name: string, fields: string }>, defs: any): string {
  if (!schema || typeof schema !== "object") {
    return "string";
  }
  if (schema.$ref && typeof schema.$ref === "string") {
    const match = /^#\/(?:\$defs|definitions)\/(.+)$/.exec(schema.$ref);
    if (match && defs && defs[match[1]]) {
      return schemaType(defs[match[1]], match[1], nested, defs);
    }
  }
  if (schema.type === "boolean") {
    return "bool";
  }
  if (schema.type === "integer") {
    return "int64";
  }
  if (schema.type === "number") {
    return "float64";
  }
  if (schema.type === "string") {
    return schema.contentEncoding === "base64" ? "uint8[]" : "string";
  }
  if (schema.type === "array") {
    return `${schemaType(schema.items || {}, name, nested, defs)}[]`;
  }
  if (schema.type === "object" || schema.properties) {
    const typeName = nestedTypeName(schema.title || name);
    const properties = schema.properties || {};
    const fields = Object.keys(properties)
      .map((key) => `${schemaType(properties[key], key, nested, defs)} ${sanitizeName(key)}`)
      .join("\n");
    nested.push({ name: typeName, fields: fields || "string dummy" });
    return typeName;
  }
  return "string";
}

function decodeBase64Bytes(text: string): Uint8Array {
  const binary = typeof atob === "function" ? atob(text) : Buffer.from(text, "base64").toString("binary");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function defaultForField(field: RosMsgField, definitions: RosMsgDefinition[]): any {
  if (field.isArray) {
    return [];
  }
  if (field.isComplex) {
    const nested = definitions.find(
      (definition) => definition.name === field.type || definition.name === field.type.replace(/^json\//, "")
    );
    return nested ? fillMessage({}, nested, definitions) : {};
  }
  if (field.type === "string") {
    return "";
  }
  if (field.type === "bool") {
    return false;
  }
  return 0;
}

function fillMessage(message: any, definition: RosMsgDefinition, definitions: RosMsgDefinition[]): any {
  const filled = message && typeof message === "object" && !Array.isArray(message) ? { ...message } : {};
  for (const field of definition.definitions) {
    if (field.isConstant) {
      continue;
    }
    const current = filled[field.name];
    if (current == null) {
      filled[field.name] = defaultForField(field, definitions);
      continue;
    }
    if (field.isArray && (field.type === "uint8" || field.type === "byte") && typeof current === "string") {
      filled[field.name] = decodeBase64Bytes(current);
      continue;
    }
    if (field.isArray && Array.isArray(current) && field.isComplex) {
      const nested = definitions.find((definitionEntry) => definitionEntry.name === field.type);
      filled[field.name] = nested ? current.map((item) => fillMessage(item, nested, definitions)) : current;
    } else if (field.isComplex && !field.isArray) {
      const nested = definitions.find((definitionEntry) => definitionEntry.name === field.type);
      filled[field.name] = nested ? fillMessage(current, nested, definitions) : current;
    }
  }
  return filled;
}

export function fillJsonMessageDefaults(message: any, definition: string): any {
  const definitions = parseMessageDefinition(definition);
  if (!definitions.length) {
    return message;
  }
  return fillMessage(message, definitions[0], definitions);
}

export function decodeJsonMessage(bytes: Uint8Array): any {
  const text = decodeUtf8(bytes);
  const value = JSON.parse(text);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
  return { data: value };
}

export function jsonSchemaToMsgDefinition(schemaBytes: ?Uint8Array, sample: any): string {
  const nested = [];
  if (schemaBytes && schemaBytes.byteLength > 0) {
    const schema = JSON.parse(decodeUtf8(schemaBytes));
    const defs = schema.$defs || schema.definitions || {};
    if (
      (schema.type === "object" || schema.properties) &&
      schema.properties &&
      Object.keys(schema.properties).length > 0
    ) {
      const properties = schema.properties || {};
      const fields = Object.keys(properties)
        .map((key) => `${schemaType(properties[key], key, nested, defs)} ${sanitizeName(key)}`)
        .join("\n");
      // Nested type names were pushed while converting properties; keep unique last write.
      const unique = [];
      const seen = new Set();
      for (const entry of nested) {
        if (!seen.has(entry.name)) {
          seen.add(entry.name);
          unique.push(entry);
        }
      }
      return concatMsgDefinitions(fields || "string dummy", unique);
    }
  }
  return concatMsgDefinitions(
    objectToMsgFields(sample && typeof sample === "object" ? sample : { data: sample }, nested),
    nested
  );
}

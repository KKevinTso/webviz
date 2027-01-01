// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { concatMsgDefinitions, decodeUtf8, MSG_SEPARATOR } from "webviz-core/src/encodings/rosMsgText";

type IdlField = {| type: string, name: string, array: boolean |};
type IdlStruct = {| name: string, fields: IdlField[] |};

const IDL_PRIMITIVES = {
  boolean: "bool",
  octet: "uint8",
  char: "uint8",
  wchar: "uint16",
  short: "int16",
  "unsigned short": "uint16",
  long: "int32",
  "unsigned long": "uint32",
  "long long": "int64",
  "unsigned long long": "uint64",
  float: "float32",
  double: "float64",
  string: "string",
  wstring: "string",
  int8: "int8",
  uint8: "uint8",
  int16: "int16",
  uint16: "uint16",
  int32: "int32",
  uint32: "uint32",
  int64: "int64",
  uint64: "uint64",
};

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/.*$/gm, " ");
}

function splitConcatenatedIdl(text: string): string[] {
  const lines = text.split("\n");
  const files = [];
  let current = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === MSG_SEPARATOR && lines[i + 1] && lines[i + 1].startsWith("IDL:")) {
      if (current.length) {
        files.push(current.join("\n"));
      }
      current = [];
      i += 1;
      continue;
    }
    current.push(lines[i]);
  }
  if (current.length) {
    files.push(current.join("\n"));
  }
  return files;
}

function mapType(raw: string, structsByName: Map<string, IdlStruct>): { type: string, array: boolean } {
  let type = raw.trim().replace(/\s+/g, " ");
  let array = false;
  const sequence = /^sequence\s*<\s*(.+)\s*(?:,\s*\d+)?\s*>$/.exec(type);
  if (sequence) {
    array = true;
    type = sequence[1].trim();
  }
  const bounded = /^(string|wstring)\s*<\s*\d+\s*>$/.exec(type);
  if (bounded) {
    type = bounded[1];
  }
  if (IDL_PRIMITIVES[type]) {
    return { type: IDL_PRIMITIVES[type], array };
  }
  const simple = type.replace(/^::/, "").replace(/::/g, "/");
  if (structsByName.has(simple) || structsByName.has(type)) {
    return { type: structsByName.has(simple) ? simple : type, array };
  }
  const last = simple.split("/").pop() || simple;
  for (const name of structsByName.keys()) {
    if (name === last || name.endsWith(`/${last}`) || name.endsWith(`::${last}`)) {
      return { type: name, array };
    }
  }
  return { type: simple, array };
}

function parseStructs(text: string): IdlStruct[] {
  const cleaned = stripComments(text);
  const structs = [];
  const moduleStack = [];
  const tokens = cleaned
    .replace(/[{};]/g, (match) => ` ${match} `)
    .split(/\s+/)
    .filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "module" && tokens[i + 1]) {
      moduleStack.push(tokens[i + 1]);
      continue;
    }
    if (tokens[i] === "struct" && tokens[i + 1]) {
      const structName = [...moduleStack, tokens[i + 1]].join("/");
      i += 2;
      if (tokens[i] === "{") {
        i += 1;
      }
      const fields = [];
      let fieldTokens = [];
      while (i < tokens.length && tokens[i] !== "}") {
        if (tokens[i] === ";") {
          if (fieldTokens.length >= 2) {
            const name = fieldTokens[fieldTokens.length - 1].replace(/\[.*$/, "");
            const typeRaw = fieldTokens.slice(0, -1).join(" ");
            fields.push({ type: typeRaw, name, array: /\[/.test(fieldTokens[fieldTokens.length - 1]) });
          }
          fieldTokens = [];
        } else {
          fieldTokens.push(tokens[i]);
        }
        i += 1;
      }
      structs.push({ name: structName, fields });
      continue;
    }
    if (tokens[i] === "}" && moduleStack.length) {
      moduleStack.pop();
    }
  }
  return structs;
}

function fieldsToMsg(fields: IdlField[], structsByName: Map<string, IdlStruct>): string {
  return fields
    .map((field) => {
      const mapped = mapType(field.type, structsByName);
      const array = field.array || mapped.array ? "[]" : "";
      return `${mapped.type}${array} ${field.name}`;
    })
    .join("\n");
}

export function ros2idlToMsgDefinition(schemaName: string, schemaData: Uint8Array): string {
  const text = decodeUtf8(schemaData);
  const structs = splitConcatenatedIdl(text).flatMap(parseStructs);
  if (structs.length === 0) {
    throw new Error("ros2idl schema did not contain any structs");
  }
  const structsByName = new Map(structs.map((entry) => [entry.name, entry]));
  const root =
    structsByName.get(schemaName) ||
    structsByName.get(schemaName.replace(/::/g, "/")) ||
    structs.find((entry) => entry.name.endsWith(schemaName.split("/").pop() || schemaName)) ||
    structs[0];
  const nested = structs
    .filter((entry) => entry !== root)
    .map((entry) => ({ name: entry.name, fields: fieldsToMsg(entry.fields, structsByName) }));
  return concatMsgDefinitions(fieldsToMsg(root.fields, structsByName), nested);
}

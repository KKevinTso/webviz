// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { RosDatatypes } from "webviz-core/src/types/RosDatatypes";

type Field = {|
  name: string,
  type: string,
  isComplex: boolean,
  isArray: boolean,
  arrayLength: ?number,
|};

function primitiveField(name: string, type: string, isArray: boolean): Field {
  return { name, type, isComplex: false, isArray, arrayLength: undefined };
}

function complexField(name: string, type: string, isArray: boolean): Field {
  return { name, type, isComplex: true, isArray, arrayLength: undefined };
}

function rosTypeForPrimitive(kind: string): string {
  if (kind === "string") {
    return "string";
  }
  if (kind === "bool") {
    return "bool";
  }
  if (kind === "byte") {
    return "uint8";
  }
  return "float64";
}

function addDescription(datatypes: RosDatatypes, schemaName: string, description: any, path: string): void {
  if (description == null || typeof description !== "object" || Array.isArray(description)) {
    return;
  }
  const fields: Field[] = [];
  for (const key of Object.keys(description)) {
    const value = description[key];
    if (typeof value === "string") {
      fields.push(primitiveField(key, rosTypeForPrimitive(value), false));
    } else if (Array.isArray(value)) {
      const inner = value[0];
      if (typeof inner === "string") {
        fields.push(primitiveField(key, rosTypeForPrimitive(inner), true));
      } else if (inner && typeof inner === "object") {
        const nestedName = `${schemaName}.${path}${key}`;
        addDescription(datatypes, schemaName, inner, `${path}${key}.`);
        fields.push(complexField(key, nestedName, true));
      }
    } else if (value && typeof value === "object") {
      const nestedName = `${schemaName}.${path}${key}`;
      addDescription(datatypes, schemaName, value, `${path}${key}.`);
      fields.push(complexField(key, nestedName, false));
    }
  }
  datatypes[path ? `${schemaName}.${path.slice(0, -1)}` : schemaName] = { fields };
}

export function datatypesFromSchemaDescription(schemaName: string, description: any): RosDatatypes {
  const datatypes: RosDatatypes = {};
  addDescription(datatypes, schemaName, description, "");
  return datatypes;
}

export function inferDatatypesFromMessage(schemaName: string, message: any): RosDatatypes {
  if (message == null || typeof message !== "object" || Array.isArray(message)) {
    return { [schemaName]: { fields: [] } };
  }
  const description: { [string]: any } = {};
  for (const key of Object.keys(message)) {
    const value = message[key];
    if (typeof value === "string") {
      description[key] = "string";
    } else if (typeof value === "boolean") {
      description[key] = "bool";
    } else if (typeof value === "number") {
      description[key] = "number";
    } else if (Array.isArray(value)) {
      description[key] = ["number"];
    } else {
      description[key] = "string";
    }
  }
  return datatypesFromSchemaDescription(schemaName, description);
}

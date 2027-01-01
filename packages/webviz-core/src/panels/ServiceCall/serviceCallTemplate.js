// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { fillJsonMessageDefaults, jsonSchemaToMsgDefinition } from "webviz-core/src/encodings/json";
import { type ServiceInfo } from "webviz-core/src/players/types";

function decodeSchemaText(schema: ?string): string {
  return schema || "";
}

export function definitionForServiceSchema(
  encoding: ?string,
  schemaEncoding: ?string,
  schema: ?string,
  schemaName: ?string
): ?string {
  const text = decodeSchemaText(schema);
  if (!text) {
    return schemaName || undefined;
  }
  if (encoding === "json" || schemaEncoding === "jsonschema") {
    try {
      return jsonSchemaToMsgDefinition(new TextEncoder().encode(text), {});
    } catch (e) {
      return undefined;
    }
  }
  if (encoding === "ros1" || schemaEncoding === "ros1msg") {
    return text;
  }
  if (encoding === "cdr" || schemaEncoding === "ros2msg" || schemaEncoding === "ros2idl") {
    return text;
  }
  return text;
}

function sampleFromDefinition(definition: ?string): any {
  if (!definition) {
    return {};
  }
  try {
    return fillJsonMessageDefaults({}, definition);
  } catch (e) {
    return {};
  }
}

export function jsonTemplateForService(service: ?ServiceInfo): string {
  if (!service) {
    return "{}";
  }
  const definition = definitionForServiceSchema(
    service.requestEncoding,
    service.requestSchemaEncoding,
    service.requestSchema,
    service.requestSchemaName
  );
  const sample = sampleFromDefinition(definition);
  return JSON.stringify(sample && typeof sample === "object" ? sample : {}, null, 2);
}

export function requestLooksUnset(value: string): boolean {
  const trimmed = (value || "").trim();
  return trimmed === "" || trimmed === "{}" || trimmed === "{\n}";
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Parameter, ParameterTypeName, ParameterValue } from "webviz-core/src/players/types";

export type ParameterKind =
  | "boolean"
  | "number"
  | "string"
  | "array"
  | "object"
  | "byte_array"
  | "float64"
  | "float64_array"
  | "unset";

export function parameterKind(parameter: Parameter): ParameterKind {
  if (parameter.type === "byte_array") {
    return "byte_array";
  }
  if (parameter.type === "float64") {
    return "float64";
  }
  if (parameter.type === "float64_array") {
    return "float64_array";
  }
  const { value } = parameter;
  if (value === undefined) {
    return "unset";
  }
  if (typeof value === "boolean") {
    return "boolean";
  }
  if (typeof value === "number") {
    return "number";
  }
  if (typeof value === "string") {
    return "string";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  if (value && typeof value === "object") {
    return "object";
  }
  return "unset";
}

export function formatParameterValue(parameter: Parameter): string {
  const kind = parameterKind(parameter);
  if (kind === "unset") {
    return "";
  }
  if (kind === "boolean") {
    return parameter.value ? "true" : "false";
  }
  if (kind === "array" || kind === "object" || kind === "float64_array") {
    try {
      return JSON.stringify(parameter.value);
    } catch (_error) {
      return String(parameter.value);
    }
  }
  return String(parameter.value);
}

function parseJsonValue(text: string): ParameterValue {
  return JSON.parse(text);
}

export function parseEditedValue(
  kind: ParameterKind,
  text: string,
  previous: Parameter
): {| value: ParameterValue, type?: ParameterTypeName, error?: string |} {
  if (kind === "boolean") {
    const normalized = text.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") {
      return { value: true };
    }
    if (normalized === "false" || normalized === "0") {
      return { value: false };
    }
    return { value: previous.value, error: "Boolean parameters must be true or false" };
  }
  if (kind === "number" || kind === "float64") {
    const value = Number(text);
    if (!Number.isFinite(value)) {
      return { value: previous.value, type: previous.type, error: "Numeric parameters must be a finite number" };
    }
    return previous.type ? { value, type: previous.type } : { value };
  }
  if (kind === "string" || kind === "byte_array") {
    return previous.type ? { value: text, type: previous.type } : { value: text };
  }
  if (kind === "array" || kind === "object" || kind === "float64_array") {
    try {
      const value = parseJsonValue(text);
      if (kind === "array" || kind === "float64_array") {
        if (!Array.isArray(value)) {
          return { value: previous.value, type: previous.type, error: "Array parameters must be a JSON array" };
        }
      } else if (!value || typeof value !== "object" || Array.isArray(value)) {
        return { value: previous.value, type: previous.type, error: "Object parameters must be a JSON object" };
      }
      return previous.type ? { value, type: previous.type } : { value };
    } catch (_error) {
      return { value: previous.value, type: previous.type, error: "Value must be valid JSON" };
    }
  }
  return { value: text };
}

export function filterParameters(parameters: $ReadOnlyArray<Parameter>, filter: string): Parameter[] {
  const query = filter.trim().toLowerCase();
  if (!query) {
    return parameters.slice();
  }
  return parameters.filter((parameter) => parameter.name.toLowerCase().includes(query));
}

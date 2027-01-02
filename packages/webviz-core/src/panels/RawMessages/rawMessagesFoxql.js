// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { foxqlHasTimeSeries } from "webviz-core/src/components/MessagePathSyntax/evaluateFoxql";
import parseRosPath from "webviz-core/src/components/MessagePathSyntax/parseRosPath";

const TIME_SERIES_MODIFIERS = new Set(["delta", "derivative", "integral", "timedelta"]);

export const RAW_MESSAGES_FOXQL_FUNCTIONS = [
  "abs",
  "acos",
  "asin",
  "atan",
  "ceil",
  "cos",
  "degrees",
  "log",
  "log1p",
  "log2",
  "log10",
  "negative",
  "radians",
  "round",
  "sign",
  "sin",
  "sqrt",
  "tan",
  "trunc",
  "add",
  "sub",
  "mul",
  "div",
  "int",
  "float",
  "string",
  "bool",
  "lower",
  "upper",
  "length",
  "diff",
  "cumsum",
  "gradient",
  "sum",
  "mean",
  "min",
  "max",
  "argmin",
  "argmax",
  "contains",
  "starts_with",
  "ends_with",
  "norm",
  "rpy",
  "quat",
  "quat_xyzw",
  "quat_wxyz",
  "ypr",
  "yrp",
];

export function rawMessagesRejectsTimeSeries(path: string): boolean {
  if (!path) {
    return false;
  }
  const parsed = parseRosPath(path);
  if (!parsed) {
    return false;
  }
  if (parsed.modifier && TIME_SERIES_MODIFIERS.has(parsed.modifier)) {
    return true;
  }
  return foxqlHasTimeSeries(parsed.foxql);
}

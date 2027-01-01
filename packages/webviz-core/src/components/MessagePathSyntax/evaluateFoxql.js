// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { FoxqlFilterValue, FoxqlNode, FoxqlPart } from "./parseFoxql";
import { isTimeSeriesFunction } from "./parseFoxql";
import type { GlobalVariables } from "webviz-core/src/hooks/useGlobalVariables";
import { deepParse, getField, getIndex, isArrayView, isBobject } from "webviz-core/src/util/binaryObjects";

const MISSING = Symbol("foxql-missing");

type EvalValue = mixed | typeof MISSING;

type Multi = {| multi: true, values: EvalValue[] |};
type EvalResult = EvalValue | Multi;

function isMulti(value: EvalResult): boolean {
  return value != null && typeof value === "object" && value.multi === true;
}

function asMulti(value: EvalResult): EvalValue[] {
  if (value === MISSING) {
    return [];
  }
  if (isMulti(value)) {
    return value.values;
  }
  return [value];
}

function single(value: EvalResult): EvalValue {
  if (isMulti(value)) {
    return value.values.length === 1 ? value.values[0] : MISSING;
  }
  return value;
}

function readValue(value: mixed): mixed {
  if (value == null) {
    return value;
  }
  if (isBobject(value) || isArrayView(value)) {
    return deepParse(value);
  }
  return value;
}

function arrayLength(value: mixed): ?number {
  if (value == null) {
    return undefined;
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    return value.length;
  }
  if (isArrayView(value)) {
    return value.length();
  }
  const length = getField(value, "length");
  return typeof length === "number" ? length : undefined;
}

function readIndex(value: mixed, index: number): mixed {
  if (value == null) {
    return undefined;
  }
  if (isArrayView(value) || isBobject(value)) {
    return getIndex(value, index, true);
  }
  return value[index];
}

function toArray(value: mixed): ?(mixed[]) {
  const length = arrayLength(value);
  if (length == null) {
    return undefined;
  }
  const items = [];
  for (let i = 0; i < length; i++) {
    items.push(readIndex(value, i));
  }
  return items;
}

function toNumber(value: mixed): ?number {
  const plain = readValue(value);
  if (typeof plain === "number" && Number.isFinite(plain)) {
    return plain;
  }
  if (typeof plain === "bigint") {
    return Number(plain);
  }
  if (typeof plain === "boolean") {
    return plain ? 1 : 0;
  }
  return undefined;
}

function resolveBound(bound: any, globalVariables: GlobalVariables, fallback: number): number {
  if (bound == null) {
    return fallback;
  }
  if (typeof bound === "object" && bound.variableName != null) {
    const numeric = Number(globalVariables[bound.variableName]);
    return Number.isFinite(numeric) ? numeric : fallback;
  }
  return bound;
}

function normalizeIndex(index: number, length: number): number {
  return index < 0 ? length + index : index;
}

function resolveFilterValue(value: ?FoxqlFilterValue, globalVariables: GlobalVariables, enums: ?{ [string]: number }): mixed {
  if (!value) {
    return undefined;
  }
  if (value.kind === "variable") {
    return globalVariables[value.value.variableName];
  }
  if (value.kind === "enum") {
    if (enums && enums[value.value] != null) {
      return enums[value.value];
    }
    return value.value;
  }
  if (value.kind === "null") {
    return null;
  }
  return value.value;
}

function compareValues(left: mixed, op: string, right: mixed): ?boolean {
  const a = readValue(left);
  const b = readValue(right);
  if (op === "==" || op === "!=") {
    if (a == null || b == null) {
      const equal = a == null && b == null;
      return op === "==" ? equal : !equal;
    }
    if (typeof a !== typeof b && !(typeof a === "number" && typeof b === "bigint") && !(typeof a === "bigint" && typeof b === "number")) {
      return undefined;
    }
    // eslint-disable-next-line eqeqeq
    const equal = a == b;
    return op === "==" ? equal : !equal;
  }
  if (a == null || b == null) {
    return undefined;
  }
  if (typeof a === "string" && typeof b === "string") {
    if (op === "<") {
      return a < b;
    }
    if (op === "<=") {
      return a <= b;
    }
    if (op === ">") {
      return a > b;
    }
    if (op === ">=") {
      return a >= b;
    }
  }
  const na = toNumber(a);
  const nb = toNumber(b);
  if (na == null || nb == null) {
    return undefined;
  }
  if (op === "<") {
    return na < nb;
  }
  if (op === "<=") {
    return na <= nb;
  }
  if (op === ">") {
    return na > nb;
  }
  if (op === ">=") {
    return na >= nb;
  }
  return undefined;
}

function readPath(value: mixed, path: string[]): mixed {
  let current = value;
  for (const name of path) {
    if (current == null) {
      return undefined;
    }
    current = isBobject(current) ? getField(current, name, true) : current[name];
  }
  return current;
}

function filterMatches(value: mixed, part: FoxqlPart, globalVariables: GlobalVariables): boolean {
  if (part.type !== "filter" || part.value == null) {
    return false;
  }
  const current = part.path.length === 0 ? value : readPath(value, part.path);
  if (part.value.kind === "null") {
    const missing = current == null;
    return part.op === "!=" ? !missing : part.op === "==" ? missing : false;
  }
  if (current == null) {
    return false;
  }
  const expected = resolveFilterValue(part.value, globalVariables);
  const result = compareValues(current, part.op, expected);
  return result === true;
}

function quatFromRpy(roll: number, pitch: number, yaw: number) {
  const cy = Math.cos(yaw * 0.5);
  const sy = Math.sin(yaw * 0.5);
  const cp = Math.cos(pitch * 0.5);
  const sp = Math.sin(pitch * 0.5);
  const cr = Math.cos(roll * 0.5);
  const sr = Math.sin(roll * 0.5);
  return {
    w: cr * cp * cy + sr * sp * sy,
    x: sr * cp * cy - cr * sp * sy,
    y: cr * sp * cy + sr * cp * sy,
    z: cr * cp * sy - sr * sp * cy,
  };
}

function eulerFromQuat(q: { x: number, y: number, z: number, w: number }, order: "rpy" | "ypr" | "yrp") {
  const { x, y, z, w } = q;
  if (order === "rpy") {
    const sinp = 2 * (w * y - z * x);
    const pitch = Math.abs(sinp) >= 1 ? Math.sign(sinp) * (Math.PI / 2) : Math.asin(sinp);
    const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
    const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
    return { roll, pitch, yaw };
  }
  if (order === "ypr") {
    const sinp = 2 * (w * y - z * x);
    const pitch = Math.abs(sinp) >= 1 ? Math.sign(sinp) * (Math.PI / 2) : Math.asin(sinp);
    const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
    const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
    return { roll, pitch, yaw };
  }
  const sinr = 2 * (w * x + y * z);
  const roll = Math.abs(sinr) >= 1 ? Math.sign(sinr) * (Math.PI / 2) : Math.asin(sinr);
  const yaw = Math.atan2(2 * (w * z - x * y), 1 - 2 * (x * x + z * z));
  const pitch = Math.atan2(2 * (w * y - x * z), 1 - 2 * (y * y + z * z));
  return { roll, pitch, yaw };
}

function readQuat(value: mixed): ?{ x: number, y: number, z: number, w: number } {
  const plain = readValue(value);
  if (!plain || typeof plain !== "object") {
    return undefined;
  }
  const x = toNumber(plain.x);
  const y = toNumber(plain.y);
  const z = toNumber(plain.z);
  const w = toNumber(plain.w);
  if (x == null || y == null || z == null || w == null) {
    return undefined;
  }
  return { x, y, z, w };
}

function numericArray(value: mixed): ?(number[]) {
  const items = toArray(value);
  if (!items) {
    return undefined;
  }
  const numbers = [];
  for (const item of items) {
    const numeric = toNumber(item);
    if (numeric == null) {
      return undefined;
    }
    numbers.push(numeric);
  }
  return numbers;
}

function callFunction(name: string, args: EvalValue[]): EvalValue {
  if (isTimeSeriesFunction(name)) {
    return args.length === 1 ? args[0] : MISSING;
  }
  const first = args[0];
  if (name === "array") {
    if (args.length !== 1 || first === MISSING || first == null) {
      return first == null && args.length === 1 ? [] : MISSING;
    }
    const items = toArray(first);
    return items || [first];
  }
  if (name === "concat") {
    if (args.length < 2 || args.some((arg) => typeof readValue(arg) !== "string")) {
      return MISSING;
    }
    return args.map((arg) => readValue(arg)).join("");
  }
  if (name === "atan2") {
    const y = toNumber(args[0]);
    const x = toNumber(args[1]);
    return y == null || x == null ? MISSING : Math.atan2(y, x);
  }
  if (name === "hypot") {
    const nums = args.map(toNumber);
    if (nums.some((value) => value == null)) {
      return MISSING;
    }
    return Math.hypot(...nums);
  }
  if (first === MISSING) {
    return MISSING;
  }
  if (name === "abs") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.abs(n);
  }
  if (name === "acos") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.acos(n);
  }
  if (name === "asin") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.asin(n);
  }
  if (name === "atan") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.atan(n);
  }
  if (name === "ceil") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.ceil(n);
  }
  if (name === "cos") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.cos(n);
  }
  if (name === "sin") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.sin(n);
  }
  if (name === "tan") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.tan(n);
  }
  if (name === "sqrt") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.sqrt(n);
  }
  if (name === "log") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.log(n);
  }
  if (name === "log1p") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.log1p(n);
  }
  if (name === "log2") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.log2(n);
  }
  if (name === "log10") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.log10(n);
  }
  if (name === "round") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.round(n);
  }
  if (name === "sign") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.sign(n);
  }
  if (name === "trunc") {
    const n = toNumber(first);
    return n == null ? MISSING : Math.trunc(n);
  }
  if (name === "negative") {
    const n = toNumber(first);
    return n == null ? MISSING : -n;
  }
  if (name === "degrees" || name === "rad2deg") {
    const n = toNumber(first);
    return n == null ? MISSING : (n * 180) / Math.PI;
  }
  if (name === "radians" || name === "deg2rad") {
    const n = toNumber(first);
    return n == null ? MISSING : (n * Math.PI) / 180;
  }
  if (name === "add" || name === "sub" || name === "mul" || name === "div") {
    const left = toNumber(first);
    const right = toNumber(args[1]);
    if (left == null || right == null) {
      return MISSING;
    }
    if (name === "add") {
      return left + right;
    }
    if (name === "sub") {
      return left - right;
    }
    if (name === "mul") {
      return left * right;
    }
    return right === 0 ? MISSING : left / right;
  }
  if (name === "int") {
    const plain = readValue(first);
    if (typeof plain === "boolean") {
      return plain ? 1 : 0;
    }
    if (typeof plain === "number") {
      return Math.trunc(plain);
    }
    if (typeof plain === "string" && /^[+-]?(0[xX][0-9a-fA-F]+|0[oO][0-7]+|0[bB][01]+|[0-9]+)$/.test(plain.trim())) {
      return parseInt(plain.trim(), 0) || Number(plain.trim());
    }
    return MISSING;
  }
  if (name === "float") {
    const plain = readValue(first);
    if (typeof plain === "boolean") {
      return plain ? 1 : 0;
    }
    if (typeof plain === "number") {
      return plain;
    }
    if (typeof plain === "string") {
      const trimmed = plain.trim();
      if (trimmed === "NaN") {
        return NaN;
      }
      if (trimmed === "Inf" || trimmed === "Infinity" || trimmed === "+Inf" || trimmed === "+Infinity") {
        return Infinity;
      }
      if (trimmed === "-Inf" || trimmed === "-Infinity") {
        return -Infinity;
      }
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
        return Number(trimmed);
      }
    }
    return MISSING;
  }
  if (name === "string") {
    if (first == null) {
      return "";
    }
    const plain = readValue(first);
    if (typeof plain === "string" || typeof plain === "number" || typeof plain === "boolean") {
      return String(plain);
    }
    return MISSING;
  }
  if (name === "bool") {
    const plain = readValue(first);
    if (typeof plain === "boolean") {
      return plain;
    }
    if (plain === 0 || plain === 1) {
      return Boolean(plain);
    }
    if (typeof plain === "string") {
      const lowered = plain.trim().toLowerCase();
      if (lowered === "true" || lowered === "1") {
        return true;
      }
      if (lowered === "false" || lowered === "0") {
        return false;
      }
    }
    return MISSING;
  }
  if (name === "lower" || name === "upper") {
    const plain = readValue(first);
    if (typeof plain !== "string") {
      return MISSING;
    }
    return name === "lower" ? plain.toLowerCase() : plain.toUpperCase();
  }
  if (name === "length") {
    const plain = readValue(first);
    if (typeof plain === "string") {
      return Array.from(plain).length;
    }
    const length = arrayLength(first);
    return length == null ? MISSING : length;
  }
  if (name === "contains") {
    const plain = readValue(first);
    const needle = readValue(args[1]);
    if (typeof plain === "string" && typeof needle === "string") {
      return plain.includes(needle);
    }
    const items = toArray(first);
    if (!items) {
      return MISSING;
    }
    return items.some((item) => compareValues(item, "==", needle) === true);
  }
  if (name === "starts_with" || name === "ends_with") {
    const plain = readValue(first);
    const needle = readValue(args[1]);
    if (typeof plain !== "string" || typeof needle !== "string") {
      return MISSING;
    }
    return name === "starts_with" ? plain.startsWith(needle) : plain.endsWith(needle);
  }
  if (name === "norm") {
    const nums = numericArray(first);
    if (nums) {
      return Math.hypot(...nums);
    }
    const plain = readValue(first);
    if (plain && typeof plain === "object") {
      const x = toNumber(plain.x);
      const y = toNumber(plain.y);
      const z = plain.z == null ? 0 : toNumber(plain.z);
      if (x == null || y == null || z == null) {
        return MISSING;
      }
      return Math.hypot(x, y, z);
    }
    return MISSING;
  }
  if (name === "sum" || name === "mean" || name === "min" || name === "max" || name === "argmin" || name === "argmax") {
    const nums = numericArray(first);
    if (!nums) {
      return MISSING;
    }
    if (name === "sum") {
      return nums.reduce((acc, value) => acc + value, 0);
    }
    if (nums.length === 0) {
      return MISSING;
    }
    if (name === "mean") {
      return nums.reduce((acc, value) => acc + value, 0) / nums.length;
    }
    if (name === "min") {
      return Math.min(...nums);
    }
    if (name === "max") {
      return Math.max(...nums);
    }
    let best = 0;
    for (let i = 1; i < nums.length; i++) {
      if ((name === "argmin" && nums[i] < nums[best]) || (name === "argmax" && nums[i] > nums[best])) {
        best = i;
      }
    }
    return best;
  }
  if (name === "diff" || name === "cumsum") {
    const nums = numericArray(first);
    if (!nums) {
      return MISSING;
    }
    if (name === "diff") {
      const diffs = [];
      for (let i = 1; i < nums.length; i++) {
        diffs.push(nums[i] - nums[i - 1]);
      }
      return diffs;
    }
    const sums = [];
    let total = 0;
    for (const value of nums) {
      total += value;
      sums.push(total);
    }
    return sums;
  }
  if (name === "gradient") {
    const nums = numericArray(first);
    if (!nums || nums.length < 2) {
      return MISSING;
    }
    const spacingArg = args[1];
    let spacing = 1;
    let coords = null;
    if (spacingArg != null && spacingArg !== MISSING) {
      const asNums = numericArray(spacingArg);
      if (asNums) {
        coords = asNums;
      } else {
        const numeric = toNumber(spacingArg);
        if (numeric == null || numeric <= 0) {
          return MISSING;
        }
        spacing = numeric;
      }
    }
    const xs = coords || nums.map((_, index) => index * spacing);
    if (xs.length !== nums.length) {
      return MISSING;
    }
    const slopes = [];
    for (let i = 0; i < nums.length; i++) {
      if (i === 0) {
        slopes.push((nums[1] - nums[0]) / (xs[1] - xs[0]));
      } else if (i === nums.length - 1) {
        slopes.push((nums[i] - nums[i - 1]) / (xs[i] - xs[i - 1]));
      } else {
        slopes.push((nums[i + 1] - nums[i - 1]) / (xs[i + 1] - xs[i - 1]));
      }
    }
    return slopes;
  }
  if (name === "rpy" || name === "ypr" || name === "yrp") {
    const quat = readQuat(first);
    return quat ? eulerFromQuat(quat, name) : MISSING;
  }
  if (name === "quat") {
    const plain = readValue(first);
    if (!plain || typeof plain !== "object") {
      return MISSING;
    }
    const roll = toNumber(plain.roll);
    const pitch = toNumber(plain.pitch);
    const yaw = toNumber(plain.yaw);
    if (roll == null || pitch == null || yaw == null) {
      return MISSING;
    }
    return quatFromRpy(roll, pitch, yaw);
  }
  if (name === "quat_xyzw" || name === "quat_wxyz") {
    const nums = numericArray(first);
    if (!nums || nums.length !== 4) {
      return MISSING;
    }
    if (name === "quat_xyzw") {
      return { x: nums[0], y: nums[1], z: nums[2], w: nums[3] };
    }
    return { w: nums[0], x: nums[1], y: nums[2], z: nums[3] };
  }
  // Legacy WebViz unit conversions that old `.@func` layouts may still use.
  if (name === "mph2kph") {
    const n = toNumber(first);
    return n == null ? MISSING : n * 1.60934;
  }
  if (name === "kph2mph") {
    const n = toNumber(first);
    return n == null ? MISSING : n / 1.60934;
  }
  if (name === "mps2mph") {
    const n = toNumber(first);
    return n == null ? MISSING : n * 2.23694;
  }
  if (name === "mph2mps") {
    const n = toNumber(first);
    return n == null ? MISSING : n / 2.23694;
  }
  if (name === "mps2kph") {
    const n = toNumber(first);
    return n == null ? MISSING : n * 3.6;
  }
  if (name === "kph2mps") {
    const n = toNumber(first);
    return n == null ? MISSING : n / 3.6;
  }
  return MISSING;
}

function applyCall(receiver: EvalResult, name: string, argValues: EvalValue[]): EvalResult {
  if (name === "array") {
    if (isMulti(receiver)) {
      return receiver.values.filter((value) => value !== MISSING).map(readValue);
    }
    return callFunction("array", [single(receiver)]);
  }
  const values = asMulti(receiver);
  if (values.length === 0) {
    return MISSING;
  }
  const mapped = values.map((value) => callFunction(name, [value].concat(argValues)));
  if (!isMulti(receiver) && mapped.length === 1) {
    return mapped[0];
  }
  return { multi: true, values: mapped };
}

function evalNode(
  node: FoxqlNode,
  message: mixed,
  globalVariables: GlobalVariables,
  receiver: EvalResult = MISSING
): EvalResult {
  if (node.type === "literal") {
    return node.value;
  }
  if (node.type === "variable") {
    return Object.prototype.hasOwnProperty.call(globalVariables, node.name) ? globalVariables[node.name] : MISSING;
  }
  if (node.type === "array") {
    const items = node.items.map((item) => single(evalNode(item, message, globalVariables)));
    if (items.some((item) => item === MISSING)) {
      return MISSING;
    }
    return items;
  }
  if (node.type === "unary") {
    const value = toNumber(single(evalNode(node.expr, message, globalVariables)));
    if (value == null) {
      return MISSING;
    }
    return node.op === "-" ? -value : value;
  }
  if (node.type === "not") {
    const value = single(evalNode(node.expr, message, globalVariables));
    if (value === MISSING || typeof readValue(value) !== "boolean") {
      return MISSING;
    }
    return !readValue(value);
  }
  if (node.type === "logical") {
    const left = single(evalNode(node.left, message, globalVariables));
    const right = single(evalNode(node.right, message, globalVariables));
    const lb = left === MISSING ? undefined : readValue(left);
    const rb = right === MISSING ? undefined : readValue(right);
    if (node.op === "and") {
      if (lb === false || rb === false) {
        return false;
      }
      if (lb === true && rb === true) {
        return true;
      }
      return MISSING;
    }
    if (lb === true || rb === true) {
      return true;
    }
    if (lb === false && rb === false) {
      return false;
    }
    return MISSING;
  }
  if (node.type === "binary") {
    const leftResult = evalNode(node.left, message, globalVariables);
    const rightResult = evalNode(node.right, message, globalVariables);
    if (["==", "!=", "<", "<=", ">", ">="].includes(node.op)) {
      const left = single(leftResult);
      const right = single(rightResult);
      if (left === MISSING || right === MISSING) {
        return MISSING;
      }
      if (node.op === "==" || node.op === "!=") {
        if (node.right.type === "literal" && node.right.value === null) {
          const missing = left == null;
          return node.op === "==" ? missing : !missing;
        }
        if (node.left.type === "literal" && node.left.value === null) {
          const missing = right == null;
          return node.op === "==" ? missing : !missing;
        }
      }
      const compared = compareValues(left, node.op, right);
      return compared == null ? MISSING : compared;
    }
    const applyArith = (left, right) => {
      const a = toNumber(left);
      const b = toNumber(right);
      if (a == null || b == null) {
        return MISSING;
      }
      if (node.op === "+") {
        return a + b;
      }
      if (node.op === "-") {
        return a - b;
      }
      if (node.op === "*") {
        return a * b;
      }
      if (node.op === "/") {
        return a / b;
      }
      if (node.op === "%") {
        return b === 0 ? MISSING : a - b * Math.floor(a / b);
      }
      if (node.op === "**") {
        return a ** b;
      }
      return MISSING;
    };
    if (isMulti(leftResult) || isMulti(rightResult)) {
      const leftValues = asMulti(leftResult);
      const rightValues = asMulti(rightResult);
      if (isMulti(leftResult) && isMulti(rightResult) && leftValues.length !== rightValues.length) {
        return MISSING;
      }
      const length = Math.max(leftValues.length, rightValues.length);
      const values = [];
      for (let i = 0; i < length; i++) {
        const left = isMulti(leftResult) ? leftValues[i] : single(leftResult);
        const right = isMulti(rightResult) ? rightValues[i] : single(rightResult);
        values.push(applyArith(left, right));
      }
      return { multi: true, values };
    }
    return applyArith(single(leftResult), single(rightResult));
  }
  if (node.type === "call") {
    if (node.name === "array" && node.args.length === 1) {
      const collected = evalNode(node.args[0], message, globalVariables);
      if (isMulti(collected)) {
        return collected.values.filter((value) => value !== MISSING).map(readValue);
      }
      return callFunction("array", [single(collected)]);
    }
    const args = node.args.map((arg) => single(evalNode(arg, message, globalVariables)));
    if (args.some((arg) => arg === MISSING)) {
      return MISSING;
    }
    return callFunction(node.name, args);
  }
  if (node.type === "selection") {
    let current: EvalResult;
    if (!node.topicName) {
      current = receiver;
    } else {
      current = message;
    }
    for (const part of node.parts) {
      if (part.type === "call" && part.name === "" && part.args.length === 1) {
        current = evalNode(part.args[0], message, globalVariables, current);
        continue;
      }
      if (current === MISSING) {
        return MISSING;
      }
      if (part.type === "name") {
        if (part.name === "") {
          continue;
        }
        const values = asMulti(current).map((value) => {
          if (value == null || value === MISSING) {
            return MISSING;
          }
          const next = isBobject(value) ? getField(value, part.name, true) : value[part.name];
          return next === undefined ? MISSING : next;
        });
        current = isMulti(current) || values.length !== 1 ? { multi: true, values } : values[0];
        continue;
      }
      if (part.type === "slice") {
        const values = [];
        for (const value of asMulti(current)) {
          const length = arrayLength(value);
          if (length == null) {
            continue;
          }
          let start = resolveBound(part.start, globalVariables, 0);
          let end = resolveBound(part.end, globalVariables, length - 1);
          start = normalizeIndex(start, length);
          end = part.end == null && !part.single ? length - 1 : normalizeIndex(end, length);
          if (part.single) {
            const index = normalizeIndex(resolveBound(part.start, globalVariables, 0), length);
            if (index >= 0 && index < length) {
              values.push(readIndex(value, index));
            }
            continue;
          }
          const from = Math.max(0, start);
          const to = Math.min(length - 1, end);
          for (let i = from; i <= to; i++) {
            values.push(readIndex(value, i));
          }
        }
        current = { multi: true, values };
        continue;
      }
      if (part.type === "filter") {
        const kept = asMulti(current).filter((value) => value !== MISSING && filterMatches(value, part, globalVariables));
        current = { multi: true, values: kept };
        continue;
      }
      if (part.type === "call") {
        if (part.name === "") {
          continue;
        }
        const argValues = part.args.map((arg) => single(evalNode(arg, message, globalVariables)));
        if (part.args.length > 0 && argValues.some((arg) => arg === MISSING)) {
          return MISSING;
        }
        if (part.name === "array") {
          current = applyCall(current, "array", argValues);
          continue;
        }
        current = applyCall(current, part.name, argValues);
      }
    }
    return current;
  }
  return MISSING;
}

export function evaluateFoxql(
  node: FoxqlNode,
  message: mixed,
  globalVariables: GlobalVariables
): Array<{| value: mixed, path: string |}> {
  const result = evalNode(node, message, globalVariables);
  const values = asMulti(result).filter((value) => value !== MISSING);
  return values.map((value, index) => ({
    value: readValue(value),
    path: values.length > 1 ? `[${index}]` : "",
  }));
}

export function foxqlHasTimeSeries(node: ?FoxqlNode): boolean {
  if (!node) {
    return false;
  }
  if (node.type === "selection") {
    return node.parts.some((part) => part.type === "call" && isTimeSeriesFunction(part.name));
  }
  if (node.type === "call") {
    return isTimeSeriesFunction(node.name) || node.args.some(foxqlHasTimeSeries);
  }
  if (node.type === "unary" || node.type === "not") {
    return foxqlHasTimeSeries(node.expr);
  }
  if (node.type === "binary" || node.type === "logical") {
    return foxqlHasTimeSeries(node.left) || foxqlHasTimeSeries(node.right);
  }
  return false;
}

export { MISSING };

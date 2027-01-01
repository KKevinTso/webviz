// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type IndicatorStyle = "bulb" | "background";
export type IndicatorOperator = "=" | "<" | "<=" | ">" | ">=";

export type IndicatorRule = {|
  operator: IndicatorOperator,
  rawValue: string,
  color: string,
  label: string,
|};

export type IndicatorConfig = {|
  path: string,
  style: IndicatorStyle,
  rules: IndicatorRule[],
  fallbackLabel: string,
  fallbackColor: string,
  fontSize: number,
|};

export const DEFAULT_INDICATOR_RULE: IndicatorRule = {
  operator: "=",
  rawValue: "",
  color: "#2e7d32",
  label: "",
};

export const DEFAULT_INDICATOR_CONFIG: IndicatorConfig = {
  path: "",
  style: "bulb",
  rules: [],
  fallbackLabel: "",
  fallbackColor: "#616161",
  fontSize: 18,
};

export const COMPARISON_OPTIONS: Array<{| value: IndicatorOperator, label: string |}> = [
  { value: "=", label: "Equal to" },
  { value: "<", label: "Less than" },
  { value: "<=", label: "Less than or equal to" },
  { value: ">", label: "Greater than" },
  { value: ">=", label: "Greater than or equal to" },
];

const STYLES = new Set(["bulb", "background"]);
const OPERATORS = new Set(["=", "<", "<=", ">", ">="]);
const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function finiteNumber(value: mixed, fallback: number): number {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizeColor(value: mixed, fallback: string): string {
  const raw = String(value || "").trim();
  if (HEX_COLOR.test(raw) || /^#([0-9a-fA-F]{0,6})$/.test(raw)) {
    return raw || fallback;
  }
  return raw ? raw : fallback;
}

export function resolvedColor(value: mixed, fallback: string): string {
  const raw = String(value || "").trim();
  return HEX_COLOR.test(raw) ? raw : fallback;
}

function normalizeOperator(value: mixed): IndicatorOperator {
  const raw = String(value || "");
  if (raw === "==") {
    return "=";
  }
  return OPERATORS.has(raw) ? ((raw: any): IndicatorOperator) : DEFAULT_INDICATOR_RULE.operator;
}

export function mergeIndicatorRule(raw: mixed): IndicatorRule {
  const rule = raw && typeof raw === "object" ? raw : {};
  return {
    operator: normalizeOperator(rule.operator),
    rawValue:
      rule.rawValue == null && rule.raw_value == null
        ? ""
        : String(rule.rawValue != null ? rule.rawValue : rule.raw_value),
    color: normalizeColor(rule.color, DEFAULT_INDICATOR_RULE.color),
    label: rule.label == null ? "" : String(rule.label),
  };
}

export function mergeIndicatorConfig(raw: mixed): IndicatorConfig {
  const config = raw && typeof raw === "object" ? raw : {};
  const rulesIn = Array.isArray(config.rules) ? config.rules : [];
  const style = STYLES.has(config.style) ? config.style : DEFAULT_INDICATOR_CONFIG.style;
  const fontSize = finiteNumber(
    config.fontSize != null ? config.fontSize : config.font_size,
    DEFAULT_INDICATOR_CONFIG.fontSize
  );
  return {
    path: config.path == null ? "" : String(config.path),
    style,
    rules: rulesIn.map(mergeIndicatorRule),
    fallbackLabel:
      config.fallbackLabel == null && config.fallback_label == null
        ? DEFAULT_INDICATOR_CONFIG.fallbackLabel
        : String(config.fallbackLabel != null ? config.fallbackLabel : config.fallback_label),
    fallbackColor: normalizeColor(
      config.fallbackColor != null ? config.fallbackColor : config.fallback_color,
      DEFAULT_INDICATOR_CONFIG.fallbackColor
    ),
    fontSize: fontSize > 0 ? fontSize : DEFAULT_INDICATOR_CONFIG.fontSize,
  };
}

export function formatIndicatorValue(value: mixed): string {
  if (value == null) {
    return "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (
    typeof value === "object" &&
    value != null &&
    typeof value.toString === "function" &&
    value.constructor &&
    value.constructor.name === "BigInt"
  ) {
    return String(value);
  }
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch (error) {
    return String(value);
  }
}

export function parseCompareWith(raw: string): string | number | boolean {
  const text = String(raw == null ? "" : raw).trim();
  if (text === "true") {
    return true;
  }
  if (text === "false") {
    return false;
  }
  if (text !== "" && Number.isFinite(Number(text))) {
    return Number(text);
  }
  return String(raw == null ? "" : raw);
}

function asNumber(value: mixed): ?number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "object" && value != null && value.constructor && value.constructor.name === "BigInt") {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : undefined;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

function asBoolean(value: mixed): ?boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (value === "true" || value === 1 || value === "1") {
    return true;
  }
  if (value === "false" || value === 0 || value === "0") {
    return false;
  }
  return undefined;
}

export function valuesEqual(actual: mixed, expected: string | number | boolean): boolean {
  if (typeof actual === "boolean" || typeof expected === "boolean") {
    const left = asBoolean(actual);
    const right = asBoolean(expected);
    if (left != null && right != null) {
      return left === right;
    }
  }
  const leftNumber = asNumber(actual);
  const rightNumber = asNumber(expected);
  if (leftNumber != null && rightNumber != null && (typeof actual !== "string" || typeof expected === "number")) {
    return leftNumber === rightNumber;
  }
  if (typeof actual === "string" && typeof expected === "string") {
    return actual === expected;
  }
  if (typeof actual === "string" && typeof expected === "number") {
    return actual === String(expected) || asNumber(actual) === expected;
  }
  return formatIndicatorValue(actual) === formatIndicatorValue(expected);
}

function compareOrder(actual: mixed, expected: string | number | boolean): ?number {
  const leftNumber = asNumber(actual);
  const rightNumber = asNumber(expected);
  if (leftNumber != null && rightNumber != null) {
    if (leftNumber < rightNumber) {
      return -1;
    }
    if (leftNumber > rightNumber) {
      return 1;
    }
    return 0;
  }
  const leftText = formatIndicatorValue(actual);
  const rightText = formatIndicatorValue(expected);
  if (leftText === rightText) {
    return 0;
  }
  return leftText < rightText ? -1 : 1;
}

export function ruleMatches(value: mixed, rule: IndicatorRule): boolean {
  if (value == null) {
    return false;
  }
  const expected = parseCompareWith(rule.rawValue);
  if (rule.operator === "=") {
    return valuesEqual(value, expected);
  }
  const order = compareOrder(value, expected);
  if (order == null) {
    return false;
  }
  if (rule.operator === "<") {
    return order < 0;
  }
  if (rule.operator === "<=") {
    return order <= 0;
  }
  if (rule.operator === ">") {
    return order > 0;
  }
  if (rule.operator === ">=") {
    return order >= 0;
  }
  return false;
}

export function firstMatchingRule(value: mixed, rules: $ReadOnlyArray<IndicatorRule>): ?IndicatorRule {
  for (const rule of rules) {
    if (ruleMatches(value, rule)) {
      return rule;
    }
  }
  return null;
}

export function resolveIndicatorDisplay(
  value: mixed,
  config: IndicatorConfig
): {| color: string, label: string, matched: boolean |} {
  const match = firstMatchingRule(value, config.rules);
  if (match) {
    return {
      color: resolvedColor(match.color, DEFAULT_INDICATOR_RULE.color),
      label: match.label || formatIndicatorValue(value),
      matched: true,
    };
  }
  return {
    color: resolvedColor(config.fallbackColor, DEFAULT_INDICATOR_CONFIG.fallbackColor),
    label: config.fallbackLabel || formatIndicatorValue(value),
    matched: false,
  };
}

export function moveRule(rules: $ReadOnlyArray<IndicatorRule>, from: number, to: number): IndicatorRule[] {
  if (from === to || from < 0 || to < 0 || from >= rules.length || to >= rules.length) {
    return rules.slice();
  }
  const next = rules.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function contrastTextColor(color: string): string {
  const raw = String(color || "").replace("#", "");
  const hex =
    raw.length === 3
      ? raw
          .split("")
          .map((part) => part + part)
          .join("")
      : raw;
  if (hex.length !== 6) {
    return "#ffffff";
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.6 ? "#111111" : "#ffffff";
}

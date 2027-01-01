// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  firstMatchingRule,
  mergeIndicatorConfig,
  moveRule,
  parseCompareWith,
  resolveIndicatorDisplay,
  ruleMatches,
} from "./indicatorMath";

describe("indicatorMath", () => {
  it("uses documented defaults", () => {
    expect(mergeIndicatorConfig({})).toEqual({
      path: "",
      style: "bulb",
      rules: [],
      fallbackLabel: "",
      fallbackColor: "#616161",
      fontSize: 18,
    });
  });

  it("parses compare-with as string, number, or boolean", () => {
    expect(parseCompareWith("true")).toBe(true);
    expect(parseCompareWith("false")).toBe(false);
    expect(parseCompareWith("8.5")).toBe(8.5);
    expect(parseCompareWith("OK")).toBe("OK");
  });

  it("matches equal, less, and greater comparisons", () => {
    expect(ruleMatches(8.569377899169922, { operator: ">", rawValue: "8", color: "#0f0", label: "far" })).toBe(true);
    expect(ruleMatches(8.569377899169922, { operator: "<", rawValue: "8", color: "#0f0", label: "near" })).toBe(false);
    expect(ruleMatches("OK", { operator: "=", rawValue: "OK", color: "#0f0", label: "ok" })).toBe(true);
    expect(ruleMatches(true, { operator: "=", rawValue: "true", color: "#0f0", label: "yes" })).toBe(true);
    expect(ruleMatches(8, { operator: "<=", rawValue: "8", color: "#0f0", label: "eq" })).toBe(true);
    expect(ruleMatches(8, { operator: ">=", rawValue: "8", color: "#0f0", label: "eq" })).toBe(true);
  });

  it("uses the first matching rule", () => {
    const rules = [
      { operator: ">", rawValue: "8", color: "#ff0000", label: "high" },
      { operator: ">", rawValue: "1", color: "#00ff00", label: "low" },
    ];
    expect(firstMatchingRule(8.569377899169922, rules).label).toBe("high");
    const display = resolveIndicatorDisplay(8.569377899169922, mergeIndicatorConfig({ rules }));
    expect(display.label).toBe("high");
    expect(display.color).toBe("#ff0000");
    expect(display.matched).toBe(true);
  });

  it("uses fallback when no rule matches", () => {
    const display = resolveIndicatorDisplay(
      1,
      mergeIndicatorConfig({
        rules: [{ operator: ">", rawValue: "10", color: "#ff0000", label: "high" }],
        fallbackLabel: "Idle",
        fallbackColor: "#888888",
      })
    );
    expect(display).toEqual({ color: "#888888", label: "Idle", matched: false });
  });

  it("reorders rules", () => {
    const rules = [
      { operator: "=", rawValue: "a", color: "#111111", label: "A" },
      { operator: "=", rawValue: "b", color: "#222222", label: "B" },
      { operator: "=", rawValue: "c", color: "#333333", label: "C" },
    ];
    expect(moveRule(rules, 2, 0).map((rule) => rule.label)).toEqual(["C", "A", "B"]);
  });
});

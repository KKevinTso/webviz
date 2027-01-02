// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { rawMessagesRejectsTimeSeries } from "./rawMessagesFoxql";
import { evaluateFoxql } from "webviz-core/src/components/MessagePathSyntax/evaluateFoxql";
import { parseFoxql } from "webviz-core/src/components/MessagePathSyntax/parseFoxql";

function evalPath(path: string, message: any) {
  const parsed = parseFoxql(path);
  if (!parsed) {
    throw new Error(`failed to parse ${path}`);
  }
  return evaluateFoxql(parsed.ast, message, {}).map(({ value }) => value);
}

describe("Raw Messages FoxQL", () => {
  const pose = {
    x: 8.569377899169922,
    y: -1.5,
    theta: 1.2,
    name: "Ready",
    enabled: 1,
    values: [3, 5, 7, 9],
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  };

  it("evaluates documented Raw Messages functions and chains", () => {
    expect(evalPath("atan2(/turtle1/pose.y, /turtle1/pose.x)", pose)[0]).toBeCloseTo(Math.atan2(-1.5, pose.x));
    expect(evalPath("hypot(/turtle1/pose.x, /turtle1/pose.y)", pose)[0]).toBeCloseTo(Math.hypot(pose.x, -1.5));
    expect(evalPath("/turtle1/pose.y.abs()", pose)).toEqual([1.5]);
    expect(evalPath("/turtle1/pose.theta.degrees()", pose)[0]).toBeCloseTo((1.2 * 180) / Math.PI);
    expect(evalPath("/turtle1/pose.x.add(1).mul(2)", pose)[0]).toBeCloseTo((pose.x + 1) * 2);
    expect(evalPath("/turtle1/pose.x.int()", pose)).toEqual([8]);
    expect(evalPath("/turtle1/pose.x.string()", pose)).toEqual(["8.569377899169922"]);
    expect(evalPath("/turtle1/pose.enabled.bool()", pose)).toEqual([true]);
    expect(evalPath('concat(/turtle1/pose.name, "!")', pose)).toEqual(["Ready!"]);
    expect(evalPath("/turtle1/pose.name.lower()", pose)).toEqual(["ready"]);
    expect(evalPath("/turtle1/pose.values.length()", pose)).toEqual([4]);
    expect(evalPath("/turtle1/pose.values.diff()", pose)).toEqual([[2, 2, 2]]);
    expect(evalPath("/turtle1/pose.values.cumsum()", pose)).toEqual([[3, 8, 15, 24]]);
    expect(evalPath("/turtle1/pose.values.sum()", pose)).toEqual([24]);
    expect(evalPath("/turtle1/pose.values.mean()", pose)).toEqual([6]);
    expect(evalPath("/turtle1/pose.values.min()", pose)).toEqual([3]);
    expect(evalPath("/turtle1/pose.values.max()", pose)).toEqual([9]);
    expect(evalPath("/turtle1/pose.values.argmin()", pose)).toEqual([0]);
    expect(evalPath("/turtle1/pose.values.argmax()", pose)).toEqual([3]);
    expect(evalPath('/turtle1/pose.name.contains("ead")', pose)).toEqual([true]);
    expect(evalPath('/turtle1/pose.name.starts_with("Re")', pose)).toEqual([true]);
    expect(evalPath('/turtle1/pose.name.ends_with("dy")', pose)).toEqual([true]);
    expect(evalPath("/turtle1/pose.orientation.norm()", { orientation: { x: 3, y: 4, z: 0, w: 1 } })[0]).toBeCloseTo(5);
    expect(evalPath("/turtle1/pose.orientation.rpy().yaw", pose)[0]).toBeCloseTo(0);
    expect(evalPath("/turtle1/pose.orientation.rpy().yaw.degrees()", pose)[0]).toBeCloseTo(0);
    expect(evalPath("array(/turtle1/pose.values[:]).length()", pose)).toEqual([4]);
  });

  it("keeps time-series functions unsupported in Raw Messages", () => {
    expect(rawMessagesRejectsTimeSeries("/turtle1/pose.x.derivative()")).toBe(true);
    expect(rawMessagesRejectsTimeSeries("/turtle1/pose.x.delta()")).toBe(true);
    expect(rawMessagesRejectsTimeSeries("/turtle1/pose.x.integral()")).toBe(true);
    expect(rawMessagesRejectsTimeSeries("/turtle1/pose.x.timedelta()")).toBe(true);
    expect(rawMessagesRejectsTimeSeries("/turtle1/pose.x.@derivative")).toBe(true);
    expect(rawMessagesRejectsTimeSeries("/turtle1/pose.x.abs()")).toBe(false);
  });
});

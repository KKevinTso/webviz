// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { evaluateFoxql } from "./evaluateFoxql";
import { parseFoxql } from "./parseFoxql";
import parseRosPath from "./parseRosPath";

function evalPath(path: string, message: any, globals: any = {}) {
  const parsed = parseFoxql(path);
  if (!parsed) {
    throw new Error(`failed to parse ${path}`);
  }
  return evaluateFoxql(parsed.ast, message, globals).map(({ value }) => value);
}

describe("parseFoxql", () => {
  it("parses backtick identifiers and legacy double quotes", () => {
    expect(parseRosPath("`/turtle1/pose`.x")).toMatchObject({ topicName: "/turtle1/pose" });
    expect(parseRosPath('/turtle1/pose."x"')).toMatchObject({ topicName: "/turtle1/pose" });
    expect(parseRosPath('"/turtle1/pose".x')).toMatchObject({ topicName: "/turtle1/pose" });
  });

  it("keeps historical paths on the original grammar", () => {
    expect(parseRosPath("/turtle1/pose.x")).toEqual({
      topicName: "/turtle1/pose",
      messagePath: [{ type: "name", name: "x" }],
      modifier: null,
    });
    expect(parseRosPath("/turtle1/pose.x.@abs")).toMatchObject({ modifier: "abs" });
  });

  it("evaluates field access, slices, filters, variables, and functions", () => {
    const message = {
      x: 8.569327899169922,
      y: -1.5,
      nested: { name: "front" },
      values: [3, 5, 7, 9, 10],
      readers: [
        { id: 1, name: "Ashley", active: true },
        { id: 2, name: "Baron", active: false },
      ],
    };
    expect(evalPath("/turtle1/pose.x", message)).toEqual([8.569327899169922]);
    expect(evalPath("`/turtle1/pose`.x", message)).toEqual([8.569327899169922]);
    expect(evalPath("/turtle1/pose.values[-1]", message)).toEqual([10]);
    expect(evalPath("/turtle1/pose.values[:-2]", message)).toEqual([3, 5, 7, 9]);
    expect(evalPath("/turtle1/pose.values[$start:$end]", message, { start: 1, end: 2 })).toEqual([5, 7]);
    expect(evalPath("/turtle1/pose.readers[:]{id==$id}.name", message, { id: 1 })).toEqual(["Ashley"]);
    expect(evalPath("/turtle1/pose.readers[:]{active==true}.name", message)).toEqual(["Ashley"]);
    expect(evalPath("/turtle1/pose.x.abs()", message)).toEqual([8.569327899169922]);
    expect(evalPath("/turtle1/pose.y.abs()", message)).toEqual([1.5]);
    expect(evalPath("/turtle1/pose.x * 2", message)).toEqual([17.138655798339844]);
    expect(evalPath("/turtle1/pose.x > 8", message)).toEqual([true]);
    expect(evalPath("norm([3, 4])", message)).toEqual([5]);
    expect(evalPath("/turtle1/pose.matrix[0][1]", { matrix: [[1, 2], [3, 4]] })).toEqual([2]);
    expect(evalPath("/turtle1/pose.values.length()", message)).toEqual([5]);
    expect(evalPath("/turtle1/pose.nested.name.upper()", message)).toEqual(["FRONT"]);
    expect(evalPath("/turtle1/pose.x.@abs()", message)).toEqual([8.569327899169922]);
  });
});

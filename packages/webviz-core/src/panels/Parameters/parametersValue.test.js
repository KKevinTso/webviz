// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { filterParameters, formatParameterValue, parameterKind, parseEditedValue } from "./parametersValue";

describe("parametersValue", () => {
  it("classifies documented parameter value kinds", () => {
    expect(parameterKind({ name: "/flag", value: true })).toBe("boolean");
    expect(parameterKind({ name: "/count", value: 3 })).toBe("number");
    expect(parameterKind({ name: "/name", value: "turtle" })).toBe("string");
    expect(parameterKind({ name: "/list", value: [1, 2] })).toBe("array");
    expect(parameterKind({ name: "/dict", value: { p: 1 } })).toBe("object");
    expect(parameterKind({ name: "/bytes", value: "QUJDRA==", type: "byte_array" })).toBe("byte_array");
    expect(parameterKind({ name: "/gain", value: 1.5, type: "float64" })).toBe("float64");
  });

  it("parses edited values and rejects invalid JSON arrays", () => {
    expect(parseEditedValue("number", "4.5", { name: "/gain", value: 1 })).toEqual({ value: 4.5 });
    expect(parseEditedValue("boolean", "false", { name: "/flag", value: true })).toEqual({ value: false });
    expect(parseEditedValue("array", "[1,2,3]", { name: "/list", value: [1] }).value).toEqual([1, 2, 3]);
    expect(parseEditedValue("array", "{}", { name: "/list", value: [1] }).error).toMatch(/JSON array/);
  });

  it("filters by parameter name as the user types", () => {
    const parameters = [{ name: "/turtlesim/background_r", value: 69 }, { name: "/robot_name", value: "turtle1" }];
    expect(filterParameters(parameters, "").map((item) => item.name)).toEqual([
      "/turtlesim/background_r",
      "/robot_name",
    ]);
    expect(filterParameters(parameters, "turtle").map((item) => item.name)).toEqual(["/turtlesim/background_r"]);
    expect(formatParameterValue({ name: "/flag", value: true })).toBe("true");
  });
});

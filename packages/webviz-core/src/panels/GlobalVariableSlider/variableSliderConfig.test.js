// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  DEFAULT_VARIABLE_SLIDER_CONFIG,
  mergeVariableSliderConfig,
  normalizeVariableName,
  snapSliderValue,
} from "./variableSliderConfig";

describe("variableSliderConfig", () => {
  it("falls back to defaults when min, max, step, or the variable name are missing", () => {
    expect(mergeVariableSliderConfig({})).toEqual(DEFAULT_VARIABLE_SLIDER_CONFIG);
    expect(mergeVariableSliderConfig({ sliderProps: { min: undefined, max: undefined, step: undefined } })).toEqual(
      DEFAULT_VARIABLE_SLIDER_CONFIG
    );
  });

  it("keeps fractional min, max, and step", () => {
    expect(
      mergeVariableSliderConfig({
        globalVariableName: "speed",
        sliderProps: { min: -0.5, max: 1.5, step: 0.25 },
      })
    ).toEqual({
      globalVariableName: "speed",
      sliderProps: { min: -0.5, max: 1.5, step: 0.25 },
    });
  });

  it("strips a leading $ from the variable name", () => {
    expect(normalizeVariableName(" $threshold ")).toBe("threshold");
    expect(mergeVariableSliderConfig({ globalVariableName: "$pose_x" }).globalVariableName).toBe("pose_x");
  });

  it("snaps a value onto the current min, max, and step", () => {
    expect(snapSliderValue(4.2, 0, 10, 1)).toBe(4);
    expect(snapSliderValue(0.37, 0, 1, 0.1)).toBe(0.4);
    expect(snapSliderValue(-3, 0, 5, 0.5)).toBe(0);
    expect(snapSliderValue(9, 0, 5, 0.5)).toBe(5);
  });
});

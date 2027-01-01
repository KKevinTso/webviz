// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { headingOrientation, measureDistanceLabel, resolveFollowMode } from "./followMode";

describe("followMode", () => {
  it("derives follow mode from legacy followTf settings", () => {
    expect(resolveFollowMode({ followTf: null })).toBe("off");
    expect(resolveFollowMode({ followTf: "base_link", followOrientation: false })).toBe("position");
    expect(resolveFollowMode({ followTf: "base_link", followOrientation: true })).toBe("pose");
    expect(resolveFollowMode({ followMode: "heading", followTf: "base_link" })).toBe("heading");
  });

  it("keeps only yaw when converting an orientation to heading", () => {
    const heading = headingOrientation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 });
    expect(heading.x).toBeCloseTo(0);
    expect(heading.y).toBeCloseTo(0);
    expect(heading.z).toBeCloseTo(Math.SQRT1_2);
    expect(heading.w).toBeCloseTo(Math.SQRT1_2);
  });

  it("formats a 3-4-5 distance", () => {
    expect(measureDistanceLabel({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBe("5.00 m");
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { decodeCdr, encodeCdr } from "./cdr";

describe("encodeCdr", () => {
  it("round-trips a Twist-like message", () => {
    const definition = `geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`;
    const message = {
      linear: { x: 1.5, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: 0.25 },
    };
    expect(decodeCdr(encodeCdr(message, definition), definition)).toEqual(message);
  });

  it("round-trips a string field", () => {
    const definition = "string data";
    expect(decodeCdr(encodeCdr({ data: "hello" }, definition), definition)).toEqual({ data: "hello" });
  });
});

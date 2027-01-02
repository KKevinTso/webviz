// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { appendFieldPath } from "./rawMessagesDrag";

describe("rawMessagesDrag", () => {
  it("builds a FoxQL field path from a tree key path", () => {
    expect(appendFieldPath("/turtle1/pose", ["x"])).toBe("/turtle1/pose.x");
    expect(appendFieldPath("/tf.transforms", ["rotation", 0])).toBe("/tf.transforms[0].rotation");
    expect(appendFieldPath("/topic", ["sensor name"])).toBe("/topic.`sensor name`");
  });
});

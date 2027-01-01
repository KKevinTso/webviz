// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import getTransformStatus from "webviz-core/src/panels/ThreeDimensionalViz/transformStatus";

const marker = {
  message: {
    header: { frame_id: "cube_frame", stamp: { sec: 1, nsec: 0 } },
  },
};

describe("getTransformStatus", () => {
  it("reports a missing transform when TF is absent", () => {
    const status = getTransformStatus({
      frame: { "/cube_marker": [marker] },
      topics: [{ name: "/cube_marker", datatype: "visualization_msgs/Marker" }],
      transforms: new Transforms([]),
      rootTf: "map",
    });
    expect(status).toContain("missing transform");
  });

  it("reads frame ids from binary-style accessors", () => {
    const status = getTransformStatus({
      frame: {
        "/cube_marker": [
          {
            message: {
              header: () => ({
                frame_id: () => "cube_frame",
              }),
            },
          },
        ],
      },
      topics: [{ name: "/cube_marker", datatype: "visualization_msgs/Marker" }],
      transforms: new Transforms([]),
      rootTf: "map",
    });
    expect(status).toContain("missing transform");
  });

  it("does not report a missing transform after the frame can reach the root", () => {
    const transforms = new Transforms([
      {
        childFrame: "cube_frame",
        parentFrame: "world",
        pose: {
          position: { x: 0, y: 0, z: 0 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
      },
    ]);
    const status = getTransformStatus({
      frame: { "/cube_marker": [marker] },
      topics: [{ name: "/cube_marker", datatype: "visualization_msgs/Marker" }],
      transforms,
      rootTf: "world",
    });
    expect(status).toBe("Transforms available");
  });
});

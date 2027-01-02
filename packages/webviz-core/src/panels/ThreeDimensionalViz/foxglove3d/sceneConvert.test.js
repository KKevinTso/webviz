// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { convertTopicMessage } from "./sceneConvert";
import { synchronizeTopics } from "./sync";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";

const transforms = new Transforms([
  {
    parentFrame: "world",
    childFrame: "base_link",
    pose: { position: { x: 1, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
  },
]);

describe("sceneConvert", () => {
  it("turns SceneUpdate cubes, triangles, and text into markers", () => {
    const result = convertTopicMessage({
      topic: "/scene",
      datatype: "foxglove.SceneUpdate",
      message: {
        entities: [
          {
            id: "demo",
            frame_id: "base_link",
            timestamp: { sec: 1, nsec: 0 },
            cubes: [{ pose: { position: { x: 0, y: 0, z: 0.4 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }, size: { x: 0.4, y: 0.4, z: 0.4 }, color: { r: 0.1, g: 0.8, b: 0.2, a: 1 } }],
            triangles: [{ pose: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }, points: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }], color: { r: 1, g: 0.8, b: 0.1, a: 1 } }],
            texts: [{ pose: { position: { x: 0, y: 0, z: 1 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }, text: "scene", font_size: 0.2, color: { r: 1, g: 1, b: 1, a: 1 } }],
          },
        ],
      },
      transforms,
      rootTf: "world",
      meshes: {},
      meshUpAxis: "z",
      ignoreColladaUpAxis: false,
    });
    expect(result.markers.map((marker) => marker.type).sort((a, b) => a - b)).toEqual([1, 9, 11]);
    expect(result.markers.find((marker) => marker.type === 1).pose.position.x).toBe(1);
  });

  it("projects a camera image onto a double-sided plane", () => {
    const result = convertTopicMessage({
      topic: "/camera/image",
      datatype: "sensor_msgs/Image",
      message: {
        header: { stamp: { sec: 1, nsec: 0 }, frame_id: "world" },
        height: 2,
        width: 2,
        encoding: "rgb8",
        data: [220, 40, 40, 40, 40, 220, 40, 220, 40, 220, 220, 40],
      },
      cameraInfo: { width: 2, height: 2, K: [2, 0, 1, 0, 2, 1, 0, 0, 1] },
      transforms,
      rootTf: "world",
      meshes: {},
      meshUpAxis: "z",
      ignoreColladaUpAxis: false,
      imageDistance: 2,
    });
    expect(result.status).toContain("camera image 2x2");
    expect(result.markers).toHaveLength(1);
    expect(result.markers[0].points.length).toBe(48);
    expect(result.markers[0].colors.length).toBe(48);
  });

  it("renders occupied voxels as triangle cubes", () => {
    const result = convertTopicMessage({
      topic: "/voxels",
      datatype: "foxglove.VoxelGrid",
      message: {
        frame_id: "world",
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
        column_count: 1,
        row_count: 1,
        cell_size: { x: 0.3, y: 0.3, z: 0.3 },
        cell_stride: 1,
        row_stride: 1,
        slice_stride: 1,
        data: [1],
      },
      transforms,
      rootTf: "world",
      meshes: {},
      meshUpAxis: "z",
      ignoreColladaUpAxis: false,
    });
    expect(result.markers).toHaveLength(1);
    expect(result.markers[0].type).toBe(11);
    expect(result.markers[0].points.length).toBe(36);
  });
});

describe("synchronizeTopics", () => {
  it("waits when a synced topic is late and matches equal stamps", () => {
    const early = {
      topic: "/a",
      receiveTime: { sec: 1, nsec: 0 },
      message: { timestamp: { sec: 1, nsec: 0 } },
    };
    const late = {
      topic: "/b",
      receiveTime: { sec: 1, nsec: 50000000 },
      message: { timestamp: { sec: 1, nsec: 50000000 } },
    };
    const waiting = synchronizeTopics(["/a", "/b"], { "/a": [early], "/b": [late] });
    expect(waiting.waiting).toBe(true);
    const arrived = synchronizeTopics(
      ["/a", "/b"],
      {
        "/a": [early],
        "/b": [{ topic: "/b", receiveTime: { sec: 1, nsec: 50000000 }, message: { timestamp: { sec: 1, nsec: 0 } } }],
      },
      { sec: 1, nsec: 0 }
    );
    expect(arrived.waiting).toBe(true);
    expect(arrived.stamps["/b"]).toBe(null);
    const matchedMsg = {
      topic: "/b",
      receiveTime: { sec: 1, nsec: 0 },
      message: { timestamp: { sec: 1, nsec: 0 } },
    };
    const matched = synchronizeTopics(["/a", "/b"], { "/a": [early], "/b": [matchedMsg] });
    expect(matched.waiting).toBe(false);
    expect(matched.matched["/b"]).toBe(matchedMsg);
  });
});

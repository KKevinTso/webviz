// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  addStampedTransforms,
  buildTransformTreeNodes,
  capFrameTransforms,
  emptyTransformHistory,
  extractStampedTransforms,
  frameIsInHistory,
  isTransformDatatype,
  MAX_TRANSFORMS_PER_FRAME,
  nearestTransform,
  resolveSceneRoot,
  transformElementsNear,
} from "./transformMessages";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";

const identity = { x: 0, y: 0, z: 0, w: 1 };

describe("transformMessages", () => {
  it("recognizes ROS TF and Foxglove FrameTransform datatypes", () => {
    expect(isTransformDatatype("tf2_msgs/TFMessage")).toBe(true);
    expect(isTransformDatatype("tf/tfMessage")).toBe(true);
    expect(isTransformDatatype("foxglove.FrameTransform")).toBe(true);
    expect(isTransformDatatype("foxglove.FrameTransforms")).toBe(true);
    expect(isTransformDatatype("visualization_msgs/Marker")).toBe(false);
  });

  it("extracts ROS tf2_msgs/TFMessage parent and child frames", () => {
    const stamped = extractStampedTransforms(
      {
        transforms: [
          {
            header: { frame_id: "world", stamp: { sec: 1, nsec: 2 } },
            child_frame_id: "turtle1",
            transform: { translation: { x: 1, y: 2, z: 0 }, rotation: identity },
          },
        ],
      },
      "tf2_msgs/TFMessage",
      { sec: 9, nsec: 0 }
    );
    expect(stamped).toEqual([
      {
        childFrame: "turtle1",
        parentFrame: "world",
        pose: { position: { x: 1, y: 2, z: 0 }, orientation: identity },
        stamp: { sec: 1, nsec: 2 },
      },
    ]);
  });

  it("extracts foxglove.FrameTransform and FrameTransforms", () => {
    const single = extractStampedTransforms(
      {
        timestamp: { sec: 3, nsec: 4 },
        parent_frame_id: "world",
        child_frame_id: "base_link",
        translation: { x: 0.5, y: 0, z: 0 },
        rotation: identity,
      },
      "foxglove.FrameTransform",
      { sec: 0, nsec: 0 }
    );
    expect(single[0].parentFrame).toBe("world");
    expect(single[0].childFrame).toBe("base_link");
    expect(single[0].stamp).toEqual({ sec: 3, nsec: 4 });

    const batch = extractStampedTransforms(
      {
        transforms: [
          {
            timestamp: { sec: 5, nsec: 0 },
            parent_frame_id: "base_link",
            child_frame_id: "cube_frame",
            translation: { x: 0, y: 1, z: 0 },
            rotation: identity,
          },
        ],
      },
      "foxglove.FrameTransforms",
      { sec: 0, nsec: 0 }
    );
    expect(batch[0].childFrame).toBe("cube_frame");
  });

  it("keeps at most 10000 transforms of history per frame", () => {
    const transforms = [];
    for (let i = 0; i < MAX_TRANSFORMS_PER_FRAME + 5; i++) {
      transforms.push({
        childFrame: "base_link",
        parentFrame: "world",
        pose: { position: { x: i, y: 0, z: 0 }, orientation: identity },
        stamp: { sec: i, nsec: 0 },
      });
    }
    const capped = capFrameTransforms(transforms);
    expect(capped).toHaveLength(MAX_TRANSFORMS_PER_FRAME);
    expect(capped[0].stamp.sec).toBe(5);
    expect(capped[capped.length - 1].stamp.sec).toBe(MAX_TRANSFORMS_PER_FRAME + 4);

    let history = emptyTransformHistory();
    history = addStampedTransforms(history, transforms);
    expect(history.frames.base_link.transforms).toHaveLength(MAX_TRANSFORMS_PER_FRAME);
    expect(history.frames.base_link.count).toBe(MAX_TRANSFORMS_PER_FRAME + 5);
  });

  it("does not treat a frame from another source as part of the current history", () => {
    let history = emptyTransformHistory();
    history = addStampedTransforms(history, [
      {
        childFrame: "child_frame",
        parentFrame: "parent_frame",
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: identity },
        stamp: { sec: 1, nsec: 0 },
      },
    ]);
    expect(frameIsInHistory(history, "parent_frame")).toBe(true);
    expect(frameIsInHistory(history, "child_frame")).toBe(true);
    expect(frameIsInHistory(history, "turtle1")).toBe(false);
  });

  it("uses the transform tree root when the default map frame is absent", () => {
    const transforms = new Transforms([
      {
        childFrame: "cube_frame",
        parentFrame: "world",
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: identity },
      },
    ]);
    expect(resolveSceneRoot(transforms, null, "map")).toBe("world");
  });

  it("builds a parent/child tree with latest time and counts", () => {
    let history = emptyTransformHistory();
    history = addStampedTransforms(history, [
      {
        childFrame: "turtle1",
        parentFrame: "world",
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: identity },
        stamp: { sec: 10, nsec: 0 },
      },
      {
        childFrame: "carrot",
        parentFrame: "turtle1",
        pose: { position: { x: 1, y: 0, z: 0 }, orientation: identity },
        stamp: { sec: 11, nsec: 0 },
      },
    ]);
    const roots = buildTransformTreeNodes(history);
    expect(roots).toHaveLength(1);
    expect(roots[0].id).toBe("world");
    expect(roots[0].children[0].id).toBe("turtle1");
    expect(roots[0].children[0].count).toBe(1);
    expect(roots[0].children[0].children[0].id).toBe("carrot");

    const nearest = nearestTransform(history.frames.turtle1.transforms, { sec: 10, nsec: 0 });
    expect(nearest && nearest.childFrame).toBe("turtle1");
    expect(
      transformElementsNear(history, { sec: 11, nsec: 0 })
        .map((item) => item.childFrame)
        .sort()
    ).toEqual(["carrot", "turtle1"]);
  });

  it("applies a child pose relative to its parent frame", () => {
    const transforms = new Transforms([
      {
        childFrame: "base_link",
        parentFrame: "world",
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: identity },
      },
      {
        childFrame: "camera",
        parentFrame: "base_link",
        pose: { position: { x: 0.4, y: 0, z: 1.4 }, orientation: identity },
      },
    ]);
    const output = {
      position: { x: 0, y: 0, z: 0 },
      orientation: { ...identity },
    };
    const relative = transforms.apply(
      output,
      { position: { x: 0, y: 0, z: 0 }, orientation: identity },
      "camera",
      "base_link"
    );
    expect(relative).toBeTruthy();
    expect(relative.position.x).toBeCloseTo(0.4);
    expect(relative.position.y).toBeCloseTo(0);
    expect(relative.position.z).toBeCloseTo(1.4);
    expect(transforms.get("camera").isChildOfTransform("base_link")).toBe(true);
  });
});

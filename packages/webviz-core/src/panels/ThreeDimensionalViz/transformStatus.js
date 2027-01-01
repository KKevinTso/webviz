// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import {
  isTransformDatatype,
  readMessageFrameId,
} from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";
import type { Frame, Topic } from "webviz-core/src/players/types";

const IDENTITY_POSE = {
  position: { x: 0, y: 0, z: 0 },
  orientation: { x: 0, y: 0, z: 0, w: 1 },
};

export default function getTransformStatus({
  frame,
  topics,
  transforms,
  rootTf,
}: {|
  frame: ?Frame,
  topics: $ReadOnlyArray<Topic>,
  transforms: Transforms,
  rootTf: ?string,
|}): string {
  if (!frame) {
    return "Waiting for messages";
  }
  const datatypeByTopic = {};
  for (const topic of topics) {
    datatypeByTopic[topic.name] = topic.datatype;
  }

  const missingFrames = new Set();
  let sawRenderableFrame = false;
  for (const topicName of Object.keys(frame)) {
    if (isTransformDatatype(datatypeByTopic[topicName])) {
      continue;
    }
    for (const message of frame[topicName] || []) {
      const frameId = readMessageFrameId(message.message);
      if (!frameId) {
        continue;
      }
      sawRenderableFrame = true;
      if (rootTf && frameId === rootTf) {
        continue;
      }
      const output = {
        position: { ...IDENTITY_POSE.position },
        orientation: { ...IDENTITY_POSE.orientation },
      };
      const applied = rootTf ? transforms.apply(output, IDENTITY_POSE, frameId, rootTf) : null;
      if (!applied) {
        missingFrames.add(frameId);
      }
    }
  }

  if (missingFrames.size === 0) {
    if (transforms.empty && !sawRenderableFrame) {
      return "No transform messages yet";
    }
    return "Transforms available";
  }
  if (transforms.empty) {
    return "missing transform. Is /tf, /tf_static, or a FrameTransform topic present?";
  }
  const frames = Array.from(missingFrames)
    .sort()
    .join(",");
  const plural = missingFrames.size === 1 ? "" : "s";
  return `missing transforms to root frame ${rootTf || ""} from frame${plural} ${frames}.`;
}

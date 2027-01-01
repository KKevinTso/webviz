// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.
import * as React from "react";
import { type Time } from "rosbag";

import type { TransformElement } from ".";
import { transformElementsNear } from "./transformMessages";
import useTransformHistory from "./useTransformHistory";
import { getGlobalHooks } from "webviz-core/src/loadWebviz";
import { makeTransformElement } from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/utils";
import { deepParse } from "webviz-core/src/util/binaryObjects";

const {
  skipTransformFrame,
  useDynamicTransformsData,
  useStaticTransformsData,
} = getGlobalHooks().perPanelHooks().ThreeDimensionalViz;

const NO_HOOK_TRANSFORMS = [];

// Exported for tests. Kept so existing nearest-transform helpers remain available.
export const findNearestTransformElementInBlocks = (frameBlocks: any[][], timeSecs: number): TransformElement => {
  const candidates = [];
  for (const block of frameBlocks) {
    for (const transform of block) {
      candidates.push(transform);
    }
  }
  let best = candidates[0];
  let bestDelta = Infinity;
  for (const transform of candidates) {
    const stamp = deepParse(transform.header().stamp());
    const delta = Math.abs(timeSecs - stamp.sec - stamp.nsec / 1e9);
    if (delta < bestDelta) {
      best = transform;
      bestDelta = delta;
    }
  }
  return makeTransformElement(deepParse(best));
};

// Given a timestamp, find relevant transforms from ROS TFMessage and foxglove.FrameTransform.
const useTransformsNear = (time: Time, staticTransformPath: ?string): TransformElement[] => {
  const hookStaticTransforms: TransformElement[] = useStaticTransformsData(staticTransformPath);
  const framesToIgnore = React.useMemo(
    () =>
      new Set(
        hookStaticTransforms
          .map((t) => t.childFrame)
          .concat(skipTransformFrame?.frameId)
          .filter(Boolean)
      ),
    [hookStaticTransforms]
  );
  const hookDynamicTransforms = useDynamicTransformsData() ?? NO_HOOK_TRANSFORMS;
  const history = useTransformHistory(framesToIgnore);
  const dynamicTransforms = React.useMemo(() => transformElementsNear(history, time), [history, time]);
  return React.useMemo(() => dynamicTransforms.concat(hookStaticTransforms, hookDynamicTransforms), [
    dynamicTransforms,
    hookStaticTransforms,
    hookDynamicTransforms,
  ]);
};

export default useTransformsNear;

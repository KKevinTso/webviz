// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import CameraModel from "./CameraModel";
import {
  extractStampedTransforms,
  stripLeadingSlash,
} from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";
import type { CameraInfo } from "webviz-core/src/types/Messages";

export type Vec3 = {| x: number, y: number, z: number |};
export type Quat = {| x: number, y: number, z: number, w: number |};
export type Pose3 = {| position: Vec3, orientation: Quat |};

export type ProjectedPoint = {| x: number, y: number, z: number |};

type Edge = {| parent: string, child: string, pose: Pose3 |};

const IDENTITY_QUAT: Quat = { x: 0, y: 0, z: 0, w: 1 };

function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function quatRotate(q: Quat, v: Vec3): Vec3 {
  const qv = { x: v.x, y: v.y, z: v.z, w: 0 };
  const qConj = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const rotated = quatMultiply(quatMultiply(q, qv), qConj);
  return { x: rotated.x, y: rotated.y, z: rotated.z };
}

function invertPose(pose: Pose3): Pose3 {
  const inv = { x: -pose.orientation.x, y: -pose.orientation.y, z: -pose.orientation.z, w: pose.orientation.w };
  const rotated = quatRotate(inv, pose.position);
  return {
    position: { x: -rotated.x, y: -rotated.y, z: -rotated.z },
    orientation: inv,
  };
}

function composePose(parent: Pose3, child: Pose3): Pose3 {
  const rotated = quatRotate(parent.orientation, child.position);
  return {
    position: {
      x: parent.position.x + rotated.x,
      y: parent.position.y + rotated.y,
      z: parent.position.z + rotated.z,
    },
    orientation: quatMultiply(parent.orientation, child.orientation),
  };
}

export function applyPose(pose: Pose3, point: Vec3): Vec3 {
  const rotated = quatRotate(pose.orientation, point);
  return {
    x: pose.position.x + rotated.x,
    y: pose.position.y + rotated.y,
    z: pose.position.z + rotated.z,
  };
}

export type TransformFrameSettings = {|
  visible?: boolean,
  translation?: Vec3,
  rotation?: Quat,
|};

function applyParentOffset(pose: Pose3, settings: ?TransformFrameSettings): Pose3 {
  if (!settings || (!settings.translation && !settings.rotation)) {
    return pose;
  }
  const offsetPose: Pose3 = {
    position: settings.translation || { x: 0, y: 0, z: 0 },
    orientation: settings.rotation || IDENTITY_QUAT,
  };
  // Offsets are relative to the parent frame: rotate the child, then shift the origin.
  const rotated = quatRotate(offsetPose.orientation, pose.position);
  return {
    position: {
      x: offsetPose.position.x + rotated.x,
      y: offsetPose.position.y + rotated.y,
      z: offsetPose.position.z + rotated.z,
    },
    orientation: quatMultiply(offsetPose.orientation, pose.orientation),
  };
}

export class ImageTransformTree {
  edges: Edge[] = [];
  frameSettings: { [string]: TransformFrameSettings } = {};

  setFrameSettings(frameSettings: { [string]: TransformFrameSettings }) {
    this.frameSettings = frameSettings || {};
  }

  addMessages(messages: Array<{ message: any, datatype?: string, receiveTime?: any }>) {
    for (const item of messages) {
      const stamped = extractStampedTransforms(item.message, item.datatype, item.receiveTime || { sec: 0, nsec: 0 });
      for (const transform of stamped) {
        const child = stripLeadingSlash(transform.childFrame);
        this.edges.push({
          parent: transform.parentFrame,
          child: transform.childFrame,
          pose: applyParentOffset(
            transform.pose,
            this.frameSettings[child] || this.frameSettings[transform.childFrame]
          ),
        });
      }
    }
  }

  lookup(targetFrame: string, sourceFrame: string): ?Pose3 {
    const target = stripLeadingSlash(targetFrame || "");
    const source = stripLeadingSlash(sourceFrame || "");
    if (!target || !source || target === source) {
      return { position: { x: 0, y: 0, z: 0 }, orientation: IDENTITY_QUAT };
    }
    const graph: { [string]: Array<{ frame: string, pose: Pose3 }> } = {};
    for (const edge of this.edges) {
      if (!graph[edge.parent]) {
        graph[edge.parent] = [];
      }
      if (!graph[edge.child]) {
        graph[edge.child] = [];
      }
      // Stored pose maps a point from child into parent.
      graph[edge.child].push({ frame: edge.parent, pose: edge.pose });
      graph[edge.parent].push({ frame: edge.child, pose: invertPose(edge.pose) });
    }
    const queue = [{ frame: source, pose: { position: { x: 0, y: 0, z: 0 }, orientation: IDENTITY_QUAT } }];
    const seen = new Set([source]);
    while (queue.length) {
      const current = queue.shift();
      if (!current) {
        break;
      }
      if (current.frame === target) {
        return current.pose;
      }
      for (const next of graph[current.frame] || []) {
        if (seen.has(next.frame)) {
          continue;
        }
        seen.add(next.frame);
        queue.push({ frame: next.frame, pose: composePose(next.pose, current.pose) });
      }
    }
    return null;
  }
}

export function cameraIntrinsics(cameraInfo: CameraInfo): {| fx: number, fy: number, cx: number, cy: number |} {
  const K = cameraInfo.K || [];
  const P = cameraInfo.P || [];
  const fx = P[0] || K[0] || 1;
  const fy = P[5] || K[4] || 1;
  const cx = P[2] || K[2] || 0;
  const cy = P[6] || K[5] || 0;
  return { fx, fy, cx, cy };
}

export function projectCameraPoint(
  point: Vec3,
  cameraInfo: CameraInfo,
  options: {| rectify?: boolean, near?: number, far?: number |} = {}
): ?ProjectedPoint {
  const near = options.near == null ? 0.01 : options.near;
  const far = options.far == null ? 1000 : options.far;
  if (!(point.z > near) || point.z >= far) {
    return null;
  }
  const { fx, fy, cx, cy } = cameraIntrinsics(cameraInfo);
  let x = (fx * point.x) / point.z + cx;
  let y = (fy * point.y) / point.z + cy;
  if (!options.rectify) {
    try {
      const model = new CameraModel(cameraInfo);
      if (model.isCalibrated()) {
        const distorted = model.unrectifyPoint({ x, y, z: 0 });
        x = distorted.x;
        y = distorted.y;
      }
    } catch (_error) {
      // Keep the pinhole projection when the camera model cannot be built.
    }
  }
  return { x, y, z: point.z };
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { poseOf } from "./parseMessage";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import { emptyPose } from "webviz-core/src/util/Pose";

export type Vec3 = {| x: number, y: number, z: number |};
export type Quat = {| x: number, y: number, z: number, w: number |};
export type Pose3 = {|
  position: Vec3,
  orientation: Quat,
|};
export type Color4 = {| r: number, g: number, b: number, a: number |};

export const IDENTITY_POSE: Pose3 = emptyPose();
export const WHITE: Color4 = { r: 1, g: 1, b: 1, a: 1 };

export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function rotatePoint(orientation: Quat, point: Vec3): Vec3 {
  const { x, y, z, w } = orientation;
  const ix = w * point.x + y * point.z - z * point.y;
  const iy = w * point.y + z * point.x - x * point.z;
  const iz = w * point.z + x * point.y - y * point.x;
  const iw = -x * point.x - y * point.y - z * point.z;
  return {
    x: ix * w + iw * -x + iy * -z - iz * -y,
    y: iy * w + iw * -y + iz * -x - ix * -z,
    z: iz * w + iw * -z + ix * -y - iy * -x,
  };
}

export function applyPose(pose: Pose3, point: Vec3): Vec3 {
  const rotated = rotatePoint(pose.orientation, point);
  return {
    x: pose.position.x + rotated.x,
    y: pose.position.y + rotated.y,
    z: pose.position.z + rotated.z,
  };
}

export function composePose(parent: Pose3, child: Pose3): Pose3 {
  const rotated = rotatePoint(parent.orientation, child.position);
  return {
    position: {
      x: parent.position.x + rotated.x,
      y: parent.position.y + rotated.y,
      z: parent.position.z + rotated.z,
    },
    orientation: quatMultiply(parent.orientation, child.orientation),
  };
}

export function transformPose(transforms: Transforms, pose: Pose3, frameId: string, rootTf: string): ?Pose3 {
  const output = emptyPose();
  return transforms.apply(output, pose, frameId, rootTf);
}

export function transformPoint(transforms: Transforms, point: Vec3, frameId: string, rootTf: string): ?Vec3 {
  const pose = transformPose(transforms, { position: point, orientation: { x: 0, y: 0, z: 0, w: 1 } }, frameId, rootTf);
  return pose ? pose.position : null;
}

export function localPose(value: any): Pose3 {
  return poseOf(value);
}

function cubeCorners(size: Vec3): Vec3[] {
  const hx = size.x / 2;
  const hy = size.y / 2;
  const hz = size.z / 2;
  return [
    { x: -hx, y: -hy, z: -hz },
    { x: hx, y: -hy, z: -hz },
    { x: hx, y: hy, z: -hz },
    { x: -hx, y: hy, z: -hz },
    { x: -hx, y: -hy, z: hz },
    { x: hx, y: -hy, z: hz },
    { x: hx, y: hy, z: hz },
    { x: -hx, y: hy, z: hz },
  ];
}

export function cubeTriangles(size: Vec3): Array<[Vec3, Vec3, Vec3]> {
  const corners = cubeCorners(size);
  const faces = [[0, 1, 2, 3], [4, 6, 5, 7], [0, 4, 5, 1], [2, 3, 7, 6], [0, 3, 7, 4], [1, 5, 6, 2]];
  const triangles = [];
  for (const face of faces) {
    triangles.push([corners[face[0]], corners[face[1]], corners[face[2]]]);
    triangles.push([corners[face[0]], corners[face[2]], corners[face[3]]]);
  }
  return triangles;
}

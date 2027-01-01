// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type FollowMode = "off" | "position" | "heading" | "pose";

export const FOLLOW_MODES: FollowMode[] = ["off", "position", "heading", "pose"];

export function resolveFollowMode({
  followMode,
  followTf,
  followOrientation,
}: {
  followMode?: FollowMode | null,
  followTf?: string | false | null,
  followOrientation?: boolean,
}): FollowMode {
  if (followMode && FOLLOW_MODES.includes(followMode)) {
    return followMode;
  }
  if (!followTf) {
    return "off";
  }
  return followOrientation ? "pose" : "position";
}

export function followModeToLegacy(followMode: FollowMode): {| followTfEnabled: boolean, followOrientation: boolean |} {
  return {
    followTfEnabled: followMode !== "off",
    followOrientation: followMode === "pose" || followMode === "heading",
  };
}

export function headingOrientation(orientation: {|
  x: number,
  y: number,
  z: number,
  w: number,
|}): {| x: number, y: number, z: number, w: number |} {
  const { x, y, z, w } = orientation;
  const siny = 2 * (w * z + x * y);
  const cosy = 1 - 2 * (y * y + z * z);
  const yaw = Math.atan2(siny, cosy);
  return { x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) };
}

export function measureDistanceLabel(start: ?{ x: number, y: number, z: number }, end: ?{ x: number, y: number, z: number }): string {
  if (!start || !end) {
    return "";
  }
  const dist = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
  return `${dist.toFixed(2)} m`;
}

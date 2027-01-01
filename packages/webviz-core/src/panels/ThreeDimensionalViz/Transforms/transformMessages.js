// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Time } from "rosbag";

import { $TF, $TF_STATIC } from "webviz-core/src/util/globalConstants";
import { toSec } from "webviz-core/src/util/time";

export const MAX_TRANSFORMS_PER_FRAME = 10000;

export type StampedTransform = {|
  childFrame: string,
  parentFrame: string,
  pose: {|
    position: {| x: number, y: number, z: number |},
    orientation: {| x: number, y: number, z: number, w: number |},
  |},
  stamp: Time,
|};

export type FrameHistory = {|
  childFrame: string,
  parentFrame: string,
  lastTime: Time,
  count: number,
  transforms: StampedTransform[],
|};

export type TransformHistory = {|
  frames: { [childFrame: string]: FrameHistory },
|};

const TRANSFORM_DATATYPES = new Set([
  "tf/tfMessage",
  "tf2_msgs/TFMessage",
  "tf2_msgs/msg/TFMessage",
  "foxglove.FrameTransform",
  "foxglove.FrameTransforms",
  "foxglove_msgs/FrameTransform",
  "foxglove_msgs/FrameTransforms",
  "foxglove_msgs/msg/FrameTransform",
  "foxglove_msgs/msg/FrameTransforms",
]);

export function stripLeadingSlash(name: string): string {
  return name.startsWith("/") ? name.slice(1) : name;
}

export function isTransformDatatype(datatype: ?string): boolean {
  if (!datatype) {
    return false;
  }
  if (TRANSFORM_DATATYPES.has(datatype)) {
    return true;
  }
  return datatype.endsWith("/TFMessage") || datatype.endsWith("FrameTransform") || datatype.endsWith("FrameTransforms");
}

export function isTransformTopic(topic: {| name: string, datatype: string |}): boolean {
  return topic.name === $TF || topic.name === $TF_STATIC || isTransformDatatype(topic.datatype);
}

export function getTransformTopics(topics: $ReadOnlyArray<{| name: string, datatype: string |}>): string[] {
  const names = new Set([$TF, $TF_STATIC]);
  for (const topic of topics) {
    if (isTransformTopic(topic)) {
      names.add(topic.name);
    }
  }
  return Array.from(names);
}

function toNumber(value: any): number {
  if (value != null && value.constructor === BigInt) {
    return Number(value);
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function readField(object: any, name: string): any {
  if (object == null) {
    return undefined;
  }
  const value = object[name];
  return typeof value === "function" ? value.call(object) : value;
}

function readTime(stamp: any, fallback: Time): Time {
  if (!stamp) {
    return fallback;
  }
  return { sec: toNumber(readField(stamp, "sec")), nsec: toNumber(readField(stamp, "nsec")) };
}

function readVec3(value: any): {| x: number, y: number, z: number |} {
  return {
    x: toNumber(readField(value, "x")),
    y: toNumber(readField(value, "y")),
    z: toNumber(readField(value, "z")),
  };
}

function readQuat(value: any): {| x: number, y: number, z: number, w: number |} {
  const w = readField(value, "w");
  return {
    x: toNumber(readField(value, "x")),
    y: toNumber(readField(value, "y")),
    z: toNumber(readField(value, "z")),
    w: w == null ? 1 : toNumber(w),
  };
}

function asArray(value: any): any[] {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value.toArray === "function") {
    return value.toArray();
  }
  if (typeof value.length === "function") {
    const length = value.length();
    const items = [];
    for (let i = 0; i < length; i++) {
      items.push(typeof value.get === "function" ? value.get(i) : value[i]);
    }
    return items;
  }
  if (typeof value.length === "number") {
    return Array.from(value);
  }
  return [];
}

function stampedFromRosTf(transform: any, receiveTime: Time): ?StampedTransform {
  const header = readField(transform, "header");
  const childFrame = stripLeadingSlash(String(readField(transform, "child_frame_id") || ""));
  const parentFrame = stripLeadingSlash(String(readField(header, "frame_id") || ""));
  if (!childFrame || !parentFrame) {
    return null;
  }
  const pose = readField(transform, "transform") || {};
  return {
    childFrame,
    parentFrame,
    pose: {
      position: readVec3(readField(pose, "translation")),
      orientation: readQuat(readField(pose, "rotation")),
    },
    stamp: readTime(readField(header, "stamp"), receiveTime),
  };
}

function stampedFromFrameTransform(transform: any, receiveTime: Time): ?StampedTransform {
  const childFrame = stripLeadingSlash(String(readField(transform, "child_frame_id") || ""));
  const parentFrame = stripLeadingSlash(String(readField(transform, "parent_frame_id") || ""));
  if (!childFrame || !parentFrame) {
    return null;
  }
  return {
    childFrame,
    parentFrame,
    pose: {
      position: readVec3(readField(transform, "translation")),
      orientation: readQuat(readField(transform, "rotation")),
    },
    stamp: readTime(readField(transform, "timestamp"), receiveTime),
  };
}

export function extractStampedTransforms(message: any, datatype: ?string, receiveTime: Time): StampedTransform[] {
  if (!message) {
    return [];
  }
  const transforms = readField(message, "transforms");
  if (transforms) {
    return asArray(transforms)
      .map((transform) => {
        if (readField(transform, "parent_frame_id")) {
          return stampedFromFrameTransform(transform, receiveTime);
        }
        return stampedFromRosTf(transform, receiveTime);
      })
      .filter(Boolean);
  }
  if (readField(message, "parent_frame_id") && readField(message, "child_frame_id")) {
    const stamped = stampedFromFrameTransform(message, receiveTime);
    return stamped ? [stamped] : [];
  }
  if (isTransformDatatype(datatype) && readField(message, "child_frame_id") && readField(message, "header")) {
    const stamped = stampedFromRosTf(message, receiveTime);
    return stamped ? [stamped] : [];
  }
  return [];
}

function compareStamp(a: StampedTransform, b: StampedTransform): number {
  if (a.stamp.sec !== b.stamp.sec) {
    return a.stamp.sec - b.stamp.sec;
  }
  return a.stamp.nsec - b.stamp.nsec;
}

export function capFrameTransforms(
  transforms: StampedTransform[],
  max: number = MAX_TRANSFORMS_PER_FRAME
): StampedTransform[] {
  if (transforms.length <= max) {
    return transforms;
  }
  return transforms.slice(transforms.length - max);
}

export function emptyTransformHistory(): TransformHistory {
  return { frames: {} };
}

export function addStampedTransforms(history: TransformHistory, stamped: StampedTransform[]): TransformHistory {
  if (stamped.length === 0) {
    return history;
  }
  const frames = { ...history.frames };
  for (const transform of stamped) {
    const existing = frames[transform.childFrame];
    const nextTransforms = capFrameTransforms([...(existing ? existing.transforms : []), transform].sort(compareStamp));
    const last = nextTransforms[nextTransforms.length - 1];
    frames[transform.childFrame] = {
      childFrame: transform.childFrame,
      parentFrame: last.parentFrame,
      lastTime: last.stamp,
      count: (existing ? existing.count : 0) + 1,
      transforms: nextTransforms,
    };
  }
  return { frames };
}

export function buildTransformHistoryFromBlocks(
  blocks: $ReadOnlyArray<{ [topic: string]: $ReadOnlyArray<{ message: any, receiveTime: Time, datatype?: string }> }>,
  topicDatatypes: { [topic: string]: string },
  framesToIgnore: Set<string> = new Set()
): TransformHistory {
  let history = emptyTransformHistory();
  for (const block of blocks) {
    for (const topic of Object.keys(block)) {
      const messages = block[topic] || [];
      const datatype = topicDatatypes[topic];
      for (const message of messages) {
        const stamped = extractStampedTransforms(
          message.message,
          datatype || message.datatype,
          message.receiveTime
        ).filter((transform) => !framesToIgnore.has(transform.childFrame));
        history = addStampedTransforms(history, stamped);
      }
    }
  }
  return history;
}

export function nearestTransform(transforms: StampedTransform[], time: Time): ?StampedTransform {
  if (transforms.length === 0) {
    return null;
  }
  const timeSecs = toSec(time);
  let best = transforms[0];
  let bestDelta = Math.abs(timeSecs - toSec(best.stamp));
  for (let i = 1; i < transforms.length; i++) {
    const delta = Math.abs(timeSecs - toSec(transforms[i].stamp));
    if (delta < bestDelta) {
      best = transforms[i];
      bestDelta = delta;
    }
  }
  return best;
}

export function transformElementsNear(
  history: TransformHistory,
  time: Time
): Array<{|
  childFrame: string,
  parentFrame: string,
  pose: {|
    position: {| x: number, y: number, z: number |},
    orientation: {| x: number, y: number, z: number, w: number |},
  |},
|}> {
  const elements = [];
  for (const frame of Object.keys(history.frames)) {
    const nearest = nearestTransform(history.frames[frame].transforms, time);
    if (nearest) {
      elements.push({
        childFrame: nearest.childFrame,
        parentFrame: nearest.parentFrame,
        pose: nearest.pose,
      });
    }
  }
  return elements;
}

export type TreeNode = {|
  id: string,
  parent: ?string,
  children: TreeNode[],
  lastTime: ?Time,
  count: number,
|};

export function buildTransformTreeNodes(history: TransformHistory): TreeNode[] {
  const nodes: { [id: string]: TreeNode } = {};
  const ensure = (id: string): TreeNode => {
    if (!nodes[id]) {
      nodes[id] = { id, parent: null, children: [], lastTime: null, count: 0 };
    }
    return nodes[id];
  };

  for (const frame of Object.keys(history.frames)) {
    const info = history.frames[frame];
    const node = ensure(info.childFrame);
    node.parent = info.parentFrame;
    node.lastTime = info.lastTime;
    node.count = info.count;
    const parent = ensure(info.parentFrame);
    if (!parent.children.includes(node)) {
      parent.children.push(node);
    }
  }

  const sortNodes = (list: TreeNode[]) => {
    list.sort((a, b) => a.id.localeCompare(b.id));
    list.forEach((node) => sortNodes(node.children));
  };

  const roots = Object.keys(nodes)
    .map((id) => nodes[id])
    .filter((node) => !node.parent);
  sortNodes(roots);
  return roots;
}

export function resolveSceneRoot(
  transforms: {|
    empty: boolean,
    values: () => Array<{| id: string, parent: mixed |}>,
    rootOfTransform: (string) => {| id: string |},
  |},
  preferredFrame: ?string,
  defaultRoot: string
): string {
  const knownFrames = new Set(
    transforms
      .values()
      .map((transform) => transform.id)
      .filter(Boolean)
  );
  if (preferredFrame && knownFrames.has(preferredFrame)) {
    return transforms.rootOfTransform(preferredFrame).id;
  }
  if (!transforms.empty) {
    for (const transform of transforms.values()) {
      if (transform.parent) {
        return transforms.rootOfTransform(transform.id).id;
      }
    }
    const first = transforms.values().find((transform) => transform.id);
    if (first) {
      return first.id;
    }
  }
  return defaultRoot;
}

export function frameIsInHistory(history: TransformHistory, frameId: string): boolean {
  if (history.frames[frameId]) {
    return true;
  }
  return Object.keys(history.frames).some((childFrame) => history.frames[childFrame].parentFrame === frameId);
}

export function readMessageFrameId(message: any): string {
  try {
    const header = readField(message, "header");
    if (!header) {
      return "";
    }
    return stripLeadingSlash(String(readField(header, "frame_id") || ""));
  } catch (_error) {
    return "";
  }
}

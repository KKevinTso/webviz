// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { deepParse, isBobject } from "webviz-core/src/util/binaryObjects";

export function parseMessage(message: any): any {
  if (message == null) {
    return message;
  }
  if (isBobject(message)) {
    return deepParse(message);
  }
  return message;
}

export function asNumber(value: any, fallback: number = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function stampOf(message: any): ?{ sec: number, nsec: number } {
  if (!message) {
    return null;
  }
  const nested = (message.entities && message.entities[0]) || (message.markers && message.markers[0]) || null;
  const stamp =
    message.header?.stamp ||
    message.timestamp ||
    message.stamp ||
    (nested && (nested.timestamp || nested.header?.stamp));
  if (!stamp || stamp.sec == null) {
    return null;
  }
  return { sec: asNumber(stamp.sec), nsec: asNumber(stamp.nsec) };
}

export function frameOf(message: any, fallback: string = ""): string {
  return (message && (message.header?.frame_id || message.frame_id)) || fallback;
}

export function poseOf(
  value: any
): {|
  position: {| x: number, y: number, z: number |},
  orientation: {| x: number, y: number, z: number, w: number |},
|} {
  const pose = value && value.pose && value.pose.position ? value.pose : value || {};
  const position = pose.position || pose;
  const orientation = pose.orientation || { x: 0, y: 0, z: 0, w: 1 };
  return {
    position: {
      x: asNumber(position.x),
      y: asNumber(position.y),
      z: asNumber(position.z),
    },
    orientation: {
      x: asNumber(orientation.x),
      y: asNumber(orientation.y),
      z: asNumber(orientation.z),
      w: orientation.w == null ? 1 : asNumber(orientation.w, 1),
    },
  };
}

export function colorOf(
  color: any,
  fallback: {| r: number, g: number, b: number, a: number |}
): {|
  r: number,
  g: number,
  b: number,
  a: number,
|} {
  if (!color) {
    return fallback;
  }
  const channel = (value: any, fallbackValue: number) => {
    if (value == null) {
      return fallbackValue;
    }
    const number = asNumber(value, fallbackValue);
    return number > 1 ? number / 255 : number;
  };
  return {
    r: channel(color.r, fallback.r),
    g: channel(color.g, fallback.g),
    b: channel(color.b, fallback.b),
    a: color.a == null ? fallback.a : channel(color.a, fallback.a),
  };
}

export function bytesOf(data: any): Uint8Array {
  if (!data) {
    return new Uint8Array(0);
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === "string") {
    const binary = typeof atob === "function" ? atob(data) : "";
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  if (Array.isArray(data) || data.length != null) {
    return Uint8Array.from(data);
  }
  if (typeof data === "object") {
    if (data.data) {
      return bytesOf(data.data);
    }
    const keys = Object.keys(data).filter((key) => /^\d+$/.test(key));
    if (keys.length) {
      const bytes = new Uint8Array(keys.length);
      keys.forEach((key) => {
        bytes[Number(key)] = Number(data[key]) || 0;
      });
      return bytes;
    }
  }
  return new Uint8Array(0);
}

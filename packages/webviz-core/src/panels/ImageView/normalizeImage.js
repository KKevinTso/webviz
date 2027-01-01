// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type NormalizedImage = {|
  data: Uint8Array,
  width: number,
  height: number,
  encoding: string,
  format: string,
  step: number,
  is_bigendian: boolean,
  header: { stamp: { sec: number, nsec: number }, frame_id: string },
|};

function toNumber(value: any): number {
  return Number(value) || 0;
}

export function toUint8Array(data: any): Uint8Array {
  if (!data) {
    return new Uint8Array(0);
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === "string") {
    const binary = typeof atob === "function" ? atob(data) : Buffer.from(data, "base64").toString("binary");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  if (Array.isArray(data) || (data.length != null && typeof data !== "string")) {
    return Uint8Array.from(data);
  }
  throw new Error("Image message data must be bytes");
}

function stampFromMessage(message: any): { sec: number, nsec: number } {
  const stamp = message?.header?.stamp || message?.timestamp || { sec: 0, nsec: 0 };
  return { sec: toNumber(stamp.sec), nsec: toNumber(stamp.nsec) };
}

function frameIdFromMessage(message: any): string {
  return message?.header?.frame_id || message?.frame_id || "";
}

export function normalizeImageMessage(message: any): NormalizedImage {
  const data = toUint8Array(message.data);
  const width = toNumber(message.width);
  const height = toNumber(message.height);
  const encoding = message.encoding || "";
  const format = message.format || "";
  const step = toNumber(message.step);
  return {
    data,
    width,
    height,
    encoding,
    format,
    step,
    is_bigendian: !!message.is_bigendian,
    header: {
      stamp: stampFromMessage(message),
      frame_id: frameIdFromMessage(message),
    },
  };
}

export function normalizeCameraInfo(message: any): any {
  if (!message) {
    return null;
  }
  const K = message.K || message.k || [];
  const D = message.D || message.d || [];
  const R = message.R || message.r || [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const P = message.P || message.p || [];
  return {
    ...message,
    width: toNumber(message.width),
    height: toNumber(message.height),
    distortion_model: message.distortion_model || "",
    D: Array.from(D).map(toNumber),
    K: Array.from(K).map(toNumber),
    R: Array.from(R).map(toNumber),
    P: Array.from(P).map(toNumber),
    binning_x: toNumber(message.binning_x),
    binning_y: toNumber(message.binning_y),
    roi: message.roi || { x_offset: 0, y_offset: 0, height: 0, width: 0, do_rectify: false },
    header: message.header || {
      stamp: stampFromMessage(message),
      frame_id: frameIdFromMessage(message),
    },
  };
}

export function isUncalibrated(cameraInfo: any): boolean {
  if (!cameraInfo) {
    return true;
  }
  const K = cameraInfo.K || [];
  return !K.length || Number(K[0]) === 0;
}

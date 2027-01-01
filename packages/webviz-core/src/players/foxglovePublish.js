// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { MessageWriter, parseMessageDefinition } from "rosbag";

import { encodeCdr } from "webviz-core/src/encodings/cdr";
import { fillJsonMessageDefaults } from "webviz-core/src/encodings/json";

const ENCODABLE = ["json", "ros1", "cdr"];

export function choosePublishEncoding(topicEncoding: ?string, supportedEncodings: $ReadOnlyArray<string>): string {
  if (topicEncoding && ENCODABLE.includes(topicEncoding) && supportedEncodings.includes(topicEncoding)) {
    return topicEncoding;
  }
  for (const encoding of ENCODABLE) {
    if (supportedEncodings.includes(encoding)) {
      return encoding;
    }
  }
  return supportedEncodings[0] || "json";
}

function sanitizeRos1Value(value: any): any {
  if (typeof value === "number" && Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    return value < 0 ? Number.MIN_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeRos1Value);
  }
  if (value && typeof value === "object" && !(value instanceof Uint8Array) && !Buffer.isBuffer(value)) {
    const next = {};
    for (const key of Object.keys(value)) {
      next[key] = sanitizeRos1Value(value[key]);
    }
    return next;
  }
  return value;
}

export function encodePublishPayload(encoding: string, message: any, definition: ?string): Uint8Array {
  if (encoding === "json") {
    return new TextEncoder().encode(JSON.stringify(message));
  }
  if (!definition) {
    throw new Error(`Cannot encode ${encoding} publish payload without a schema definition`);
  }
  const filled = fillJsonMessageDefaults(message, definition);
  if (encoding === "ros1") {
    const writer = new MessageWriter(parseMessageDefinition(definition));
    const buffer = writer.writeMessage(sanitizeRos1Value(filled));
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }
  if (encoding === "cdr") {
    return encodeCdr(filled, definition);
  }
  throw new Error(`Unsupported publish encoding ${encoding}`);
}

export function clientPublishFrame(channelId: number, payload: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(5 + payload.byteLength);
  bytes[0] = 0x01;
  const view = new DataView(bytes.buffer);
  view.setUint32(1, channelId, true);
  bytes.set(payload, 5);
  return bytes;
}

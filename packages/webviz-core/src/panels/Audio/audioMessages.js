// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { type Time } from "rosbag";

import { isAudioDatatype } from "./utils";
import type { RosDatatypes } from "webviz-core/src/types/RosDatatypes";

export const RAW_AUDIO_DATATYPES = [
  "foxglove_msgs/RawAudio",
  "foxglove_msgs/msg/RawAudio",
  "foxglove.RawAudio",
  "foxglove::RawAudio",
];

export const COMPRESSED_AUDIO_DATATYPES = [
  "foxglove_msgs/CompressedAudio",
  "foxglove_msgs/msg/CompressedAudio",
  "foxglove.CompressedAudio",
  "foxglove::CompressedAudio",
];

export const RAW_AUDIO_FORMATS = ["pcm-s16", "g711-alaw", "g711-ulaw"];
export const COMPRESSED_AUDIO_FORMATS = [
  "opus",
  "mp4a.40.2",
  "g726-16",
  "g726-24",
  "g726-32",
  "g726-40",
  "aal2-g726-16",
  "aal2-g726-24",
  "aal2-g726-32",
  "aal2-g726-40",
];

export const DEFAULT_AUDIO_CONFIG = {
  topic: "",
  color: "#4fc3f7",
  volume: 1,
  mute: false,
  preservePitch: true,
  windowSize: 5,
  topicToRender: null,
  showAllChannels: false,
  playbackRate: 1,
  selectedChannel: 0,
};

export type AudioConfig = {|
  topic: string,
  color: string,
  volume: number,
  mute: boolean,
  preservePitch: boolean,
  windowSize: number,
  topicToRender: ?string,
  showAllChannels: boolean,
  playbackRate: number,
  selectedChannel: number,
|};

export type ParsedAudioMessage = {|
  kind: "raw" | "compressed",
  format: string,
  data: Uint8Array,
  sampleRate: number,
  numberOfChannels: number,
  stamp: ?Time,
  receiveTime: Time,
|};

export function isRawAudioDatatype(datatype: ?string): boolean {
  return !!datatype && RAW_AUDIO_DATATYPES.includes(datatype);
}

export function isCompressedAudioDatatype(datatype: ?string): boolean {
  return !!datatype && COMPRESSED_AUDIO_DATATYPES.includes(datatype);
}

export function isFoxgloveAudioDatatype(datatype: ?string): boolean {
  return isRawAudioDatatype(datatype) || isCompressedAudioDatatype(datatype);
}

export function isCruiseAudioDatatype(datatype: ?string, datatypes: RosDatatypes): boolean {
  return !!datatype && isAudioDatatype(datatype, datatypes);
}

export function mergeAudioConfig(raw: any): AudioConfig {
  const volume = Number(raw && raw.volume);
  const windowSize = Number(raw && raw.windowSize);
  return {
    ...DEFAULT_AUDIO_CONFIG,
    ...(raw || {}),
    topic: (raw && (raw.topic || raw.topicToRender)) || "",
    color: (raw && raw.color) || DEFAULT_AUDIO_CONFIG.color,
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULT_AUDIO_CONFIG.volume,
    mute: !!(raw && raw.mute),
    preservePitch: raw && raw.preservePitch === false ? false : true,
    windowSize: Number.isFinite(windowSize) && windowSize > 0 ? windowSize : DEFAULT_AUDIO_CONFIG.windowSize,
    topicToRender: raw && raw.topicToRender != null ? raw.topicToRender : null,
    showAllChannels: !!(raw && raw.showAllChannels),
    playbackRate: raw && Number(raw.playbackRate) > 0 ? Number(raw.playbackRate) : 1,
    selectedChannel: raw && Number.isFinite(Number(raw.selectedChannel)) ? Number(raw.selectedChannel) : 0,
  };
}

export function toUint8Array(data: any): Uint8Array {
  if (data == null) {
    return new Uint8Array();
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (Array.isArray(data)) {
    return Uint8Array.from(data);
  }
  if (typeof data === "string") {
    const binary = typeof atob === "function" ? atob(data) : Buffer.from(data, "base64").toString("binary");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  if (data.buffer) {
    return toUint8Array(data.buffer);
  }
  return new Uint8Array();
}

function stampFromMessage(message: any): ?Time {
  const stamp = message && (message.timestamp || (message.header && message.header.stamp));
  if (!stamp) {
    return null;
  }
  const sec = Number(stamp.sec);
  const nsec = Number(stamp.nsec != null ? stamp.nsec : stamp.nanosec);
  if (!Number.isFinite(sec) || !Number.isFinite(nsec)) {
    return null;
  }
  return { sec, nsec };
}

export function parseAudioMessage(message: any, datatype: string, receiveTime: Time): ?ParsedAudioMessage {
  if (!message || !isFoxgloveAudioDatatype(datatype)) {
    return null;
  }
  const format = typeof message.format === "string" ? message.format : "";
  const data = toUint8Array(message.data);
  if (isRawAudioDatatype(datatype)) {
    const sampleRate = Number(message.sample_rate);
    const numberOfChannels = Number(message.number_of_channels);
    return {
      kind: "raw",
      format,
      data,
      sampleRate: Number.isFinite(sampleRate) ? sampleRate : 0,
      numberOfChannels: Number.isFinite(numberOfChannels) ? numberOfChannels : 0,
      stamp: stampFromMessage(message),
      receiveTime,
    };
  }
  return {
    kind: "compressed",
    format,
    data,
    sampleRate: 0,
    numberOfChannels: 0,
    stamp: stampFromMessage(message),
    receiveTime,
  };
}

export function pickDefaultTopic(
  topics: $ReadOnlyArray<{ name: string, datatype: string }>,
  configured: ?string
): string {
  if (configured && topics.some((topic) => topic.name === configured)) {
    return configured;
  }
  return topics[0] ? topics[0].name : "";
}

export function g726BitsPerSample(format: string): number {
  if (format.endsWith("g726-16")) {
    return 2;
  }
  if (format.endsWith("g726-24")) {
    return 3;
  }
  if (format.endsWith("g726-32")) {
    return 4;
  }
  if (format.endsWith("g726-40")) {
    return 5;
  }
  return 0;
}

export function isAal2G726(format: string): boolean {
  return format.startsWith("aal2-g726-");
}

export function isG726Format(format: string): boolean {
  return g726BitsPerSample(format) > 0;
}

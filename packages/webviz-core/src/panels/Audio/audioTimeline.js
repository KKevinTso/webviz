// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { type Time } from "rosbag";

import { decodeCompressedLocal, decodeRawAudio, mixToMono, resampleLinear, type PcmAudio } from "./audioDecode";
import { isG726Format, parseAudioMessage, type ParsedAudioMessage } from "./audioMessages";
import { decodeWithWebCodecs } from "./audioWebCodecs";
import { toSec } from "webviz-core/src/util/time";

export type TimelineAudio = {|
  sampleRate: number,
  samples: Float32Array,
  startTime: Time,
  durationSec: number,
  format: string,
  numberOfChannels: number,
  warnings: string[],
|};

function messageTime(parsed: ParsedAudioMessage): Time {
  return parsed.stamp || parsed.receiveTime;
}

async function decodeMessage(
  parsed: ParsedAudioMessage,
  g726State: any
): Promise<{ pcm: ?PcmAudio, g726State: any, warning: ?string }> {
  if (parsed.kind === "raw") {
    if (parsed.format === "pcm-s16") {
      try {
        return {
          pcm: decodeRawAudio(parsed.format, parsed.data, parsed.sampleRate, parsed.numberOfChannels),
          g726State,
          warning: null,
        };
      } catch (error) {
        return { pcm: null, g726State, warning: error.message };
      }
    }
    if (parsed.format === "g711-alaw" || parsed.format === "g711-ulaw") {
      const web = await decodeWithWebCodecs(parsed.format, [parsed.data], parsed.sampleRate, parsed.numberOfChannels);
      if (web) {
        return { pcm: web, g726State, warning: null };
      }
      try {
        return {
          pcm: decodeRawAudio(parsed.format, parsed.data, parsed.sampleRate, parsed.numberOfChannels),
          g726State,
          warning: "G.711 WebCodecs decode was unavailable; used the local G.711 decoder",
        };
      } catch (error) {
        return { pcm: null, g726State, warning: error.message };
      }
    }
    return { pcm: null, g726State, warning: `Unsupported RawAudio format ${parsed.format}` };
  }

  if (isG726Format(parsed.format)) {
    try {
      const decoded = decodeCompressedLocal(parsed.format, parsed.data, g726State || undefined);
      return { pcm: decoded.pcm, g726State: decoded.state, warning: null };
    } catch (error) {
      return { pcm: null, g726State, warning: error.message };
    }
  }

  if (parsed.format === "opus" || parsed.format === "mp4a.40.2") {
    const web = await decodeWithWebCodecs(parsed.format, [parsed.data], parsed.sampleRate, parsed.numberOfChannels);
    if (web) {
      return { pcm: web, g726State, warning: null };
    }
    return {
      pcm: null,
      g726State,
      warning: `WebCodecs could not decode ${
        parsed.format
      }. The browser must accept this codec, sample rate, and channel layout.`,
    };
  }
  return { pcm: null, g726State, warning: `Unsupported CompressedAudio format ${parsed.format}` };
}

export async function buildTimeline(
  messages: $ReadOnlyArray<{ message: any, receiveTime: Time }>,
  datatype: string,
  rangeStart: ?Time,
  rangeEnd: ?Time
): Promise<?TimelineAudio> {
  const parsed = [];
  for (const item of messages) {
    const next = parseAudioMessage(item.message, datatype, item.receiveTime);
    if (next) {
      parsed.push(next);
    }
  }
  if (!parsed.length) {
    return null;
  }
  parsed.sort((a, b) => toSec(messageTime(a)) - toSec(messageTime(b)));

  const warnings = [];
  const decodedChunks = [];
  let g726State = null;
  let sampleRate = 0;
  let numberOfChannels = 1;
  let format = parsed[0].format;
  for (const item of parsed) {
    const decoded = await decodeMessage(item, g726State);
    g726State = decoded.g726State;
    if (decoded.warning && !warnings.includes(decoded.warning)) {
      warnings.push(decoded.warning);
    }
    if (!decoded.pcm) {
      continue;
    }
    sampleRate = sampleRate || decoded.pcm.sampleRate;
    numberOfChannels = decoded.pcm.numberOfChannels || numberOfChannels;
    const mono = mixToMono(decoded.pcm.samples, decoded.pcm.numberOfChannels);
    const samples = resampleLinear(mono, decoded.pcm.sampleRate, sampleRate);
    decodedChunks.push({ time: messageTime(item), samples, format: item.format });
    format = item.format;
  }
  if (!decodedChunks.length || !sampleRate) {
    return {
      sampleRate: sampleRate || 8000,
      samples: new Float32Array(0),
      startTime: rangeStart || messageTime(parsed[0]),
      durationSec: 0,
      format,
      numberOfChannels,
      warnings: warnings.length ? warnings : ["No audio samples could be decoded"],
    };
  }

  const startTime = rangeStart || decodedChunks[0].time;
  const last = decodedChunks[decodedChunks.length - 1];
  const lastEnd = toSec(last.time) + last.samples.length / sampleRate;
  const endSec = rangeEnd ? toSec(rangeEnd) : lastEnd;
  const durationSec = Math.max(0, endSec - toSec(startTime));
  const totalSamples = Math.max(1, Math.ceil(durationSec * sampleRate));
  const samples = new Float32Array(totalSamples);
  for (const chunk of decodedChunks) {
    const offset = Math.round((toSec(chunk.time) - toSec(startTime)) * sampleRate);
    for (let i = 0; i < chunk.samples.length; i++) {
      const index = offset + i;
      if (index >= 0 && index < samples.length) {
        samples[index] = chunk.samples[i];
      }
    }
  }
  return { sampleRate, samples, startTime, durationSec, format, numberOfChannels, warnings };
}

export function sliceWindow(
  samples: Float32Array,
  sampleRate: number,
  currentOffsetSec: number,
  windowSize: number
): Float32Array {
  const end = Math.max(0, Math.min(samples.length, Math.round(currentOffsetSec * sampleRate)));
  const start = Math.max(0, end - Math.round(windowSize * sampleRate));
  return samples.subarray(start, end);
}

export function waveformBounds(samples: Float32Array, columns: number): Array<{ min: number, max: number }> {
  if (!samples.length || columns <= 0) {
    return [];
  }
  const bounds = [];
  const step = samples.length / columns;
  for (let i = 0; i < columns; i++) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let min = 1;
    let max = -1;
    for (let s = from; s < to && s < samples.length; s++) {
      const value = samples[s];
      if (value < min) {
        min = value;
      }
      if (value > max) {
        max = value;
      }
    }
    bounds.push({ min, max });
  }
  return bounds;
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { g726BitsPerSample, isAal2G726, isG726Format } from "./audioMessages";
import { createG726State, decodeG726Buffer, encodeG726Buffer, packG726, unpackG726, type G726State } from "./g726";

export type PcmAudio = {|
  sampleRate: number,
  numberOfChannels: number,
  samples: Float32Array,
|};

export type { G726State };
export { createG726State, packG726, unpackG726 };

const ULAW_BIAS = 0x84;
const ALAW_SEG_END = [0x1f, 0x3f, 0x7f, 0xff, 0x1ff, 0x3ff, 0x7ff, 0xfff];

export function decodeUlawSample(value: number): number {
  const ulaw = ~value & 0xff;
  const sign = ulaw & 0x80;
  const exponent = (ulaw >> 4) & 0x07;
  const mantissa = ulaw & 0x0f;
  let sample = ((mantissa << 3) + ULAW_BIAS) << exponent;
  sample -= ULAW_BIAS;
  return sign ? -sample : sample;
}

export function decodeAlawSample(value: number): number {
  const alaw = value ^ 0x55;
  const sign = alaw & 0x80;
  const exponent = (alaw >> 4) & 0x07;
  const mantissa = alaw & 0x0f;
  const sample = exponent === 0 ? (mantissa << 4) + 8 : ((mantissa << 4) + 0x108) << (exponent - 1);
  return sign ? sample : -sample;
}

export function encodeUlawSample(sample: number): number {
  const sign = sample < 0 ? 0x80 : 0;
  const pcm = Math.min(32635, Math.abs(sample)) + ULAW_BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (pcm & mask) === 0 && exponent > 0; mask >>= 1) {
    exponent -= 1;
  }
  const mantissa = (pcm >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

export function encodeAlawSample(sample: number): number {
  let pcm = sample >> 3;
  let mask;
  if (pcm >= 0) {
    mask = 0xd5;
  } else {
    mask = 0x55;
    pcm = -pcm - 1;
  }
  let seg = 0;
  while (seg < 8 && pcm > ALAW_SEG_END[seg]) {
    seg += 1;
  }
  if (seg >= 8) {
    return 0x7f ^ mask;
  }
  let aval = seg << 4;
  if (seg < 2) {
    aval |= (pcm >> 1) & 0x0f;
  } else {
    aval |= (pcm >> seg) & 0x0f;
  }
  return aval ^ mask;
}

export function decodePcmS16(data: Uint8Array, numberOfChannels: number): Float32Array {
  const frames = Math.floor(data.byteLength / (2 * numberOfChannels));
  const samples = new Float32Array(frames * numberOfChannels);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768;
  }
  return samples;
}

export function decodeG711(data: Uint8Array, numberOfChannels: number, law: "alaw" | "ulaw"): Float32Array {
  const frames = Math.floor(data.byteLength / numberOfChannels);
  const samples = new Float32Array(frames * numberOfChannels);
  for (let i = 0; i < samples.length; i++) {
    const pcm = law === "alaw" ? decodeAlawSample(data[i]) : decodeUlawSample(data[i]);
    samples[i] = pcm / 32768;
  }
  return samples;
}

export function decodeG726(
  data: Uint8Array,
  format: string,
  state?: G726State
): { samples: Float32Array, state: G726State } {
  const bits = g726BitsPerSample(format);
  const decoded = decodeG726Buffer(data, bits, isAal2G726(format), state);
  const samples = new Float32Array(decoded.samples.length);
  for (let i = 0; i < decoded.samples.length; i++) {
    samples[i] = decoded.samples[i] / 32768;
  }
  return { samples, state: decoded.state };
}

export function encodeG726(
  samples: Int16Array,
  format: string,
  state?: G726State
): { data: Uint8Array, state: G726State } {
  return encodeG726Buffer(samples, g726BitsPerSample(format), isAal2G726(format), state);
}

export function decodeRawAudio(
  format: string,
  data: Uint8Array,
  sampleRate: number,
  numberOfChannels: number
): PcmAudio {
  if (sampleRate <= 0 || numberOfChannels <= 0) {
    throw new Error("RawAudio sample_rate and number_of_channels must be greater than zero");
  }
  if (format === "pcm-s16") {
    return { sampleRate, numberOfChannels, samples: decodePcmS16(data, numberOfChannels) };
  }
  if (format === "g711-alaw") {
    return { sampleRate, numberOfChannels, samples: decodeG711(data, numberOfChannels, "alaw") };
  }
  if (format === "g711-ulaw") {
    return { sampleRate, numberOfChannels, samples: decodeG711(data, numberOfChannels, "ulaw") };
  }
  throw new Error(`Unsupported RawAudio format ${format}`);
}

export function decodeCompressedLocal(
  format: string,
  data: Uint8Array,
  state?: G726State
): { pcm: PcmAudio, state: ?G726State } {
  if (isG726Format(format)) {
    const decoded = decodeG726(data, format, state || undefined);
    return {
      pcm: { sampleRate: 8000, numberOfChannels: 1, samples: decoded.samples },
      state: decoded.state,
    };
  }
  throw new Error(`Compressed format ${format} needs WebCodecs`);
}

export function mixToMono(samples: Float32Array, numberOfChannels: number): Float32Array {
  if (numberOfChannels <= 1) {
    return samples;
  }
  const frames = Math.floor(samples.length / numberOfChannels);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < numberOfChannels; c++) {
      sum += samples[i * numberOfChannels + c];
    }
    mono[i] = sum / numberOfChannels;
  }
  return mono;
}

export function resampleLinear(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || samples.length === 0) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const src = i * ratio;
    const left = Math.floor(src);
    const right = Math.min(samples.length - 1, left + 1);
    const frac = src - left;
    out[i] = samples[left] * (1 - frac) + samples[right] * frac;
  }
  return out;
}

export function timeStretch(samples: Float32Array, speed: number): Float32Array {
  if (speed === 1 || samples.length === 0) {
    return samples;
  }
  const windowSize = 512;
  const synthesisHop = 128;
  const analysisHop = Math.max(1, Math.round(synthesisHop * speed));
  const outputLength = Math.max(1, Math.round(samples.length / speed));
  const output = new Float32Array(outputLength);
  const weight = new Float32Array(outputLength);
  const hann = new Float32Array(windowSize);
  for (let i = 0; i < windowSize; i++) {
    hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (windowSize - 1));
  }
  let analysis = 0;
  let synthesis = 0;
  while (synthesis < outputLength && analysis < samples.length) {
    for (let i = 0; i < windowSize; i++) {
      const src = analysis + i;
      const dst = synthesis + i;
      if (src >= samples.length || dst >= outputLength) {
        break;
      }
      output[dst] += samples[src] * hann[i];
      weight[dst] += hann[i];
    }
    analysis += analysisHop;
    synthesis += synthesisHop;
  }
  for (let i = 0; i < outputLength; i++) {
    if (weight[i] > 1e-6) {
      output[i] /= weight[i];
    }
  }
  return output;
}

export function opusPacketDurationSamples(packet: Uint8Array, sampleRate: number = 48000): number {
  if (!packet.length) {
    return 0;
  }
  const config = packet[0] >> 3;
  const frameCountCode = packet[0] & 0x03;
  const frameMs =
    config < 12 ? [10, 20, 40, 60][config % 4] : config < 16 ? [10, 20][config % 2] : [2.5, 5, 10, 20][config % 4];
  let frames = 1;
  if (frameCountCode === 1 || frameCountCode === 2) {
    frames = 2;
  } else if (frameCountCode === 3 && packet.length > 1) {
    frames = packet[1] & 0x3f;
  }
  return Math.round((frameMs * frames * sampleRate) / 1000);
}

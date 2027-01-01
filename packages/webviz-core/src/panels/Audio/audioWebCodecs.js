// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { type PcmAudio } from "./audioDecode";

function hasWebCodecs(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.AudioDecoder === "function" &&
    typeof window.EncodedAudioChunk === "function"
  );
}

function codecConfig(format: string, sampleRate: number, numberOfChannels: number): any {
  if (format === "g711-alaw") {
    return { codec: "alaw", sampleRate, numberOfChannels };
  }
  if (format === "g711-ulaw") {
    return { codec: "ulaw", sampleRate, numberOfChannels };
  }
  if (format === "opus") {
    return { codec: "opus", sampleRate: sampleRate || 48000, numberOfChannels: numberOfChannels || 1 };
  }
  if (format === "mp4a.40.2") {
    return { codec: "mp4a.40.2", sampleRate: sampleRate || 48000, numberOfChannels: numberOfChannels || 1 };
  }
  if (format === "pcm-s16") {
    return { codec: "pcm-s16", sampleRate, numberOfChannels };
  }
  return null;
}

function copyAudioData(audioData: any): { samples: Float32Array, sampleRate: number, numberOfChannels: number } {
  const numberOfChannels = audioData.numberOfChannels || 1;
  const frames = audioData.numberOfFrames || 0;
  const sampleRate = audioData.sampleRate || 48000;
  const samples = new Float32Array(frames * numberOfChannels);
  const plane = new Float32Array(frames);
  for (let channel = 0; channel < numberOfChannels; channel++) {
    try {
      audioData.copyTo(plane, { planeIndex: channel, format: "f32-planar" });
      for (let i = 0; i < frames; i++) {
        samples[i * numberOfChannels + channel] = plane[i];
      }
    } catch (_error) {
      audioData.copyTo(plane, { planeIndex: channel });
      for (let i = 0; i < frames; i++) {
        samples[i * numberOfChannels + channel] = plane[i];
      }
    }
  }
  audioData.close();
  return { samples, sampleRate, numberOfChannels };
}

export async function decodeWithWebCodecs(
  format: string,
  packets: Uint8Array[],
  sampleRate: number,
  numberOfChannels: number
): Promise<?PcmAudio> {
  if (!hasWebCodecs() || packets.length === 0) {
    return null;
  }
  const config = codecConfig(format, sampleRate, numberOfChannels);
  if (!config) {
    return null;
  }
  if (typeof window.AudioDecoder.isConfigSupported === "function") {
    try {
      const support = await window.AudioDecoder.isConfigSupported(config);
      if (!support || !support.supported) {
        return null;
      }
    } catch (_error) {
      return null;
    }
  }

  const chunks = [];
  let outputRate = config.sampleRate;
  let outputChannels = config.numberOfChannels;
  const decoder = new window.AudioDecoder({
    output: (audioData) => {
      const copied = copyAudioData(audioData);
      outputRate = copied.sampleRate;
      outputChannels = copied.numberOfChannels;
      chunks.push(copied.samples);
    },
    error: () => {},
  });
  try {
    decoder.configure(config);
    let timestamp = 0;
    for (const packet of packets) {
      decoder.decode(
        new window.EncodedAudioChunk({
          type: "key",
          timestamp,
          data: packet,
        })
      );
      timestamp += 20000;
    }
    await decoder.flush();
  } catch (_error) {
    try {
      decoder.close();
    } catch (_closeError) {
      // Decoder may already be closed after an error.
    }
    return null;
  }
  decoder.close();
  if (!chunks.length) {
    return null;
  }
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
  }
  const samples = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }
  return { sampleRate: outputRate, numberOfChannels: outputChannels, samples };
}

export function webCodecsAvailable(): boolean {
  return hasWebCodecs();
}

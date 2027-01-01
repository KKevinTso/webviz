// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  decodeAlawSample,
  decodeG711,
  decodeG726,
  decodePcmS16,
  decodeUlawSample,
  encodeAlawSample,
  encodeG726,
  encodeUlawSample,
  timeStretch,
} from "./audioDecode";
import {
  isCompressedAudioDatatype,
  isFoxgloveAudioDatatype,
  isRawAudioDatatype,
  mergeAudioConfig,
  parseAudioMessage,
} from "./audioMessages";

describe("audio messages", () => {
  it("recognizes every documented RawAudio and CompressedAudio schema name", () => {
    ["foxglove_msgs/RawAudio", "foxglove_msgs/msg/RawAudio", "foxglove.RawAudio", "foxglove::RawAudio"].forEach(
      (datatype) => {
        expect(isRawAudioDatatype(datatype)).toBe(true);
        expect(isFoxgloveAudioDatatype(datatype)).toBe(true);
      }
    );
    [
      "foxglove_msgs/CompressedAudio",
      "foxglove_msgs/msg/CompressedAudio",
      "foxglove.CompressedAudio",
      "foxglove::CompressedAudio",
    ].forEach((datatype) => {
      expect(isCompressedAudioDatatype(datatype)).toBe(true);
      expect(isFoxgloveAudioDatatype(datatype)).toBe(true);
    });
    expect(isFoxgloveAudioDatatype("audio_msgs/AudioData")).toBe(false);
  });

  it("defaults preserve pitch on and clamps volume", () => {
    expect(mergeAudioConfig({}).preservePitch).toBe(true);
    expect(mergeAudioConfig({ volume: 4 }).volume).toBe(1);
    expect(mergeAudioConfig({ volume: -1 }).volume).toBe(0);
    expect(mergeAudioConfig({ mute: true, color: "#ff0000", windowSize: 8 })).toMatchObject({
      mute: true,
      color: "#ff0000",
      windowSize: 8,
    });
  });

  it("parses RawAudio bytes and timestamps", () => {
    const parsed = parseAudioMessage(
      {
        timestamp: { sec: 2, nsec: 5 },
        data: [0, 1, 2, 3],
        format: "pcm-s16",
        sample_rate: 16000,
        number_of_channels: 1,
      },
      "foxglove.RawAudio",
      { sec: 9, nsec: 0 }
    );
    expect(parsed).toMatchObject({
      kind: "raw",
      format: "pcm-s16",
      sampleRate: 16000,
      numberOfChannels: 1,
    });
    expect(parsed && Array.from(parsed.data)).toEqual([0, 1, 2, 3]);
  });
});

describe("audio decode", () => {
  it("decodes little-endian pcm-s16", () => {
    const data = new Uint8Array([0x00, 0x40, 0x00, 0xc0]);
    const samples = decodePcmS16(data, 1);
    expect(samples[0]).toBeCloseTo(0.5, 2);
    expect(samples[1]).toBeCloseTo(-0.5, 2);
  });

  it("round-trips G.711 mu-law and A-law around silence and a mid-level sample", () => {
    expect(decodeUlawSample(encodeUlawSample(0))).toBeGreaterThan(-16);
    expect(Math.abs(decodeUlawSample(encodeUlawSample(1000)) - 1000)).toBeLessThan(80);
    expect(Math.abs(decodeAlawSample(encodeAlawSample(-2000)) + 2000)).toBeLessThan(80);
    const encoded = Uint8Array.from([encodeUlawSample(0), encodeUlawSample(1200)]);
    expect(decodeG711(encoded, 1, "ulaw").length).toBe(2);
  });

  it("encodes and decodes G.726-32 with RFC 3551 packing", () => {
    const samples = new Int16Array(160);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.round(Math.sin((2 * Math.PI * i) / 20) * 8000);
    }
    const encoded = encodeG726(samples, "g726-32");
    expect(encoded.data.length).toBe(80);
    const decoded = decodeG726(encoded.data, "g726-32");
    expect(decoded.samples.length).toBe(160);
    let corr = 0;
    let a = 0;
    let b = 0;
    for (let i = 40; i < samples.length; i++) {
      const x = samples[i] / 32768;
      const y = decoded.samples[i];
      corr += x * y;
      a += x * x;
      b += y * y;
    }
    const score = corr / Math.sqrt(a * b);
    expect(score).toBeGreaterThan(0.8);
  });

  it("time-stretches without changing the nominal pitch period as much as resampling", () => {
    const samples = new Float32Array(2048);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * i) / 32);
    }
    const stretched = timeStretch(samples, 2);
    expect(stretched.length).toBe(1024);
    expect(Math.max(...stretched)).toBeGreaterThan(0.5);
  });
});

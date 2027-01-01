// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { execSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

import { decodeG726 } from "./audioDecode";

function readWavPcm(filePath: string): Int16Array {
  const wavBytes = fs.readFileSync(filePath);
  let dataOffset = 12;
  while (dataOffset + 8 <= wavBytes.length) {
    const chunkId = wavBytes.toString("ascii", dataOffset, dataOffset + 4);
    const chunkSize = wavBytes.readUInt32LE(dataOffset + 4);
    if (chunkId === "data") {
      dataOffset += 8;
      break;
    }
    dataOffset += 8 + chunkSize;
  }
  const pcm = new Int16Array((wavBytes.byteLength - dataOffset) / 2);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = wavBytes.readInt16LE(dataOffset + i * 2);
  }
  return pcm;
}

function correlation(a: Float32Array, b: Int16Array): number {
  const n = Math.min(a.length, b.length);
  let corr = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 20; i < n; i++) {
    const x = a[i];
    const y = b[i] / 32768;
    corr += x * y;
    aa += x * x;
    bb += y * y;
  }
  return corr / Math.sqrt(aa * bb);
}

function encodeAndDecode(codec: string, formatName: string, panelFormat: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "g726-"));
  const wav = path.join(dir, "in.wav");
  const encoded = path.join(dir, "out.g726");
  const decodedWav = path.join(dir, "dec.wav");
  execSync(`ffmpeg -y -f lavfi -i "sine=frequency=440:sample_rate=8000:duration=0.2" -ac 1 -c:a pcm_s16le ${wav}`, {
    stdio: "ignore",
  });
  execSync(`ffmpeg -y -i ${wav} -c:a ${codec} -b:a 32k -f ${formatName} ${encoded}`, { stdio: "ignore" });
  execSync(`ffmpeg -y -f ${formatName} -code_size 4 -ar 8000 -ac 1 -i ${encoded} ${decodedWav}`, { stdio: "ignore" });
  const payload = new Uint8Array(fs.readFileSync(encoded));
  const decoded = decodeG726(payload, panelFormat).samples;
  return correlation(decoded, readWavPcm(decodedWav));
}

describe("G.726 ffmpeg compatibility", () => {
  it("decodes ffmpeg g726le as RFC 3551 g726-32", () => {
    expect(encodeAndDecode("g726le", "g726le", "g726-32")).toBeGreaterThan(0.9);
  });

  it("decodes ffmpeg g726 as AAL2 aal2-g726-32", () => {
    expect(encodeAndDecode("g726", "g726", "aal2-g726-32")).toBeGreaterThan(0.9);
  });
});

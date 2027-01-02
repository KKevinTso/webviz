// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { bytesOf } from "./parseMessage";

// Public VLP-16 packet layout: 12 blocks, each with a 0xFFEE flag, azimuth, and 32 firings.
const VLP16_VERTICAL_DEG = [-15, 1, -13, 3, -11, 5, -9, 7, -7, 9, -5, 11, -3, 13, -1, 15];

export function decodeVelodyneScan(message: any): Array<{| x: number, y: number, z: number |}> {
  const points = [];
  for (const packet of message.packets || []) {
    const data = bytesOf(packet.data);
    if (data.length < 1206) {
      continue;
    }
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let block = 0; block < 12; block++) {
      const base = block * 100;
      if (view.getUint16(base, true) !== 0xeeff) {
        continue;
      }
      const azimuth = (view.getUint16(base + 2, true) / 100) * (Math.PI / 180);
      for (let firing = 0; firing < 32; firing++) {
        const offset = base + 4 + firing * 3;
        const distance = view.getUint16(offset, true) * 0.002;
        if (distance <= 0) {
          continue;
        }
        const vertical = (VLP16_VERTICAL_DEG[firing % 16] * Math.PI) / 180;
        const xy = distance * Math.cos(vertical);
        points.push({
          x: xy * Math.sin(azimuth),
          y: xy * Math.cos(azimuth),
          z: distance * Math.sin(vertical),
        });
      }
    }
  }
  return points;
}

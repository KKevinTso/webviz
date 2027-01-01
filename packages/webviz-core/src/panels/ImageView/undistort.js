// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import CameraModel from "./CameraModel";

function sampleBilinear(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  out: Uint8ClampedArray,
  outIndex: number
) {
  if (x < 0 || y < 0 || x >= width - 1 || y >= height - 1) {
    const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
    const idx = (cy * width + cx) * 4;
    out[outIndex] = data[idx];
    out[outIndex + 1] = data[idx + 1];
    out[outIndex + 2] = data[idx + 2];
    out[outIndex + 3] = data[idx + 3];
    return;
  }
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const dx = x - x0;
  const dy = y - y0;
  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;
  for (let c = 0; c < 4; c++) {
    const top = data[i00 + c] * (1 - dx) + data[i10 + c] * dx;
    const bottom = data[i01 + c] * (1 - dx) + data[i11 + c] * dx;
    out[outIndex + c] = top * (1 - dy) + bottom * dy;
  }
}

export function undistortImageData(image: ImageData, cameraModel: CameraModel): ImageData {
  const { width, height, data } = image;
  const output = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = cameraModel.unrectifyPoint({ x, y, z: 0 });
      sampleBilinear(data, width, height, src.x, src.y, output.data, (y * width + x) * 4);
    }
  }
  return output;
}

// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Default RCCG matrix from the public Image panel docs:
// R_out = R, G_out = G, B_out = Clear.
export const DEFAULT_RCCG_MATRIX = [1, 0, 0, 0, 0, 1, 0, 1, 0];

export const RAW_IMAGE_COLOR_CORRECTION_METADATA = "foxglove.raw_image_color_correction";

export function parseColorCorrectionMatrix(metadata: ?{ [string]: string }, topic: ?string): number[] {
  if (!metadata) {
    return DEFAULT_RCCG_MATRIX;
  }
  if (topic && metadata.topic && metadata.topic !== topic) {
    return DEFAULT_RCCG_MATRIX;
  }
  const values = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const key = `m${row}${col}`;
      if (metadata[key] == null || metadata[key] === "") {
        return DEFAULT_RCCG_MATRIX;
      }
      const parsed = Number(metadata[key]);
      if (!Number.isFinite(parsed)) {
        return DEFAULT_RCCG_MATRIX;
      }
      values.push(parsed);
    }
  }
  return values;
}

export function applyColorMatrix(r: number, clear: number, g: number, matrix: number[]): [number, number, number] {
  return [
    matrix[0] * r + matrix[1] * clear + matrix[2] * g,
    matrix[3] * r + matrix[4] * clear + matrix[5] * g,
    matrix[6] * r + matrix[7] * clear + matrix[8] * g,
  ];
}

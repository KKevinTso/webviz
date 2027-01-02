// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { colorizeNormalized, scaleValue } from "./colorMaps";
import { isSingleChannelEncoding } from "./imageConfig";

export type SingleChannelImage = {|
  values: Float32Array,
  width: number,
  height: number,
  encoding: string,
|};

export function decodeSingleChannelValues(
  rawData: Uint8Array,
  width: number,
  height: number,
  encoding: string,
  isBigEndian: boolean
): ?SingleChannelImage {
  if (!isSingleChannelEncoding(encoding) || !width || !height) {
    return null;
  }
  const values = new Float32Array(width * height);
  if (encoding === "mono8" || encoding === "8UC1") {
    for (let i = 0; i < values.length; i++) {
      values[i] = rawData[i];
    }
    return { values, width, height, encoding };
  }
  const view = new DataView(rawData.buffer, rawData.byteOffset, rawData.byteLength);
  if (encoding === "mono16" || encoding === "16UC1") {
    for (let i = 0; i < values.length; i++) {
      values[i] = view.getUint16(i * 2, !isBigEndian);
    }
    return { values, width, height, encoding };
  }
  for (let i = 0; i < values.length; i++) {
    values[i] = view.getFloat32(i * 4, !isBigEndian);
  }
  return { values, width, height, encoding };
}

export function colorizeSingleChannel(
  channel: SingleChannelImage,
  options: {|
    colorMode?: string,
    colorMap?: string,
    gradientStart?: string,
    gradientEnd?: string,
    valueMin: number,
    valueMax: number,
  |}
): ImageData {
  const image = new ImageData(channel.width, channel.height);
  const data = image.data;
  for (let i = 0; i < channel.values.length; i++) {
    const value = channel.values[i];
    const offset = i * 4;
    if (!Number.isFinite(value)) {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
      data[offset + 3] = 255;
      continue;
    }
    const t = scaleValue(value, options.valueMin, options.valueMax);
    const [r, g, b] = colorizeNormalized(
      t,
      options.colorMode || "none",
      options.colorMap || "turbo",
      options.gradientStart || "#000000",
      options.gradientEnd || "#ffffff"
    );
    data[offset] = r;
    data[offset + 1] = g;
    data[offset + 2] = b;
    data[offset + 3] = 255;
  }
  return image;
}

export function applyWhiteTransparent(imageData: ImageData) {
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) {
      data[i + 3] = 0;
    }
  }
}

// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export function decodeYUV(yuv: Int8Array, width: number, height: number, output: Uint8ClampedArray) {
  let c = 0;
  let off = 0;

  // populate 2 pixels at a time
  const max = height * width;
  for (let r = 0; r <= max; r += 2) {
    const u = yuv[off] - 128;
    const y1 = yuv[off + 1];
    const v = yuv[off + 2] - 128;
    const y2 = yuv[off + 3];

    // rgba
    output[c] = y1 + 1.402 * v;
    output[c + 1] = y1 - 0.34414 * u - 0.71414 * v;
    output[c + 2] = y1 + 1.772 * u;
    output[c + 3] = 255;

    // rgba
    output[c + 4] = y2 + 1.402 * v;
    output[c + 5] = y2 - 0.34414 * u - 0.71414 * v;
    output[c + 6] = y2 + 1.772 * u;
    output[c + 7] = 255;

    c += 8;
    off += 4;
  }
}

export function decodeRGB8(rgb: Uint8Array, width: number, height: number, output: Uint8ClampedArray) {
  let inIdx = 0;
  let outIdx = 0;

  for (let i = 0; i < width * height; i++) {
    const r = rgb[inIdx++];
    const g = rgb[inIdx++];
    const b = rgb[inIdx++];

    output[outIdx++] = r;
    output[outIdx++] = g;
    output[outIdx++] = b;
    output[outIdx++] = 255;
  }
}

export function decodeBGR8(bgr: Uint8Array, width: number, height: number, output: Uint8ClampedArray) {
  let inIdx = 0;
  let outIdx = 0;

  for (let i = 0; i < width * height; i++) {
    const b = bgr[inIdx++];
    const g = bgr[inIdx++];
    const r = bgr[inIdx++];

    output[outIdx++] = r;
    output[outIdx++] = g;
    output[outIdx++] = b;
    output[outIdx++] = 255;
  }
}

export function decodeFloat1c(
  gray: Uint8Array,
  width: number,
  height: number,
  is_bigendian: boolean,
  output: Uint8ClampedArray
) {
  const view = new DataView(gray.buffer, gray.byteOffset);

  let outIdx = 0;
  for (let i = 0; i < width * height * 4; i += 4) {
    const val = view.getFloat32(i, !is_bigendian) * 255;
    output[outIdx++] = val;
    output[outIdx++] = val;
    output[outIdx++] = val;
    output[outIdx++] = 255;
  }
}

export function decodeMono8(mono8: Uint8Array, width: number, height: number, output: Uint8ClampedArray) {
  let inIdx = 0;
  let outIdx = 0;

  for (let i = 0; i < width * height; i++) {
    const ch = mono8[inIdx++];
    output[outIdx++] = ch;
    output[outIdx++] = ch;
    output[outIdx++] = ch;
    output[outIdx++] = 255;
  }
}

export function decodeMono16(
  mono16: Uint8Array,
  width: number,
  height: number,
  is_bigendian: boolean,
  output: Uint8ClampedArray
) {
  const view = new DataView(mono16.buffer, mono16.byteOffset);

  let outIdx = 0;
  for (let i = 0; i < width * height * 2; i += 2) {
    let val = view.getUint16(i, !is_bigendian);

    // For now, just assume values are in the range 0-10000, consistent with image_view's default.
    // TODO: support dynamic range adjustment and/or user-selectable range
    // References:
    // https://github.com/ros-perception/image_pipeline/blob/42266892502427eb566a4dffa61b009346491ce7/image_view/src/nodes/image_view.cpp#L80-L88
    // https://github.com/ros-visualization/rqt_image_view/blob/fe076acd265a05c11c04f9d04392fda951878f54/src/rqt_image_view/image_view.cpp#L582
    // https://github.com/ros-visualization/rviz/blob/68b464fb6571b8760f91e8eca6fb933ba31190bf/src/rviz/image/ros_image_texture.cpp#L114
    val = (val / 10000) * 255;

    output[outIdx++] = val;
    output[outIdx++] = val;
    output[outIdx++] = val;
    output[outIdx++] = 255;
  }
}

// Specialize the Bayer decode function to a certain encoding. For performance reasons, we use
// new Function() -- this is about 20% faster than a switch statement and .bind().
function makeSpecializedDecodeBayer(
  tl,
  tr,
  bl,
  br
): (data: Uint8Array, width: number, height: number, output: Uint8ClampedArray) => void {
  // We probably can't afford real debayering/demosaicking, so do something simpler
  // The input array look like a single-plane array of pixels.  However, each pixel represents a one particular color
  // for a group of pixels in the 2x2 region.  For 'rggb', there color representatio for the 2x2 region looks like:
  //
  // R  | G0
  // -------
  // G1 | B
  //
  // In other words, a 2x2 region is represented by one R value, one B value, and two G values.  In sophisticated
  // algorithms, each color will be weighted and interpolated to fill in the missing colors for the pixels.  These
  // algorithms may reach beyond the local 2x2 region and use values from neighboring regions.
  //
  // We'll do something much simpler.  For each group of 2x2, we're replicate the R and B values for all pixels.
  // For the two row, we'll replicate G0 for the green channels, and replicate G1 for the bottom row.
  // eslint-disable-next-line no-new-func
  return (new Function(
    "data",
    "width",
    "height",
    "output",
    `
  for (let i = 0; i < height / 2; i++) {
    let inIdx = i * 2 * width;
    let outTopIdx = i * 2 * width * 4; // Addresses top row
    let outBottomIdx = (i * 2 + 1) * width * 4; // Addresses bottom row
    for (let j = 0; j < width / 2; j++) {
      const tl = data[inIdx++];
      const tr = data[inIdx++];
      const bl = data[inIdx + width - 2];
      const br = data[inIdx + width - 1];

      const ${tl} = tl;
      const ${tr} = tr;
      const ${bl} = bl;
      const ${br} = br;

      // Top row
      output[outTopIdx++] = r;
      output[outTopIdx++] = g0;
      output[outTopIdx++] = b;
      output[outTopIdx++] = 255;

      output[outTopIdx++] = r;
      output[outTopIdx++] = g0;
      output[outTopIdx++] = b;
      output[outTopIdx++] = 255;

      // Bottom row
      output[outBottomIdx++] = r;
      output[outBottomIdx++] = g1;
      output[outBottomIdx++] = b;
      output[outBottomIdx++] = 255;

      output[outBottomIdx++] = r;
      output[outBottomIdx++] = g1;
      output[outBottomIdx++] = b;
      output[outBottomIdx++] = 255;
    }
  }`
  ): any);
}

export const decodeBayerRGGB8 = makeSpecializedDecodeBayer("r", "g0", "g1", "b");
export const decodeBayerBGGR8 = makeSpecializedDecodeBayer("b", "g0", "g1", "r");
export const decodeBayerGBRG8 = makeSpecializedDecodeBayer("g0", "b", "r", "g1");
export const decodeBayerGRBG8 = makeSpecializedDecodeBayer("g0", "r", "b", "g1");

function clampByte(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > 255) {
    return 255;
  }
  return value;
}

function rowStride(width: number, bytesPerPixel: number, step: ?number): number {
  return step && step > 0 ? step : width * bytesPerPixel;
}

export function copyPackedRows(
  data: Uint8Array,
  width: number,
  height: number,
  bytesPerPixel: number,
  step: ?number
): Uint8Array {
  const stride = rowStride(width, bytesPerPixel, step);
  const packedStride = width * bytesPerPixel;
  if (stride === packedStride && data.byteLength >= packedStride * height) {
    return data;
  }
  const packed = new Uint8Array(packedStride * height);
  for (let y = 0; y < height; y++) {
    packed.set(data.subarray(y * stride, y * stride + packedStride), y * packedStride);
  }
  return packed;
}

export function decodeRGBA8(rgba: Uint8Array, width: number, height: number, output: Uint8ClampedArray) {
  output.set(rgba.subarray(0, width * height * 4));
}

export function decodeBGRA8(bgra: Uint8Array, width: number, height: number, output: Uint8ClampedArray) {
  let inIdx = 0;
  let outIdx = 0;
  for (let i = 0; i < width * height; i++) {
    const b = bgra[inIdx++];
    const g = bgra[inIdx++];
    const r = bgra[inIdx++];
    const a = bgra[inIdx++];
    output[outIdx++] = r;
    output[outIdx++] = g;
    output[outIdx++] = b;
    output[outIdx++] = a;
  }
}

export function decodeYUYV(yuv: Uint8Array, width: number, height: number, output: Uint8ClampedArray) {
  let c = 0;
  let off = 0;
  const max = height * width;
  for (let r = 0; r < max; r += 2) {
    const y1 = yuv[off];
    const u = yuv[off + 1] - 128;
    const y2 = yuv[off + 2];
    const v = yuv[off + 3] - 128;
    output[c] = clampByte(y1 + 1.402 * v);
    output[c + 1] = clampByte(y1 - 0.34414 * u - 0.71414 * v);
    output[c + 2] = clampByte(y1 + 1.772 * u);
    output[c + 3] = 255;
    output[c + 4] = clampByte(y2 + 1.402 * v);
    output[c + 5] = clampByte(y2 - 0.34414 * u - 0.71414 * v);
    output[c + 6] = clampByte(y2 + 1.772 * u);
    output[c + 7] = 255;
    c += 8;
    off += 4;
  }
}

export function decodeNV12(nv12: Uint8Array, width: number, height: number, step: ?number, output: Uint8ClampedArray) {
  const yStride = rowStride(width, 1, step);
  const uvStride = yStride;
  const uvOffset = yStride * height;
  let outIdx = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const Y = nv12[y * yStride + x];
      const uvIndex = uvOffset + Math.floor(y / 2) * uvStride + Math.floor(x / 2) * 2;
      const u = nv12[uvIndex] - 128;
      const v = nv12[uvIndex + 1] - 128;
      output[outIdx++] = clampByte(Y + 1.402 * v);
      output[outIdx++] = clampByte(Y - 0.34414 * u - 0.71414 * v);
      output[outIdx++] = clampByte(Y + 1.772 * u);
      output[outIdx++] = 255;
    }
  }
}

function bayer12Sample(data: Uint8Array, index: number, is_bigendian: boolean): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getUint16(index * 2, !is_bigendian);
}

function makeSpecializedDecodeBayer12(tl, tr, bl, _br) {
  return (data: Uint8Array, width: number, height: number, is_bigendian: boolean, output: Uint8ClampedArray) => {
    for (let i = 0; i < height / 2; i++) {
      for (let j = 0; j < width / 2; j++) {
        const top = i * 2 * width + j * 2;
        const bottom = (i * 2 + 1) * width + j * 2;
        const samples = {
          tl: bayer12Sample(data, top, is_bigendian) / 16,
          tr: bayer12Sample(data, top + 1, is_bigendian) / 16,
          bl: bayer12Sample(data, bottom, is_bigendian) / 16,
          br: bayer12Sample(data, bottom + 1, is_bigendian) / 16,
        };
        const r = samples[tl === "r" ? "tl" : tr === "r" ? "tr" : bl === "r" ? "bl" : "br"];
        const b = samples[tl === "b" ? "tl" : tr === "b" ? "tr" : bl === "b" ? "bl" : "br"];
        const g0 = samples[tl === "g0" ? "tl" : tr === "g0" ? "tr" : bl === "g0" ? "bl" : "br"];
        const g1 = samples[tl === "g1" ? "tl" : tr === "g1" ? "tr" : bl === "g1" ? "bl" : "br"];
        const write = (x, y, red, green, blue) => {
          const out = (y * width + x) * 4;
          output[out] = clampByte(red);
          output[out + 1] = clampByte(green);
          output[out + 2] = clampByte(blue);
          output[out + 3] = 255;
        };
        write(j * 2, i * 2, r, g0, b);
        write(j * 2 + 1, i * 2, r, g0, b);
        write(j * 2, i * 2 + 1, r, g1, b);
        write(j * 2 + 1, i * 2 + 1, r, g1, b);
      }
    }
  };
}

export const decodeBayerRGGB12 = makeSpecializedDecodeBayer12("r", "g0", "g1", "b");
export const decodeBayerBGGR12 = makeSpecializedDecodeBayer12("b", "g0", "g1", "r");
export const decodeBayerGBRG12 = makeSpecializedDecodeBayer12("g0", "b", "r", "g1");
export const decodeBayerGRBG12 = makeSpecializedDecodeBayer12("g0", "r", "b", "g1");

export function decodeRCCG12(
  data: Uint8Array,
  width: number,
  height: number,
  is_bigendian: boolean,
  matrix: number[],
  output: Uint8ClampedArray
) {
  // RCCG 2x2: R C / C G. Clear is the average of the two C samples.
  for (let i = 0; i < height / 2; i++) {
    for (let j = 0; j < width / 2; j++) {
      const top = i * 2 * width + j * 2;
      const bottom = (i * 2 + 1) * width + j * 2;
      const r = bayer12Sample(data, top, is_bigendian) / 16;
      const c0 = bayer12Sample(data, top + 1, is_bigendian) / 16;
      const c1 = bayer12Sample(data, bottom, is_bigendian) / 16;
      const g = bayer12Sample(data, bottom + 1, is_bigendian) / 16;
      const clear = (c0 + c1) / 2;
      const red = matrix[0] * r + matrix[1] * clear + matrix[2] * g;
      const green = matrix[3] * r + matrix[4] * clear + matrix[5] * g;
      const blue = matrix[6] * r + matrix[7] * clear + matrix[8] * g;
      const write = (x, y) => {
        const out = (y * width + x) * 4;
        output[out] = clampByte(red);
        output[out + 1] = clampByte(green);
        output[out + 2] = clampByte(blue);
        output[out + 3] = 255;
      };
      write(j * 2, i * 2);
      write(j * 2 + 1, i * 2);
      write(j * 2, i * 2 + 1);
      write(j * 2 + 1, i * 2 + 1);
    }
  }
}

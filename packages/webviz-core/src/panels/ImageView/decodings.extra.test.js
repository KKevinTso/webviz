// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { DEFAULT_RCCG_MATRIX, parseColorCorrectionMatrix } from "./colorCorrection";
import { decodeBGRA8, decodeNV12, decodeRCCG12, decodeRGBA8, decodeYUYV } from "./decodings";
import { compressedFormatToken, isImageDatatype, mimeTypeForCompressedFormat } from "./imageDatatypes";
import { normalizeCameraInfo, normalizeImageMessage, toUint8Array } from "./normalizeImage";

describe("Image encodings", () => {
  it("decodes rgba8 and bgra8", () => {
    const rgbaOut = new Uint8ClampedArray(4);
    decodeRGBA8(new Uint8Array([1, 2, 3, 4]), 1, 1, rgbaOut);
    expect(Array.from(rgbaOut)).toEqual([1, 2, 3, 4]);

    const bgraOut = new Uint8ClampedArray(4);
    decodeBGRA8(new Uint8Array([3, 2, 1, 4]), 1, 1, bgraOut);
    expect(Array.from(bgraOut)).toEqual([1, 2, 3, 4]);
  });

  it("decodes yuyv", () => {
    const output = new Uint8ClampedArray(8);
    decodeYUYV(new Uint8Array([128, 128, 128, 128]), 2, 1, output);
    expect(output[0]).toBe(128);
    expect(output[3]).toBe(255);
    expect(output[4]).toBe(128);
  });

  it("decodes nv12", () => {
    const data = new Uint8Array([100, 100, 100, 100, 128, 128]);
    const output = new Uint8ClampedArray(16);
    decodeNV12(data, 2, 2, 2, output);
    expect(output[0]).toBe(100);
    expect(output[3]).toBe(255);
  });

  it("decodes rccg12 with the default matrix", () => {
    const values = [16 * 10, 16 * 20, 16 * 30, 16 * 40];
    const data = new Uint8Array(8);
    const view = new DataView(data.buffer);
    values.forEach((value, index) => view.setUint16(index * 2, value, true));
    const output = new Uint8ClampedArray(16);
    decodeRCCG12(data, 2, 2, false, DEFAULT_RCCG_MATRIX, output);
    // Default: R_out=R=10, G_out=G=40, B_out=Clear=25
    expect(output[0]).toBe(10);
    expect(output[1]).toBe(40);
    expect(output[2]).toBe(25);
  });

  it("reads a recording color matrix when the topic matches", () => {
    expect(
      parseColorCorrectionMatrix(
        {
          topic: "/camera/rccg",
          m00: "0",
          m01: "1",
          m02: "0",
          m10: "0",
          m11: "0",
          m12: "1",
          m20: "1",
          m21: "0",
          m22: "0",
        },
        "/camera/rccg"
      )
    ).toEqual([0, 1, 0, 0, 0, 1, 1, 0, 0]);
  });
});

describe("image datatype helpers", () => {
  it("recognizes public image schemas", () => {
    expect(isImageDatatype("sensor_msgs/Image")).toBe(true);
    expect(isImageDatatype("foxglove.RawImage")).toBe(true);
    expect(isImageDatatype("foxglove.CompressedVideo")).toBe(true);
    expect(isImageDatatype("turtlesim/Pose")).toBe(false);
  });

  it("normalizes compressed format strings", () => {
    expect(compressedFormatToken("rgb8; jpeg compressed bgr8")).toBe("jpeg");
    expect(mimeTypeForCompressedFormat("jpg")).toBe("image/jpeg");
    expect(compressedFormatToken("h264")).toBe("h264");
  });

  it("normalizes foxglove raw images and camera calibration", () => {
    const image = normalizeImageMessage({
      timestamp: { sec: 1, nsec: 2 },
      frame_id: "cam",
      width: 2,
      height: 1,
      encoding: "rgb8",
      step: 6,
      data: [1, 2, 3, 4, 5, 6],
    });
    expect(image.header.frame_id).toBe("cam");
    expect(Array.from(image.data)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(toUint8Array("AQID")).toEqual(new Uint8Array([1, 2, 3]));

    const info = normalizeCameraInfo({
      timestamp: { sec: 1, nsec: 0 },
      frame_id: "cam",
      width: 4,
      height: 2,
      distortion_model: "plumb_bob",
      D: [0.1, 0, 0, 0, 0],
      K: [10, 0, 2, 0, 10, 1, 0, 0, 1],
      R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      P: [10, 0, 2, 0, 0, 10, 1, 0, 0, 0, 1, 0],
    });
    expect(info.K[0]).toBe(10);
    expect(info.header.frame_id).toBe("cam");
  });
});

// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export const RAW_IMAGE_DATATYPES = [
  "sensor_msgs/Image",
  "sensor_msgs/msg/Image",
  "foxglove.RawImage",
  "foxglove_msgs/RawImage",
  "foxglove_msgs/msg/RawImage",
];

export const COMPRESSED_IMAGE_DATATYPES = [
  "sensor_msgs/CompressedImage",
  "sensor_msgs/msg/CompressedImage",
  "foxglove.CompressedImage",
  "foxglove_msgs/CompressedImage",
  "foxglove_msgs/msg/CompressedImage",
];

export const COMPRESSED_VIDEO_DATATYPES = [
  "foxglove.CompressedVideo",
  "foxglove_msgs/CompressedVideo",
  "foxglove_msgs/msg/CompressedVideo",
];

export const CAMERA_INFO_DATATYPES = [
  "sensor_msgs/CameraInfo",
  "sensor_msgs/msg/CameraInfo",
  "foxglove.CameraCalibration",
  "foxglove_msgs/CameraCalibration",
  "foxglove_msgs/msg/CameraCalibration",
];

export const IMAGE_ANNOTATION_DATATYPES = [
  "visualization_msgs/ImageMarker",
  "visualization_msgs/msg/ImageMarker",
  "webviz_msgs/ImageMarkerArray",
  "foxglove.ImageAnnotations",
  "foxglove_msgs/ImageAnnotations",
  "foxglove_msgs/msg/ImageAnnotations",
];

export const RAW_IMAGE_ENCODINGS = [
  "8UC1",
  "8UC3",
  "16UC1",
  "32FC1",
  "bayer_bggr8",
  "bayer_gbrg8",
  "bayer_grbg8",
  "bayer_rggb8",
  "bayer_bggr12",
  "bayer_gbrg12",
  "bayer_grbg12",
  "bayer_rggb12",
  "bgr8",
  "bgra8",
  "mono8",
  "mono16",
  "nv12",
  "rccg12",
  "rgb8",
  "rgba8",
  "uyvy",
  "yuv422",
  "yuyv",
  "yuv422_yuy2",
];

export const COMPRESSED_IMAGE_FORMATS = ["webp", "jpeg", "jpg", "png", "avif"];
export const COMPRESSED_VIDEO_FORMATS = ["h264", "h265", "hevc", "vp9", "av1"];

export function isRawImageDatatype(datatype: ?string): boolean {
  return !!datatype && RAW_IMAGE_DATATYPES.includes(datatype);
}

export function isCompressedImageDatatype(datatype: ?string): boolean {
  return !!datatype && COMPRESSED_IMAGE_DATATYPES.includes(datatype);
}

export function isCompressedVideoDatatype(datatype: ?string): boolean {
  return !!datatype && COMPRESSED_VIDEO_DATATYPES.includes(datatype);
}

export function isImageDatatype(datatype: ?string): boolean {
  return isRawImageDatatype(datatype) || isCompressedImageDatatype(datatype) || isCompressedVideoDatatype(datatype);
}

export function isCameraInfoDatatype(datatype: ?string): boolean {
  return !!datatype && CAMERA_INFO_DATATYPES.includes(datatype);
}

export function isImageAnnotationDatatype(datatype: ?string): boolean {
  return !!datatype && IMAGE_ANNOTATION_DATATYPES.includes(datatype);
}

export function compressedFormatToken(format: ?string): string {
  if (!format) {
    return "";
  }
  const lower = String(format)
    .toLowerCase()
    .trim();
  // ROS CompressedImage format strings look like "rgb8; jpeg compressed bgr8".
  const tokens = lower.split(/[^a-z0-9]+/).filter(Boolean);
  for (const token of tokens) {
    if (COMPRESSED_IMAGE_FORMATS.includes(token) || COMPRESSED_VIDEO_FORMATS.includes(token)) {
      return token === "hevc" ? "h265" : token;
    }
  }
  return tokens[0] || lower;
}

export function isVideoFormat(format: ?string): boolean {
  return COMPRESSED_VIDEO_FORMATS.includes(compressedFormatToken(format));
}

export function mimeTypeForCompressedFormat(format: ?string): string {
  const token = compressedFormatToken(format);
  if (token === "jpg" || token === "jpeg") {
    return "image/jpeg";
  }
  if (token === "png" || token === "webp" || token === "avif") {
    return `image/${token}`;
  }
  return token ? `image/${token}` : "image/jpeg";
}

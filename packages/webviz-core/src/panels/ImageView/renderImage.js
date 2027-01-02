// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { paintImageAnnotations, isImageAnnotationsMessage } from "./annotations";
import CameraModel from "./CameraModel";
import { DEFAULT_RCCG_MATRIX } from "./colorCorrection";
import VideoFrameDecoder from "./decodeVideo";
import {
  decodeYUV,
  decodeYUYV,
  decodeRGB8,
  decodeBGR8,
  decodeRGBA8,
  decodeBGRA8,
  decodeFloat1c,
  decodeBayerRGGB8,
  decodeBayerBGGR8,
  decodeBayerGBRG8,
  decodeBayerGRBG8,
  decodeBayerRGGB12,
  decodeBayerBGGR12,
  decodeBayerGBRG12,
  decodeBayerGRBG12,
  decodeMono8,
  decodeMono16,
  decodeNV12,
  decodeRCCG12,
  copyPackedRows,
} from "./decodings";
import { defaultValueMax, isSingleChannelEncoding, type ImageOverlayConfig } from "./imageConfig";
import {
  isCompressedImageDatatype,
  isCompressedVideoDatatype,
  isRawImageDatatype,
  isVideoFormat,
  mimeTypeForCompressedFormat,
} from "./imageDatatypes";
import { applyOrientationToImageData, overlayMatchError } from "./imageGeometry";
import { normalizeImageMessage } from "./normalizeImage";
import { compositeOverlay } from "./overlayComposite";
import { paintDrawCommands, type DrawCommand } from "./project3d";
import { applyWhiteTransparent, colorizeSingleChannel, decodeSingleChannelValues } from "./singleChannel";
import { undistortImageData } from "./undistort";
import { buildMarkerData, type Dimensions, type RawMarkerData, type OffscreenCanvas } from "./util";
import type { Message } from "webviz-core/src/players/types";
import type { ImageMarker, Color, Point } from "webviz-core/src/types/Messages";
import sendNotification from "webviz-core/src/util/sendNotification";

let hasLoggedCameraModelError: boolean = false;
const videoDecoders: Map<string, VideoFrameDecoder> = new Map();

export type OverlayRenderItem = {|
  topic: string,
  datatype: string,
  message: any,
  settings: ImageOverlayConfig,
|};

export type RenderOptions = {|
  rectify?: boolean,
  colorCorrectionMatrix?: number[],
  decoderKey?: string,
  colorMode?: string,
  colorMap?: string,
  gradientStart?: string,
  gradientEnd?: string,
  valueMin?: ?number,
  valueMax?: ?number,
  flipHorizontal?: boolean,
  flipVertical?: boolean,
  rotation?: number,
  overlays?: OverlayRenderItem[],
  drawCommands?: DrawCommand[],
  backgroundColor?: string,
  renderStats?: boolean,
  renderMs?: number,
  syncedPixel?: ?{| x: number, y: number |},
  hoverPixel?: ?{| x: number, y: number |},
|};

export type RenderResult = {|
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number,
  frameId: string,
  encoding: string,
  overlayErrors: string[],
  channelValues: ?Float32Array,
|};

export type DecodedImage = {|
  bitmap: ImageBitmap,
  imageData: ?ImageData,
  width: number,
  height: number,
  frameId: string,
  encoding: string,
  channelValues: ?Float32Array,
|};

async function decodeAndPrepare(
  imageMessage: Message,
  datatype: string,
  options: ?RenderOptions,
  cameraInfo: any
): Promise<{| imageData: ImageData, frameId: string, encoding: string, channelValues: ?Float32Array |}> {
  const decoded = await decodeMessageToImage(imageMessage, datatype, options);
  let imageData = decoded.imageData;
  if (!imageData) {
    imageData = await bitmapToImageData(decoded.bitmap);
  }
  if (decoded.channelValues && isSingleChannelEncoding(decoded.encoding)) {
    const valueMin = options?.valueMin == null ? 0 : options.valueMin;
    const valueMax = options?.valueMax == null ? defaultValueMax(decoded.encoding) : options.valueMax;
    imageData = colorizeSingleChannel(
      {
        values: decoded.channelValues,
        width: decoded.width,
        height: decoded.height,
        encoding: decoded.encoding,
      },
      {
        colorMode: options?.colorMode,
        colorMap: options?.colorMap,
        gradientStart: options?.gradientStart,
        gradientEnd: options?.gradientEnd,
        valueMin,
        valueMax,
      }
    );
  }
  if (options?.rectify && cameraInfo) {
    try {
      const cameraModel = new CameraModel(cameraInfo);
      if (cameraModel.isCalibrated()) {
        imageData = undistortImageData(imageData, cameraModel);
      }
    } catch (error) {
      sendNotification("Failed to undistort image from CameraInfo", error.message || String(error), "user", "warn");
    }
  }
  decoded.bitmap.close();
  return {
    imageData,
    frameId: decoded.frameId,
    encoding: decoded.encoding,
    channelValues: decoded.channelValues,
  };
}

export async function renderImage({
  canvas,
  imageMessage,
  imageMessageDatatype,
  rawMarkerData,
  options,
}: {
  canvas: ?(HTMLCanvasElement | OffscreenCanvas),
  imageMessage: ?Message,
  imageMessageDatatype: ?string,
  rawMarkerData: RawMarkerData,
  options?: RenderOptions,
}): Promise<?RenderResult> {
  if (!canvas) {
    return null;
  }
  if (!imageMessage || !imageMessageDatatype) {
    clearCanvas(canvas);
    return null;
  }
  let markerData = null;
  try {
    markerData = buildMarkerData(rawMarkerData);
  } catch (error) {
    if (!hasLoggedCameraModelError) {
      sendNotification(`Failed to initialize camera model from CameraInfo`, error, "user", "warn");
      hasLoggedCameraModelError = true;
    }
  }

  try {
    const started = Date.now();
    const cameraInfo = rawMarkerData.cameraInfo;
    const prepared = await decodeAndPrepare(imageMessage, imageMessageDatatype, options, cameraInfo);
    let imageData = prepared.imageData;
    const overlayErrors = [];
    const overlays = (options && options.overlays) || [];
    for (const overlay of overlays) {
      if (!overlay.settings.visible || !overlay.message) {
        continue;
      }
      try {
        const overlayPrepared = await decodeAndPrepare(
          { message: overlay.message, topic: overlay.topic, receiveTime: imageMessage.receiveTime },
          overlay.datatype,
          {
            ...options,
            decoderKey: `${options?.decoderKey || "overlay"}:${overlay.topic}`,
            overlays: [],
          },
          cameraInfo
        );
        let overlayData = overlayPrepared.imageData;
        if (overlay.settings.pixelAlpha === "white-transparent" && isSingleChannelEncoding(overlayPrepared.encoding)) {
          overlayData = new ImageData(new Uint8ClampedArray(overlayData.data), overlayData.width, overlayData.height);
          applyWhiteTransparent(overlayData);
        }
        overlayData = applyOrientationToImageData(overlayData, overlay.settings);
        const mismatch = overlayMatchError({
          overlayFrame: overlayPrepared.frameId,
          baseFrame: prepared.frameId,
          overlayWidth: overlayPrepared.imageData.width,
          overlayHeight: overlayPrepared.imageData.height,
          baseWidth: imageData.width,
          baseHeight: imageData.height,
          rotation: overlay.settings.rotation || 0,
        });
        if (mismatch) {
          overlayErrors.push(`${overlay.topic}: ${mismatch}`);
          continue;
        }
        imageData = compositeOverlay(imageData, overlayData, overlay.settings);
      } catch (error) {
        overlayErrors.push(`${overlay.topic}: ${error && error.message ? error.message : String(error)}`);
      }
    }
    const sourceWidth = imageData.width;
    const sourceHeight = imageData.height;
    const bitmap = await self.createImageBitmap(imageData);
    const painted = paintBitmap(canvas, bitmap, markerData, {
      ...options,
      renderMs: Date.now() - started,
    });
    bitmap.close();
    return {
      width: painted ? painted.width : sourceWidth,
      height: painted ? painted.height : sourceHeight,
      sourceWidth,
      sourceHeight,
      frameId: prepared.frameId,
      encoding: prepared.encoding,
      overlayErrors,
      channelValues: prepared.channelValues,
    };
  } catch (error) {
    clearCanvas(canvas);
    throw error;
  }
}

function toRGBA(color: Color) {
  const { r, g, b, a } = color;
  return `rgba(${r}, ${g}, ${b}, ${a || 1})`;
}

function maybeUnrectifyPoint(cameraModel: ?CameraModel, point: Point): $ReadOnly<{ x: number, y: number }> {
  if (cameraModel) {
    return cameraModel.unrectifyPoint(point);
  }
  return point;
}

function minStepForEncoding(encoding: string, width: number): number {
  switch (encoding) {
    case "rgb8":
    case "bgr8":
    case "8UC3":
      return width * 3;
    case "rgba8":
    case "bgra8":
    case "32FC1":
      return width * 4;
    case "mono16":
    case "16UC1":
    case "yuv422":
    case "uyvy":
    case "yuyv":
    case "yuv422_yuy2":
      return width * 2;
    case "bayer_rggb12":
    case "bayer_bggr12":
    case "bayer_gbrg12":
    case "bayer_grbg12":
    case "rccg12":
      return width * 2;
    default:
      return width;
  }
}

async function bitmapToImageData(bitmap: ImageBitmap): Promise<ImageData> {
  const canvas =
    typeof OffscreenCanvas === "function"
      ? new OffscreenCanvas(bitmap.width, bitmap.height)
      : document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

async function decodeRawToImageData(
  rawData: Uint8Array,
  width: number,
  height: number,
  encoding: string,
  step: number,
  is_bigendian: boolean,
  colorCorrectionMatrix: number[]
): Promise<ImageData> {
  const image = new ImageData(width, height);
  const packedStep = step || minStepForEncoding(encoding, width);
  const bytesPerPixel = minStepForEncoding(encoding, width) / width;
  const packed = encoding === "nv12" ? rawData : copyPackedRows(rawData, width, height, bytesPerPixel, packedStep);
  switch (encoding) {
    case "yuv422":
    case "uyvy":
      decodeYUV(packed, width, height, image.data);
      break;
    case "yuyv":
    case "yuv422_yuy2":
      decodeYUYV(packed, width, height, image.data);
      break;
    case "rgb8":
      decodeRGB8(packed, width, height, image.data);
      break;
    case "bgr8":
    case "8UC3":
      decodeBGR8(packed, width, height, image.data);
      break;
    case "rgba8":
      decodeRGBA8(packed, width, height, image.data);
      break;
    case "bgra8":
      decodeBGRA8(packed, width, height, image.data);
      break;
    case "32FC1":
      decodeFloat1c(packed, width, height, is_bigendian, image.data);
      break;
    case "bayer_rggb8":
      decodeBayerRGGB8(packed, width, height, image.data);
      break;
    case "bayer_bggr8":
      decodeBayerBGGR8(packed, width, height, image.data);
      break;
    case "bayer_gbrg8":
      decodeBayerGBRG8(packed, width, height, image.data);
      break;
    case "bayer_grbg8":
      decodeBayerGRBG8(packed, width, height, image.data);
      break;
    case "bayer_rggb12":
      decodeBayerRGGB12(packed, width, height, is_bigendian, image.data);
      break;
    case "bayer_bggr12":
      decodeBayerBGGR12(packed, width, height, is_bigendian, image.data);
      break;
    case "bayer_gbrg12":
      decodeBayerGBRG12(packed, width, height, is_bigendian, image.data);
      break;
    case "bayer_grbg12":
      decodeBayerGRBG12(packed, width, height, is_bigendian, image.data);
      break;
    case "mono8":
    case "8UC1":
      decodeMono8(packed, width, height, image.data);
      break;
    case "mono16":
    case "16UC1":
      decodeMono16(packed, width, height, is_bigendian, image.data);
      break;
    case "nv12":
      decodeNV12(rawData, width, height, packedStep, image.data);
      break;
    case "rccg12":
      decodeRCCG12(packed, width, height, is_bigendian, colorCorrectionMatrix, image.data);
      break;
    default:
      throw new Error(`Unsupported encoding ${encoding}`);
  }
  return image;
}

export async function decodeMessageToImage(
  msg: Message,
  datatype: string,
  options?: RenderOptions
): Promise<DecodedImage> {
  const normalized = normalizeImageMessage(msg.message);
  const rawData = normalized.data;
  if (!(rawData instanceof Uint8Array)) {
    throw new Error("Message must have data of type Uint8Array");
  }

  const format = normalized.format;
  const video = isCompressedVideoDatatype(datatype) || isVideoFormat(format);
  if (video) {
    const key = options?.decoderKey || "default";
    let decoder = videoDecoders.get(key);
    if (!decoder) {
      decoder = new VideoFrameDecoder();
      videoDecoders.set(key, decoder);
    }
    const stamp = normalized.header.stamp;
    const timestampMicros = stamp.sec * 1e6 + Math.floor(stamp.nsec / 1000);
    const frame = await decoder.decode(format || datatype, rawData, timestampMicros);
    if (!frame) {
      throw new Error(decoder.lastError || "Video frame is not available yet");
    }
    const bitmap = await self.createImageBitmap(frame);
    return {
      bitmap,
      imageData: null,
      width: bitmap.width,
      height: bitmap.height,
      frameId: normalized.header.frame_id,
      encoding: format || "",
      channelValues: null,
    };
  }

  if ((isRawImageDatatype(datatype) || datatype === "sensor_msgs/Image") && normalized.encoding) {
    const imageData = await decodeRawToImageData(
      rawData,
      normalized.width,
      normalized.height,
      normalized.encoding,
      normalized.step,
      normalized.is_bigendian,
      options?.colorCorrectionMatrix || DEFAULT_RCCG_MATRIX
    );
    const channel = decodeSingleChannelValues(
      rawData,
      normalized.width,
      normalized.height,
      normalized.encoding,
      normalized.is_bigendian
    );
    const bitmap = await self.createImageBitmap(imageData);
    return {
      bitmap,
      imageData,
      width: imageData.width,
      height: imageData.height,
      frameId: normalized.header.frame_id,
      encoding: normalized.encoding,
      channelValues: channel ? channel.values : null,
    };
  }

  if (isCompressedImageDatatype(datatype) || isRawImageDatatype(datatype) || format) {
    const notSharedData =
      self.crossOriginIsolated && typeof SharedArrayBuffer === "function" && rawData.buffer instanceof SharedArrayBuffer
        ? new Uint8Array(rawData)
        : rawData;
    const blob = new Blob([notSharedData], { type: mimeTypeForCompressedFormat(format) });
    const bitmap = await self.createImageBitmap(blob);
    return {
      bitmap,
      imageData: null,
      width: bitmap.width,
      height: bitmap.height,
      frameId: normalized.header.frame_id,
      encoding: format || "",
      channelValues: null,
    };
  }

  throw new Error(`Message type is not usable for rendering images.`);
}

function clearCanvas(canvas: ?HTMLCanvasElement) {
  if (canvas) {
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  }
}

function paintCrosshair(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 8, y);
  ctx.lineTo(x + 8, y);
  ctx.moveTo(x, y - 8);
  ctx.lineTo(x, y + 8);
  ctx.stroke();
  ctx.restore();
}

function paintBitmap(
  canvas: HTMLCanvasElement,
  bitmap: ImageBitmap,
  markerData: any,
  options?: RenderOptions
): ?Dimensions {
  let bitmapDimensions = { width: bitmap.width, height: bitmap.height };
  const ctx = canvas.getContext("2d");
  const markers = markerData ? markerData.markers : [];
  const cameraModel = markerData ? markerData.cameraModel : null;
  let originalWidth = markerData && markerData.originalWidth;
  let originalHeight = markerData && markerData.originalHeight;
  if (originalWidth == null) {
    originalWidth = bitmap.width;
  }
  if (originalHeight == null) {
    originalHeight = bitmap.height;
  }

  bitmapDimensions = { width: originalWidth, height: originalHeight };
  resizeCanvas(canvas, originalWidth, originalHeight);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = (options && options.backgroundColor) || "#000000";
  ctx.fillRect(0, 0, originalWidth, originalHeight);
  ctx.save();
  ctx.scale(originalWidth / bitmap.width, originalHeight / bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  ctx.restore();
  ctx.save();
  try {
    const annotationCamera = options?.rectify ? null : cameraModel;
    if (markers && markers.length) {
      paintMarkers(ctx, markers, annotationCamera);
    }
    if (options && options.drawCommands) {
      paintDrawCommands(ctx, options.drawCommands);
    }
    if (options && options.syncedPixel) {
      paintCrosshair(ctx, options.syncedPixel.x, options.syncedPixel.y, "#00e5ff");
    }
    if (options && options.hoverPixel) {
      paintCrosshair(ctx, options.hoverPixel.x, options.hoverPixel.y, "#ffe066");
    }
    if (options && options.renderStats) {
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(4, 4, 132, 18);
      ctx.fillStyle = "#fff";
      ctx.font = "12px sans-serif";
      ctx.fillText(`render ${options.renderMs || 0} ms`, 8, 17);
    }
  } catch (err) {
    console.warn("error painting markers:", err);
  } finally {
    ctx.restore();
  }
  const rotation = (options && options.rotation) || 0;
  const flipHorizontal = !!(options && options.flipHorizontal);
  const flipVertical = !!(options && options.flipVertical);
  if (rotation || flipHorizontal || flipVertical) {
    const source = ctx.getImageData(0, 0, originalWidth, originalHeight);
    const oriented = applyOrientationToImageData(source, { rotation, flipHorizontal, flipVertical });
    resizeCanvas(canvas, oriented.width, oriented.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.putImageData(oriented, 0, 0);
    return { width: oriented.width, height: oriented.height };
  }
  return bitmapDimensions;
}

function paintMarkers(ctx: CanvasRenderingContext2D, messages: Message[], cameraModel: ?CameraModel) {
  const imageAnnotationMessages = [];
  const markerMessages = [];
  for (const message of messages) {
    if (isImageAnnotationsMessage(message.message)) {
      imageAnnotationMessages.push(message);
    } else {
      markerMessages.push(message);
    }
  }
  paintImageAnnotations(ctx, imageAnnotationMessages, cameraModel);

  for (const { message } of markerMessages) {
    ctx.save();
    try {
      if (Array.isArray(message.markers)) {
        for (const marker of message.markers) {
          paintMarker(ctx, marker, cameraModel);
        }
      } else {
        paintMarker(ctx, message, cameraModel);
      }
    } catch (e) {
      console.error("Unable to paint marker to ImageView", e, message);
    }
    ctx.restore();
  }
}

function paintMarker(ctx: CanvasRenderingContext2D, marker: ImageMarker, cameraModel: ?CameraModel) {
  switch (marker.type) {
    case 0: {
      ctx.beginPath();
      const { x, y } = maybeUnrectifyPoint(cameraModel, marker.position);
      ctx.arc(x, y, marker.scale, 0, 2 * Math.PI);
      if (marker.thickness <= 0) {
        ctx.fillStyle = toRGBA(marker.outline_color);
        ctx.fill();
      } else {
        ctx.lineWidth = marker.thickness;
        ctx.strokeStyle = toRGBA(marker.outline_color);
        ctx.stroke();
      }
      break;
    }

    case 2:
      if (marker.points.length % 2 !== 0) {
        break;
      }
      ctx.strokeStyle = toRGBA(marker.outline_color);
      ctx.lineWidth = marker.thickness;
      for (let i = 0; i < marker.points.length; i += 2) {
        const { x: x1, y: y1 } = maybeUnrectifyPoint(cameraModel, marker.points[i]);
        const { x: x2, y: y2 } = maybeUnrectifyPoint(cameraModel, marker.points[i + 1]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      break;

    case 1:
    case 3: {
      if (marker.points.length === 0) {
        break;
      }
      ctx.beginPath();
      const { x, y } = maybeUnrectifyPoint(cameraModel, marker.points[0]);
      ctx.moveTo(x, y);
      for (let i = 1; i < marker.points.length; i++) {
        const maybeUnrectifiedPoint = maybeUnrectifyPoint(cameraModel, marker.points[i]);
        ctx.lineTo(maybeUnrectifiedPoint.x, maybeUnrectifiedPoint.y);
      }
      if (marker.type === 3) {
        ctx.closePath();
      }
      if (marker.thickness <= 0) {
        ctx.fillStyle = toRGBA(marker.outline_color);
        ctx.fill();
      } else {
        ctx.strokeStyle = toRGBA(marker.outline_color);
        ctx.lineWidth = marker.thickness;
        ctx.stroke();
      }
      break;
    }

    case 4: {
      if (marker.points.length === 0) {
        break;
      }

      const size = marker.scale || 4;
      if (marker.outline_colors && marker.outline_colors.length === marker.points.length) {
        for (let i = 0; i < marker.points.length; i++) {
          const { x, y } = maybeUnrectifyPoint(cameraModel, marker.points[i]);
          ctx.fillStyle = toRGBA(marker.outline_colors[i]);
          ctx.beginPath();
          ctx.arc(x, y, size, 0, 2 * Math.PI);
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        for (let i = 0; i < marker.points.length; i++) {
          const { x, y } = maybeUnrectifyPoint(cameraModel, marker.points[i]);
          ctx.arc(x, y, size, 0, 2 * Math.PI);
          ctx.closePath();
        }
        ctx.fillStyle = toRGBA(marker.fill_color);
        ctx.fill();
      }
      break;
    }

    case 5: {
      const { x, y } = maybeUnrectifyPoint(cameraModel, marker.position);

      const fontSize = marker.scale * 12;
      const padding = 4 * marker.scale;
      ctx.font = `${fontSize}px sans-serif`;
      ctx.textBaseline = "bottom";
      if (marker.filled) {
        const metrics = ctx.measureText(marker.text.data);
        const height = fontSize * 1.2;
        ctx.fillStyle = toRGBA(marker.fill_color);
        ctx.fillRect(x, y - height, Math.ceil(metrics.width + 2 * padding), Math.ceil(height));
      }
      ctx.fillStyle = toRGBA(marker.outline_color);
      ctx.fillText(marker.text.data, x + padding, y);
      break;
    }

    default:
      console.warn("unrecognized image marker type", marker);
  }
}

function resizeCanvas(canvas: ?HTMLCanvasElement, width: number, height: number) {
  if (canvas && (canvas.width !== width || canvas.height !== height)) {
    canvas.width = width;
    canvas.height = height;
  }
}

export function resetVideoDecoders() {
  for (const decoder of videoDecoders.values()) {
    decoder.reset();
  }
  videoDecoders.clear();
}

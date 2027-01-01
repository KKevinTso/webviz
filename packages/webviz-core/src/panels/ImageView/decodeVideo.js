// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import HevcSoftwareDecoder from "./decodeHevcSoftware";
import { compressedFormatToken } from "./imageDatatypes";

const START_CODE = [0, 0, 1];

function findStartCodes(data: Uint8Array): number[] {
  const offsets = [];
  for (let i = 0; i + 2 < data.length; i++) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
      offsets.push(i + 3);
      i += 2;
    } else if (i + 3 < data.length && data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1) {
      offsets.push(i + 4);
      i += 3;
    }
  }
  return offsets;
}

function nalUnits(data: Uint8Array): Uint8Array[] {
  const starts = findStartCodes(data);
  if (!starts.length) {
    return [data];
  }
  const units = [];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1] - (data[starts[i + 1] - 4] === 0 ? 4 : 3) : data.length;
    units.push(data.subarray(start, Math.max(start, end)));
  }
  return units;
}

function h264CodecFromSps(sps: Uint8Array): string {
  if (sps.length < 4) {
    return "avc1.42E01E";
  }
  const profile = sps[1].toString(16).padStart(2, "0");
  const constraints = sps[2].toString(16).padStart(2, "0");
  const level = sps[3].toString(16).padStart(2, "0");
  return `avc1.${profile}${constraints}${level}`;
}

function codecConfig(format: string, data: Uint8Array): any {
  const token = compressedFormatToken(format);
  if (token === "h264") {
    const sps = nalUnits(data).find((nal) => (nal[0] & 0x1f) === 7);
    return { codec: sps ? h264CodecFromSps(sps) : "avc1.42E01E" };
  }
  if (token === "h265") {
    return { codec: "hev1.1.6.L93.B0" };
  }
  if (token === "vp9") {
    return { codec: "vp09.00.10.08" };
  }
  if (token === "av1") {
    return { codec: "av01.0.04M.08" };
  }
  throw new Error(`Unsupported video format ${format}`);
}

function isKeyFrame(format: string, data: Uint8Array): boolean {
  const token = compressedFormatToken(format);
  if (token === "h264") {
    return nalUnits(data).some((nal) => {
      const type = nal[0] & 0x1f;
      return type === 5 || type === 7;
    });
  }
  if (token === "h265") {
    return nalUnits(data).some((nal) => {
      const type = (nal[0] >> 1) & 0x3f;
      return type === 19 || type === 20 || type === 32 || type === 33;
    });
  }
  // VP9 / AV1 keyframes are detected by the decoder; treat the first packet as key.
  return true;
}

function videoDecoderAvailable(): boolean {
  return typeof self !== "undefined" && typeof self.VideoDecoder === "function";
}

export default class VideoFrameDecoder {
  _decoder: any = null;
  _softwareHevc: any = null;
  _format: string = "";
  _pending: any = null;
  _lastFrame: any = null;
  lastError: ?string = null;

  async decode(format: string, data: Uint8Array, timestampMicros: number): Promise<?ImageBitmap> {
    const token = compressedFormatToken(format);
    if (this._format !== token) {
      this.reset();
      this._format = token;
    }
    if (token === "h265") {
      const webCodecsFrame = await this._tryWebCodecs(token, data, timestampMicros);
      if (webCodecsFrame) {
        return webCodecsFrame;
      }
      return this._decodeHevcSoftware(data);
    }
    if (!videoDecoderAvailable()) {
      throw new Error("This browser does not support WebCodecs VideoDecoder");
    }
    if (!this._decoder) {
      if (!isKeyFrame(token, data) && token !== "vp9" && token !== "av1") {
        this.lastError = "Waiting for a video keyframe";
        return this._lastFrame;
      }
      await this._configure(token, data);
    }
    const frame = await this._decodeChunk(token, data, timestampMicros);
    if (frame) {
      if (this._lastFrame && this._lastFrame.close) {
        this._lastFrame.close();
      }
      this._lastFrame = frame;
    }
    return this._lastFrame;
  }

  async _tryWebCodecs(token: string, data: Uint8Array, timestampMicros: number): Promise<?ImageBitmap> {
    if (!videoDecoderAvailable()) {
      return null;
    }
    try {
      if (!this._decoder) {
        if (!isKeyFrame(token, data)) {
          this.lastError = "Waiting for a video keyframe";
          return this._lastFrame;
        }
        const config = codecConfig(token, data);
        const support = await self.VideoDecoder.isConfigSupported(config);
        if (!support || !support.supported) {
          return null;
        }
        await this._configure(token, data);
      }
      const frame = await this._decodeChunk(token, data, timestampMicros);
      if (frame) {
        if (this._lastFrame && this._lastFrame.close) {
          this._lastFrame.close();
        }
        this._lastFrame = frame;
      }
      return this._lastFrame;
    } catch (error) {
      this.lastError = error && error.message ? error.message : String(error);
      if (this._decoder) {
        try {
          this._decoder.close();
        } catch (closeError) {
          // Decoder may already be closed after an error.
        }
        this._decoder = null;
      }
      return null;
    }
  }

  async _decodeHevcSoftware(data: Uint8Array): Promise<ImageBitmap> {
    if (!this._softwareHevc) {
      this._softwareHevc = new HevcSoftwareDecoder();
    }
    const imageData = await this._softwareHevc.decode(data);
    const bitmap = await self.createImageBitmap(imageData);
    if (this._lastFrame && this._lastFrame.close) {
      this._lastFrame.close();
    }
    this._lastFrame = bitmap;
    this.lastError = null;
    return bitmap;
  }

  async _configure(format: string, data: Uint8Array) {
    const config = codecConfig(format, data);
    const support = await self.VideoDecoder.isConfigSupported(config);
    if (!support || !support.supported) {
      throw new Error(`Video codec ${config.codec} is not supported in this browser`);
    }
    this._decoder = new self.VideoDecoder({
      output: (frame) => {
        if (this._pending) {
          this._pending.resolve(frame);
          this._pending = null;
        } else {
          frame.close();
        }
      },
      error: (error) => {
        this.lastError = error.message || String(error);
        if (this._pending) {
          this._pending.reject(error);
          this._pending = null;
        }
      },
    });
    this._decoder.configure(config);
  }

  _decodeChunk(format: string, data: Uint8Array, timestampMicros: number): Promise<?VideoFrame> {
    return new Promise((resolve, reject) => {
      this._pending = { resolve, reject };
      try {
        const chunk = new self.EncodedVideoChunk({
          type: isKeyFrame(format, data) ? "key" : "delta",
          timestamp: timestampMicros,
          data,
        });
        this._decoder.decode(chunk);
        this._decoder
          .flush()
          .then(() => {
            if (this._pending) {
              this._pending.resolve(null);
              this._pending = null;
            }
          })
          .catch((error) => {
            if (this._pending) {
              this._pending.reject(error);
              this._pending = null;
            }
          });
      } catch (error) {
        this._pending = null;
        reject(error);
      }
    });
  }

  reset() {
    if (this._decoder) {
      try {
        this._decoder.close();
      } catch (error) {
        // Decoder may already be closed after an error.
      }
    }
    this._decoder = null;
    if (this._softwareHevc) {
      this._softwareHevc.reset();
      this._softwareHevc = null;
    }
    this._pending = null;
    if (this._lastFrame && this._lastFrame.close) {
      this._lastFrame.close();
    }
    this._lastFrame = null;
    this._format = "";
    this.lastError = null;
  }
}

export { START_CODE };

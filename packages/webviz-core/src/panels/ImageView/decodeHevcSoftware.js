// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Software HEVC decode uses the LGPL-3.0 libde265 WebAssembly build.
// The decoder binary is kept as a separate file; see ./libde265/COPYING.

// The LGPL decoder is served as separate static files so Webpack does not rewrite the glue.
const libde265ModuleUrl = "libde265.loader.js";
const libde265WasmUrl = "libde265.wasm";

let modulePromise: ?Promise<any> = null;

function clampByte(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > 255) {
    return 255;
  }
  return Math.round(value);
}

function assetUrl(url: string): string {
  if (/^https?:/.test(url) || url.startsWith("/")) {
    return url;
  }
  const base = typeof self !== "undefined" && self.location ? self.location.href : "";
  return new URL(url, base).href;
}

async function loadModule(): Promise<any> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const moduleUrl = assetUrl(libde265ModuleUrl);
      const wasmUrl = assetUrl(libde265WasmUrl);
      // Keep the ESM decoder outside the webpack bundle. Webpack 4 cannot parse its import.meta.
      const importer = new Function("url", "return import(url)");
      const imported = await importer(moduleUrl);
      const initialize = imported.default || imported;
      const wasmBinary = await fetch(wasmUrl).then((response) => {
        if (!response.ok) {
          throw new Error(`Failed to load libde265.wasm: ${response.status}`);
        }
        return response.arrayBuffer();
      });
      return initialize({
        wasmBinary,
        locateFile: () => wasmUrl,
      });
    })();
  }
  return modulePromise;
}

function planeByte(plane: any, x: number, y: number): number {
  return plane.bytes[y * plane.stride + x];
}

export function hevcImageToImageData(image: any): ImageData {
  const yPlane = image.getImagePlane(0);
  const uPlane = image.getImagePlane(1);
  const vPlane = image.getImagePlane(2);
  const width = image.getWidth(0);
  const height = image.getHeight(0);
  const imageData = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const luma = planeByte(yPlane, x, y);
      const u = planeByte(uPlane, x >> 1, y >> 1) - 128;
      const v = planeByte(vPlane, x >> 1, y >> 1) - 128;
      const offset = (y * width + x) * 4;
      imageData.data[offset] = clampByte(luma + 1.402 * v);
      imageData.data[offset + 1] = clampByte(luma - 0.34414 * u - 0.71414 * v);
      imageData.data[offset + 2] = clampByte(luma + 1.772 * u);
      imageData.data[offset + 3] = 255;
    }
  }
  return imageData;
}

export default class HevcSoftwareDecoder {
  _module: any = null;
  _decoder: any = null;

  async decode(data: Uint8Array): Promise<ImageData> {
    const Module = await loadModule();
    this._module = Module;
    if (!this._decoder) {
      this._decoder = new Module.Decoder();
    } else {
      this._decoder.reset();
    }
    const pushError = this._decoder.pushData(data, BigInt(0));
    if (!Module.isOk(pushError)) {
      throw new Error(`libde265 pushData failed: ${Module.getErrorText(pushError)}`);
    }
    this._decoder.flushData();
    let picture = null;
    let lastError = Module.Error.OK;
    for (let i = 0; i < 32 && !picture; i++) {
      const result = this._decoder.decode();
      lastError = result.error;
      picture = this._decoder.getNextPicture();
      if (!result.more && !picture) {
        break;
      }
    }
    if (!picture) {
      const detail = Module.isOk(lastError) ? "no picture" : Module.getErrorText(lastError);
      throw new Error(`libde265 software decode failed: ${detail}`);
    }
    try {
      return hevcImageToImageData(picture);
    } finally {
      picture.delete();
    }
  }

  reset() {
    if (this._decoder) {
      this._decoder.delete();
      this._decoder = null;
    }
  }
}

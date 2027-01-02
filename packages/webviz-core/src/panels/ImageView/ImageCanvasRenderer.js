// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { renderImage, type RenderOptions, type RenderResult } from "./renderImage";
import { type RawMarkerData, type OffscreenCanvas } from "./util";
import type { Message } from "webviz-core/src/players/types";
import Rpc from "webviz-core/src/util/Rpc";

export default class ImageCanvasRenderer {
  _idToCanvas: { [string]: OffscreenCanvas } = {};
  _rpc: Rpc;

  constructor(rpc: Rpc) {
    this._rpc = rpc;

    rpc.receive("initialize", async ({ id, canvas }: { id: string, canvas: OffscreenCanvas }) => {
      this._idToCanvas[id] = canvas;
    });

    rpc.receive(
      "renderImage",
      async ({
        id,
        imageMessage,
        imageMessageDatatype,
        rawMarkerData,
        options,
      }: {
        id: string,
        imageMessage: ?Message,
        imageMessageDatatype: ?string,
        rawMarkerData: RawMarkerData,
        options?: RenderOptions,
      }): Promise<?RenderResult> => {
        const canvas = this._idToCanvas[id];
        return renderImage({ canvas, imageMessage, imageMessageDatatype, rawMarkerData, options });
      }
    );

    rpc.receive(
      "getPixel",
      async ({
        id,
        x,
        y,
      }: {
        id: string,
        x: number,
        y: number,
      }): Promise<?{|
        x: number,
        y: number,
        r: number,
        g: number,
        b: number,
        a: number,
      |}> => {
        const canvas = this._idToCanvas[id];
        if (!canvas) {
          return null;
        }
        const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(x)));
        const py = Math.max(0, Math.min(canvas.height - 1, Math.floor(y)));
        const ctx = canvas.getContext("2d");
        if (!ctx || canvas.width === 0 || canvas.height === 0) {
          return null;
        }
        const pixel = ctx.getImageData(px, py, 1, 1).data;
        return { x: px, y: py, r: pixel[0], g: pixel[1], b: pixel[2], a: pixel[3] };
      }
    );

    rpc.receive(
      "downloadPng",
      async ({ id }: { id: string }): Promise<?ArrayBuffer> => {
        const canvas = this._idToCanvas[id];
        if (!canvas) {
          return null;
        }
        let blob = null;
        if (typeof canvas.convertToBlob === "function") {
          blob = await canvas.convertToBlob({ type: "image/png" });
        } else {
          blob = await new Promise((resolve) => {
            canvas.toBlob((nextBlob) => resolve(nextBlob), "image/png");
          });
        }
        if (!blob) {
          return null;
        }
        return blob.arrayBuffer();
      }
    );
  }
}

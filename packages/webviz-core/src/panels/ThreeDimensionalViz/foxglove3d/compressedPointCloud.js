// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { bytesOf, frameOf } from "./parseMessage";
import type { Vec3 } from "./geometry";

let decoderModule: any = null;
let decoderPromise: ?Promise<any> = null;

export function loadDracoDecoder(): Promise<any> {
  if (decoderModule) {
    return Promise.resolve(decoderModule);
  }
  if (!decoderPromise) {
    // draco3d is already a dependency of regl-worldview.
    const draco3d = require("draco3d");
    decoderPromise = draco3d.createDecoderModule({}).then((module) => {
      decoderModule = module;
      return module;
    });
    // Node 24 cannot fetch the wasm path that draco3d uses by default. Browsers can.
  }
  return decoderPromise;
}

export function decodeCompressedPointCloud(message: any): {| frameId: string, points: Vec3[] |} {
  const format = String(message.format || "draco").toLowerCase();
  if (format && format !== "draco") {
    throw new Error(`Unsupported compressed point cloud format: ${message.format}`);
  }
  if (!decoderModule) {
    throw new Error("Draco decoder is still loading");
  }
  const bytes = bytesOf(message.data);
  const decoder = new decoderModule.Decoder();
  const buffer = new decoderModule.DecoderBuffer();
  buffer.Init(bytes, bytes.length);
  const geometryType = decoder.GetEncodedGeometryType(buffer);
  if (geometryType !== decoderModule.POINT_CLOUD) {
    decoderModule.destroy(buffer);
    decoderModule.destroy(decoder);
    throw new Error("Compressed point cloud is not a Draco point cloud");
  }
  const pointCloud = new decoderModule.PointCloud();
  const status = decoder.DecodeBufferToPointCloud(buffer, pointCloud);
  if (!status.ok()) {
    const error = status.error_msg();
    decoderModule.destroy(pointCloud);
    decoderModule.destroy(buffer);
    decoderModule.destroy(decoder);
    throw new Error(error || "Failed to decode Draco point cloud");
  }
  const attributeId = decoder.GetAttributeId(pointCloud, decoderModule.POSITION);
  const attribute = decoder.GetAttribute(pointCloud, attributeId);
  const numPoints = pointCloud.num_points();
  const values = new decoderModule.DracoFloat32Array();
  decoder.GetAttributeFloatForAllPoints(pointCloud, attribute, values);
  const points = [];
  for (let i = 0; i < numPoints; i++) {
    points.push({
      x: values.GetValue(i * 3),
      y: values.GetValue(i * 3 + 1),
      z: values.GetValue(i * 3 + 2),
    });
  }
  decoderModule.destroy(values);
  decoderModule.destroy(pointCloud);
  decoderModule.destroy(buffer);
  decoderModule.destroy(decoder);
  return { frameId: frameOf(message), points };
}

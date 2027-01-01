// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { decompress as zstdDecompress } from "fzstd";
import lz4 from "lz4js";

import { McapReadError } from "webviz-core/src/mcap/ByteCursor";
import { type Uint64 } from "webviz-core/src/mcap/uint64";

function asUint8Array(value: Uint8Array | Array<number> | Buffer): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }
  return Uint8Array.from(value);
}

export default function decompressChunk(compression: string, data: Uint8Array, uncompressedSize: Uint64): Uint8Array {
  let decompressed;
  if (compression === "") {
    decompressed = data;
  } else if (compression === "lz4") {
    try {
      decompressed = asUint8Array(lz4.decompress(data));
    } catch (error) {
      throw new McapReadError(`Failed to decompress lz4 MCAP chunk: ${error.message}`);
    }
  } else if (compression === "zstd") {
    try {
      decompressed = asUint8Array(zstdDecompress(data));
    } catch (error) {
      throw new McapReadError(`Failed to decompress zstd MCAP chunk: ${error.message}`);
    }
  } else {
    throw new McapReadError(`Unsupported MCAP chunk compression: ${compression}`);
  }

  if (String(decompressed.byteLength) !== uncompressedSize) {
    throw new McapReadError(
      `MCAP chunk uncompressed size mismatch: expected ${uncompressedSize.toString()}, got ${decompressed.byteLength}`
    );
  }
  return decompressed;
}

// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { hasLeadingMcapMagic, MCAP_MAGIC } from "webviz-core/src/mcap/constants";
import { hasLeadingUlogMagic, ULOG_MAGIC } from "webviz-core/src/ulog/UlogReader";

const SQLITE_MAGIC = "SQLite format 3";

export type LocalFileSource = File | Blob | string;

function toUint8Array(buffer: ArrayBuffer | Uint8Array): Uint8Array {
  if (buffer instanceof Uint8Array) {
    return buffer;
  }
  return new Uint8Array(buffer);
}

function nodeBufferToUint8Array(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function readNodeFileBytes(path: string, length?: number): Uint8Array {
  // Jest passes fixture paths as strings. Webpack maps `fs` to empty in the browser bundle.
  // $FlowFixMe - fs is available in Node tests
  const fs = require("fs");
  if (length == null) {
    return nodeBufferToUint8Array(fs.readFileSync(path));
  }
  const fd = fs.openSync(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buffer, 0, length, 0);
    return nodeBufferToUint8Array(buffer.subarray(0, bytesRead));
  } finally {
    fs.closeSync(fd);
  }
}

function readBlobBytes(blob: Blob, length?: number): Promise<Uint8Array> {
  const slice = length == null ? blob : blob.slice(0, length);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (!(reader.result instanceof ArrayBuffer)) {
        reject(new Error("FileReader did not return an ArrayBuffer"));
        return;
      }
      resolve(toUint8Array(reader.result));
    };
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsArrayBuffer(slice);
  });
}

export async function readLocalFileBytes(source: LocalFileSource, length?: number): Promise<Uint8Array> {
  if (typeof source === "string") {
    return readNodeFileBytes(source, length);
  }
  return readBlobBytes(source, length);
}

export async function fileHasMcapMagic(source: LocalFileSource): Promise<boolean> {
  const bytes = await readLocalFileBytes(source, MCAP_MAGIC.length);
  return hasLeadingMcapMagic(bytes);
}

export async function fileHasSqliteMagic(source: LocalFileSource): Promise<boolean> {
  const bytes = await readLocalFileBytes(source, SQLITE_MAGIC.length);
  return Buffer.from(bytes).toString("utf8") === SQLITE_MAGIC;
}

export async function fileHasUlogMagic(source: LocalFileSource): Promise<boolean> {
  const bytes = await readLocalFileBytes(source, ULOG_MAGIC.length);
  return hasLeadingUlogMagic(bytes);
}

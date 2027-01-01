// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Minimal ZIP reader for public .foxe packages. Supports stored and deflate entries.

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

function readU16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

function findEocdOffset(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.byteLength - 22 - 0xffff);
  for (let offset = bytes.byteLength - 22; offset >= min; offset--) {
    if (readU32(view, offset) === EOCD_SIG) {
      return offset;
    }
  }
  throw new Error("Not a ZIP archive: missing end of central directory");
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  // $FlowFixMe - DecompressionStream is available in modern browsers
  const DecompressionStreamCtor = typeof global.DecompressionStream === "function" ? global.DecompressionStream : null;
  if (DecompressionStreamCtor) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStreamCtor("deflate-raw"));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  }
  // Jest runs in Node, which can inflate without DecompressionStream.
  if (typeof process !== "undefined" && process.versions && process.versions.node) {
    // $FlowFixMe - optional Node fallback used only in tests
    const zlib = require("zlib");
    return new Uint8Array(zlib.inflateRawSync(Buffer.from(data)));
  }
  throw new Error("This browser cannot decompress .foxe packages");
}

export type FoxeFiles = { [path: string]: Uint8Array };

export async function unzipFoxe(buffer: ArrayBuffer): Promise<FoxeFiles> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const eocd = findEocdOffset(bytes);
  const entryCount = readU16(view, eocd + 10);
  let cdOffset = readU32(view, eocd + 16);
  const files: FoxeFiles = {};
  const decoder = new TextDecoder("utf-8");

  for (let i = 0; i < entryCount; i++) {
    if (readU32(view, cdOffset) !== CD_SIG) {
      throw new Error("Corrupt ZIP central directory");
    }
    const method = readU16(view, cdOffset + 10);
    const compressedSize = readU32(view, cdOffset + 20);
    const nameLen = readU16(view, cdOffset + 28);
    const extraLen = readU16(view, cdOffset + 30);
    const commentLen = readU16(view, cdOffset + 32);
    const localOffset = readU32(view, cdOffset + 42);
    const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) {
      continue;
    }
    if (readU32(view, localOffset) !== LOCAL_SIG) {
      throw new Error(`Corrupt ZIP local header for ${name}`);
    }
    const localNameLen = readU16(view, localOffset + 26);
    const localExtraLen = readU16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) {
      files[name] = compressed.slice();
    } else if (method === 8) {
      files[name] = await inflateRaw(compressed);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }
  }
  return files;
}

export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

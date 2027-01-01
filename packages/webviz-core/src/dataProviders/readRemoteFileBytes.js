// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import BrowserHttpReader from "webviz-core/src/dataProviders/BrowserHttpReader";
import { hasLeadingMcapMagic, MCAP_MAGIC } from "webviz-core/src/mcap/constants";
import CachedFilelike from "webviz-core/src/util/CachedFilelike";

function bufferToUint8Array(buffer: Buffer): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function readCachedRange(file: CachedFilelike, offset: number, length: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    file.read(offset, length, (error, buffer) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(bufferToUint8Array(buffer));
    });
  });
}

async function openRemoteFile(url: string): Promise<CachedFilelike> {
  const fileReader = new BrowserHttpReader(url);
  const remoteReader = new CachedFilelike({
    fileReader,
    cacheSizeInBytes: Infinity,
    logFn: () => {},
  });
  await remoteReader.open();
  return remoteReader;
}

// Read a remote HTTP file using the same Range + CORS path as remote ROS bags.
export async function readRemoteFileBytes(url: string): Promise<Uint8Array> {
  const remoteReader = await openRemoteFile(url);
  const size = remoteReader.size();
  if (size === 0) {
    return new Uint8Array(0);
  }
  return readCachedRange(remoteReader, 0, size);
}

export async function remoteHasMcapMagic(url: string): Promise<boolean> {
  const remoteReader = await openRemoteFile(url);
  if (remoteReader.size() < MCAP_MAGIC.length) {
    return false;
  }
  const prefix = await readCachedRange(remoteReader, 0, MCAP_MAGIC.length);
  return hasLeadingMcapMagic(prefix);
}

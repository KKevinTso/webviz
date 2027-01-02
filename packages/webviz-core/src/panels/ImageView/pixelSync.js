// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type SyncedPixel = {|
  frameId: string,
  width: number,
  height: number,
  x: number,
  y: number,
  sourceId: string,
|};

type Listener = (pixel: ?SyncedPixel) => void;

const listeners: Set<Listener> = new Set();
let current: ?SyncedPixel = null;

export function publishSyncedPixel(pixel: ?SyncedPixel) {
  current = pixel;
  listeners.forEach((listener) => listener(current));
}

export function subscribeSyncedPixel(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

export function matchingSyncedPixel(
  pixel: ?SyncedPixel,
  frameId: string,
  width: number,
  height: number,
  sourceId: string
): ?SyncedPixel {
  if (!pixel || pixel.sourceId === sourceId) {
    return null;
  }
  if (pixel.frameId !== frameId || pixel.width !== width || pixel.height !== height) {
    return null;
  }
  return pixel;
}

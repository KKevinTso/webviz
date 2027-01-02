// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

type AssetFetcher = (uri: string) => Promise<Uint8Array>;

let fetcher: ?AssetFetcher = null;

export function setAssetFetcher(next: ?AssetFetcher) {
  fetcher = next;
}

export function canFetchAssets(): boolean {
  return !!fetcher;
}

export function fetchAssetBytes(uri: string): Promise<Uint8Array> {
  if (!fetcher) {
    return Promise.reject(new Error(`No asset-fetching connection can load ${uri}`));
  }
  return fetcher(uri);
}

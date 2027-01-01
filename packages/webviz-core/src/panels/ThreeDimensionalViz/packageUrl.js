// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type PackageUrl = {|
  packageName: string,
  relativePath: string,
|};

export function parsePackageUrl(url: string): ?PackageUrl {
  if (typeof url !== "string") {
    return null;
  }
  const trimmed = url.trim();
  const match = /^package:\/\/([^/]+)\/?(.*)$/.exec(trimmed);
  if (!match) {
    return null;
  }
  return {
    packageName: match[1],
    relativePath: match[2] || "",
  };
}

export function missingPackageError(url: string): string {
  const parsed = parsePackageUrl(url);
  if (!parsed) {
    return `Cannot parse package URL: ${url}`;
  }
  return `Missing package "${parsed.packageName}": package:// is not available in the browser without a local package path or an asset-fetching connection.`;
}

export function isPackageUrl(url: string): boolean {
  return typeof url === "string" && url.trim().startsWith("package://");
}

export function isFileUrl(url: string): boolean {
  return typeof url === "string" && url.trim().startsWith("file://");
}

export function browserAssetError(url: string): ?string {
  if (isPackageUrl(url)) {
    return missingPackageError(url);
  }
  if (isFileUrl(url)) {
    return `Cannot load ${url}: file:// is not available in the browser.`;
  }
  return null;
}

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

const packageRoots: { [string]: string } = {
  demo_robot: "/fixtures/packages/demo_robot",
};

const localPackageFiles: { [string]: string } = {};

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

export function registerPackageRoot(packageName: string, rootUrl: string) {
  if (packageName && rootUrl) {
    packageRoots[packageName] = rootUrl.replace(/\/$/, "");
  }
}

export function registerLocalPackageFile(packageName: string, relativePath: string, objectUrl: string) {
  localPackageFiles[`${packageName}/${relativePath.replace(/^\//, "")}`] = objectUrl;
}

export function packageNameFromUrl(url: string): ?string {
  if (!url) {
    return null;
  }
  const parts = url.split(/[\\/]/).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    if (packageRoots[parts[i]]) {
      return parts[i];
    }
  }
  return null;
}

export function resolvePackageUrl(url: string, sourceUrl?: string): ?string {
  const parsed = parsePackageUrl(url);
  if (!parsed) {
    return null;
  }
  const local = localPackageFiles[`${parsed.packageName}/${parsed.relativePath}`];
  if (local) {
    return local;
  }
  if (sourceUrl) {
    const marker = `/${parsed.packageName}/`;
    const index = sourceUrl.lastIndexOf(marker);
    if (index >= 0) {
      return `${sourceUrl.slice(0, index + marker.length)}${parsed.relativePath}`;
    }
  }
  const root = packageRoots[parsed.packageName];
  if (root) {
    return parsed.relativePath ? `${root}/${parsed.relativePath}` : root;
  }
  return null;
}

export function missingPackageError(url: string): string {
  const parsed = parsePackageUrl(url);
  if (!parsed) {
    return `Cannot parse package URL: ${url}`;
  }
  return `Missing package "${
    parsed.packageName
  }": package:// is not available in the browser without a local package path or an asset-fetching connection.`;
}

export function isPackageUrl(url: string): boolean {
  return typeof url === "string" && url.trim().startsWith("package://");
}

export function isFileUrl(url: string): boolean {
  return typeof url === "string" && url.trim().startsWith("file://");
}

export function browserAssetError(url: string, sourceUrl?: string): ?string {
  const canFetch = require("webviz-core/src/players/assetFetch").canFetchAssets();
  if (isPackageUrl(url)) {
    if (resolvePackageUrl(url, sourceUrl) || canFetch) {
      return null;
    }
    return missingPackageError(url);
  }
  if (isFileUrl(url)) {
    if (canFetch) {
      return null;
    }
    return `Cannot load ${url}: file:// is not available in the browser.`;
  }
  return null;
}

export function resolvedAssetUrl(url: string, sourceUrl?: string): string {
  if (isPackageUrl(url)) {
    return resolvePackageUrl(url, sourceUrl) || url;
  }
  return url;
}

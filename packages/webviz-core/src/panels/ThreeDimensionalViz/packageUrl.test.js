// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { browserAssetError, missingPackageError, parsePackageUrl } from "./packageUrl";

describe("packageUrl", () => {
  it("parses package:// URLs into package name and relative path", () => {
    expect(parsePackageUrl("package://demo_robot/meshes/wheel.glb")).toEqual({
      packageName: "demo_robot",
      relativePath: "meshes/wheel.glb",
    });
  });

  it("reports a missing package for browser package:// URLs", () => {
    expect(missingPackageError("package://missing_pkg/meshes/wheel.glb")).toContain('Missing package "missing_pkg"');
    expect(browserAssetError("package://missing_pkg/meshes/wheel.glb")).toContain("not available in the browser");
  });

  it("resolves a known local package path", () => {
    expect(browserAssetError("package://demo_robot/meshes/wheel.glb")).toBeNull();
  });

  it("reports file:// as unavailable in the browser", () => {
    expect(browserAssetError("file:///tmp/robot.urdf")).toContain("file:// is not available in the browser");
  });
});

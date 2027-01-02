// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { parseAndBuildUrdfScene } from "./urdfToScene";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";

const URDF = `<?xml version="1.0"?>
<robot name="demo">
  <link name="base_link">
    <visual>
      <geometry><box size="1 1 1"/></geometry>
      <material name="orange"><color rgba="1 0.4 0 1"/></material>
    </visual>
  </link>
  <joint name="mesh_joint" type="fixed">
    <parent link="base_link"/>
    <child link="mesh_link"/>
    <origin xyz="0 0 0" rpy="0 0 0"/>
  </joint>
  <link name="mesh_link">
    <visual>
      <geometry><mesh filename="package://missing_pkg/meshes/wheel.glb"/></geometry>
    </visual>
  </link>
</robot>`;

describe("urdfToScene", () => {
  it("builds box markers and reports missing package meshes", () => {
    const transforms = new Transforms([
      {
        parentFrame: "world",
        childFrame: "base_link",
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
      },
    ]);
    const scene = parseAndBuildUrdfScene(URDF, transforms, "world");
    expect(scene.markers).toHaveLength(1);
    expect(scene.markers[0].type).toBe(1);
    expect(scene.errors.join(" ")).toContain('Missing package "missing_pkg"');
  });
});

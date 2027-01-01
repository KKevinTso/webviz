// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import parseUrdfModel from "./parseUrdfModel";

const SIMPLE_URDF = `<?xml version="1.0"?>
<robot name="demo">
  <link name="base_link">
    <visual>
      <origin xyz="0 0 0.1" rpy="0 0 0"/>
      <geometry><box size="0.8 0.5 0.2"/></geometry>
      <material name="orange"><color rgba="1 0.45 0.1 1"/></material>
    </visual>
  </link>
  <link name="sensor_link">
    <visual>
      <geometry><cylinder radius="0.12" length="0.25"/></geometry>
    </visual>
  </link>
  <joint name="sensor_joint" type="fixed">
    <parent link="base_link"/>
    <child link="sensor_link"/>
    <origin xyz="0.25 0 0.25" rpy="0 0 0"/>
  </joint>
</robot>`;

describe("parseUrdfModel", () => {
  it("reads links, visuals, and joints from a simple URDF", () => {
    const model = parseUrdfModel(SIMPLE_URDF);
    expect(model.name).toBe("demo");
    expect(model.rootLink).toBe("base_link");
    expect(model.links).toHaveLength(2);
    expect(model.links[0].visuals[0].geometry).toEqual({ type: "box", size: [0.8, 0.5, 0.2] });
    expect(model.joints[0].child).toBe("sensor_link");
    expect(model.joints[0].origin.xyz).toEqual([0.25, 0, 0.25]);
  });

  it("throws when the XML is not a robot", () => {
    expect(() => parseUrdfModel("<not-a-robot />")).toThrow("missing a <robot> root");
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { COMMON_ROS_SCHEMA_NAMES, commonSchemaDefinition, schemaDefinition } from "./commonRosSchemas";
import { jsonTemplateForSchema } from "./publishTemplate";

describe("publish templates", () => {
  it("lists common ROS schemas including Twist", () => {
    expect(COMMON_ROS_SCHEMA_NAMES).toContain("geometry_msgs/Twist");
    expect(COMMON_ROS_SCHEMA_NAMES).toContain("geometry_msgs/msg/PoseStamped");
    expect(commonSchemaDefinition("geometry_msgs/Twist")).toContain("geometry_msgs/Vector3 linear");
  });

  it("builds a JSON template from a common schema", () => {
    const template = JSON.parse(jsonTemplateForSchema("geometry_msgs/Twist", {}));
    expect(template).toEqual({
      linear: { x: 0, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: 0 },
    });
  });

  it("prefers the connected source datatype when present", () => {
    const template = JSON.parse(
      jsonTemplateForSchema("std_msgs/String", {
        "std_msgs/String": { fields: [{ name: "data", type: "string", isArray: false, isComplex: false }] },
      })
    );
    expect(template).toEqual({ data: "" });
  });

  it("reconstructs a message definition from source datatypes", () => {
    expect(
      schemaDefinition("std_msgs/String", {
        "std_msgs/String": { fields: [{ name: "data", type: "string", isArray: false, isComplex: false }] },
      })
    ).toContain("string data");
  });
});

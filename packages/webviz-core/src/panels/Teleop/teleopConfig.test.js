// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  DEFAULT_TELEOP_CONFIG,
  comparisonAvailable,
  mergeTeleopConfig,
  publishRateError,
  topicForDataSource,
  twistDatatypeForConnection,
  twistFromButton,
} from "./teleopConfig";

describe("teleopConfig", () => {
  it("fills documented defaults from the public Teleop config", () => {
    expect(mergeTeleopConfig({})).toEqual(DEFAULT_TELEOP_CONFIG);
    expect(mergeTeleopConfig({}).publishRate).toBe(1);
    expect(mergeTeleopConfig({}).upButton).toEqual({ field: "linear-x", value: 1 });
    expect(mergeTeleopConfig({}).leftButton).toEqual({ field: "angular-z", value: 1 });
  });

  it("accepts public SDK config names", () => {
    const merged = mergeTeleopConfig({
      topic: "/microduck/cmd_vel",
      publish_rate: 10,
      auto_send_stop_on_release: true,
      up_button: { field: "linear-x", value: 0.3 },
      down_button: { field: "linear-x", value: -0.3 },
      left_button: { field: "angular-z", value: 0.5 },
      right_button: { field: "angular-z", value: -0.5 },
    });
    expect(merged.topic).toBe("/microduck/cmd_vel");
    expect(merged.publishRate).toBe(10);
    expect(merged.stopOnRelease).toBe(true);
    expect(merged.upButton.value).toBe(0.3);
    expect(merged.leftButton.value).toBe(0.5);
  });

  it("builds a Twist with only the configured field set", () => {
    expect(twistFromButton({ field: "linear-x", value: 0.4 })).toEqual({
      linear: { x: 0.4, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: 0 },
    });
    expect(twistFromButton({ field: "angular-z", value: -0.5 })).toEqual({
      linear: { x: 0, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: -0.5 },
    });
    expect(twistFromButton({ field: "linear-x", value: 0 })).toEqual({
      linear: { x: 0, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: 0 },
    });
  });

  it("reports a misconfigured publish rate", () => {
    expect(publishRateError(1)).toBeNull();
    expect(publishRateError(10)).toBeNull();
    expect(publishRateError(0)).toContain("greater than 0");
    expect(publishRateError(-2)).toContain("greater than 0");
    expect(publishRateError(Number.NaN)).toContain("greater than 0");
  });

  it("chooses ROS 1 or ROS 2 Twist from the live topics", () => {
    expect(twistDatatypeForConnection("/cmd_vel", [{ name: "/cmd_vel", datatype: "geometry_msgs/Twist" }])).toBe(
      "geometry_msgs/Twist"
    );
    expect(twistDatatypeForConnection("/cmd_vel", [{ name: "/cmd_vel", datatype: "geometry_msgs/msg/Twist" }])).toBe(
      "geometry_msgs/msg/Twist"
    );
    expect(twistDatatypeForConnection("/cmd_vel", [{ name: "/scan", datatype: "sensor_msgs/msg/LaserScan" }])).toBe(
      "geometry_msgs/msg/Twist"
    );
    expect(twistDatatypeForConnection("/cmd_vel", [])).toBe("geometry_msgs/Twist");
  });

  it("rewrites the publish topic onto slot B when comparison topics exist", () => {
    expect(comparisonAvailable([{ name: "/turtle1/pose" }])).toBe(false);
    expect(comparisonAvailable([{ name: "/webviz_source_2/turtle1/pose" }])).toBe(true);
    expect(topicForDataSource("/cmd_vel", "A", true)).toBe("/cmd_vel");
    expect(topicForDataSource("/cmd_vel", "B", true)).toBe("/webviz_source_2/cmd_vel");
    expect(topicForDataSource("/cmd_vel", "B", false)).toBe("/cmd_vel");
  });
});

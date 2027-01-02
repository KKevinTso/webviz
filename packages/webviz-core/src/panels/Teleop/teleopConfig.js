// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { $WEBVIZ_SOURCE_2 } from "webviz-core/src/util/globalConstants";

export const TELEOP_FIELDS = ["linear-x", "linear-y", "linear-z", "angular-x", "angular-y", "angular-z"];

export const TELEOP_FIELD_LABELS = {
  "linear-x": "Linear X",
  "linear-y": "Linear Y",
  "linear-z": "Linear Z",
  "angular-x": "Angular X",
  "angular-y": "Angular Y",
  "angular-z": "Angular Z",
};

export const TWIST_ROS1 = "geometry_msgs/Twist";
export const TWIST_ROS2 = "geometry_msgs/msg/Twist";

export type TeleopField = "linear-x" | "linear-y" | "linear-z" | "angular-x" | "angular-y" | "angular-z";

export type TeleopButtonConfig = {|
  field: TeleopField,
  value: number,
|};

export type TeleopDataSource = "A" | "B";

export type TeleopButtonName = "up" | "down" | "left" | "right" | "stop";

export type TeleopConfig = {|
  topic: string,
  publishRate: number,
  stopOnRelease: boolean,
  upButton: TeleopButtonConfig,
  downButton: TeleopButtonConfig,
  leftButton: TeleopButtonConfig,
  rightButton: TeleopButtonConfig,
  stopButton: TeleopButtonConfig,
  dataSource: TeleopDataSource,
|};

export const DEFAULT_TELEOP_CONFIG: TeleopConfig = {
  topic: "/cmd_vel",
  publishRate: 1,
  stopOnRelease: true,
  upButton: { field: "linear-x", value: 1 },
  downButton: { field: "linear-x", value: -1 },
  leftButton: { field: "angular-z", value: 1 },
  rightButton: { field: "angular-z", value: -1 },
  stopButton: { field: "linear-x", value: 0 },
  dataSource: "A",
};

function asNumber(value: mixed, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

function asField(value: mixed, fallback: TeleopField): TeleopField {
  if (typeof value === "string" && TELEOP_FIELDS.includes(value)) {
    return ((value: any): TeleopField);
  }
  return fallback;
}

function asButton(value: mixed, fallback: TeleopButtonConfig): TeleopButtonConfig {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return { ...fallback };
  }
  const raw: any = value;
  return {
    field: asField(raw.field, fallback.field),
    value: asNumber(raw.value, fallback.value),
  };
}

function asBool(value: mixed, fallback: boolean): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  return fallback;
}

export function mergeTeleopConfig(config: ?$Shape<TeleopConfig> | { [string]: mixed }): TeleopConfig {
  const raw: any = config || {};
  const topic =
    typeof raw.topic === "string"
      ? raw.topic
      : typeof raw.topicName === "string"
      ? raw.topicName
      : DEFAULT_TELEOP_CONFIG.topic;
  const publishRate = asNumber(
    raw.publishRate != null ? raw.publishRate : raw.publish_rate,
    DEFAULT_TELEOP_CONFIG.publishRate
  );
  const stopOnRelease = asBool(
    raw.stopOnRelease != null
      ? raw.stopOnRelease
      : raw.autoSendStopOnRelease != null
      ? raw.autoSendStopOnRelease
      : raw.auto_send_stop_on_release,
    DEFAULT_TELEOP_CONFIG.stopOnRelease
  );
  return {
    topic,
    publishRate,
    stopOnRelease,
    upButton: asButton(raw.upButton || raw.up_button, DEFAULT_TELEOP_CONFIG.upButton),
    downButton: asButton(raw.downButton || raw.down_button, DEFAULT_TELEOP_CONFIG.downButton),
    leftButton: asButton(raw.leftButton || raw.left_button, DEFAULT_TELEOP_CONFIG.leftButton),
    rightButton: asButton(raw.rightButton || raw.right_button, DEFAULT_TELEOP_CONFIG.rightButton),
    stopButton: asButton(raw.stopButton || raw.stop_button, DEFAULT_TELEOP_CONFIG.stopButton),
    dataSource: raw.dataSource === "B" ? "B" : "A",
  };
}

export function publishRateError(rate: mixed): ?string {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    return "Publish rate must be a number greater than 0 Hz.";
  }
  return null;
}

export function emptyTwist(): {|
  linear: {| x: number, y: number, z: number |},
  angular: {| x: number, y: number, z: number |},
|} {
  return {
    linear: { x: 0, y: 0, z: 0 },
    angular: { x: 0, y: 0, z: 0 },
  };
}

export function twistFromButton(button: TeleopButtonConfig): any {
  const message = emptyTwist();
  const parts = String(button.field).split("-");
  const group = parts[0];
  const axis = parts[1];
  if ((group === "linear" || group === "angular") && (axis === "x" || axis === "y" || axis === "z")) {
    message[group][axis] = button.value;
  }
  return message;
}

export function isTwistDatatype(datatype: ?string): boolean {
  return datatype === TWIST_ROS1 || datatype === TWIST_ROS2;
}

export function twistDatatypeForConnection(
  topic: string,
  topics: $ReadOnlyArray<{| name: string, datatype: string |}>
): string {
  const matched = topics.find((item) => item.name === topic);
  if (matched && isTwistDatatype(matched.datatype)) {
    return matched.datatype;
  }
  const ros2 = topics.some((item) => (item.datatype || "").includes("/msg/"));
  return ros2 ? TWIST_ROS2 : TWIST_ROS1;
}

export function comparisonAvailable(topics: $ReadOnlyArray<{| name: string |}>): boolean {
  return topics.some((topic) => topic.name === $WEBVIZ_SOURCE_2 || topic.name.startsWith(`${$WEBVIZ_SOURCE_2}/`));
}

export function topicForDataSource(topic: string, dataSource: string, comparison: boolean): string {
  if (!comparison || dataSource !== "B" || !topic) {
    return topic;
  }
  if (topic === $WEBVIZ_SOURCE_2 || topic.startsWith(`${$WEBVIZ_SOURCE_2}/`)) {
    return topic;
  }
  return `${$WEBVIZ_SOURCE_2}${topic.startsWith("/") ? topic : `/${topic}`}`;
}

export function buttonConfigForName(config: TeleopConfig, name: TeleopButtonName): TeleopButtonConfig {
  if (name === "up") {
    return config.upButton;
  }
  if (name === "down") {
    return config.downButton;
  }
  if (name === "left") {
    return config.leftButton;
  }
  if (name === "right") {
    return config.rightButton;
  }
  return config.stopButton;
}

export function formatTwist(message: any): string {
  if (!message || !message.linear || !message.angular) {
    return "";
  }
  return `linear (${message.linear.x}, ${message.linear.y}, ${message.linear.z}) angular (${message.angular.x}, ${
    message.angular.y
  }, ${message.angular.z})`;
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { parseMessageDefinition } from "rosbag";

import type { RosDatatypes } from "webviz-core/src/types/RosDatatypes";

// Public ROS 1 / ROS 2 message definitions used to populate the Publish
// panel JSON template when a common schema is selected.
const ROS1_DEFINITIONS: { [string]: string } = {
  "std_msgs/Empty": "",
  "std_msgs/String": "string data",
  "std_msgs/Bool": "bool data",
  "std_msgs/Int32": "int32 data",
  "std_msgs/Float32": "float32 data",
  "std_msgs/Float64": "float64 data",
  "std_msgs/Header": `uint32 seq
time stamp
string frame_id`,
  "std_msgs/ColorRGBA": `float32 r
float32 g
float32 b
float32 a`,
  "geometry_msgs/Vector3": `float64 x
float64 y
float64 z`,
  "geometry_msgs/Point": `float64 x
float64 y
float64 z`,
  "geometry_msgs/Quaternion": `float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/Twist": `geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`,
  "geometry_msgs/TwistStamped": `std_msgs/Header header
geometry_msgs/Twist twist
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/Twist
geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`,
  "geometry_msgs/Pose": `geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/PoseStamped": `std_msgs/Header header
geometry_msgs/Pose pose
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/Pose
geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/PoseWithCovarianceStamped": `std_msgs/Header header
geometry_msgs/PoseWithCovariance pose
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/PoseWithCovariance
geometry_msgs/Pose pose
float64[36] covariance
================================================================================
MSG: geometry_msgs/Pose
geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/Transform": `geometry_msgs/Vector3 translation
geometry_msgs/Quaternion rotation
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/TransformStamped": `std_msgs/Header header
string child_frame_id
geometry_msgs/Transform transform
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/Transform
geometry_msgs/Vector3 translation
geometry_msgs/Quaternion rotation
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/Accel": `geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`,
  "sensor_msgs/Joy": `std_msgs/Header header
float32[] axes
int32[] buttons
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id`,
  "sensor_msgs/NavSatFix": `std_msgs/Header header
sensor_msgs/NavSatStatus status
float64 latitude
float64 longitude
float64 altitude
float64[9] position_covariance
uint8 position_covariance_type
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: sensor_msgs/NavSatStatus
int8 status
uint16 service`,
  "nav_msgs/Odometry": `std_msgs/Header header
string child_frame_id
geometry_msgs/PoseWithCovariance pose
geometry_msgs/TwistWithCovariance twist
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/PoseWithCovariance
geometry_msgs/Pose pose
float64[36] covariance
================================================================================
MSG: geometry_msgs/Pose
geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w
================================================================================
MSG: geometry_msgs/TwistWithCovariance
geometry_msgs/Twist twist
float64[36] covariance
================================================================================
MSG: geometry_msgs/Twist
geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`,
  "turtlesim/Pose": `float32 x
float32 y
float32 theta
float32 linear_velocity
float32 angular_velocity`,
};

const ROS2_DEFINITIONS: { [string]: string } = {
  "std_msgs/msg/Empty": "",
  "std_msgs/msg/String": "string data",
  "std_msgs/msg/Bool": "bool data",
  "std_msgs/msg/Int32": "int32 data",
  "std_msgs/msg/Float32": "float32 data",
  "std_msgs/msg/Float64": "float64 data",
  "std_msgs/msg/Header": `builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec`,
  "std_msgs/msg/ColorRGBA": `float32 r
float32 g
float32 b
float32 a`,
  "geometry_msgs/msg/Vector3": `float64 x
float64 y
float64 z`,
  "geometry_msgs/msg/Point": `float64 x
float64 y
float64 z`,
  "geometry_msgs/msg/Quaternion": `float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/msg/Twist": `geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`,
  "geometry_msgs/msg/TwistStamped": `std_msgs/Header header
geometry_msgs/Twist twist
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec
================================================================================
MSG: geometry_msgs/Twist
geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`,
  "geometry_msgs/msg/Pose": `geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/msg/PoseStamped": `std_msgs/Header header
geometry_msgs/Pose pose
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec
================================================================================
MSG: geometry_msgs/Pose
geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/msg/PoseWithCovarianceStamped": `std_msgs/Header header
geometry_msgs/PoseWithCovariance pose
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec
================================================================================
MSG: geometry_msgs/PoseWithCovariance
geometry_msgs/Pose pose
float64[36] covariance
================================================================================
MSG: geometry_msgs/Pose
geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/msg/Transform": `geometry_msgs/Vector3 translation
geometry_msgs/Quaternion rotation
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "geometry_msgs/msg/TransformStamped": `std_msgs/Header header
string child_frame_id
geometry_msgs/Transform transform
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec
================================================================================
MSG: geometry_msgs/Transform
geometry_msgs/Vector3 translation
geometry_msgs/Quaternion rotation
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w`,
  "sensor_msgs/msg/Joy": `std_msgs/Header header
float32[] axes
int32[] buttons
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec`,
  "sensor_msgs/msg/NavSatFix": `std_msgs/Header header
sensor_msgs/NavSatStatus status
float64 latitude
float64 longitude
float64 altitude
float64[9] position_covariance
uint8 position_covariance_type
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec
================================================================================
MSG: sensor_msgs/NavSatStatus
int8 status
uint16 service`,
  "nav_msgs/msg/Odometry": `std_msgs/Header header
string child_frame_id
geometry_msgs/PoseWithCovariance pose
geometry_msgs/TwistWithCovariance twist
================================================================================
MSG: std_msgs/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/Time
int32 sec
uint32 nanosec
================================================================================
MSG: geometry_msgs/PoseWithCovariance
geometry_msgs/Pose pose
float64[36] covariance
================================================================================
MSG: geometry_msgs/Pose
geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w
================================================================================
MSG: geometry_msgs/TwistWithCovariance
geometry_msgs/Twist twist
float64[36] covariance
================================================================================
MSG: geometry_msgs/Twist
geometry_msgs/Vector3 linear
geometry_msgs/Vector3 angular
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z`,
};

const ALL_DEFINITIONS = { ...ROS1_DEFINITIONS, ...ROS2_DEFINITIONS };

export const COMMON_ROS_SCHEMA_NAMES: string[] = Object.keys(ALL_DEFINITIONS).sort();

export function commonSchemaDefinition(schemaName: string): ?string {
  if (Object.prototype.hasOwnProperty.call(ALL_DEFINITIONS, schemaName)) {
    return ALL_DEFINITIONS[schemaName];
  }
  return undefined;
}

export function datatypesToMsgDefinition(datatypes: RosDatatypes, rootType: string): ?string {
  if (!datatypes[rootType]) {
    return undefined;
  }
  const seen = new Set();
  const parts = [];
  const walk = (type: string) => {
    if (!datatypes[type] || seen.has(type)) {
      return;
    }
    seen.add(type);
    const fields = datatypes[type].fields.filter((field) => !field.isConstant);
    const body =
      fields
        .map((field) => {
          let typeName = field.type;
          if (field.isArray) {
            typeName += field.arrayLength != null ? `[${field.arrayLength}]` : "[]";
          }
          return `${typeName} ${field.name}`;
        })
        .join("\n") || "string dummy";
    parts.push({ name: type, body });
    for (const field of datatypes[type].fields) {
      if (field.isComplex) {
        walk(field.type);
      }
    }
  };
  walk(rootType);
  if (parts.length === 0) {
    return undefined;
  }
  const [root, ...nested] = parts;
  let text = root.body;
  for (const nestedPart of nested) {
    text += `\n================================================================================\nMSG: ${
      nestedPart.name
    }\n${nestedPart.body}`;
  }
  return text;
}

export function schemaDefinition(schemaName: string, datatypes: RosDatatypes): ?string {
  return datatypesToMsgDefinition(datatypes, schemaName) || commonSchemaDefinition(schemaName);
}

export function datatypesForSchema(schemaName: string, sourceDatatypes: RosDatatypes): RosDatatypes {
  if (sourceDatatypes[schemaName]) {
    return sourceDatatypes;
  }
  const definition = commonSchemaDefinition(schemaName);
  if (definition == null) {
    return sourceDatatypes;
  }
  if (definition === "") {
    return { ...sourceDatatypes, [schemaName]: { fields: [] } };
  }
  try {
    const parsed = parseMessageDefinition(definition);
    const next = { ...sourceDatatypes };
    parsed.forEach((entry, index) => {
      const name = entry.name || (index === 0 ? schemaName : "");
      if (name) {
        next[name] = { fields: entry.definitions };
      }
    });
    if (!next[schemaName] && parsed[0]) {
      next[schemaName] = { fields: parsed[0].definitions };
    }
    return next;
  } catch (_error) {
    return sourceDatatypes;
  }
}

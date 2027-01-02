// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export const SCENE_DATATYPES = new Set([
  "foxglove.SceneUpdate",
  "foxglove.SceneEntity",
  "foxglove_msgs/SceneUpdate",
  "foxglove_msgs/msg/SceneUpdate",
]);

export const VOXEL_DATATYPES = new Set([
  "foxglove.VoxelGrid",
  "foxglove_msgs/VoxelGrid",
  "costmap_2d/VoxelGrid",
  "nav2_msgs/msg/VoxelGrid",
  "nav2_msgs/VoxelGrid",
]);

export const GRID_DATATYPES = new Set([
  "foxglove.Grid",
  "foxglove_msgs/Grid",
  "foxglove_msgs/msg/Grid",
  "grid_map_msgs/GridMap",
  "grid_map_msgs/msg/GridMap",
]);

export const OCCUPANCY_DATATYPES = new Set(["nav_msgs/OccupancyGrid", "nav_msgs/msg/OccupancyGrid"]);
export const OCCUPANCY_UPDATE_DATATYPES = new Set(["map_msgs/OccupancyGridUpdate", "map_msgs/msg/OccupancyGridUpdate"]);
export const PATH_DATATYPES = new Set(["nav_msgs/Path", "nav_msgs/msg/Path"]);
export const POSE_STAMPED_DATATYPES = new Set(["geometry_msgs/PoseStamped", "geometry_msgs/msg/PoseStamped"]);
export const VELODYNE_DATATYPES = new Set(["velodyne_msgs/VelodyneScan", "velodyne_msgs/msg/VelodyneScan"]);
export const VIDEO_DATATYPES = new Set([
  "foxglove.CompressedVideo",
  "foxglove_msgs/CompressedVideo",
  "foxglove_msgs/msg/CompressedVideo",
]);

export const COMPRESSED_POINT_DATATYPES = new Set([
  "foxglove.CompressedPointCloud",
  "foxglove_msgs/CompressedPointCloud",
  "foxglove_msgs/msg/CompressedPointCloud",
]);

export const FOXGLOVE_POINT_DATATYPES = new Set(["foxglove.PointCloud", "foxglove_msgs/PointCloud"]);
export const FOXGLOVE_LASER_DATATYPES = new Set(["foxglove.LaserScan", "foxglove_msgs/LaserScan"]);
export const POSE_EXTRA_DATATYPES = new Set([
  "geometry_msgs/PoseArray",
  "geometry_msgs/msg/PoseArray",
  "nav_msgs/Odometry",
  "nav_msgs/msg/Odometry",
  "foxglove.PoseInFrame",
  "foxglove.PosesInFrame",
  "foxglove.Odometry",
]);

export const IMAGE_DATATYPES = new Set([
  "sensor_msgs/Image",
  "sensor_msgs/msg/Image",
  "sensor_msgs/CompressedImage",
  "sensor_msgs/msg/CompressedImage",
  "foxglove.RawImage",
  "foxglove.CompressedImage",
]);

export const CAMERA_INFO_DATATYPES = new Set([
  "sensor_msgs/CameraInfo",
  "sensor_msgs/msg/CameraInfo",
  "foxglove.CameraCalibration",
]);

export const LOCATION_DATATYPES = new Set([
  "sensor_msgs/NavSatFix",
  "sensor_msgs/msg/NavSatFix",
  "foxglove.LocationFix",
]);

export const JOINT_STATE_DATATYPES = new Set(["sensor_msgs/JointState", "sensor_msgs/msg/JointState"]);

export const MARKER_DATATYPES = new Set([
  "visualization_msgs/Marker",
  "visualization_msgs/msg/Marker",
  "visualization_msgs/MarkerArray",
  "visualization_msgs/msg/MarkerArray",
]);

export const SCENE_BUILDER_DATATYPES = new Set([
  "sensor_msgs/PointCloud2",
  "sensor_msgs/msg/PointCloud2",
  "sensor_msgs/LaserScan",
  "sensor_msgs/msg/LaserScan",
  "nav_msgs/Path",
  "nav_msgs/msg/Path",
  "nav_msgs/OccupancyGrid",
  "nav_msgs/msg/OccupancyGrid",
  "geometry_msgs/PoseStamped",
  "geometry_msgs/msg/PoseStamped",
  "geometry_msgs/PolygonStamped",
  "geometry_msgs/msg/PolygonStamped",
  "visualization_msgs/Marker",
  "visualization_msgs/msg/Marker",
  "visualization_msgs/MarkerArray",
  "visualization_msgs/msg/MarkerArray",
]);

export function isSceneBuilderDatatype(datatype: ?string): boolean {
  return !!datatype && SCENE_BUILDER_DATATYPES.has(datatype);
}

export function isFoxglove3dDatatype(datatype: ?string): boolean {
  if (!datatype) {
    return false;
  }
  return (
    SCENE_DATATYPES.has(datatype) ||
    VOXEL_DATATYPES.has(datatype) ||
    GRID_DATATYPES.has(datatype) ||
    COMPRESSED_POINT_DATATYPES.has(datatype) ||
    FOXGLOVE_POINT_DATATYPES.has(datatype) ||
    FOXGLOVE_LASER_DATATYPES.has(datatype) ||
    POSE_EXTRA_DATATYPES.has(datatype) ||
    IMAGE_DATATYPES.has(datatype) ||
    CAMERA_INFO_DATATYPES.has(datatype) ||
    LOCATION_DATATYPES.has(datatype) ||
    JOINT_STATE_DATATYPES.has(datatype) ||
    OCCUPANCY_DATATYPES.has(datatype) ||
    OCCUPANCY_UPDATE_DATATYPES.has(datatype) ||
    PATH_DATATYPES.has(datatype) ||
    POSE_STAMPED_DATATYPES.has(datatype) ||
    VELODYNE_DATATYPES.has(datatype) ||
    VIDEO_DATATYPES.has(datatype)
  );
}

export const EXTRA_SUPPORTED_DATATYPES = [
  ...SCENE_DATATYPES,
  ...VOXEL_DATATYPES,
  ...GRID_DATATYPES,
  ...COMPRESSED_POINT_DATATYPES,
  ...FOXGLOVE_POINT_DATATYPES,
  ...FOXGLOVE_LASER_DATATYPES,
  ...POSE_EXTRA_DATATYPES,
  ...IMAGE_DATATYPES,
  ...CAMERA_INFO_DATATYPES,
  ...LOCATION_DATATYPES,
  ...JOINT_STATE_DATATYPES,
  "geometry_msgs/PoseArray",
  "nav_msgs/Odometry",
  ...OCCUPANCY_DATATYPES,
  ...OCCUPANCY_UPDATE_DATATYPES,
  ...PATH_DATATYPES,
  ...POSE_STAMPED_DATATYPES,
  ...VELODYNE_DATATYPES,
  ...VIDEO_DATATYPES,
];

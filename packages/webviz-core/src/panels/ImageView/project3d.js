// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { applyPose, ImageTransformTree, projectCameraPoint, type Pose3, type Vec3 } from "./cameraProjection";
import type { ImageCustomLayer, TransformFrameConfig } from "./imageConfig";
import { convertUpAxis, meshUpAxisFor, type LoadedMesh } from "./meshLoad";
import parseUrdfModel from "webviz-core/src/panels/ThreeDimensionalViz/urdf/parseUrdfModel";
import type { CameraInfo } from "webviz-core/src/types/Messages";
import { quaternionFromRpy } from "webviz-core/src/util/quaternionFromEuler";

export type DrawCommand =
  | {| kind: "polyline", points: Array<{| x: number, y: number |}>, color: string, width: number, closed?: boolean |}
  | {| kind: "circle", x: number, y: number, radius: number, color: string, fill?: boolean |}
  | {| kind: "points", points: Array<{| x: number, y: number |}>, color: string, size: number |}
  | {| kind: "text", x: number, y: number, text: string, color: string, size: number |}
  | {|
      kind: "triangles",
      triangles: Array<{|
        points: [{| x: number, y: number |}, {| x: number, y: number |}, {| x: number, y: number |}],
        color: string,
        depth: number,
      |}>,
    |};

export type Scene3dInput = {|
  messages: Array<{| topic: string, datatype: string, message: any |}>,
  transforms: ImageTransformTree,
  cameraInfo: CameraInfo,
  cameraFrame: string,
  rectify: boolean,
  near: number,
  far: number,
  labelScale: number,
  showTransforms: boolean,
  transformLabelScale: number,
  customLayers: ImageCustomLayer[],
  meshUpAxis: "y" | "z",
  ignoreColladaUpAxis?: boolean,
  meshes?: { [string]: LoadedMesh },
  transformFrames?: { [string]: TransformFrameConfig },
  transformAxisScale?: number,
  transformLineWidth?: number,
  transformLineColor?: string,
  showTransformLabels?: boolean,
|};

const MARKER_DATATYPES = new Set([
  "visualization_msgs/Marker",
  "visualization_msgs/msg/Marker",
  "visualization_msgs/MarkerArray",
  "visualization_msgs/msg/MarkerArray",
]);

const SCENE_DATATYPES = new Set([
  "foxglove.SceneUpdate",
  "foxglove.SceneEntity",
  "foxglove_msgs/SceneUpdate",
  "foxglove_msgs/msg/SceneUpdate",
]);

const POINT_DATATYPES = new Set([
  "sensor_msgs/PointCloud2",
  "sensor_msgs/msg/PointCloud2",
  "sensor_msgs/LaserScan",
  "sensor_msgs/msg/LaserScan",
  "foxglove.PointCloud",
  "foxglove.LaserScan",
]);

const GRID_DATATYPES = new Set(["nav_msgs/OccupancyGrid", "nav_msgs/msg/OccupancyGrid"]);
const PATH_DATATYPES = new Set(["nav_msgs/Path", "nav_msgs/msg/Path", "foxglove.PosesInFrame"]);
const POSE_DATATYPES = new Set([
  "geometry_msgs/PoseStamped",
  "geometry_msgs/msg/PoseStamped",
  "geometry_msgs/PoseArray",
  "geometry_msgs/msg/PoseArray",
  "foxglove.PoseInFrame",
]);
const VOXEL_DATATYPES = new Set([
  "foxglove.VoxelGrid",
  "costmap_2d/VoxelGrid",
  "nav2_msgs/msg/VoxelGrid",
  "nav2_msgs/VoxelGrid",
]);

function rgba(color: any, fallback: string = "rgba(255,255,0,1)"): string {
  if (!color) {
    return fallback;
  }
  if (typeof color === "string") {
    return color;
  }
  const scale = color.r != null && color.r <= 1 && color.g <= 1 && color.b <= 1 ? 255 : 1;
  const a = color.a == null ? 1 : color.a;
  return `rgba(${Math.round((color.r || 0) * scale)}, ${Math.round((color.g || 0) * scale)}, ${Math.round(
    (color.b || 0) * scale
  )}, ${a})`;
}

function frameOf(message: any, fallback: string): string {
  return (message && ((message.header && message.header.frame_id) || message.frame_id)) || fallback;
}

function poseOf(value: any): Pose3 {
  const pose = value && value.pose ? value.pose : value || {};
  const position = pose.position || { x: 0, y: 0, z: 0 };
  const orientation = pose.orientation || { x: 0, y: 0, z: 0, w: 1 };
  return {
    position: { x: Number(position.x) || 0, y: Number(position.y) || 0, z: Number(position.z) || 0 },
    orientation: {
      x: Number(orientation.x) || 0,
      y: Number(orientation.y) || 0,
      z: Number(orientation.z) || 0,
      w: orientation.w == null ? 1 : Number(orientation.w),
    },
  };
}

function quatMultiply(a: any, b: any) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function projectWorldPoint(
  point: Vec3,
  sourceFrame: string,
  input: Scene3dInput
): ?{| x: number, y: number, z?: number |} {
  const tf = input.transforms.lookup(input.cameraFrame, sourceFrame);
  if (!tf) {
    return null;
  }
  const cameraPoint = applyPose(tf, point);
  const projected = projectCameraPoint(cameraPoint, input.cameraInfo, {
    rectify: input.rectify,
    near: input.near,
    far: input.far,
  });
  return projected ? { x: projected.x, y: projected.y, z: projected.z } : null;
}

function cubeCorners(scale: Vec3): Vec3[] {
  const hx = (scale.x || 1) / 2;
  const hy = (scale.y || 1) / 2;
  const hz = (scale.z || 1) / 2;
  const corners = [];
  for (const x of [-hx, hx]) {
    for (const y of [-hy, hy]) {
      for (const z of [-hz, hz]) {
        corners.push({ x, y, z });
      }
    }
  }
  return corners;
}

const CUBE_EDGES = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];

function pushTriangle(
  commands: DrawCommand[],
  a: Vec3,
  b: Vec3,
  c: Vec3,
  frame: string,
  input: Scene3dInput,
  color: string
) {
  const pa = projectWorldPoint(a, frame, input);
  const pb = projectWorldPoint(b, frame, input);
  const pc = projectWorldPoint(c, frame, input);
  if (!pa || !pb || !pc) {
    return;
  }
  let bucket = commands.find((command) => command.kind === "triangles");
  if (!bucket || bucket.kind !== "triangles") {
    bucket = { kind: "triangles", triangles: [] };
    commands.push(bucket);
  }
  if (bucket.kind === "triangles") {
    bucket.triangles.push({
      points: [pa, pb, pc],
      color,
      depth: ((pa.z || 0) + (pb.z || 0) + (pc.z || 0)) / 3,
    });
  }
}

function projectMesh(
  mesh: LoadedMesh,
  pose: Pose3,
  frame: string,
  scale: Vec3,
  color: string,
  input: Scene3dInput,
  commands: DrawCommand[]
) {
  const up = meshUpAxisFor(mesh, input.meshUpAxis === "y" ? "y" : "z", !!input.ignoreColladaUpAxis);
  for (const triangle of mesh.triangles) {
    const world = triangle.map((point) => {
      const oriented = convertUpAxis(point, up);
      return applyPose(pose, {
        x: oriented.x * (scale.x || 1),
        y: oriented.y * (scale.y || 1),
        z: oriented.z * (scale.z || 1),
      });
    });
    pushTriangle(commands, world[0], world[1], world[2], frame, input, color);
  }
}

function projectMarker(marker: any, input: Scene3dInput, commands: DrawCommand[]) {
  if (marker.action === 2 || marker.action === 3) {
    return;
  }
  const frame = frameOf(marker, input.cameraFrame);
  const pose = poseOf(marker);
  const color = rgba(marker.color || (marker.colors && marker.colors[0]));
  const type = marker.type;
  const scale = marker.scale || { x: 0.2, y: 0.2, z: 0.2 };
  if (type === 2 || type === 3) {
    const center = applyPose(pose, { x: 0, y: 0, z: 0 });
    const projected = projectWorldPoint(center, frame, input);
    if (!projected) {
      return;
    }
    const radiusPoint = projectWorldPoint(applyPose(pose, { x: (scale.x || 0.2) / 2, y: 0, z: 0 }), frame, input);
    const radius = radiusPoint ? Math.max(2, Math.hypot(radiusPoint.x - projected.x, radiusPoint.y - projected.y)) : 6;
    commands.push({ kind: "circle", x: projected.x, y: projected.y, radius, color, fill: type === 2 || type === 3 });
    return;
  }
  if (type === 1 || type === 0) {
    const projectedCorners = cubeCorners({
      x: scale.x || 0.2,
      y: scale.y || (type === 0 ? 0.05 : 0.2),
      z: scale.z || (type === 0 ? 0.05 : 0.2),
    }).map((corner) => projectWorldPoint(applyPose(pose, corner), frame, input));
    if (type === 0) {
      const start = projectWorldPoint(applyPose(pose, { x: 0, y: 0, z: 0 }), frame, input);
      const end = projectWorldPoint(applyPose(pose, { x: scale.x || 0.4, y: 0, z: 0 }), frame, input);
      if (start && end) {
        commands.push({ kind: "polyline", points: [start, end], color, width: 2 });
      }
      return;
    }
    for (const [a, b] of CUBE_EDGES) {
      if (projectedCorners[a] && projectedCorners[b]) {
        commands.push({
          kind: "polyline",
          points: [projectedCorners[a], projectedCorners[b]],
          color,
          width: 2,
        });
      }
    }
    return;
  }
  if (type === 4 || type === 5 || type === 8) {
    const points = (marker.points || [])
      .map((point) => projectWorldPoint(applyPose(pose, point), frame, input))
      .filter(Boolean);
    if (type === 8) {
      commands.push({ kind: "points", points, color, size: 3 });
    } else if (points.length) {
      commands.push({ kind: "polyline", points, color, width: 2, closed: type === 5 && false });
    }
    return;
  }
  if (type === 11) {
    const points = marker.points || [];
    for (let i = 0; i + 2 < points.length; i += 3) {
      pushTriangle(
        commands,
        applyPose(pose, points[i]),
        applyPose(pose, points[i + 1]),
        applyPose(pose, points[i + 2]),
        frame,
        input,
        color
      );
    }
    return;
  }
  if (type === 10) {
    const url = marker.mesh_resource;
    const mesh = url && input.meshes ? input.meshes[url] : null;
    if (!mesh) {
      return;
    }
    const meshColor = marker.mesh_use_embedded_materials && mesh.color ? mesh.color : color;
    projectMesh(mesh, pose, frame, scale, meshColor, input, commands);
    return;
  }
  if (type === 9) {
    const projected = projectWorldPoint(applyPose(pose, { x: 0, y: 0, z: 0 }), frame, input);
    if (projected) {
      commands.push({
        kind: "text",
        x: projected.x,
        y: projected.y,
        text: marker.text || "",
        color,
        size: 12 * (input.labelScale || 1),
      });
    }
  }
}

function projectSceneEntity(entity: any, input: Scene3dInput, commands: DrawCommand[]) {
  const frame = entity.frame_id || input.cameraFrame;
  const basePose = poseOf(entity);
  const projectLocal = (point: Vec3, pose: Pose3 = basePose) => projectWorldPoint(applyPose(pose, point), frame, input);

  for (const cube of entity.cubes || []) {
    const pose = composeLocal(basePose, poseOf(cube));
    const size = cube.size || { x: 1, y: 1, z: 1 };
    const corners = cubeCorners({ x: size.x || 1, y: size.y || 1, z: size.z || 1 }).map((corner) =>
      projectLocal(corner, pose)
    );
    for (const [a, b] of CUBE_EDGES) {
      if (corners[a] && corners[b]) {
        commands.push({ kind: "polyline", points: [corners[a], corners[b]], color: rgba(cube.color), width: 2 });
      }
    }
  }
  for (const sphere of entity.spheres || []) {
    const pose = composeLocal(basePose, poseOf(sphere));
    const center = projectLocal({ x: 0, y: 0, z: 0 }, pose);
    const edge = projectLocal({ x: ((sphere.size && sphere.size.x) || 1) / 2, y: 0, z: 0 }, pose);
    if (center) {
      const radius = edge ? Math.max(2, Math.hypot(edge.x - center.x, edge.y - center.y)) : 6;
      commands.push({ kind: "circle", ...center, radius, color: rgba(sphere.color), fill: true });
    }
  }
  for (const cylinder of entity.cylinders || []) {
    const pose = composeLocal(basePose, poseOf(cylinder));
    const radius = ((cylinder.size && cylinder.size.x) || 1) / 2;
    const height = (cylinder.size && cylinder.size.z) || 1;
    const top = projectLocal({ x: 0, y: 0, z: height / 2 }, pose);
    const bottom = projectLocal({ x: 0, y: 0, z: -height / 2 }, pose);
    const edge = projectLocal({ x: radius, y: 0, z: 0 }, pose);
    if (top && bottom) {
      commands.push({ kind: "polyline", points: [top, bottom], color: rgba(cylinder.color), width: 2 });
    }
    if (top && edge) {
      commands.push({
        kind: "circle",
        x: top.x,
        y: top.y,
        radius: Math.max(2, Math.hypot(edge.x - top.x, edge.y - top.y)),
        color: rgba(cylinder.color),
      });
    }
  }
  for (const line of entity.lines || []) {
    const pose = composeLocal(basePose, poseOf(line));
    const points = (line.points || []).map((point) => projectLocal(point, pose)).filter(Boolean);
    if (points.length) {
      commands.push({
        kind: "polyline",
        points,
        color: rgba(line.color),
        width: line.thickness || 2,
        closed: line.type === 1,
      });
    }
  }
  for (const triangleList of entity.triangles || []) {
    const pose = composeLocal(basePose, poseOf(triangleList));
    const points = triangleList.points || [];
    const indices =
      triangleList.indices && triangleList.indices.length ? triangleList.indices : points.map((_, i) => i);
    const color = rgba(triangleList.color, "rgba(255,220,40,0.9)");
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const a = points[indices[i]];
      const b = points[indices[i + 1]];
      const c = points[indices[i + 2]];
      if (a && b && c) {
        pushTriangle(commands, applyPose(pose, a), applyPose(pose, b), applyPose(pose, c), frame, input, color);
      }
    }
  }
  for (const model of entity.models || []) {
    const pose = composeLocal(basePose, poseOf(model));
    const mesh = model.url && input.meshes ? input.meshes[model.url] : null;
    if (!mesh) {
      continue;
    }
    const color = model.override_color ? rgba(model.color) : mesh.color || rgba(model.color);
    projectMesh(mesh, pose, frame, model.scale || { x: 1, y: 1, z: 1 }, color, input, commands);
  }
  for (const text of entity.texts || []) {
    const pose = composeLocal(basePose, poseOf(text));
    const projected = projectLocal({ x: 0, y: 0, z: 0 }, pose);
    if (projected) {
      commands.push({
        kind: "text",
        x: projected.x,
        y: projected.y,
        text: text.text || "",
        color: rgba(text.color, "#fff"),
        size: (text.font_size || 12) * (input.labelScale || 1),
      });
    }
  }
  for (const arrow of entity.arrows || []) {
    const pose = composeLocal(basePose, poseOf(arrow));
    const start = projectLocal({ x: 0, y: 0, z: 0 }, pose);
    const end = projectLocal({ x: arrow.shaft_length || 0.4, y: 0, z: 0 }, pose);
    if (start && end) {
      commands.push({ kind: "polyline", points: [start, end], color: rgba(arrow.color), width: 2 });
    }
  }
}

function composeLocal(parent: Pose3, child: Pose3): Pose3 {
  const rotated = applyPose({ position: { x: 0, y: 0, z: 0 }, orientation: parent.orientation }, child.position);
  return {
    position: {
      x: parent.position.x + rotated.x,
      y: parent.position.y + rotated.y,
      z: parent.position.z + rotated.z,
    },
    orientation: quatMultiply(parent.orientation, child.orientation),
  };
}

function asBytes(data: any): ?Uint8Array {
  if (!data) {
    return null;
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (Array.isArray(data) || (typeof data.length === "number" && typeof data !== "string")) {
    return Uint8Array.from(data);
  }
  if (typeof data === "string" && typeof Buffer !== "undefined") {
    return Uint8Array.from(Buffer.from(data, "base64"));
  }
  return null;
}

function readFloat32(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset < 0 || offset + 4 > view.byteLength) {
    return NaN;
  }
  return view.getFloat32(offset, littleEndian);
}

export function pointCloudXYZ(message: any): Array<Vec3> {
  if (Array.isArray(message.points)) {
    return message.points
      .map((point) => ({ x: Number(point.x), y: Number(point.y), z: Number(point.z) }))
      .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z));
  }
  const fields = message.fields || [];
  const xField = fields.find((field) => field && field.name === "x");
  const yField = fields.find((field) => field && field.name === "y");
  const zField = fields.find((field) => field && field.name === "z");
  const bytes = asBytes(message.data);
  const pointStep = Number(message.point_step) || 0;
  if (!xField || !yField || !zField || !bytes || pointStep <= 0) {
    return [];
  }
  const count = Math.max(0, (Number(message.width) || 0) * (Number(message.height) || 1));
  const littleEndian = !message.is_bigendian;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const points = [];
  for (let i = 0; i < count; i++) {
    const base = i * pointStep;
    const x = readFloat32(view, base + (Number(xField.offset) || 0), littleEndian);
    const y = readFloat32(view, base + (Number(yField.offset) || 0), littleEndian);
    const z = readFloat32(view, base + (Number(zField.offset) || 0), littleEndian);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      points.push({ x, y, z });
    }
  }
  return points;
}

function projectPointCloud(message: any, datatype: string, input: Scene3dInput, commands: DrawCommand[]) {
  const frame = frameOf(message, input.cameraFrame);
  const points = [];
  if (datatype.includes("LaserScan")) {
    const ranges = message.ranges || [];
    const angleMin = message.angle_min || 0;
    const angleInc = message.angle_increment || 0;
    for (let i = 0; i < ranges.length; i++) {
      const range = ranges[i];
      if (!Number.isFinite(range)) {
        continue;
      }
      const angle = angleMin + i * angleInc;
      const projected = projectWorldPoint(
        { x: range * Math.cos(angle), y: range * Math.sin(angle), z: 0 },
        frame,
        input
      );
      if (projected) {
        points.push(projected);
      }
    }
  } else {
    for (const point of pointCloudXYZ(message)) {
      const projected = projectWorldPoint(point, frame, input);
      if (projected) {
        points.push(projected);
      }
    }
  }
  if (points.length) {
    commands.push({ kind: "points", points, color: "rgba(0,255,180,0.95)", size: 3 });
  }
}

function occupancyValue(data: any, index: number): number {
  if (!data) {
    return 0;
  }
  return Number(data[index]);
}

function voxelBytes(data: any): Array<number> {
  if (!data) {
    return [];
  }
  if (typeof data === "string") {
    const binary = typeof atob === "function" ? atob(data) : "";
    const bytes = [];
    for (let i = 0; i < binary.length; i++) {
      bytes.push(binary.charCodeAt(i));
    }
    return bytes;
  }
  return Array.from(data);
}

function projectVoxelCell(
  origin: Vec3,
  size: Vec3,
  pose: Pose3,
  frame: string,
  input: Scene3dInput,
  commands: DrawCommand[]
) {
  const corners = [
    { x: origin.x, y: origin.y, z: origin.z },
    { x: origin.x + size.x, y: origin.y, z: origin.z },
    { x: origin.x + size.x, y: origin.y + size.y, z: origin.z },
    { x: origin.x, y: origin.y + size.y, z: origin.z },
    { x: origin.x, y: origin.y, z: origin.z + size.z },
    { x: origin.x + size.x, y: origin.y, z: origin.z + size.z },
    { x: origin.x + size.x, y: origin.y + size.y, z: origin.z + size.z },
    { x: origin.x, y: origin.y + size.y, z: origin.z + size.z },
  ].map((point) => applyPose(pose, point));
  const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [0, 3, 7, 4], [1, 2, 6, 5]];
  const color = "rgba(180,90,255,0.72)";
  for (const face of faces) {
    pushTriangle(commands, corners[face[0]], corners[face[1]], corners[face[2]], frame, input, color);
    pushTriangle(commands, corners[face[0]], corners[face[2]], corners[face[3]], frame, input, color);
  }
}

function projectOccupancyGrid(message: any, input: Scene3dInput, commands: DrawCommand[]) {
  const info = message.info || {};
  const width = Number(info.width) || 0;
  const height = Number(info.height) || 0;
  const resolution = Number(info.resolution) || 0;
  if (!width || !height || !resolution) {
    return;
  }
  const frame = frameOf(message, input.cameraFrame);
  const origin = poseOf(info.origin || {});
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = occupancyValue(message.data, y * width + x);
      if (!(value > 0)) {
        continue;
      }
      const x0 = x * resolution;
      const y0 = y * resolution;
      const corners = [
        { x: x0, y: y0, z: 0 },
        { x: x0 + resolution, y: y0, z: 0 },
        { x: x0 + resolution, y: y0 + resolution, z: 0 },
        { x: x0, y: y0 + resolution, z: 0 },
      ].map((point) => applyPose(origin, point));
      const color = value >= 100 ? "rgba(255,40,180,0.75)" : "rgba(255,160,40,0.55)";
      pushTriangle(commands, corners[0], corners[1], corners[2], frame, input, color);
      pushTriangle(commands, corners[0], corners[2], corners[3], frame, input, color);
    }
  }
}

function projectPath(message: any, input: Scene3dInput, commands: DrawCommand[]) {
  const frame = frameOf(message, input.cameraFrame);
  const poses = message.poses || [];
  const points = poses
    .map((item) => {
      const pose = poseOf(item);
      const poseFrame = frameOf(item, frame);
      return projectWorldPoint(pose.position, poseFrame || frame, input);
    })
    .filter(Boolean);
  if (points.length > 1) {
    commands.push({ kind: "polyline", points, color: "rgba(80,180,255,1)", width: 3 });
  }
  for (const point of points) {
    commands.push({ kind: "circle", x: point.x, y: point.y, radius: 3, color: "rgba(80,180,255,1)", fill: true });
  }
}

function projectPose(message: any, datatype: string, input: Scene3dInput, commands: DrawCommand[]) {
  const frame = frameOf(message, input.cameraFrame);
  const poses = datatype.includes("PoseArray") ? message.poses || [] : [message.pose ? message : message];
  for (const item of poses) {
    const pose = poseOf(item.pose ? item : { pose: item.pose || item });
    const origin = projectWorldPoint(applyPose(pose, { x: 0, y: 0, z: 0 }), frame, input);
    const axes = [
      { point: { x: 0.25, y: 0, z: 0 }, color: "#ff5555" },
      { point: { x: 0, y: 0.25, z: 0 }, color: "#55ff55" },
      { point: { x: 0, y: 0, z: 0.25 }, color: "#5599ff" },
    ];
    if (!origin) {
      continue;
    }
    for (const axis of axes) {
      const end = projectWorldPoint(applyPose(pose, axis.point), frame, input);
      if (end) {
        commands.push({ kind: "polyline", points: [origin, end], color: axis.color, width: 3 });
      }
    }
  }
}

function projectVoxelGrid(message: any, datatype: string, input: Scene3dInput, commands: DrawCommand[]) {
  const frame = frameOf(message, input.cameraFrame);
  if (datatype.includes("foxglove.VoxelGrid")) {
    const columns = Number(message.column_count) || 0;
    const rows = Number(message.row_count) || 0;
    const cell = message.cell_size || { x: 0.1, y: 0.1, z: 0.1 };
    const cellStride = Number(message.cell_stride) || 1;
    const rowStride = Number(message.row_stride) || columns * cellStride;
    const sliceStride = Number(message.slice_stride) || rows * rowStride;
    const data = voxelBytes(message.data);
    const slices = sliceStride > 0 ? Math.floor(data.length / sliceStride) : 0;
    const pose = poseOf(message.pose || message);
    const cellSize = { x: cell.x || 0.1, y: cell.y || 0.1, z: cell.z || 0.1 };
    for (let z = 0; z < slices; z++) {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          const index = z * sliceStride + y * rowStride + x * cellStride;
          if (!data[index]) {
            continue;
          }
          projectVoxelCell(
            { x: x * cellSize.x, y: y * cellSize.y, z: z * cellSize.z },
            cellSize,
            pose,
            frame,
            input,
            commands
          );
        }
      }
    }
    return;
  }
  const sizeX = Number(message.size_x) || 0;
  const sizeY = Number(message.size_y) || 0;
  const sizeZ = Number(message.size_z) || 0;
  const resolutions = message.resolutions || {};
  const origin = message.origin || { x: 0, y: 0, z: 0 };
  const data = message.data || [];
  for (let z = 0; z < sizeZ; z++) {
    for (let y = 0; y < sizeY; y++) {
      for (let x = 0; x < sizeX; x++) {
        const word = data[Math.floor((z * sizeY * sizeX + y * sizeX + x) / 16)] || 0;
        if (!word) {
          continue;
        }
        projectVoxelCell(
          {
            x: origin.x + x * (resolutions.x || 0.1),
            y: origin.y + y * (resolutions.y || 0.1),
            z: origin.z + z * (resolutions.z || 0.1),
          },
          { x: resolutions.x || 0.1, y: resolutions.y || 0.1, z: resolutions.z || 0.1 },
          { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
          frame,
          input,
          commands
        );
      }
    }
  }
}

function projectGrid(layer: ImageCustomLayer, input: Scene3dInput, commands: DrawCommand[]) {
  const frame = layer.frameId || input.cameraFrame;
  const size = layer.size || 10;
  const divisions = layer.divisions || 10;
  const half = size / 2;
  const step = size / divisions;
  const zOffset = !layer.frameId || layer.frameId === input.cameraFrame ? 2 : 0;
  for (let i = 0; i <= divisions; i++) {
    const offset = -half + i * step;
    const horiz = [];
    const vert = [];
    for (let j = 0; j <= divisions; j++) {
      const other = -half + j * step;
      const h = projectWorldPoint({ x: other, y: offset, z: zOffset }, frame, input);
      const v = projectWorldPoint({ x: offset, y: other, z: zOffset }, frame, input);
      if (h) {
        horiz.push(h);
      }
      if (v) {
        vert.push(v);
      }
    }
    if (horiz.length > 1) {
      commands.push({ kind: "polyline", points: horiz, color: layer.color, width: 1 });
    }
    if (vert.length > 1) {
      commands.push({ kind: "polyline", points: vert, color: layer.color, width: 1 });
    }
  }
}

function urdfOriginPose(origin: any): Pose3 {
  const xyz = (origin && origin.xyz) || [0, 0, 0];
  const rpy = (origin && origin.rpy) || [0, 0, 0];
  return {
    position: { x: xyz[0] || 0, y: xyz[1] || 0, z: xyz[2] || 0 },
    orientation: quaternionFromRpy({ roll: rpy[0] || 0, pitch: rpy[1] || 0, yaw: rpy[2] || 0 }),
  };
}

function linkPoses(model: any): { [string]: Pose3 } {
  const poses: { [string]: Pose3 } = {
    [model.rootLink]: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const joint of model.joints || []) {
      if (!poses[joint.parent] || poses[joint.child]) {
        continue;
      }
      poses[joint.child] = composeLocal(poses[joint.parent], urdfOriginPose(joint.origin));
      changed = true;
    }
  }
  return poses;
}

function boxTriangles(size: [number, number, number]): Array<[Vec3, Vec3, Vec3]> {
  const corners = cubeCorners({ x: size[0], y: size[1], z: size[2] });
  const faces = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  const triangles = [];
  for (const face of faces) {
    triangles.push([corners[face[0]], corners[face[1]], corners[face[2]]]);
    triangles.push([corners[face[0]], corners[face[2]], corners[face[3]]]);
  }
  return triangles;
}

function projectUrdf(layer: ImageCustomLayer, input: Scene3dInput, commands: DrawCommand[]) {
  if (!layer.xml) {
    return;
  }
  try {
    const model = parseUrdfModel(layer.xml);
    const poses = linkPoses(model);
    const rootFrame = layer.frameId || model.rootLink || "base_link";
    for (const link of model.links || []) {
      const linkPose = poses[link.name] || poses[model.rootLink];
      for (const visual of link.visuals || []) {
        const pose = composeLocal(linkPose, urdfOriginPose(visual.origin));
        const color = rgba(visual.color, layer.color || "#ffaa33");
        const geometry = visual.geometry;
        if (!geometry) {
          continue;
        }
        if (geometry.type === "mesh") {
          const mesh = input.meshes ? input.meshes[geometry.filename] : null;
          if (mesh) {
            projectMesh(
              mesh,
              pose,
              rootFrame,
              { x: geometry.scale[0], y: geometry.scale[1], z: geometry.scale[2] },
              color,
              input,
              commands
            );
          }
        } else if (geometry.type === "box") {
          const mesh = { triangles: boxTriangles(geometry.size), color: null, upAxis: "z", format: "stl" };
          projectMesh(mesh, pose, rootFrame, { x: 1, y: 1, z: 1 }, color, input, commands);
        } else if (geometry.type === "sphere" || geometry.type === "cylinder") {
          const radius = geometry.type === "sphere" ? geometry.radius : geometry.radius;
          const projected = projectWorldPoint(applyPose(pose, { x: 0, y: 0, z: 0 }), rootFrame, input);
          const edge = projectWorldPoint(applyPose(pose, { x: radius, y: 0, z: 0 }), rootFrame, input);
          if (projected) {
            commands.push({
              kind: "circle",
              x: projected.x,
              y: projected.y,
              radius: edge ? Math.max(2, Math.hypot(edge.x - projected.x, edge.y - projected.y)) : 6,
              color,
              fill: true,
            });
          }
        }
      }
    }
  } catch (_error) {
    // Invalid URDF is reported by leaving the layer unprojected.
  }
}

export function is3dOverlayDatatype(datatype: ?string): boolean {
  if (!datatype) {
    return false;
  }
  return (
    MARKER_DATATYPES.has(datatype) ||
    SCENE_DATATYPES.has(datatype) ||
    POINT_DATATYPES.has(datatype) ||
    GRID_DATATYPES.has(datatype) ||
    PATH_DATATYPES.has(datatype) ||
    POSE_DATATYPES.has(datatype) ||
    VOXEL_DATATYPES.has(datatype)
  );
}

export function unimplemented3dDatatype(datatype: ?string): boolean {
  if (!datatype) {
    return false;
  }
  return datatype.includes("CompressedVideo");
}

export function collectMeshUrls(
  messages: Array<{| datatype: string, message: any |}>,
  customLayers: ImageCustomLayer[]
): string[] {
  const urls = new Set<string>();
  for (const item of messages) {
    if (MARKER_DATATYPES.has(item.datatype)) {
      const markers = Array.isArray(item.message.markers) ? item.message.markers : [item.message];
      for (const marker of markers) {
        if (marker && marker.mesh_resource) {
          urls.add(marker.mesh_resource);
        }
      }
    } else if (SCENE_DATATYPES.has(item.datatype)) {
      const entities = Array.isArray(item.message.entities) ? item.message.entities : [item.message];
      for (const entity of entities) {
        for (const model of (entity && entity.models) || []) {
          if (model && model.url) {
            urls.add(model.url);
          }
        }
      }
    }
  }
  for (const layer of customLayers || []) {
    if (layer.type !== "urdf" || !layer.xml) {
      continue;
    }
    try {
      const model = parseUrdfModel(layer.xml);
      for (const link of model.links) {
        for (const visual of link.visuals) {
          if (visual.geometry && visual.geometry.type === "mesh" && visual.geometry.filename) {
            urls.add(visual.geometry.filename);
          }
        }
      }
    } catch (_error) {
      // Ignore URDF parse errors while collecting mesh URLs.
    }
  }
  return [...urls];
}

export function build3dDrawCommands(input: Scene3dInput): DrawCommand[] {
  const commands: DrawCommand[] = [];
  for (const item of input.messages) {
    const { message, datatype } = item;
    if (MARKER_DATATYPES.has(datatype)) {
      const markers = Array.isArray(message.markers) ? message.markers : [message];
      for (const marker of markers) {
        projectMarker(marker, input, commands);
      }
    } else if (SCENE_DATATYPES.has(datatype)) {
      const entities = Array.isArray(message.entities) ? message.entities : [message];
      for (const entity of entities) {
        if (!entity || entity.type === 1) {
          continue;
        }
        projectSceneEntity(entity, input, commands);
      }
    } else if (POINT_DATATYPES.has(datatype)) {
      projectPointCloud(message, datatype, input, commands);
    } else if (GRID_DATATYPES.has(datatype)) {
      projectOccupancyGrid(message, input, commands);
    } else if (PATH_DATATYPES.has(datatype)) {
      projectPath(message, input, commands);
    } else if (POSE_DATATYPES.has(datatype)) {
      projectPose(message, datatype, input, commands);
    } else if (VOXEL_DATATYPES.has(datatype)) {
      projectVoxelGrid(message, datatype, input, commands);
    }
  }
  for (const layer of input.customLayers || []) {
    if (!layer.visible) {
      continue;
    }
    if (layer.type === "grid") {
      projectGrid(layer, input, commands);
    } else if (layer.type === "urdf") {
      projectUrdf(layer, input, commands);
    }
  }
  if (input.showTransforms) {
    const frames = new Set<string>();
    for (const edge of input.transforms.edges) {
      frames.add(edge.child);
      frames.add(edge.parent);
    }
    const axisScale = input.transformAxisScale == null ? 0.2 : input.transformAxisScale;
    const lineWidth = input.transformLineWidth == null ? 2 : input.transformLineWidth;
    const lineColor = input.transformLineColor || "#ff5555";
    const showLabels = input.showTransformLabels !== false;
    for (const frame of frames) {
      const settings = (input.transformFrames && input.transformFrames[frame]) || {};
      if (settings.visible === false) {
        continue;
      }
      const origin = projectWorldPoint({ x: 0, y: 0, z: 0 }, frame, input);
      const axis = projectWorldPoint({ x: axisScale, y: 0, z: 0 }, frame, input);
      const axisY = projectWorldPoint({ x: 0, y: axisScale, z: 0 }, frame, input);
      if (origin && axis) {
        commands.push({ kind: "polyline", points: [origin, axis], color: lineColor, width: lineWidth });
      }
      if (origin && axisY) {
        commands.push({ kind: "polyline", points: [origin, axisY], color: "#55ff55", width: lineWidth });
      }
      if (origin && showLabels) {
        commands.push({
          kind: "text",
          x: origin.x,
          y: origin.y,
          text: frame,
          color: "#ffffff",
          size: 11 * (input.transformLabelScale || 1) * (input.labelScale || 1),
        });
      }
    }
  }
  return commands;
}

export function paintDrawCommands(ctx: CanvasRenderingContext2D, commands: DrawCommand[]) {
  for (const command of commands) {
    ctx.save();
    if (command.kind === "polyline") {
      ctx.strokeStyle = command.color;
      ctx.lineWidth = command.width;
      ctx.beginPath();
      command.points.forEach((point, index) => {
        if (index === 0) {
          ctx.moveTo(point.x, point.y);
        } else {
          ctx.lineTo(point.x, point.y);
        }
      });
      if (command.closed) {
        ctx.closePath();
      }
      ctx.stroke();
    } else if (command.kind === "circle") {
      ctx.beginPath();
      ctx.arc(command.x, command.y, command.radius, 0, Math.PI * 2);
      ctx.strokeStyle = command.color;
      ctx.fillStyle = command.color;
      if (command.fill) {
        ctx.fill();
      }
      ctx.stroke();
    } else if (command.kind === "points") {
      ctx.fillStyle = command.color;
      for (const point of command.points) {
        ctx.fillRect(point.x - command.size / 2, point.y - command.size / 2, command.size, command.size);
      }
    } else if (command.kind === "text") {
      ctx.fillStyle = command.color;
      ctx.font = `${command.size}px sans-serif`;
      ctx.fillText(command.text, command.x, command.y);
    } else if (command.kind === "triangles") {
      const triangles = command.triangles.slice().sort((a, b) => b.depth - a.depth);
      for (const triangle of triangles) {
        ctx.beginPath();
        ctx.moveTo(triangle.points[0].x, triangle.points[0].y);
        ctx.lineTo(triangle.points[1].x, triangle.points[1].y);
        ctx.lineTo(triangle.points[2].x, triangle.points[2].y);
        ctx.closePath();
        ctx.fillStyle = triangle.color;
        ctx.strokeStyle = triangle.color;
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

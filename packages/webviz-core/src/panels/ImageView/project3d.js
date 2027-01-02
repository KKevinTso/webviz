// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { applyPose, ImageTransformTree, projectCameraPoint, type Pose3, type Vec3 } from "./cameraProjection";
import type { ImageCustomLayer } from "./imageConfig";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import parseUrdfModel from "webviz-core/src/panels/ThreeDimensionalViz/urdf/parseUrdfModel";
import { urdfModelToScene } from "webviz-core/src/panels/ThreeDimensionalViz/urdf/urdfToScene";
import type { CameraInfo } from "webviz-core/src/types/Messages";

export type DrawCommand =
  | {| kind: "polyline", points: Array<{| x: number, y: number |}>, color: string, width: number, closed?: boolean |}
  | {| kind: "circle", x: number, y: number, radius: number, color: string, fill?: boolean |}
  | {| kind: "points", points: Array<{| x: number, y: number |}>, color: string, size: number |}
  | {| kind: "text", x: number, y: number, text: string, color: string, size: number |};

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

function projectWorldPoint(point: Vec3, sourceFrame: string, input: Scene3dInput): ?{| x: number, y: number |} {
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
  return projected ? { x: projected.x, y: projected.y } : null;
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
  if (type === 9 || type === 11) {
    const projected = projectWorldPoint(applyPose(pose, { x: 0, y: 0, z: 0 }), frame, input);
    if (projected) {
      commands.push({
        kind: "text",
        x: projected.x,
        y: projected.y,
        text: marker.text || marker.mesh_resource || "mesh",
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
    orientation: parent.orientation,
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
    commands.push({ kind: "points", points, color: "rgba(0,255,180,0.9)", size: 2 });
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

function projectUrdf(layer: ImageCustomLayer, input: Scene3dInput, commands: DrawCommand[]) {
  if (!layer.xml) {
    return;
  }
  try {
    const model = parseUrdfModel(layer.xml);
    const transforms = new Transforms([]);
    const scene = urdfModelToScene({
      model,
      transforms,
      rootTf: layer.frameId || model.name || "base_link",
    });
    for (const marker of scene.markers || []) {
      projectMarker(
        {
          type: marker.type,
          pose: marker.pose,
          scale: marker.scale,
          color: marker.color,
          header: { frame_id: layer.frameId || model.links[0]?.name || "base_link" },
        },
        input,
        commands
      );
    }
  } catch (_error) {
    // Invalid URDF is reported by leaving the layer unprojected.
  }
}

export function is3dOverlayDatatype(datatype: ?string): boolean {
  if (!datatype) {
    return false;
  }
  return MARKER_DATATYPES.has(datatype) || SCENE_DATATYPES.has(datatype) || POINT_DATATYPES.has(datatype);
}

export function unimplemented3dDatatype(datatype: ?string): boolean {
  if (!datatype) {
    return false;
  }
  return (
    datatype.includes("OccupancyGrid") ||
    datatype.includes("Path") ||
    datatype.includes("Pose") ||
    datatype.includes("Voxel") ||
    datatype.includes("CompressedVideo")
  );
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
    for (const frame of frames) {
      const origin = projectWorldPoint({ x: 0, y: 0, z: 0 }, frame, input);
      const axis = projectWorldPoint({ x: 0.2, y: 0, z: 0 }, frame, input);
      if (origin && axis) {
        commands.push({ kind: "polyline", points: [origin, axis], color: "#ff5555", width: 2 });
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
    }
    ctx.restore();
  }
}

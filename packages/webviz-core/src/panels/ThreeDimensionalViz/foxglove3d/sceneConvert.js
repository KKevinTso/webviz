// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { decodeCompressedPointCloud } from "./compressedPointCloud";
import {
  CAMERA_INFO_DATATYPES,
  COMPRESSED_POINT_DATATYPES,
  FOXGLOVE_LASER_DATATYPES,
  FOXGLOVE_POINT_DATATYPES,
  GRID_DATATYPES,
  IMAGE_DATATYPES,
  OCCUPANCY_DATATYPES,
  OCCUPANCY_UPDATE_DATATYPES,
  PATH_DATATYPES,
  POSE_STAMPED_DATATYPES,
  VELODYNE_DATATYPES,
  VIDEO_DATATYPES,
  LOCATION_DATATYPES,
  MARKER_DATATYPES,
  POSE_EXTRA_DATATYPES,
  SCENE_DATATYPES,
  VOXEL_DATATYPES,
} from "./datatypes";
import {
  applyPose,
  composePose,
  cubeTriangles,
  IDENTITY_POSE,
  rotatePoint,
  transformPose,
  type Color4,
  type Pose3,
  type Vec3,
} from "./geometry";
import { asNumber, bytesOf, colorOf, frameOf, parseMessage, poseOf } from "./parseMessage";
import { decodeVelodyneScan } from "./velodyneDecode";
import {
  convertUpAxis,
  meshUpAxisFor,
  parseMeshBytes,
  type LoadedMesh,
} from "webviz-core/src/panels/ImageView/meshLoad";
import { browserAssetError, resolvedAssetUrl } from "webviz-core/src/panels/ThreeDimensionalViz/packageUrl";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";

export type SceneMarker = {|
  type: number,
  id: string,
  pose: Pose3,
  scale: {| x: number, y: number, z: number |},
  color: Color4,
  colors?: Color4[],
  points?: Vec3[],
  text?: string,
  ns?: string,
|};

export type ConvertResult = {|
  markers: SceneMarker[],
  errors: string[],
  status: string,
|};

const DEFAULT_COLOR: Color4 = { r: 0.9, g: 0.9, b: 0.2, a: 1 };

function marker(
  type: number,
  id: string,
  pose: Pose3,
  scale: {| x: number, y: number, z: number |},
  color: Color4,
  extra?: { points?: Vec3[], colors?: Color4[], text?: string, ns?: string }
): SceneMarker {
  return {
    type,
    id,
    pose,
    scale,
    color,
    ...(extra || {}),
  };
}

function worldPose(transforms: Transforms, pose: Pose3, frameId: string, rootTf: string): ?Pose3 {
  return transformPose(transforms, pose, frameId || rootTf, rootTf);
}

function meshTriangles(
  mesh: LoadedMesh,
  pose: Pose3,
  scale: Vec3,
  meshUpAxis: "y" | "z",
  ignoreColladaUpAxis: boolean
): Vec3[] {
  const up = meshUpAxisFor(mesh, meshUpAxis, ignoreColladaUpAxis);
  const points = [];
  for (const triangle of mesh.triangles) {
    for (const point of triangle) {
      const oriented = convertUpAxis(point, up);
      points.push(
        applyPose(pose, {
          x: oriented.x * (scale.x || 1),
          y: oriented.y * (scale.y || 1),
          z: oriented.z * (scale.z || 1),
        })
      );
    }
  }
  return points;
}

function voxelCubes(
  cells: Array<{| origin: Vec3, size: Vec3 |}>,
  pose: Pose3,
  color: Color4,
  prefix: string
): SceneMarker[] {
  const markers: SceneMarker[] = [];
  cells.forEach((cell, index) => {
    const points = [];
    for (const triangle of cubeTriangles(cell.size)) {
      for (const point of triangle) {
        points.push(
          applyPose(pose, {
            x: cell.origin.x + point.x + cell.size.x / 2,
            y: cell.origin.y + point.y + cell.size.y / 2,
            z: cell.origin.z + point.z + cell.size.z / 2,
          })
        );
      }
    }
    markers.push(marker(11, `${prefix}-voxel-${index}`, IDENTITY_POSE, { x: 1, y: 1, z: 1 }, color, { points }));
  });
  return markers;
}

function convertSceneEntity(
  entity: any,
  transforms: Transforms,
  rootTf: string,
  meshes: { [string]: LoadedMesh },
  meshUpAxis: "y" | "z",
  ignoreColladaUpAxis: boolean,
  topic: string,
  labelScale: number = 1
): ConvertResult {
  const errors = [];
  const markers: SceneMarker[] = [];
  if (!entity || entity.type === 1) {
    return { markers, errors, status: "" };
  }
  const frameId = entity.frame_id || rootTf;
  const base = worldPose(transforms, poseOf(entity), frameId, rootTf);
  if (!base) {
    return { markers, errors: [`${topic}: missing transform from ${frameId} to ${rootTf}`], status: "" };
  }
  const id = entity.id || topic;
  (entity.cubes || []).forEach((cube, index) => {
    const pose = composePose(base, poseOf(cube));
    const size = cube.size || { x: 1, y: 1, z: 1 };
    markers.push(
      marker(
        1,
        `${id}-cube-${index}`,
        pose,
        { x: size.x || 1, y: size.y || 1, z: size.z || 1 },
        colorOf(cube.color, DEFAULT_COLOR)
      )
    );
  });
  (entity.spheres || []).forEach((sphere, index) => {
    const pose = composePose(base, poseOf(sphere));
    const size = sphere.size || { x: 1, y: 1, z: 1 };
    markers.push(
      marker(
        2,
        `${id}-sphere-${index}`,
        pose,
        { x: size.x || 1, y: size.y || 1, z: size.z || 1 },
        colorOf(sphere.color, DEFAULT_COLOR)
      )
    );
  });
  (entity.cylinders || []).forEach((cylinder, index) => {
    const pose = composePose(base, poseOf(cylinder));
    const size = cylinder.size || { x: 1, y: 1, z: 1 };
    markers.push(
      marker(
        3,
        `${id}-cylinder-${index}`,
        pose,
        { x: size.x || 1, y: size.y || size.x || 1, z: size.z || 1 },
        colorOf(cylinder.color, DEFAULT_COLOR)
      )
    );
  });
  (entity.arrows || []).forEach((arrow, index) => {
    const pose = composePose(base, poseOf(arrow));
    markers.push(
      marker(
        0,
        `${id}-arrow-${index}`,
        pose,
        {
          x: (arrow.shaft_length || 0.4) + (arrow.head_length || 0.2),
          y: arrow.shaft_diameter || 0.08,
          z: arrow.head_diameter || 0.16,
        },
        colorOf(arrow.color, DEFAULT_COLOR)
      )
    );
  });
  (entity.lines || []).forEach((line, index) => {
    const local = poseOf(line);
    const points = (line.points || []).map((point) => applyPose(composePose(base, local), point));
    markers.push(
      marker(
        line.type === 1 ? 4 : 5,
        `${id}-line-${index}`,
        IDENTITY_POSE,
        { x: line.thickness || 0.05, y: 1, z: 1 },
        colorOf(line.color, DEFAULT_COLOR),
        {
          points,
        }
      )
    );
  });
  (entity.triangles || []).forEach((triangleList, index) => {
    const local = poseOf(triangleList);
    const rawPoints = triangleList.points || [];
    const indices =
      triangleList.indices && triangleList.indices.length ? triangleList.indices : rawPoints.map((_, i) => i);
    const points = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const a = rawPoints[indices[i]];
      const b = rawPoints[indices[i + 1]];
      const c = rawPoints[indices[i + 2]];
      if (a && b && c) {
        const pose = composePose(base, local);
        points.push(applyPose(pose, a), applyPose(pose, b), applyPose(pose, c));
      }
    }
    markers.push(
      marker(
        11,
        `${id}-tri-${index}`,
        IDENTITY_POSE,
        { x: 1, y: 1, z: 1 },
        colorOf(triangleList.color, { r: 1, g: 0.85, b: 0.15, a: 0.95 }),
        {
          points,
        }
      )
    );
  });
  (entity.texts || []).forEach((text, index) => {
    const pose = composePose(base, poseOf(text));
    markers.push(
      marker(
        9,
        `${id}-text-${index}`,
        pose,
        { x: 1, y: 1, z: (text.font_size || 0.2) * (labelScale || 1) },
        colorOf(text.color, { r: 1, g: 1, b: 1, a: 1 }),
        {
          text: text.text || "",
        }
      )
    );
  });
  (entity.models || []).forEach((model, index) => {
    const url = model.url || "";
    const assetError = url ? browserAssetError(url) : null;
    if (assetError) {
      errors.push(assetError);
      return;
    }
    const resolved = url ? resolvedAssetUrl(url) : "";
    let mesh = (resolved && meshes[resolved]) || (url && meshes[url]) || null;
    if (!mesh && model.data) {
      try {
        mesh = parseMeshBytes(bytesOf(model.data), model.media_type || url || "model.glb");
      } catch (error) {
        errors.push(error.message || String(error));
        return;
      }
    }
    if (!mesh) {
      if (url) {
        errors.push(`Model ${url} is still loading`);
      }
      return;
    }
    const pose = composePose(base, poseOf(model));
    const color = model.override_color ? colorOf(model.color, DEFAULT_COLOR) : colorOf(model.color, DEFAULT_COLOR);
    markers.push(
      marker(11, `${id}-model-${index}`, IDENTITY_POSE, { x: 1, y: 1, z: 1 }, color, {
        points: meshTriangles(mesh, pose, model.scale || { x: 1, y: 1, z: 1 }, meshUpAxis, ignoreColladaUpAxis),
      })
    );
  });
  return { markers, errors, status: markers.length ? `${topic}: ${markers.length} scene primitives` : "" };
}

function convertMarkerMeshes(
  message: any,
  transforms: Transforms,
  rootTf: string,
  meshes: { [string]: LoadedMesh },
  meshUpAxis: "y" | "z",
  ignoreColladaUpAxis: boolean,
  topic: string
): ConvertResult {
  const markersIn = Array.isArray(message.markers) ? message.markers : [message];
  const markers: SceneMarker[] = [];
  const errors = [];
  markersIn.forEach((item, index) => {
    if (!item || item.type !== 10 || item.action === 2 || item.action === 3) {
      return;
    }
    const url = item.mesh_resource || "";
    const assetError = browserAssetError(url);
    if (assetError) {
      errors.push(assetError);
      return;
    }
    const resolved = resolvedAssetUrl(url);
    const mesh = meshes[resolved] || meshes[url];
    if (!mesh) {
      errors.push(`Mesh ${url} is still loading`);
      return;
    }
    const frameId = frameOf(item, rootTf);
    const pose = worldPose(transforms, poseOf(item), frameId, rootTf);
    if (!pose) {
      errors.push(`${topic}: missing transform from ${frameId} to ${rootTf}`);
      return;
    }
    const scale = item.scale || { x: 1, y: 1, z: 1 };
    markers.push(
      marker(11, `${topic}-mesh-${index}`, IDENTITY_POSE, { x: 1, y: 1, z: 1 }, colorOf(item.color, DEFAULT_COLOR), {
        points: meshTriangles(mesh, pose, scale, meshUpAxis, ignoreColladaUpAxis),
      })
    );
  });
  return { markers, errors, status: markers.length ? `${topic}: ${markers.length} mesh markers` : "" };
}

function convertVoxel(
  message: any,
  datatype: string,
  transforms: Transforms,
  rootTf: string,
  topic: string
): ConvertResult {
  const frameId = frameOf(message, rootTf);
  const base = worldPose(transforms, poseOf(message.pose || IDENTITY_POSE), frameId, rootTf);
  if (!base) {
    return { markers: [], errors: [`${topic}: missing transform from ${frameId} to ${rootTf}`], status: "" };
  }
  const cells = [];
  if (datatype.includes("foxglove") || (datatype.includes("VoxelGrid") && message.column_count != null)) {
    const columns = asNumber(message.column_count);
    const rows = asNumber(message.row_count);
    const cell = message.cell_size || { x: 0.2, y: 0.2, z: 0.2 };
    const cellStride = asNumber(message.cell_stride, 1) || 1;
    const rowStride = asNumber(message.row_stride, columns * cellStride);
    const sliceStride = asNumber(message.slice_stride, rows * rowStride);
    const data = bytesOf(message.data);
    const slices = sliceStride > 0 ? Math.floor(data.length / sliceStride) : 0;
    for (let z = 0; z < slices; z++) {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          if (!data[z * sliceStride + y * rowStride + x * cellStride]) {
            continue;
          }
          cells.push({
            origin: { x: x * (cell.x || 0.2), y: y * (cell.y || 0.2), z: z * (cell.z || 0.2) },
            size: { x: cell.x || 0.2, y: cell.y || 0.2, z: cell.z || 0.2 },
          });
        }
      }
    }
  } else {
    const sizeX = asNumber(message.size_x);
    const sizeY = asNumber(message.size_y);
    const sizeZ = asNumber(message.size_z);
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
          cells.push({
            origin: {
              x: asNumber(origin.x) + x * (resolutions.x || 0.1),
              y: asNumber(origin.y) + y * (resolutions.y || 0.1),
              z: asNumber(origin.z) + z * (resolutions.z || 0.1),
            },
            size: { x: resolutions.x || 0.1, y: resolutions.y || 0.1, z: resolutions.z || 0.1 },
          });
        }
      }
    }
  }
  return {
    markers: voxelCubes(cells, base, { r: 0.7, g: 0.35, b: 1, a: 0.85 }, topic),
    errors: [],
    status: `${topic}: ${cells.length} voxels`,
  };
}

function axisMarkers(pose: Pose3, topic: string, index: number): SceneMarker[] {
  const axes = [
    { suffix: "x", color: { r: 1, g: 0.15, b: 0.15, a: 1 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
    {
      suffix: "y",
      color: { r: 0.15, g: 0.9, b: 0.2, a: 1 },
      orientation: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 },
    },
    {
      suffix: "z",
      color: { r: 0.2, g: 0.4, b: 1, a: 1 },
      orientation: { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 },
    },
  ];
  return axes.map((axis) =>
    marker(
      0,
      `${topic}-pose-${index}-${axis.suffix}`,
      composePose(pose, { position: { x: 0, y: 0, z: 0 }, orientation: axis.orientation }),
      { x: 0.7, y: 0.06, z: 0.12 },
      axis.color
    )
  );
}

function convertPath(message: any, transforms: Transforms, rootTf: string, topic: string): ConvertResult {
  const frameId = frameOf(message, rootTf);
  const points = [];
  const markers: SceneMarker[] = [];
  (message.poses || []).forEach((item, index) => {
    const pose = worldPose(transforms, poseOf(item), frameOf(item, frameId), rootTf);
    if (!pose) {
      return;
    }
    points.push(pose.position);
    markers.push(
      marker(2, `${topic}-pose-${index}`, pose, { x: 0.12, y: 0.12, z: 0.12 }, { r: 1, g: 0.85, b: 0.2, a: 1 })
    );
  });
  if (points.length >= 2) {
    markers.unshift(
      marker(4, `${topic}-line`, IDENTITY_POSE, { x: 0.08, y: 1, z: 1 }, { r: 1, g: 0.25, b: 0.2, a: 1 }, { points })
    );
  }
  return { markers, errors: [], status: `${topic}: ${points.length} path poses` };
}

function convertPoseStamped(message: any, transforms: Transforms, rootTf: string, topic: string): ConvertResult {
  const pose = worldPose(transforms, poseOf(message.pose || message), frameOf(message, rootTf), rootTf);
  if (!pose) {
    return { markers: [], errors: [`${topic}: missing transform`], status: "" };
  }
  const markers = axisMarkers(pose, topic, 0).map((item) => ({
    ...item,
    scale: { x: 1.1, y: 0.1, z: 0.18 },
  }));
  markers.push(marker(2, `${topic}-pose-0-origin`, pose, { x: 0.16, y: 0.16, z: 0.16 }, { r: 1, g: 1, b: 0.2, a: 1 }));
  return { markers, errors: [], status: `${topic}: pose axes` };
}

function occupancyCells(
  message: any,
  updates: any[]
): { width: number, height: number, resolution: number, origin: any, data: number[], updated: Set<number> } {
  const info = message.info || {};
  const width = asNumber(info.width);
  const height = asNumber(info.height);
  const data = (message.data || []).slice();
  const updated = new Set();
  for (const update of updates) {
    const x0 = asNumber(update.x);
    const y0 = asNumber(update.y);
    const updateWidth = asNumber(update.width);
    const updateHeight = asNumber(update.height);
    const patch = update.data || [];
    for (let y = 0; y < updateHeight; y++) {
      for (let x = 0; x < updateWidth; x++) {
        const index = (y0 + y) * width + (x0 + x);
        if (index >= 0 && index < data.length) {
          data[index] = patch[y * updateWidth + x];
          updated.add(index);
        }
      }
    }
  }
  return {
    width,
    height,
    resolution: asNumber(info.resolution, 0.2) || 0.2,
    origin: (info.origin && info.origin.position) || { x: 0, y: 0, z: 0 },
    data,
    updated,
  };
}

function convertOccupancy(
  message: any,
  updates: any[],
  transforms: Transforms,
  rootTf: string,
  topic: string
): ConvertResult {
  const grid = occupancyCells(message, updates);
  const originPose = poseOf((message.info && message.info.origin) || IDENTITY_POSE);
  const base = worldPose(transforms, originPose, frameOf(message, rootTf), rootTf);
  if (!base) {
    return { markers: [], errors: [`${topic}: missing transform`], status: "" };
  }
  const markers: SceneMarker[] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const value = grid.data[y * grid.width + x];
      if (value == null || value <= 0) {
        continue;
      }
      const patched = grid.updated.has(y * grid.width + x);
      markers.push(
        marker(
          1,
          `${topic}-cell-${x}-${y}`,
          composePose(base, {
            position: {
              x: (x + 0.5) * grid.resolution,
              y: (y + 0.5) * grid.resolution,
              z: patched ? 0.28 : 0.08,
            },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          }),
          { x: grid.resolution * 0.92, y: grid.resolution * 0.92, z: patched ? 0.36 : 0.12 },
          patched
            ? { r: 1, g: 0.35, b: 0.02, a: 1 }
            : value >= 50
            ? { r: 0.92, g: 0.92, b: 0.94, a: 1 }
            : { r: 0.45, g: 0.48, b: 0.55, a: 1 }
        )
      );
    }
  }
  const updated = updates.length ? ` after ${updates.length} updates` : "";
  return { markers, errors: [], status: `${topic}: ${markers.length} occupancy cells${updated}` };
}

function gridFieldValue(data: Uint8Array, offset: number, type: number): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (type === 1 || type === 2) {
    return data[offset] || 0;
  }
  if (offset + 4 <= data.length) {
    return view.getFloat32(offset, true);
  }
  return data[offset] || 0;
}

function convertFoxgloveGrid(message: any, transforms: Transforms, rootTf: string, topic: string): ConvertResult {
  const frameId = frameOf(message, rootTf);
  const base = worldPose(transforms, poseOf(message.pose || IDENTITY_POSE), frameId, rootTf);
  if (!base) {
    return { markers: [], errors: [`${topic}: missing transform from ${frameId} to ${rootTf}`], status: "" };
  }
  const columns = asNumber(message.column_count);
  const cell = message.cell_size || { x: 0.2, y: 0.2 };
  const cellStride = asNumber(message.cell_stride, 1) || 1;
  const rowStride = asNumber(message.row_stride, columns * cellStride) || columns * cellStride;
  const data = bytesOf(message.data);
  const rows = rowStride > 0 ? Math.floor(data.length / rowStride) : 0;
  const field = (message.fields || [])[0] || { offset: 0, type: 1 };
  const markers: SceneMarker[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const value = gridFieldValue(
        data,
        y * rowStride + x * cellStride + asNumber(field.offset),
        asNumber(field.type, 1)
      );
      if (!value) {
        continue;
      }
      const shade = Math.max(0, Math.min(1, value > 1 ? value / 255 : value));
      markers.push(
        marker(
          1,
          `${topic}-cell-${x}-${y}`,
          composePose(base, {
            position: { x: (x + 0.5) * (cell.x || 0.2), y: (y + 0.5) * (cell.y || 0.2), z: 0.03 },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          }),
          { x: cell.x || 0.2, y: cell.y || 0.2, z: 0.05 },
          { r: 0.2 + 0.8 * shade, g: 0.7, b: 1 - shade, a: 0.9 }
        )
      );
    }
  }
  return { markers, errors: [], status: `${topic}: ${markers.length} grid cells` };
}

function convertGridMap(message: any, transforms: Transforms, rootTf: string, topic: string): ConvertResult {
  const info = message.info || {};
  const lengthX = asNumber(info.length_x, 1);
  const lengthY = asNumber(info.length_y, 1);
  const resolution = asNumber(info.resolution, 0.2) || 0.2;
  const columns = Math.max(1, Math.round(lengthX / resolution));
  const rows = Math.max(1, Math.round(lengthY / resolution));
  const layers = message.layers || [];
  const layerIndex = Math.max(0, layers.indexOf("elevation") >= 0 ? layers.indexOf("elevation") : 0);
  const values = ((message.data || [])[layerIndex] && (message.data || [])[layerIndex].data) || message.data || [];
  const base = worldPose(
    transforms,
    poseOf(info.pose || IDENTITY_POSE),
    frameOf(message, frameOf(info, rootTf)),
    rootTf
  );
  if (!base) {
    return { markers: [], errors: [`${topic}: missing transform`], status: "" };
  }
  const markers: SceneMarker[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const value = Number(values[y * columns + x] != null ? values[y * columns + x] : values[x * rows + y]) || 0;
      markers.push(
        marker(
          1,
          `${topic}-cell-${x}-${y}`,
          composePose(base, {
            position: {
              x: -lengthX / 2 + (x + 0.5) * resolution,
              y: -lengthY / 2 + (y + 0.5) * resolution,
              z: value,
            },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          }),
          { x: resolution * 0.9, y: resolution * 0.9, z: Math.max(0.04, Math.abs(value) || 0.04) },
          { r: 0.3, g: 0.8, b: 0.4, a: 0.9 }
        )
      );
    }
  }
  return { markers, errors: [], status: `${topic}: ${markers.length} grid map cells` };
}

function convertGrid(message: any, transforms: Transforms, rootTf: string, topic: string): ConvertResult {
  const frameId = frameOf(message, rootTf);
  const base = worldPose(transforms, poseOf(message.pose || IDENTITY_POSE), frameId, rootTf);
  if (!base) {
    return { markers: [], errors: [`${topic}: missing transform from ${frameId} to ${rootTf}`], status: "" };
  }
  const columns = asNumber(message.column_count || message.info?.width);
  const rows = asNumber(message.row_count || (message.info && message.info.height));
  const cell = message.cell_size || { x: message.info?.resolution || 0.2, y: message.info?.resolution || 0.2, z: 0.02 };
  const data = bytesOf(message.data);
  const markers: SceneMarker[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const value = data[y * columns + x] || 0;
      if (!value) {
        continue;
      }
      markers.push(
        marker(
          1,
          `${topic}-cell-${x}-${y}`,
          composePose(base, {
            position: { x: (x + 0.5) * (cell.x || 0.2), y: (y + 0.5) * (cell.y || 0.2), z: 0 },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          }),
          { x: cell.x || 0.2, y: cell.y || 0.2, z: 0.04 },
          { r: value / 255, g: 0.4, b: 1 - value / 255, a: 0.9 }
        )
      );
    }
  }
  return { markers, errors: [], status: `${topic}: ${markers.length} grid cells` };
}

function convertPoints(points: Vec3[], pose: Pose3, color: Color4, topic: string): ConvertResult {
  if (!points.length) {
    return { markers: [], errors: [], status: `${topic}: 0 points` };
  }
  return {
    markers: [marker(8, `${topic}-points`, pose, { x: 0.12, y: 0.12, z: 0.12 }, color, { points })],
    errors: [],
    status: `${topic}: ${points.length} points`,
  };
}

function pointCloudXYZ(message: any): Vec3[] {
  if (Array.isArray(message.points)) {
    return message.points.map((point) => ({ x: asNumber(point.x), y: asNumber(point.y), z: asNumber(point.z) }));
  }
  const fields = message.fields || [];
  const xField = fields.find((field) => field && field.name === "x");
  const yField = fields.find((field) => field && field.name === "y");
  const zField = fields.find((field) => field && field.name === "z");
  const bytes = bytesOf(message.data);
  const pointStep = asNumber(message.point_step);
  if (!xField || !yField || !zField || !bytes.length || pointStep <= 0) {
    return [];
  }
  const count = Math.max(0, asNumber(message.width) * (asNumber(message.height, 1) || 1));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = !message.is_bigendian;
  const points = [];
  for (let i = 0; i < count; i++) {
    const base = i * pointStep;
    points.push({
      x: view.getFloat32(base + asNumber(xField.offset), little),
      y: view.getFloat32(base + asNumber(yField.offset), little),
      z: view.getFloat32(base + asNumber(zField.offset), little),
    });
  }
  return points;
}

function convertLaser(message: any, pose: Pose3, topic: string): ConvertResult {
  const points = [];
  const ranges = message.ranges || [];
  const angleMin = asNumber(message.angle_min);
  const angleInc = asNumber(message.angle_increment);
  for (let i = 0; i < ranges.length; i++) {
    const range = Number(ranges[i]);
    if (!Number.isFinite(range)) {
      continue;
    }
    const angle = angleMin + i * angleInc;
    points.push({ x: range * Math.cos(angle), y: range * Math.sin(angle), z: 0 });
  }
  return convertPoints(points, pose, { r: 1, g: 0.3, b: 0.2, a: 1 }, topic);
}

function convertPoses(
  message: any,
  datatype: string,
  transforms: Transforms,
  rootTf: string,
  topic: string
): ConvertResult {
  const frameId = frameOf(message, rootTf);
  const markers: SceneMarker[] = [];
  const addPose = (poseValue: any, index: number) => {
    const pose = worldPose(transforms, poseOf(poseValue), frameId, rootTf);
    if (pose) {
      markers.push(
        marker(0, `${topic}-pose-${index}`, pose, { x: 1.1, y: 0.12, z: 0.12 }, { r: 0.2, g: 0.8, b: 1, a: 1 })
      );
    }
  };
  if (datatype.includes("PoseArray") || datatype.includes("PosesInFrame")) {
    (message.poses || []).forEach((item, index) => addPose(item, index));
  } else if (datatype.includes("Odometry")) {
    addPose(message.pose?.pose || message.pose, 0);
  } else {
    addPose(message.pose || message, 0);
  }
  return { markers, errors: [], status: `${topic}: ${markers.length} poses` };
}

function cameraIntrinsics(
  info: any
): { fx: number, fy: number, cx: number, cy: number, width: number, height: number } {
  const k = info?.K || info?.k || [];
  return {
    fx: asNumber(k[0], 1) || 1,
    fy: asNumber(k[4], 1) || 1,
    cx: asNumber(k[2]),
    cy: asNumber(k[5]),
    width: asNumber(info?.width, 1) || 1,
    height: asNumber(info?.height, 1) || 1,
  };
}

function rgbFromImage(message: any): ?{ width: number, height: number, rgba: Uint8ClampedArray } {
  const width = asNumber(message.width);
  const height = asNumber(message.height);
  if (!width || !height) {
    return null;
  }
  const data = bytesOf(message.data);
  const encoding = String(message.encoding || "rgb8");
  if (!data.length) {
    return null;
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  if (encoding === "rgb8" || encoding === "bgr8") {
    for (let i = 0; i < width * height; i++) {
      const src = i * 3;
      rgba[i * 4] = encoding === "bgr8" ? data[src + 2] : data[src];
      rgba[i * 4 + 1] = data[src + 1];
      rgba[i * 4 + 2] = encoding === "bgr8" ? data[src] : data[src + 2];
      rgba[i * 4 + 3] = 255;
    }
    return { width, height, rgba };
  }
  if (encoding === "mono8" || encoding === "8UC1") {
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = data[i];
      rgba[i * 4 + 1] = data[i];
      rgba[i * 4 + 2] = data[i];
      rgba[i * 4 + 3] = 255;
    }
    return { width, height, rgba };
  }
  if (encoding === "32FC1" || encoding === "16UC1" || encoding === "mono16") {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0; i < width * height; i++) {
      const depth = encoding === "32FC1" ? view.getFloat32(i * 4, true) : view.getUint16(i * 2, true) / 1000;
      const shade = Math.max(0, Math.min(255, Math.round(depth * 80)));
      rgba[i * 4] = shade;
      rgba[i * 4 + 1] = shade;
      rgba[i * 4 + 2] = 255 - shade;
      rgba[i * 4 + 3] = 255;
    }
    return { width, height, rgba };
  }
  return null;
}

function convertCameraImage(
  message: any,
  info: any,
  transforms: Transforms,
  rootTf: string,
  topic: string,
  distance: number,
  renderMode?: string,
  projectionFrame?: string
): ConvertResult {
  const image = rgbFromImage(message);
  if (!image) {
    return { markers: [], errors: [`${topic}: unsupported image encoding ${message.encoding || ""}`], status: "" };
  }
  const frameId = frameOf(message, frameOf(info, rootTf));
  const pose = worldPose(transforms, IDENTITY_POSE, frameId, rootTf);
  if (!pose) {
    return { markers: [], errors: [`${topic}: missing transform from ${frameId} to ${rootTf}`], status: "" };
  }
  const cam = cameraIntrinsics(
    info || {
      width: image.width,
      height: image.height,
      K: [image.width, 0, image.width / 2, 0, image.height, image.height / 2, 0, 0, 1],
    }
  );
  if (renderMode === "depth") {
    const depthPoints = [];
    const depthColors = [];
    const encoding = String(message.encoding || "");
    const data = bytesOf(message.data);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let v = 0; v < image.height; v += 1) {
      for (let u = 0; u < image.width; u += 1) {
        const index = v * image.width + u;
        let depth = 0;
        if (encoding === "32FC1" && index * 4 + 4 <= data.length) {
          depth = view.getFloat32(index * 4, true);
        } else if ((encoding === "16UC1" || encoding === "mono16") && index * 2 + 2 <= data.length) {
          depth = view.getUint16(index * 2, true) * 0.001;
        } else {
          depth = (image.rgba[index * 4] / 255) * distance;
        }
        if (!(depth > 0)) {
          continue;
        }
        depthPoints.push(
          applyPose(pose, {
            x: ((u - cam.cx) / cam.fx) * depth,
            y: ((v - cam.cy) / cam.fy) * depth,
            z: depth,
          })
        );
        depthColors.push({
          r: image.rgba[index * 4] / 255,
          g: image.rgba[index * 4 + 1] / 255,
          b: image.rgba[index * 4 + 2] / 255,
          a: 1,
        });
      }
    }
    return {
      markers: [
        marker(
          8,
          `${topic}-depth`,
          IDENTITY_POSE,
          { x: 0.08, y: 0.08, z: 0.08 },
          { r: 1, g: 1, b: 1, a: 1 },
          { points: depthPoints, colors: depthColors }
        ),
      ],
      errors: [],
      status: `${topic}: depth map ${depthPoints.length} points`,
    };
  }
  const stepX = Math.max(1, Math.ceil(image.width / 32));
  const stepY = Math.max(1, Math.ceil(image.height / 24));
  const points = [];
  const colors = [];
  const planePose =
    renderMode === "plane" && projectionFrame ? worldPose(transforms, IDENTITY_POSE, projectionFrame, rootTf) : null;
  for (let v = 0; v < image.height; v += stepY) {
    for (let u = 0; u < image.width; u += stepX) {
      const u1 = Math.min(image.width, u + stepX);
      const v1 = Math.min(image.height, v + stepY);
      const corners = [[u, v], [u1, v], [u1, v1], [u, v1]].map(([px, py]) => {
        const cameraPoint = {
          x: ((px - cam.cx) / cam.fx) * distance,
          y: ((py - cam.cy) / cam.fy) * distance,
          z: distance,
        };
        const world = applyPose(pose, cameraPoint);
        if (!planePose) {
          return world;
        }
        const origin = pose.position;
        const direction = { x: world.x - origin.x, y: world.y - origin.y, z: world.z - origin.z };
        // Project onto the projection frame's XY plane: origin plus the frame Z axis as the normal.
        const normal = rotatePoint(planePose.orientation, { x: 0, y: 0, z: 1 });
        const denom = direction.x * normal.x + direction.y * normal.y + direction.z * normal.z;
        if (Math.abs(denom) < 1e-6) {
          return world;
        }
        const planePoint = planePose.position;
        const t =
          ((planePoint.x - origin.x) * normal.x +
            (planePoint.y - origin.y) * normal.y +
            (planePoint.z - origin.z) * normal.z) /
          denom;
        if (!(t > 0.05) || t > 40) {
          return null;
        }
        return {
          x: origin.x + direction.x * t,
          y: origin.y + direction.y * t,
          z: origin.z + direction.z * t,
        };
      });
      if (corners.some((corner) => !corner)) {
        continue;
      }
      const index = (Math.min(image.height - 1, v) * image.width + Math.min(image.width - 1, u)) * 4;
      const color = {
        r: image.rgba[index] / 255,
        g: image.rgba[index + 1] / 255,
        b: image.rgba[index + 2] / 255,
        a: 1,
      };
      // Draw both windings so the projected image stays visible from either side of the plane.
      points.push(
        corners[0],
        corners[1],
        corners[2],
        corners[0],
        corners[2],
        corners[3],
        corners[0],
        corners[2],
        corners[1],
        corners[0],
        corners[3],
        corners[2]
      );
      for (let i = 0; i < 12; i++) {
        colors.push(color);
      }
    }
  }
  return {
    markers: [
      marker(11, `${topic}-image`, IDENTITY_POSE, { x: 1, y: 1, z: 1 }, { r: 1, g: 1, b: 1, a: 1 }, { points, colors }),
    ],
    errors: [],
    status:
      renderMode === "plane"
        ? `${topic}: plane projection ${image.width}x${image.height}`
        : `${topic}: camera image ${image.width}x${image.height}`,
  };
}

export function collectMeshUrls(messages: Array<{| datatype: string, message: any |}>): string[] {
  const urls = new Set<string>();
  for (const item of messages) {
    const message = parseMessage(item.message);
    if (MARKER_DATATYPES.has(item.datatype)) {
      const markers = Array.isArray(message.markers) ? message.markers : [message];
      for (const markerItem of markers) {
        if (markerItem && markerItem.mesh_resource) {
          urls.add(resolvedAssetUrl(markerItem.mesh_resource));
        }
      }
    } else if (SCENE_DATATYPES.has(item.datatype)) {
      const entities = Array.isArray(message.entities) ? message.entities : [message];
      for (const entity of entities) {
        for (const model of (entity && entity.models) || []) {
          if (model && model.url) {
            urls.add(resolvedAssetUrl(model.url));
          }
        }
      }
    }
  }
  return [...urls].filter(Boolean);
}

export function convertTopicMessage({
  topic,
  datatype,
  message,
  transforms,
  rootTf,
  meshes,
  meshUpAxis,
  ignoreColladaUpAxis,
  cameraInfo,
  imageDistance,
  labelScale,
  imageRenderMode,
  projectionFrame,
  occupancyUpdates,
  decodedImage,
}: {
  topic: string,
  datatype: string,
  message: any,
  transforms: Transforms,
  rootTf: string,
  meshes: { [string]: LoadedMesh },
  meshUpAxis: "y" | "z",
  ignoreColladaUpAxis: boolean,
  cameraInfo?: any,
  imageDistance?: number,
  labelScale?: number,
  imageRenderMode?: string,
  projectionFrame?: string,
  occupancyUpdates?: any[],
  decodedImage?: any,
}): ConvertResult {
  const parsed = parseMessage(message);
  if (!parsed) {
    return { markers: [], errors: [], status: "" };
  }
  if (SCENE_DATATYPES.has(datatype)) {
    const entities = Array.isArray(parsed.entities) ? parsed.entities : [parsed];
    return entities.reduce(
      (merged, entity) => {
        const next = convertSceneEntity(
          entity,
          transforms,
          rootTf,
          meshes,
          meshUpAxis,
          ignoreColladaUpAxis,
          topic,
          labelScale == null ? 1 : labelScale
        );
        return {
          markers: merged.markers.concat(next.markers),
          errors: merged.errors.concat(next.errors),
          status: [merged.status, next.status].filter(Boolean).join(" · "),
        };
      },
      { markers: [], errors: [], status: "" }
    );
  }
  if (MARKER_DATATYPES.has(datatype)) {
    return convertMarkerMeshes(parsed, transforms, rootTf, meshes, meshUpAxis, ignoreColladaUpAxis, topic);
  }
  if (VOXEL_DATATYPES.has(datatype)) {
    return convertVoxel(parsed, datatype, transforms, rootTf, topic);
  }
  if (datatype.includes("GridMap")) {
    return convertGridMap(parsed, transforms, rootTf, topic);
  }
  if (datatype.includes("foxglove") && datatype.includes("Grid")) {
    return convertFoxgloveGrid(parsed, transforms, rootTf, topic);
  }
  if (GRID_DATATYPES.has(datatype)) {
    return convertGrid(parsed, transforms, rootTf, topic);
  }
  if (OCCUPANCY_DATATYPES.has(datatype)) {
    return convertOccupancy(parsed, occupancyUpdates || [], transforms, rootTf, topic);
  }
  if (OCCUPANCY_UPDATE_DATATYPES.has(datatype)) {
    return { markers: [], errors: [], status: "" };
  }
  if (PATH_DATATYPES.has(datatype)) {
    return convertPath(parsed, transforms, rootTf, topic);
  }
  if (POSE_STAMPED_DATATYPES.has(datatype)) {
    return convertPoseStamped(parsed, transforms, rootTf, topic);
  }
  if (VELODYNE_DATATYPES.has(datatype)) {
    const pose = worldPose(transforms, IDENTITY_POSE, frameOf(parsed, rootTf), rootTf);
    if (!pose) {
      return { markers: [], errors: [`${topic}: missing transform`], status: "" };
    }
    const points = decodeVelodyneScan(parsed);
    return convertPoints(points, pose, { r: 1, g: 0.55, b: 0.15, a: 1 }, topic);
  }
  if (COMPRESSED_POINT_DATATYPES.has(datatype)) {
    try {
      const decoded = decodeCompressedPointCloud(parsed);
      const pose = worldPose(
        transforms,
        poseOf(parsed.pose || IDENTITY_POSE),
        decoded.frameId || frameOf(parsed, rootTf),
        rootTf
      );
      if (!pose) {
        return { markers: [], errors: [`${topic}: missing transform`], status: "" };
      }
      return convertPoints(decoded.points, pose, { r: 0.2, g: 1, b: 0.7, a: 1 }, topic);
    } catch (error) {
      return { markers: [], errors: [error.message || String(error)], status: "" };
    }
  }
  if (FOXGLOVE_POINT_DATATYPES.has(datatype)) {
    const pose = worldPose(transforms, poseOf(parsed.pose || IDENTITY_POSE), frameOf(parsed, rootTf), rootTf);
    if (!pose) {
      return { markers: [], errors: [`${topic}: missing transform`], status: "" };
    }
    return convertPoints(pointCloudXYZ(parsed), pose, { r: 0.2, g: 0.9, b: 1, a: 1 }, topic);
  }
  if (FOXGLOVE_LASER_DATATYPES.has(datatype)) {
    const pose = worldPose(transforms, poseOf(parsed.pose || IDENTITY_POSE), frameOf(parsed, rootTf), rootTf);
    if (!pose) {
      return { markers: [], errors: [`${topic}: missing transform`], status: "" };
    }
    return convertLaser(parsed, pose, topic);
  }
  if (POSE_EXTRA_DATATYPES.has(datatype)) {
    return convertPoses(parsed, datatype, transforms, rootTf, topic);
  }
  if (IMAGE_DATATYPES.has(datatype) || VIDEO_DATATYPES.has(datatype)) {
    if (decodedImage && decodedImage.decodeError) {
      return { markers: [], errors: [`${topic}: ${decodedImage.decodeError}`], status: "" };
    }
    if (VIDEO_DATATYPES.has(datatype) && !decodedImage) {
      return { markers: [], errors: [], status: `${topic}: waiting for video frame` };
    }
    const imageMessage = decodedImage || parsed;
    return convertCameraImage(
      imageMessage,
      cameraInfo ? parseMessage(cameraInfo) : null,
      transforms,
      rootTf,
      topic,
      imageDistance || 2,
      imageRenderMode,
      projectionFrame
    );
  }
  if (LOCATION_DATATYPES.has(datatype) || CAMERA_INFO_DATATYPES.has(datatype)) {
    return { markers: [], errors: [], status: "" };
  }
  return { markers: [], errors: [], status: "" };
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Vec3 } from "./cameraProjection";

export type MeshTriangle = [Vec3, Vec3, Vec3];

export type LoadedMesh = {|
  triangles: MeshTriangle[],
  color: ?string,
  upAxis: ?"x" | "y" | "z",
  format: string,
|};

function vec(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

function decodeText(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(bytes);
  }
  let text = "";
  for (let i = 0; i < bytes.length; i++) {
    text += String.fromCharCode(bytes[i]);
  }
  return text;
}

function extensionOf(name: string): string {
  const clean = name.split("?")[0].toLowerCase();
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot + 1) : "";
}

export function convertUpAxis(point: Vec3, upAxis: "x" | "y" | "z"): Vec3 {
  if (upAxis === "y") {
    return { x: point.x, y: -point.z, z: point.y };
  }
  if (upAxis === "x") {
    return { x: -point.z, y: point.y, z: point.x };
  }
  return point;
}

function parseStl(bytes: Uint8Array): LoadedMesh {
  const text = decodeText(bytes);
  const triangles: MeshTriangle[] = [];
  if (text.includes("facet") && text.includes("vertex")) {
    const matches = text.match(/vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/g) || [];
    const verts = matches.map((line) => {
      const parts = line.trim().split(/\s+/);
      return vec(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    });
    for (let i = 0; i + 2 < verts.length; i += 3) {
      triangles.push([verts[i], verts[i + 1], verts[i + 2]]);
    }
  } else if (bytes.length >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(80, true);
    let offset = 84;
    for (let i = 0; i < count && offset + 50 <= bytes.length; i++) {
      const tri = [];
      offset += 12;
      for (let v = 0; v < 3; v++) {
        tri.push(
          vec(view.getFloat32(offset, true), view.getFloat32(offset + 4, true), view.getFloat32(offset + 8, true))
        );
        offset += 12;
      }
      offset += 2;
      triangles.push([tri[0], tri[1], tri[2]]);
    }
  }
  return { triangles, color: null, upAxis: null, format: "stl" };
}

function parseObj(bytes: Uint8Array): LoadedMesh {
  const lines = decodeText(bytes).split(/\r?\n/);
  const verts: Vec3[] = [];
  const triangles: MeshTriangle[] = [];
  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === "v" && parts.length >= 4) {
      verts.push(vec(Number(parts[1]), Number(parts[2]), Number(parts[3])));
    } else if (parts[0] === "f" && parts.length >= 4) {
      const idx = parts.slice(1).map((token) => {
        const raw = Number(token.split("/")[0]);
        return raw < 0 ? verts.length + raw : raw - 1;
      });
      for (let i = 1; i + 1 < idx.length; i++) {
        if (verts[idx[0]] && verts[idx[i]] && verts[idx[i + 1]]) {
          triangles.push([verts[idx[0]], verts[idx[i]], verts[idx[i + 1]]]);
        }
      }
    }
  }
  return { triangles, color: null, upAxis: null, format: "obj" };
}

function parseCollada(bytes: Uint8Array): LoadedMesh {
  const text = decodeText(bytes);
  const upMatch = text.match(/<up_axis>\s*([XYZ])_UP\s*<\/up_axis>/i);
  const upAxis = upMatch ? ((upMatch[1].toLowerCase(): any): "x" | "y" | "z") : "y";
  const arrayMatch = text.match(/<float_array\b[^>]*>([\s\S]*?)<\/float_array>/i);
  const indexMatch = text.match(/<p>([\s\S]*?)<\/p>/i);
  const triangles: MeshTriangle[] = [];
  if (arrayMatch && indexMatch) {
    const nums = arrayMatch[1]
      .trim()
      .split(/\s+/)
      .map(Number);
    const verts: Vec3[] = [];
    for (let i = 0; i + 2 < nums.length; i += 3) {
      verts.push(vec(nums[i], nums[i + 1], nums[i + 2]));
    }
    const indices = indexMatch[1]
      .trim()
      .split(/\s+/)
      .map(Number);
    for (let i = 0; i + 2 < indices.length; i += 3) {
      if (verts[indices[i]] && verts[indices[i + 1]] && verts[indices[i + 2]]) {
        triangles.push([verts[indices[i]], verts[indices[i + 1]], verts[indices[i + 2]]]);
      }
    }
  }
  return { triangles, color: null, upAxis, format: "dae" };
}

function readAccessor(json: any, blob: Uint8Array, accessorIndex: number): number[] {
  const accessor = json.accessors[accessorIndex];
  const view = json.bufferViews[accessor.bufferView];
  const byteOffset = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const componentType = accessor.componentType;
  const comps = accessor.type === "VEC3" ? 3 : accessor.type === "VEC2" ? 2 : 1;
  const size = componentType === 5126 ? 4 : componentType === 5125 ? 4 : componentType === 5123 ? 2 : 1;
  const stride = view.byteStride || comps * size;
  const data = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const out = [];
  for (let i = 0; i < accessor.count; i++) {
    const base = byteOffset + i * stride;
    for (let c = 0; c < comps; c++) {
      const at = base + c * size;
      if (componentType === 5126) {
        out.push(data.getFloat32(at, true));
      } else if (componentType === 5125) {
        out.push(data.getUint32(at, true));
      } else if (componentType === 5123) {
        out.push(data.getUint16(at, true));
      } else {
        out.push(data.getUint8(at));
      }
    }
  }
  return out;
}

function parseGltfJson(json: any, blob: Uint8Array): LoadedMesh {
  const triangles: MeshTriangle[] = [];
  let color = null;
  const material = json.materials && json.materials[0] && json.materials[0].pbrMetallicRoughness;
  if (material && material.baseColorFactor) {
    const [r, g, b, a] = material.baseColorFactor;
    color = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a == null ? 1 : a})`;
  }
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      if (primitive.attributes == null || primitive.attributes.POSITION == null) {
        continue;
      }
      const positions = readAccessor(json, blob, primitive.attributes.POSITION);
      const indices =
        primitive.indices == null
          ? positions.map((_, index) => Math.floor(index / 3)).filter((_, index) => index % 3 === 0)
          : readAccessor(json, blob, primitive.indices);
      const count = primitive.indices == null ? Math.floor(positions.length / 9) : Math.floor(indices.length / 3);
      if (primitive.indices == null) {
        for (let i = 0; i < count; i++) {
          const base = i * 9;
          triangles.push([
            vec(positions[base], positions[base + 1], positions[base + 2]),
            vec(positions[base + 3], positions[base + 4], positions[base + 5]),
            vec(positions[base + 6], positions[base + 7], positions[base + 8]),
          ]);
        }
      } else {
        for (let i = 0; i + 2 < indices.length; i += 3) {
          const tri = [indices[i], indices[i + 1], indices[i + 2]].map((index) =>
            vec(positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2])
          );
          triangles.push([tri[0], tri[1], tri[2]]);
        }
      }
    }
  }
  return { triangles, color, upAxis: "y", format: "gltf" };
}

function parseGlb(bytes: Uint8Array): LoadedMesh {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error("Not a GLB file");
  }
  let offset = 12;
  let json = null;
  let blob = new Uint8Array();
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const chunk = bytes.subarray(start, start + length);
    if (type === 0x4e4f534a) {
      json = JSON.parse(decodeText(chunk));
    } else if (type === 0x004e4942) {
      blob = chunk;
    }
    offset = start + length;
  }
  if (!json) {
    throw new Error("GLB is missing a JSON chunk");
  }
  return parseGltfJson(json, blob);
}

function sniffFormat(bytes: Uint8Array, name: string): string {
  const ext = extensionOf(name);
  if (ext) {
    return ext;
  }
  if (bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) {
    return "glb";
  }
  const text = decodeText(bytes.subarray(0, Math.min(bytes.length, 256))).trim();
  if (text.startsWith("solid") || text.includes("facet")) {
    return "stl";
  }
  if (text.includes("<COLLADA") || text.includes("<collada")) {
    return "dae";
  }
  if (text.startsWith("{") && text.includes('"asset"')) {
    return "gltf";
  }
  if (/(^|\n)v\s+/.test(text) && /(^|\n)f\s+/.test(decodeText(bytes))) {
    return "obj";
  }
  return ext;
}

export function parseMeshBytes(bytes: Uint8Array, name: string): LoadedMesh {
  const ext = sniffFormat(bytes, name);
  if (ext === "stl") {
    return parseStl(bytes);
  }
  if (ext === "obj") {
    return parseObj(bytes);
  }
  if (ext === "dae") {
    return parseCollada(bytes);
  }
  if (ext === "glb") {
    return parseGlb(bytes);
  }
  if (ext === "gltf") {
    const json = JSON.parse(decodeText(bytes));
    const buffer = json.buffers && json.buffers[0];
    if (!buffer || !buffer.uri || !String(buffer.uri).startsWith("data:")) {
      throw new Error("Only embedded glTF buffers are supported");
    }
    const comma = String(buffer.uri).indexOf(",");
    const binary = typeof atob === "function" ? atob(String(buffer.uri).slice(comma + 1)) : "";
    const blob = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      blob[i] = binary.charCodeAt(i);
    }
    return parseGltfJson(json, blob);
  }
  throw new Error(`Unsupported mesh format: ${name}`);
}

export function meshUpAxisFor(mesh: LoadedMesh, meshUpAxis: "y" | "z", ignoreColladaUpAxis: boolean): "x" | "y" | "z" {
  if (mesh.format === "gltf") {
    return "y";
  }
  if (mesh.format === "dae" && !ignoreColladaUpAxis && mesh.upAxis) {
    return mesh.upAxis;
  }
  return meshUpAxis;
}

const meshCache: { [string]: Promise<LoadedMesh> | LoadedMesh } = {};

export function getCachedMesh(url: string): ?LoadedMesh {
  const cached = meshCache[url];
  return cached && cached.triangles ? ((cached: any): LoadedMesh) : null;
}

export function loadMeshUrl(url: string, name?: string): Promise<LoadedMesh> {
  const cached = meshCache[url];
  if (cached && cached.triangles) {
    return Promise.resolve(((cached: any): LoadedMesh));
  }
  if (cached && typeof cached.then === "function") {
    return ((cached: any): Promise<LoadedMesh>);
  }
  const resolved = require("webviz-core/src/panels/ThreeDimensionalViz/packageUrl").resolvedAssetUrl(url);
  const needsAssetFetch =
    (url.startsWith("package://") || url.startsWith("file://")) &&
    (resolved === url || resolved.startsWith("package://") || resolved.startsWith("file://"));
  const pending = (needsAssetFetch
    ? require("webviz-core/src/players/assetFetch")
        .fetchAssetBytes(url)
        .then((bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
    : fetch(needsAssetFetch ? url : resolved).then((response) => {
        if (!response.ok) {
          throw new Error(`Failed to load mesh ${url}: ${response.status}`);
        }
        return response.arrayBuffer();
      })
  ).then((buffer) => {
    const mesh = parseMeshBytes(new Uint8Array(buffer), name || url);
    meshCache[url] = mesh;
    return mesh;
  });
  meshCache[url] = pending;
  return pending;
}

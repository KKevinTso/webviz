// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type UrdfOrigin = {|
  xyz: [number, number, number],
  rpy: [number, number, number],
|};

export type UrdfColor = {| r: number, g: number, b: number, a: number |};

export type UrdfGeometry =
  | {| type: "box", size: [number, number, number] |}
  | {| type: "cylinder", radius: number, length: number |}
  | {| type: "sphere", radius: number |}
  | {| type: "mesh", filename: string, scale: [number, number, number] |};

export type UrdfVisual = {|
  origin: UrdfOrigin,
  geometry: UrdfGeometry,
  color: UrdfColor,
|};

export type UrdfLink = {|
  name: string,
  visuals: UrdfVisual[],
  collisions: UrdfVisual[],
|};

export type UrdfJoint = {|
  name: string,
  type: string,
  parent: string,
  child: string,
  origin: UrdfOrigin,
  axis: [number, number, number],
|};

export type UrdfModel = {|
  name: string,
  links: UrdfLink[],
  joints: UrdfJoint[],
  rootLink: string,
|};

const DEFAULT_ORIGIN: UrdfOrigin = { xyz: [0, 0, 0], rpy: [0, 0, 0] };
const DEFAULT_COLOR: UrdfColor = { r: 0.7, g: 0.7, b: 0.7, a: 1 };

function parseFloats(text: ?string, count: number, fallback: number[]): number[] {
  if (!text) {
    return fallback.slice(0, count);
  }
  const values = text
    .trim()
    .split(/\s+/)
    .map(Number);
  if (values.length < count || values.some((value) => !Number.isFinite(value))) {
    return fallback.slice(0, count);
  }
  return values.slice(0, count);
}

function parseOrigin(node: ?Element): UrdfOrigin {
  if (!node) {
    return DEFAULT_ORIGIN;
  }
  return {
    xyz: (parseFloats(node.getAttribute("xyz"), 3, [0, 0, 0]): [number, number, number]),
    rpy: (parseFloats(node.getAttribute("rpy"), 3, [0, 0, 0]): [number, number, number]),
  };
}

function firstChild(node: Element, tag: string): ?Element {
  const children = node.getElementsByTagName(tag);
  return children.length ? children[0] : null;
}

function parseColor(visual: Element, materialsByName: { [string]: UrdfColor }): UrdfColor {
  const material = firstChild(visual, "material");
  if (!material) {
    return DEFAULT_COLOR;
  }
  const colorNode = firstChild(material, "color");
  if (colorNode) {
    const rgba = parseFloats(colorNode.getAttribute("rgba"), 4, [0.7, 0.7, 0.7, 1]);
    return { r: rgba[0], g: rgba[1], b: rgba[2], a: rgba[3] };
  }
  const name = material.getAttribute("name");
  if (name && materialsByName[name]) {
    return materialsByName[name];
  }
  return DEFAULT_COLOR;
}

function parseGeometry(visual: Element): ?UrdfGeometry {
  const geometry = firstChild(visual, "geometry");
  if (!geometry) {
    return null;
  }
  const box = firstChild(geometry, "box");
  if (box) {
    return { type: "box", size: (parseFloats(box.getAttribute("size"), 3, [1, 1, 1]): [number, number, number]) };
  }
  const cylinder = firstChild(geometry, "cylinder");
  if (cylinder) {
    return {
      type: "cylinder",
      radius: Number(cylinder.getAttribute("radius") || 0.5),
      length: Number(cylinder.getAttribute("length") || 1),
    };
  }
  const sphere = firstChild(geometry, "sphere");
  if (sphere) {
    return { type: "sphere", radius: Number(sphere.getAttribute("radius") || 0.5) };
  }
  const mesh = firstChild(geometry, "mesh");
  if (mesh) {
    return {
      type: "mesh",
      filename: mesh.getAttribute("filename") || "",
      scale: (parseFloats(mesh.getAttribute("scale"), 3, [1, 1, 1]): [number, number, number]),
    };
  }
  return null;
}

export default function parseUrdfModel(urdfXml: string): UrdfModel {
  const doc = new DOMParser().parseFromString(urdfXml, "text/xml");
  const parserError = doc.getElementsByTagName("parsererror")[0];
  if (parserError) {
    throw new Error("URDF XML could not be parsed");
  }
  const robot = doc.getElementsByTagName("robot")[0];
  if (!robot) {
    throw new Error("URDF is missing a <robot> root");
  }

  const materialsByName: { [string]: UrdfColor } = {};
  const materialNodes = robot.getElementsByTagName("material");
  for (let i = 0; i < materialNodes.length; i++) {
    const material = materialNodes[i];
    if (material.parentNode && material.parentNode.nodeName === "visual") {
      continue;
    }
    const name = material.getAttribute("name");
    const colorNode = firstChild(material, "color");
    if (name && colorNode) {
      const rgba = parseFloats(colorNode.getAttribute("rgba"), 4, [0.7, 0.7, 0.7, 1]);
      materialsByName[name] = { r: rgba[0], g: rgba[1], b: rgba[2], a: rgba[3] };
    }
  }

  const links: UrdfLink[] = [];
  const linkNodes = robot.getElementsByTagName("link");
  for (let i = 0; i < linkNodes.length; i++) {
    const linkNode = linkNodes[i];
    const name = linkNode.getAttribute("name");
    if (!name) {
      continue;
    }
    const visuals: UrdfVisual[] = [];
    const visualNodes = linkNode.getElementsByTagName("visual");
    for (let v = 0; v < visualNodes.length; v++) {
      const visualNode = visualNodes[v];
      const geometry = parseGeometry(visualNode);
      if (!geometry) {
        continue;
      }
      visuals.push({
        origin: parseOrigin(firstChild(visualNode, "origin")),
        geometry,
        color: parseColor(visualNode, materialsByName),
      });
    }
    const collisions: UrdfVisual[] = [];
    const collisionNodes = linkNode.getElementsByTagName("collision");
    for (let c = 0; c < collisionNodes.length; c++) {
      const collisionNode = collisionNodes[c];
      const geometry = parseGeometry(collisionNode);
      if (!geometry) {
        continue;
      }
      collisions.push({
        origin: parseOrigin(firstChild(collisionNode, "origin")),
        geometry,
        color: { r: 0.2, g: 0.8, b: 0.3, a: 0.45 },
      });
    }
    if (!visuals.length) {
      visuals.push(...collisions);
    }
    links.push({ name, visuals, collisions });
  }

  const joints: UrdfJoint[] = [];
  const childLinks = new Set<string>();
  const jointNodes = robot.getElementsByTagName("joint");
  for (let i = 0; i < jointNodes.length; i++) {
    const jointNode = jointNodes[i];
    const parentNode = firstChild(jointNode, "parent");
    const childNode = firstChild(jointNode, "child");
    const parent = parentNode && parentNode.getAttribute("link");
    const child = childNode && childNode.getAttribute("link");
    if (!parent || !child) {
      continue;
    }
    childLinks.add(child);
    const axisNode = firstChild(jointNode, "axis");
    joints.push({
      name: jointNode.getAttribute("name") || `${parent}_to_${child}`,
      type: jointNode.getAttribute("type") || "fixed",
      parent,
      child,
      origin: parseOrigin(firstChild(jointNode, "origin")),
      axis: (parseFloats(axisNode && axisNode.getAttribute("xyz"), 3, [1, 0, 0]): [number, number, number]),
    });
  }

  const rootLink = (links.find((link) => !childLinks.has(link.name)) || links[0] || { name: "base_link" }).name;
  return {
    name: robot.getAttribute("name") || "robot",
    links,
    joints,
    rootLink,
  };
}

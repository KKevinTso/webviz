// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mat4, quat, vec3 } from "gl-matrix";

import parseUrdfModel, { type UrdfModel, type UrdfOrigin, type UrdfVisual } from "./parseUrdfModel";
import { convertUpAxis, meshUpAxisFor, type LoadedMesh } from "webviz-core/src/panels/ImageView/meshLoad";
import { applyPose } from "webviz-core/src/panels/ThreeDimensionalViz/foxglove3d/geometry";
import { browserAssetError, resolvedAssetUrl } from "webviz-core/src/panels/ThreeDimensionalViz/packageUrl";
import Transforms, { type TransformElement } from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import type { Pose } from "webviz-core/src/types/Messages";
import { emptyPose } from "webviz-core/src/util/Pose";
import { quaternionFromRpy } from "webviz-core/src/util/quaternionFromEuler";

export type CustomLayerMarker = {|
  type: number,
  id: string,
  pose: Pose,
  scale: {| x: number, y: number, z: number |},
  color: {| r: number, g: number, b: number, a: number |},
  points?: Array<{| x: number, y: number, z: number |}>,
  colors?: Array<{| r: number, g: number, b: number, a: number |}>,
  text?: string,
|};

export type GltfInstance = {|
  id: string,
  url: string,
  pose: Pose,
  scale: {| x: number, y: number, z: number |},
|};

export type CustomLayerScene = {|
  markers: CustomLayerMarker[],
  gltfInstances: GltfInstance[],
  transforms: TransformElement[],
  errors: string[],
  status: string,
|};

const IDENTITY_POSE: Pose = emptyPose();

function originToPose(origin: UrdfOrigin): Pose {
  return {
    position: { x: origin.xyz[0], y: origin.xyz[1], z: origin.xyz[2] },
    orientation: quaternionFromRpy({ roll: origin.rpy[0], pitch: origin.rpy[1], yaw: origin.rpy[2] }),
  };
}

function poseToMatrix(pose: Pose): mat4 {
  return mat4.fromRotationTranslation(
    mat4.create(),
    [pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w],
    [pose.position.x, pose.position.y, pose.position.z]
  );
}

function matrixToPose(matrix: mat4): Pose {
  const translation = vec3.create();
  const rotation = quat.create();
  mat4.getTranslation(translation, matrix);
  mat4.getRotation(rotation, matrix);
  return {
    position: { x: translation[0], y: translation[1], z: translation[2] },
    orientation: { x: rotation[0], y: rotation[1], z: rotation[2], w: rotation[3] },
  };
}

function multiplyPose(parent: Pose, child: Pose): Pose {
  const out = mat4.create();
  mat4.multiply(out, poseToMatrix(parent), poseToMatrix(child));
  return matrixToPose(out);
}

function axisAnglePose(axis: [number, number, number], angle: number): Pose {
  const rotation = quat.create();
  quat.setAxisAngle(rotation, axis, angle);
  return {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: rotation[0], y: rotation[1], z: rotation[2], w: rotation[3] },
  };
}

export function urdfJointTransforms(
  model: UrdfModel,
  jointPositions: { [string]: number } = {},
  framePrefix: string = ""
): TransformElement[] {
  return model.joints.map((joint) => {
    let pose = originToPose(joint.origin);
    const position = jointPositions[joint.name] || 0;
    if (joint.type === "revolute" || joint.type === "continuous") {
      pose = multiplyPose(pose, axisAnglePose(joint.axis, position));
    } else if (joint.type === "prismatic") {
      pose = multiplyPose(pose, {
        position: { x: joint.axis[0] * position, y: joint.axis[1] * position, z: joint.axis[2] * position },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      });
    }
    return {
      parentFrame: `${framePrefix}${joint.parent}`,
      childFrame: `${framePrefix}${joint.child}`,
      pose,
    };
  });
}

function transformPose(transforms: Transforms, pose: Pose, frameId: string, rootTf: string): ?Pose {
  const output = emptyPose();
  return transforms.apply(output, pose, frameId, rootTf);
}

function meshPoints(
  mesh: LoadedMesh,
  pose: Pose,
  scale: {| x: number, y: number, z: number |},
  meshUpAxis: "y" | "z",
  ignoreColladaUpAxis: boolean
) {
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

function geometriesForLink(
  link: { visuals: UrdfVisual[], collisions?: UrdfVisual[] },
  displayMode: string
): UrdfVisual[] {
  if (displayMode === "collision") {
    return link.collisions || [];
  }
  if (displayMode === "visual") {
    return link.visuals;
  }
  return link.visuals.length ? link.visuals : link.collisions || [];
}

export function urdfModelToScene({
  model,
  transforms,
  rootTf,
  framePrefix = "",
  jointPositions = {},
  displayMode = "auto",
  meshes = {},
  meshErrors = {},
  meshUpAxis = "z",
  ignoreColladaUpAxis = false,
  sourceUrl,
}: {
  model: UrdfModel,
  transforms: Transforms,
  rootTf: string,
  framePrefix?: string,
  jointPositions?: { [string]: number },
  displayMode?: string,
  meshes?: { [string]: LoadedMesh },
  meshErrors?: { [string]: string },
  meshUpAxis?: "y" | "z",
  ignoreColladaUpAxis?: boolean,
  sourceUrl?: string,
}): CustomLayerScene {
  const jointTransforms = urdfJointTransforms(model, jointPositions, framePrefix);
  const prefixedRoot = `${framePrefix}${model.rootLink}`;
  const knownFrames = new Set(transforms.values().map(({ id }) => id));
  const extraRoot =
    prefixedRoot !== rootTf && !knownFrames.has(prefixedRoot)
      ? [
          {
            parentFrame: rootTf,
            childFrame: prefixedRoot,
            pose: emptyPose(),
          },
        ]
      : [];
  const sceneTransforms = transforms.rawTransforms.concat(
    extraRoot,
    jointTransforms.filter((jointTf) => !transforms.get(jointTf.childFrame).parent)
  );
  const sceneTf = new Transforms(sceneTransforms);
  const markers: CustomLayerMarker[] = [];
  const gltfInstances: GltfInstance[] = [];
  const errors: string[] = [];
  let visualCount = 0;

  model.links.forEach((link) => {
    const frameId = `${framePrefix}${link.name}`;
    geometriesForLink(link, displayMode).forEach((visual, index) => {
      const localPose = originToPose(visual.origin);
      const worldPose = transformPose(sceneTf, localPose, frameId, rootTf);
      if (!worldPose) {
        errors.push(`URDF link "${frameId}" is missing a transform to ${rootTf}`);
        return;
      }
      visualCount += 1;
      const { geometry, color } = visual;
      const kind = displayMode === "collision" ? "collision" : "visual";
      if (geometry.type === "box") {
        markers.push({
          type: 1,
          id: `${frameId}-${kind}-box-${index}`,
          pose: worldPose,
          scale: { x: geometry.size[0], y: geometry.size[1], z: geometry.size[2] },
          color,
        });
      } else if (geometry.type === "sphere") {
        const diameter = geometry.radius * 2;
        markers.push({
          type: 2,
          id: `${frameId}-${kind}-sphere-${index}`,
          pose: worldPose,
          scale: { x: diameter, y: diameter, z: diameter },
          color,
        });
      } else if (geometry.type === "cylinder") {
        const diameter = geometry.radius * 2;
        markers.push({
          type: 3,
          id: `${frameId}-${kind}-cylinder-${index}`,
          pose: worldPose,
          scale: { x: diameter, y: diameter, z: geometry.length },
          color,
        });
      } else if (geometry.type === "mesh") {
        const assetError = browserAssetError(geometry.filename, sourceUrl);
        if (assetError) {
          errors.push(assetError);
          return;
        }
        const url = resolvedAssetUrl(geometry.filename, sourceUrl);
        const mesh = meshes[url] || meshes[geometry.filename];
        if (mesh) {
          markers.push({
            type: 11,
            id: `${frameId}-${kind}-mesh-${index}`,
            pose: emptyPose(),
            scale: { x: 1, y: 1, z: 1 },
            color,
            points: meshPoints(
              mesh,
              worldPose,
              { x: geometry.scale[0], y: geometry.scale[1], z: geometry.scale[2] },
              meshUpAxis,
              ignoreColladaUpAxis
            ),
          });
          return;
        }
        if (/\.(glb|gltf)(\?|$)/i.test(url)) {
          gltfInstances.push({
            id: `${frameId}-${kind}-mesh-${index}`,
            url,
            pose: worldPose,
            scale: { x: geometry.scale[0], y: geometry.scale[1], z: geometry.scale[2] },
          });
          return;
        }
        errors.push(
          meshErrors[url] || meshErrors[geometry.filename] || `URDF mesh "${geometry.filename}" is still loading`
        );
      }
    });
  });

  return {
    markers,
    gltfInstances,
    transforms: jointTransforms,
    errors,
    status: visualCount
      ? `URDF ${model.name}: ${visualCount} ${displayMode === "collision" ? "collision" : "visual"} geometr${
          visualCount === 1 ? "y" : "ies"
        }`
      : `URDF ${model.name}: no ${displayMode === "collision" ? "collision" : "visual"} geometries`,
  };
}

export function parseAndBuildUrdfScene(
  urdfXml: string,
  transforms: Transforms,
  rootTf: string,
  options?: {|
    framePrefix?: string,
    jointPositions?: { [string]: number },
    displayMode?: string,
    meshes?: { [string]: LoadedMesh },
    meshErrors?: { [string]: string },
    meshUpAxis?: "y" | "z",
    ignoreColladaUpAxis?: boolean,
    sourceUrl?: string,
  |}
): CustomLayerScene {
  try {
    const model = parseUrdfModel(urdfXml);
    return urdfModelToScene({
      model,
      transforms,
      rootTf,
      framePrefix: options?.framePrefix,
      jointPositions: options?.jointPositions,
      displayMode: options?.displayMode,
      meshes: options?.meshes,
      meshErrors: options?.meshErrors,
      meshUpAxis: options?.meshUpAxis,
      ignoreColladaUpAxis: options?.ignoreColladaUpAxis,
      sourceUrl: options?.sourceUrl,
    });
  } catch (error) {
    return {
      markers: [],
      gltfInstances: [],
      transforms: [],
      errors: [error.message || String(error)],
      status: "URDF failed to load",
    };
  }
}

export function meshLayerToScene({
  url,
  transforms,
  rootTf,
  frameId,
  meshes = {},
  meshErrors = {},
  meshUpAxis = "z",
  ignoreColladaUpAxis = false,
}: {
  url: string,
  transforms: Transforms,
  rootTf: string,
  frameId: string,
  meshes?: { [string]: LoadedMesh },
  meshErrors?: { [string]: string },
  meshUpAxis?: "y" | "z",
  ignoreColladaUpAxis?: boolean,
}): CustomLayerScene {
  const assetError = browserAssetError(url);
  if (assetError) {
    return { markers: [], gltfInstances: [], transforms: [], errors: [assetError], status: "Mesh failed to load" };
  }
  const resolved = resolvedAssetUrl(url);
  const pose = transformPose(transforms, IDENTITY_POSE, frameId, rootTf);
  if (!pose) {
    return {
      markers: [],
      gltfInstances: [],
      transforms: [],
      errors: [`Mesh frame "${frameId}" is missing a transform to ${rootTf}`],
      status: "Mesh failed to load",
    };
  }
  const mesh = meshes[resolved] || meshes[url];
  if (mesh) {
    return {
      markers: [
        {
          type: 11,
          id: `mesh-${url}`,
          pose: emptyPose(),
          scale: { x: 1, y: 1, z: 1 },
          color: { r: 0.95, g: 0.35, b: 0.85, a: 1 },
          points: meshPoints(mesh, pose, { x: 1, y: 1, z: 1 }, meshUpAxis, ignoreColladaUpAxis),
        },
      ],
      gltfInstances: [],
      transforms: [],
      errors: [],
      status: `Mesh ${mesh.format} ${url.startsWith("data:") ? "local file" : resolved}`,
    };
  }
  if (/\.(glb|gltf)(\?|$)/i.test(resolved) || resolved.startsWith("data:")) {
    return {
      markers: [],
      gltfInstances: [
        {
          id: `mesh-${url}`,
          url: resolved,
          pose,
          scale: { x: 1, y: 1, z: 1 },
        },
      ],
      transforms: [],
      errors: [],
      status: url.startsWith("data:") ? "Mesh local glTF" : `Mesh ${resolved}`,
    };
  }
  return {
    markers: [],
    gltfInstances: [],
    transforms: [],
    errors: [meshErrors[resolved] || meshErrors[url] || `Mesh ${url} is still loading`],
    status: meshErrors[resolved] || meshErrors[url] ? "Mesh failed to load" : "Mesh loading",
  };
}

export function emptyCustomLayerScene(): CustomLayerScene {
  return { markers: [], gltfInstances: [], transforms: [], errors: [], status: "" };
}

export function mergeCustomLayerScenes(scenes: CustomLayerScene[]): CustomLayerScene {
  return scenes.reduce(
    (merged, scene) => ({
      markers: merged.markers.concat(scene.markers),
      gltfInstances: merged.gltfInstances.concat(scene.gltfInstances),
      transforms: merged.transforms.concat(scene.transforms),
      errors: merged.errors.concat(scene.errors),
      status: [merged.status, scene.status].filter(Boolean).join(" · "),
    }),
    emptyCustomLayerScene()
  );
}

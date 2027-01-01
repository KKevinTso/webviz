// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mat4, quat, vec3 } from "gl-matrix";

import parseUrdfModel, { type UrdfModel, type UrdfOrigin } from "./parseUrdfModel";
import { browserAssetError } from "webviz-core/src/panels/ThreeDimensionalViz/packageUrl";
import Transforms, { type TransformElement } from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import type { Pose } from "webviz-core/src/types/Messages";
import { quaternionFromRpy } from "webviz-core/src/util/quaternionFromEuler";
import { emptyPose } from "webviz-core/src/util/Pose";

export type CustomLayerMarker = {|
  type: 1 | 2 | 3,
  id: string,
  pose: Pose,
  scale: {| x: number, y: number, z: number |},
  color: {| r: number, g: number, b: number, a: number |},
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

export function urdfModelToScene({
  model,
  transforms,
  rootTf,
  framePrefix = "",
  jointPositions = {},
}: {
  model: UrdfModel,
  transforms: Transforms,
  rootTf: string,
  framePrefix?: string,
  jointPositions?: { [string]: number },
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
    link.visuals.forEach((visual, index) => {
      const localPose = originToPose(visual.origin);
      const worldPose = transformPose(sceneTf, localPose, frameId, rootTf);
      if (!worldPose) {
        errors.push(`URDF link "${frameId}" is missing a transform to ${rootTf}`);
        return;
      }
      visualCount += 1;
      const { geometry, color } = visual;
      if (geometry.type === "box") {
        markers.push({
          type: 1,
          id: `${frameId}-box-${index}`,
          pose: worldPose,
          scale: { x: geometry.size[0], y: geometry.size[1], z: geometry.size[2] },
          color,
        });
      } else if (geometry.type === "sphere") {
        const diameter = geometry.radius * 2;
        markers.push({
          type: 2,
          id: `${frameId}-sphere-${index}`,
          pose: worldPose,
          scale: { x: diameter, y: diameter, z: diameter },
          color,
        });
      } else if (geometry.type === "cylinder") {
        const diameter = geometry.radius * 2;
        markers.push({
          type: 3,
          id: `${frameId}-cylinder-${index}`,
          pose: worldPose,
          scale: { x: diameter, y: diameter, z: geometry.length },
          color,
        });
      } else if (geometry.type === "mesh") {
        const assetError = browserAssetError(geometry.filename);
        if (assetError) {
          errors.push(assetError);
          return;
        }
        if (!/\.(glb|gltf)(\?|$)/i.test(geometry.filename)) {
          errors.push(`URDF mesh "${geometry.filename}" is not a glTF file`);
          return;
        }
        gltfInstances.push({
          id: `${frameId}-mesh-${index}`,
          url: geometry.filename,
          pose: worldPose,
          scale: { x: geometry.scale[0], y: geometry.scale[1], z: geometry.scale[2] },
        });
      }
    });
  });

  return {
    markers,
    gltfInstances,
    transforms: jointTransforms,
    errors,
    status: visualCount ? `URDF ${model.name}: ${visualCount} visual geometr${visualCount === 1 ? "y" : "ies"}` : `URDF ${model.name}: no visuals`,
  };
}

export function parseAndBuildUrdfScene(
  urdfXml: string,
  transforms: Transforms,
  rootTf: string,
  options?: {| framePrefix?: string, jointPositions?: { [string]: number } |}
): CustomLayerScene {
  try {
    const model = parseUrdfModel(urdfXml);
    return urdfModelToScene({
      model,
      transforms,
      rootTf,
      framePrefix: options?.framePrefix,
      jointPositions: options?.jointPositions,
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
}: {
  url: string,
  transforms: Transforms,
  rootTf: string,
  frameId: string,
}): CustomLayerScene {
  const assetError = browserAssetError(url);
  if (assetError) {
    return { markers: [], gltfInstances: [], transforms: [], errors: [assetError], status: "Mesh failed to load" };
  }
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
  return {
    markers: [],
    gltfInstances: [
      {
        id: `mesh-${url}`,
        url,
        pose,
        scale: { x: 1, y: 1, z: 1 },
      },
    ],
    transforms: [],
    errors: [],
    status: url.startsWith("data:") ? "Mesh local glTF" : `Mesh ${url}`,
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

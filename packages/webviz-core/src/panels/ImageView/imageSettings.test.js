// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { collectInspectableAnnotations, hitTestAnnotation, mergeAnnotationMetadata } from "./annotationInspect";
import { cameraIntrinsics, ImageTransformTree, projectCameraPoint } from "./cameraProjection";
import { rainbowColor, scaleValue, turboColor } from "./colorMaps";
import {
  cursorPublishDatatype,
  cursorPublishMessage,
  defaultValueMax,
  mergeImageConfig,
  topicForDataSource,
} from "./imageConfig";
import { applyOrientationToImageData, overlayMatchError, orientedSize } from "./imageGeometry";
import { getImageSynchronizingReducers, stampFromPipelineMessage } from "./imageSync";
import { stampFromImageRelatedMessage } from "./messageStamp";
import { compositeOverlay } from "./overlayComposite";
import { build3dDrawCommands, pointCloudXYZ } from "./project3d";
import { colorizeSingleChannel, decodeSingleChannelValues } from "./singleChannel";

describe("Image settings helpers", () => {
  it("merges defaults and comparison topics", () => {
    const config = mergeImageConfig({ cameraTopic: "/camera/raw", rotation: 90, dataSource: "B" });
    expect(config.cameraTopic).toBe("/camera/raw");
    expect(config.rotation).toBe(90);
    expect(config.clickTopic).toBe("/foxglove/cursor/click");
    expect(topicForDataSource("/camera/raw", "B", true)).toBe("/webviz_source_2/camera/raw");
    expect(defaultValueMax("32FC1")).toBe(1);
    expect(defaultValueMax("16UC1")).toBe(10000);
  });

  it("maps turbo and rainbow and scales values", () => {
    expect(turboColor(0).every((channel) => channel >= 0 && channel <= 255)).toBe(true);
    expect(turboColor(1)).not.toEqual(turboColor(0));
    expect(rainbowColor(0)[2]).toBeGreaterThan(200);
    expect(scaleValue(50, 0, 100)).toBeCloseTo(0.5);
    expect(Number.isNaN(scaleValue(NaN, 0, 1))).toBe(true);
  });

  it("rotates image data and reports overlay mismatches", () => {
    const image = new ImageData(2, 1);
    image.data.set([255, 0, 0, 255, 0, 255, 0, 255]);
    const rotated = applyOrientationToImageData(image, { rotation: 90 });
    expect(orientedSize(2, 1, 90)).toEqual({ width: 1, height: 2 });
    expect(rotated.width).toBe(1);
    expect(rotated.height).toBe(2);
    expect(
      overlayMatchError({
        overlayFrame: "camera",
        baseFrame: "other",
        overlayWidth: 2,
        overlayHeight: 1,
        baseWidth: 2,
        baseHeight: 1,
        rotation: 0,
      })
    ).toMatch(/frame_id/);
    expect(
      overlayMatchError({
        overlayFrame: "camera",
        baseFrame: "camera",
        overlayWidth: 1,
        overlayHeight: 2,
        baseWidth: 2,
        baseHeight: 1,
        rotation: 90,
      })
    ).toBeNull();
  });

  it("composites overlays and colorizes mono values", () => {
    const base = new ImageData(1, 1);
    base.data.set([0, 0, 0, 255]);
    const overlay = new ImageData(1, 1);
    overlay.data.set([255, 0, 0, 255]);
    const blended = compositeOverlay(base, overlay, { opacity: 1, blendMode: "alpha" });
    expect(blended.data[0]).toBe(255);
    const channel = decodeSingleChannelValues(Uint8Array.from([0, 255]), 2, 1, "mono8", false);
    const colored = colorizeSingleChannel(channel, {
      colorMode: "colormap",
      colorMap: "turbo",
      valueMin: 0,
      valueMax: 255,
    });
    expect(colored.data[0]).not.toBe(colored.data[4]);
  });

  it("projects camera points and looks up transforms", () => {
    const cameraInfo = {
      K: [100, 0, 50, 0, 100, 40, 0, 0, 1],
      P: [100, 0, 50, 0, 0, 100, 40, 0, 0, 0, 1, 0],
      D: [],
      R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      distortion_model: "",
      width: 100,
      height: 80,
    };
    expect(cameraIntrinsics(cameraInfo).fx).toBe(100);
    const projected = projectCameraPoint({ x: 0, y: 0, z: 2 }, cameraInfo, { rectify: true, near: 0.01, far: 10 });
    expect(projected.x).toBeCloseTo(50);
    expect(projected.y).toBeCloseTo(40);
    const tree = new ImageTransformTree();
    tree.addMessages([
      {
        datatype: "tf2_msgs/TFMessage",
        message: {
          transforms: [
            {
              header: { frame_id: "camera", stamp: { sec: 0, nsec: 0 } },
              child_frame_id: "base_link",
              transform: {
                translation: { x: 0, y: 0, z: 2 },
                rotation: { x: 0, y: 0, z: 0, w: 1 },
              },
            },
          ],
        },
      },
    ]);
    const pose = tree.lookup("camera", "base_link");
    expect(pose.position.z).toBeCloseTo(2);
  });

  it("collects annotation metadata and extracts foxglove timestamps", () => {
    expect(
      mergeAnnotationMetadata([{ key: "a", value: "1" }], [{ key: "a", value: "2" }, { key: "b", value: "3" }])
    ).toEqual({
      a: "2",
      b: "3",
    });
    const items = collectInspectableAnnotations([
      {
        topic: "/camera/annotations",
        message: {
          metadata: [{ key: "source", value: "fixture" }],
          circles: [{ position: { x: 10, y: 12 }, diameter: 8, metadata: [{ key: "label", value: "car" }] }],
          points: [],
          texts: [],
        },
      },
    ]);
    expect(hitTestAnnotation(items, 10, 12).metadata).toEqual({ source: "fixture", label: "car" });
    expect(stampFromImageRelatedMessage({ timestamp: { sec: 3, nsec: 4 } })).toEqual({ sec: 3, nsec: 4 });
    expect(stampFromPipelineMessage({ timestamp: { sec: 5, nsec: 6 } })).toEqual({ sec: 5, nsec: 6 });
  });

  it("synchronizes foxglove timestamps and keeps a 250-stamp buffer", () => {
    const reducers = getImageSynchronizingReducers(["/camera/raw", "/camera/annotations"]);
    let state = reducers.restore(null);
    state = reducers.addBobjects(state, [
      {
        topic: "/camera/raw",
        receiveTime: { sec: 1, nsec: 0 },
        message: { timestamp: { sec: 1, nsec: 0 } },
      },
      {
        topic: "/camera/annotations",
        receiveTime: { sec: 1, nsec: 0 },
        message: { timestamp: { sec: 1, nsec: 0 }, circles: [] },
      },
    ]);
    expect(state.synchronizedMessages["/camera/raw"].message.timestamp.sec).toBe(1);
    for (let i = 2; i <= 260; i++) {
      state = reducers.addBobjects(state, [
        {
          topic: "/camera/raw",
          receiveTime: { sec: i, nsec: 0 },
          message: { timestamp: { sec: i, nsec: 0 } },
        },
      ]);
    }
    expect(state.messagesByTopic["/camera/raw"].length).toBeLessThanOrEqual(250);
  });

  it("selects cursor publish schemas and reads PointCloud2 xyz", () => {
    expect(cursorPublishDatatype([{ datatype: "foxglove.RawImage" }])).toBe("foxglove.Point3InFrame");
    expect(cursorPublishDatatype([{ datatype: "sensor_msgs/Image" }])).toBe("geometry_msgs/PointStamped");
    expect(cursorPublishDatatype([{ datatype: "sensor_msgs/msg/Image" }])).toBe("geometry_msgs/msg/PointStamped");
    expect(cursorPublishMessage("foxglove.Point3InFrame", 4, 5, "camera", { sec: 1, nsec: 2 })).toEqual({
      timestamp: { sec: 1, nsec: 2 },
      frame_id: "camera",
      point: { x: 4, y: 5, z: 0 },
    });
    const data = new Uint8Array(12);
    const view = new DataView(data.buffer);
    view.setFloat32(0, 1, true);
    view.setFloat32(4, 2, true);
    view.setFloat32(8, 3, true);
    expect(
      pointCloudXYZ({
        fields: [{ name: "x", offset: 0 }, { name: "y", offset: 4 }, { name: "z", offset: 8 }],
        point_step: 12,
        width: 1,
        height: 1,
        data,
      })
    ).toEqual([{ x: 1, y: 2, z: 3 }]);
  });

  it("projects a SceneUpdate cube and a Marker cube through the same transform", () => {
    const cameraInfo = {
      K: [90, 0, 80, 0, 90, 60, 0, 0, 1],
      P: [90, 0, 80, 0, 0, 90, 60, 0, 0, 0, 1, 0],
      D: [],
      R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      distortion_model: "",
      width: 160,
      height: 120,
      header: { frame_id: "camera", stamp: { sec: 0, nsec: 0 } },
    };
    const tree = new ImageTransformTree();
    tree.addMessages([
      {
        datatype: "tf2_msgs/TFMessage",
        message: {
          transforms: [
            {
              header: { frame_id: "camera", stamp: { sec: 0, nsec: 0 } },
              child_frame_id: "base_link",
              transform: {
                translation: { x: 0, y: 0, z: 2 },
                rotation: { x: 0, y: 0, z: 0, w: 1 },
              },
            },
          ],
        },
      },
    ]);
    const markerCommands = build3dDrawCommands({
      messages: [
        {
          topic: "/camera/cube",
          datatype: "visualization_msgs/Marker",
          message: {
            header: { frame_id: "base_link" },
            type: 1,
            action: 0,
            pose: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
            scale: { x: 0.6, y: 0.4, z: 0.4 },
            color: { r: 0.1, g: 0.9, b: 0.2, a: 1 },
          },
        },
      ],
      transforms: tree,
      cameraInfo,
      cameraFrame: "camera",
      rectify: true,
      near: 0.01,
      far: 1000,
      labelScale: 1,
      showTransforms: false,
      transformLabelScale: 1,
      customLayers: [],
      meshUpAxis: "z",
    });
    const sceneCommands = build3dDrawCommands({
      messages: [
        {
          topic: "/camera/scene",
          datatype: "foxglove.SceneUpdate",
          message: {
            entities: [
              {
                frame_id: "base_link",
                cubes: [
                  {
                    pose: { position: { x: 0.4, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
                    size: { x: 0.4, y: 0.4, z: 0.4 },
                    color: { r: 0.2, g: 0.4, b: 1, a: 1 },
                  },
                ],
              },
            ],
          },
        },
      ],
      transforms: tree,
      cameraInfo,
      cameraFrame: "camera",
      rectify: true,
      near: 0.01,
      far: 1000,
      labelScale: 1,
      showTransforms: false,
      transformLabelScale: 1,
      customLayers: [],
      meshUpAxis: "z",
    });
    expect(markerCommands.filter((command) => command.kind === "polyline").length).toBeGreaterThan(0);
    expect(sceneCommands.filter((command) => command.kind === "polyline").length).toBeGreaterThan(0);
    expect(sceneCommands[0].color).toMatch(/51,\s*102,\s*255/);
  });
});

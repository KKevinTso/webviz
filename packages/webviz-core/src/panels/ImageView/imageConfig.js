// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { $WEBVIZ_SOURCE_2 } from "webviz-core/src/util/globalConstants";

export type ImageOverlayConfig = {|
  id: string,
  topic: string,
  visible: boolean,
  opacity: number,
  blendMode: "alpha" | "add",
  pixelAlpha: "none" | "white-transparent",
  schema: string,
  flipHorizontal: boolean,
  flipVertical: boolean,
  rotation: 0 | 90 | 180 | 270,
|};

export type TransformFrameConfig = {|
  visible: boolean,
  translation: {| x: number, y: number, z: number |},
  rotationRpy: {| roll: number, pitch: number, yaw: number |},
|};

export type ImageCustomLayer = {|
  id: string,
  type: "grid" | "urdf" | "mesh",
  visible: boolean,
  label: string,
  frameId: string,
  size: number,
  divisions: number,
  color: string,
  xml: string,
  url: string,
  topic: string,
|};

export type ImagePanelConfig = {|
  cameraTopic: string,
  enabledMarkerTopics: string[],
  customMarkerTopicOptions: string[],
  scale: number,
  transformMarkers: boolean,
  synchronize: boolean,
  syncCalibration: boolean,
  rectify: boolean,
  cameraInfoTopic: string,
  flipHorizontal: boolean,
  flipVertical: boolean,
  rotation: 0 | 90 | 180 | 270,
  colorMode: "none" | "colormap" | "gradient",
  colorMap: "turbo" | "rainbow",
  gradientStart: string,
  gradientEnd: string,
  valueMin: ?number,
  valueMax: ?number,
  overlays: ImageOverlayConfig[],
  enabled3dTopics: string[],
  topicSync: { [string]: boolean },
  enabledTransformTopics: string[],
  showTransforms: boolean,
  transformLabelScale: number,
  transformAxisScale: number,
  transformLineWidth: number,
  transformLineColor: string,
  showTransformLabels: boolean,
  transformFrames: { [string]: TransformFrameConfig },
  customLayers: ImageCustomLayer[],
  renderStats: boolean,
  backgroundColor: string,
  labelScale: number,
  ignoreColladaUpAxis: boolean,
  meshUpAxis: "y" | "z",
  near: number,
  far: number,
  logDepth: boolean,
  locationTopic: string,
  enuFrame: string,
  clickTopic: string,
  hoverTopic: string,
  publishEnabled: boolean,
  dataSource: "A" | "B",
  showInspector: boolean,
  mode: "fit" | "fill" | "other" | null,
  zoomPercentage: ?number,
  offset: ?(number[]),
  iconTextTemplate: string,
|};

export const DEFAULT_CLICK_TOPIC = "/foxglove/cursor/click";
export const DEFAULT_HOVER_TOPIC = "/foxglove/cursor/hover";

export const DEFAULT_IMAGE_CONFIG: ImagePanelConfig = {
  cameraTopic: "",
  enabledMarkerTopics: [],
  customMarkerTopicOptions: [],
  scale: 1,
  transformMarkers: false,
  synchronize: false,
  syncCalibration: false,
  rectify: false,
  cameraInfoTopic: "",
  flipHorizontal: false,
  flipVertical: false,
  rotation: 0,
  colorMode: "none",
  colorMap: "turbo",
  gradientStart: "#000000",
  gradientEnd: "#ffffff",
  valueMin: null,
  valueMax: null,
  overlays: [],
  enabled3dTopics: [],
  topicSync: {},
  enabledTransformTopics: [],
  showTransforms: false,
  transformLabelScale: 1,
  transformAxisScale: 0.2,
  transformLineWidth: 2,
  transformLineColor: "#ff5555",
  showTransformLabels: true,
  transformFrames: {},
  customLayers: [],
  renderStats: false,
  backgroundColor: "#000000",
  labelScale: 1,
  ignoreColladaUpAxis: false,
  meshUpAxis: "z",
  near: 0.01,
  far: 1000,
  logDepth: false,
  locationTopic: "",
  enuFrame: "",
  clickTopic: DEFAULT_CLICK_TOPIC,
  hoverTopic: DEFAULT_HOVER_TOPIC,
  publishEnabled: true,
  dataSource: "A",
  showInspector: false,
  mode: "fit",
  zoomPercentage: 100,
  offset: [0, 0],
  iconTextTemplate: "",
};

const ROTATIONS = new Set([0, 90, 180, 270]);

function asRotation(value: mixed): 0 | 90 | 180 | 270 {
  const numeric = Number(value);
  return ROTATIONS.has(numeric) ? ((numeric: any): 0 | 90 | 180 | 270) : 0;
}

function asString(value: mixed, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function asBool(value: mixed, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asNumber(value: mixed, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function asOptionalNumber(value: mixed): ?number {
  if (value == null || value === "") {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function mergeOverlay(raw: any, index: number): ImageOverlayConfig {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    id: asString(source.id, `overlay-${index}`),
    topic: asString(source.topic, ""),
    visible: source.visible !== false,
    opacity: Math.max(0, Math.min(1, asNumber(source.opacity, 0.6))),
    blendMode: source.blendMode === "add" ? "add" : "alpha",
    pixelAlpha: source.pixelAlpha === "white-transparent" ? "white-transparent" : "none",
    schema: asString(source.schema, ""),
    flipHorizontal: source.flipHorizontal === true,
    flipVertical: source.flipVertical === true,
    rotation: asRotation(source.rotation),
  };
}

function mergeTransformFrame(raw: any): TransformFrameConfig {
  const source = raw && typeof raw === "object" ? raw : {};
  const translation = source.translation && typeof source.translation === "object" ? source.translation : {};
  const rotation = source.rotationRpy && typeof source.rotationRpy === "object" ? source.rotationRpy : {};
  return {
    visible: source.visible !== false,
    translation: {
      x: asNumber(translation.x, 0),
      y: asNumber(translation.y, 0),
      z: asNumber(translation.z, 0),
    },
    rotationRpy: {
      roll: asNumber(rotation.roll, 0),
      pitch: asNumber(rotation.pitch, 0),
      yaw: asNumber(rotation.yaw, 0),
    },
  };
}

function mergeCustomLayer(raw: any, index: number): ImageCustomLayer {
  const source = raw && typeof raw === "object" ? raw : {};
  const type = source.type === "urdf" || source.type === "mesh" ? source.type : "grid";
  return {
    id: asString(source.id, `layer-${index}`),
    type,
    visible: source.visible !== false,
    label: asString(source.label, type),
    frameId: asString(source.frameId, ""),
    size: asNumber(source.size, 10),
    divisions: Math.max(1, Math.round(asNumber(source.divisions, 10))),
    color: asString(source.color, "#66ccff"),
    xml: asString(source.xml, ""),
    url: asString(source.url, ""),
    topic: asString(source.topic, ""),
  };
}

export function mergeImageConfig(config: ?{ [string]: mixed } | ImagePanelConfig): ImagePanelConfig {
  const raw = config || {};
  const overlays = Array.isArray(raw.overlays) ? raw.overlays.map(mergeOverlay) : [];
  const customLayers = Array.isArray(raw.customLayers) ? raw.customLayers.map(mergeCustomLayer) : [];
  const topicSync = raw.topicSync && typeof raw.topicSync === "object" ? { ...raw.topicSync } : {};
  const transformFrames = {};
  if (raw.transformFrames && typeof raw.transformFrames === "object") {
    Object.keys(raw.transformFrames).forEach((frame) => {
      transformFrames[frame] = mergeTransformFrame(raw.transformFrames[frame]);
    });
  }
  return {
    ...DEFAULT_IMAGE_CONFIG,
    cameraTopic: asString(raw.cameraTopic, DEFAULT_IMAGE_CONFIG.cameraTopic),
    enabledMarkerTopics: Array.isArray(raw.enabledMarkerTopics)
      ? raw.enabledMarkerTopics.filter((item) => typeof item === "string")
      : [],
    customMarkerTopicOptions: Array.isArray(raw.customMarkerTopicOptions)
      ? raw.customMarkerTopicOptions.filter((item) => typeof item === "string")
      : [],
    scale: asNumber(raw.scale, 1),
    transformMarkers: asBool(raw.transformMarkers, false),
    synchronize: asBool(raw.synchronize, false),
    syncCalibration: asBool(raw.syncCalibration, false),
    rectify: asBool(raw.rectify, false),
    cameraInfoTopic: asString(raw.cameraInfoTopic, ""),
    flipHorizontal: asBool(raw.flipHorizontal, false),
    flipVertical: asBool(raw.flipVertical, false),
    rotation: asRotation(raw.rotation),
    colorMode: raw.colorMode === "colormap" || raw.colorMode === "gradient" ? raw.colorMode : "none",
    colorMap: raw.colorMap === "rainbow" ? "rainbow" : "turbo",
    gradientStart: asString(raw.gradientStart, "#000000"),
    gradientEnd: asString(raw.gradientEnd, "#ffffff"),
    valueMin: asOptionalNumber(raw.valueMin),
    valueMax: asOptionalNumber(raw.valueMax),
    overlays,
    enabled3dTopics: Array.isArray(raw.enabled3dTopics)
      ? raw.enabled3dTopics.filter((item) => typeof item === "string")
      : [],
    topicSync,
    enabledTransformTopics: Array.isArray(raw.enabledTransformTopics)
      ? raw.enabledTransformTopics.filter((item) => typeof item === "string")
      : [],
    showTransforms: asBool(raw.showTransforms, false),
    transformLabelScale: asNumber(raw.transformLabelScale, 1),
    transformAxisScale: asNumber(raw.transformAxisScale, 0.2),
    transformLineWidth: asNumber(raw.transformLineWidth, 2),
    transformLineColor: asString(raw.transformLineColor, "#ff5555"),
    showTransformLabels: raw.showTransformLabels !== false,
    transformFrames,
    customLayers,
    renderStats: asBool(raw.renderStats, false),
    backgroundColor: asString(raw.backgroundColor, "#000000"),
    labelScale: asNumber(raw.labelScale, 1),
    ignoreColladaUpAxis: asBool(raw.ignoreColladaUpAxis, false),
    meshUpAxis: raw.meshUpAxis === "y" ? "y" : "z",
    near: asNumber(raw.near, 0.01),
    far: asNumber(raw.far, 1000),
    logDepth: asBool(raw.logDepth, false),
    locationTopic: asString(raw.locationTopic, ""),
    enuFrame: asString(raw.enuFrame, ""),
    clickTopic: asString(raw.clickTopic, DEFAULT_CLICK_TOPIC),
    hoverTopic: asString(raw.hoverTopic, DEFAULT_HOVER_TOPIC),
    publishEnabled: raw.publishEnabled !== false,
    dataSource: raw.dataSource === "B" ? "B" : "A",
    showInspector: asBool(raw.showInspector, false),
    mode: raw.mode === "fit" || raw.mode === "fill" || raw.mode === "other" ? raw.mode : "fit",
    zoomPercentage: asOptionalNumber(raw.zoomPercentage) ?? 100,
    offset:
      Array.isArray(raw.offset) && raw.offset.length === 2
        ? [Number(raw.offset[0]) || 0, Number(raw.offset[1]) || 0]
        : [0, 0],
    iconTextTemplate: asString(raw.iconTextTemplate, ""),
  };
}

export function comparisonAvailable(topics: $ReadOnlyArray<{| name: string |}>): boolean {
  return topics.some((topic) => topic.name === $WEBVIZ_SOURCE_2 || topic.name.startsWith(`${$WEBVIZ_SOURCE_2}/`));
}

export function topicForDataSource(topic: string, dataSource: string, comparison: boolean): string {
  if (!topic || !comparison || dataSource !== "B") {
    return topic;
  }
  if (topic === $WEBVIZ_SOURCE_2 || topic.startsWith(`${$WEBVIZ_SOURCE_2}/`)) {
    return topic;
  }
  return `${$WEBVIZ_SOURCE_2}${topic.startsWith("/") ? topic : `/${topic}`}`;
}

export function defaultValueMax(encoding: ?string): number {
  if (encoding === "mono16" || encoding === "16UC1") {
    return 10000;
  }
  if (encoding === "32FC1") {
    return 1;
  }
  return 255;
}

export function isSingleChannelEncoding(encoding: ?string): boolean {
  return (
    encoding === "mono8" || encoding === "8UC1" || encoding === "mono16" || encoding === "16UC1" || encoding === "32FC1"
  );
}

export function nextOverlayId(): string {
  return `overlay-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

export function cursorPublishDatatype(topics: $ReadOnlyArray<{| datatype?: string |}>): string {
  const datatypes = topics.map((topic) => topic.datatype || "");
  const foxglove = datatypes.some(
    (datatype) => datatype.startsWith("foxglove.") || datatype.startsWith("foxglove_msgs/")
  );
  const ros = datatypes.some(
    (datatype) =>
      datatype.startsWith("sensor_msgs/") ||
      datatype.startsWith("std_msgs/") ||
      datatype.includes("/msg/") ||
      datatype.startsWith("geometry_msgs/")
  );
  if (foxglove && !ros) {
    return "foxglove.Point3InFrame";
  }
  if (datatypes.some((datatype) => datatype.includes("/msg/"))) {
    return "geometry_msgs/msg/PointStamped";
  }
  return "geometry_msgs/PointStamped";
}

export function cursorPublishMessage(
  datatype: string,
  x: number,
  y: number,
  frameId: string,
  stamp: ?{| sec: number, nsec: number |}
): any {
  const time = stamp || { sec: 0, nsec: 0 };
  if (datatype === "foxglove.Point3InFrame") {
    return {
      timestamp: time,
      frame_id: frameId,
      point: { x, y, z: 0 },
    };
  }
  return {
    header: { stamp: time, frame_id: frameId },
    point: { x, y, z: 0 },
  };
}

// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { TimeUtil, type Time } from "rosbag";

import { subtractTimes, toSec } from "webviz-core/src/util/time";

export const LOCATION_FIX_DATATYPES = [
  "sensor_msgs/NavSatFix",
  "sensor_msgs/msg/NavSatFix",
  "foxglove.LocationFix",
  "foxglove_msgs/LocationFix",
  "foxglove_msgs/msg/LocationFix",
];

export const LOCATION_FIXES_DATATYPES = [
  "foxglove.LocationFixes",
  "foxglove_msgs/LocationFixes",
  "foxglove_msgs/msg/LocationFixes",
];

export const GEOJSON_DATATYPES = ["foxglove.GeoJSON", "foxglove_msgs/GeoJSON", "foxglove_msgs/msg/GeoJSON"];

export const POINT_STYLES = ["dot", "arrowhead", "diamond", "square", "plus", "cross", "pin"];

export type PointStyle = "auto" | "dot" | "arrowhead" | "diamond" | "square" | "plus" | "cross" | "pin";

export type TimeRangeMode = "latest" | "allPrevious" | "lastN" | "all";

export type MapTopicConfig = {|
  visible: boolean,
  pointStyle: PointStyle,
  showHeading: boolean,
  showVelocity: boolean,
  pointSize: number,
  coloring: "automatic" | "custom",
  color: string,
  timeRange: TimeRangeMode,
  seconds: number,
|};

export type MapLayerConfig = {|
  id: string,
  type: "street" | "satellite" | "shadedRelief" | "seaMarks" | "isobaths" | "custom",
  visible: boolean,
  opacity: number,
  customTileUrl: string,
  maxTileLevel: number,
|};

export type MapConfig = {|
  baseLayer: "street" | "satellite" | "shadedRelief" | "custom",
  customTileUrl: string,
  maxTileLevel: number,
  followTopic: string,
  followFrame: string,
  layers: MapLayerConfig[],
  topics: { [topic: string]: MapTopicConfig },
  topicOrder: string[],
  centerLat: ?number,
  centerLng: ?number,
  zoom: ?number,
|};

export type KeyValue = {| key: string, value: string |};

export type MapFix = {|
  latitude: number,
  longitude: number,
  altitude: ?number,
  frameId: string,
  heading: ?number,
  velocity: ?{| x: number, y: number, z: number |},
  color: ?string,
  metadata: KeyValue[],
  receiveTime: Time,
  topic: string,
|};

export type MapGeoFeature = {|
  geojson: any,
  receiveTime: Time,
  topic: string,
|};

export const DEFAULT_TOPIC_CONFIG: MapTopicConfig = {
  visible: true,
  pointStyle: "auto",
  showHeading: true,
  showVelocity: true,
  pointSize: 12,
  coloring: "automatic",
  color: "#4e98e2",
  timeRange: "allPrevious",
  seconds: 30,
};

export const DEFAULT_MAP_CONFIG: MapConfig = {
  baseLayer: "street",
  customTileUrl: "",
  maxTileLevel: 19,
  followTopic: "",
  followFrame: "",
  layers: [],
  topics: {},
  topicOrder: [],
  centerLat: null,
  centerLng: null,
  zoom: null,
};

const AUTOMATIC_COLORS = ["#4e98e2", "#f5774d", "#6fcf97", "#bb6bd9", "#f2c94c", "#56ccf2", "#eb5757"];

export function isLocationFixDatatype(datatype: string): boolean {
  return LOCATION_FIX_DATATYPES.includes(datatype);
}

export function isLocationFixesDatatype(datatype: string): boolean {
  return LOCATION_FIXES_DATATYPES.includes(datatype);
}

export function isGeoJsonDatatype(datatype: string): boolean {
  return GEOJSON_DATATYPES.includes(datatype);
}

export function isMapDatatype(datatype: string): boolean {
  return isLocationFixDatatype(datatype) || isLocationFixesDatatype(datatype) || isGeoJsonDatatype(datatype);
}

export function automaticColorForTopic(topic: string, index: number): string {
  if (index >= 0) {
    return AUTOMATIC_COLORS[index % AUTOMATIC_COLORS.length];
  }
  let hash = 0;
  for (let i = 0; i < topic.length; i++) {
    hash = (hash * 31 + topic.charCodeAt(i)) >>> 0;
  }
  return AUTOMATIC_COLORS[hash % AUTOMATIC_COLORS.length];
}

function asNumber(value: mixed): ?number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  // eslint-disable-next-line valid-typeof
  if (typeof value === "bigint") {
    return Number(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function colorToCss(color: mixed): ?string {
  if (!color || typeof color !== "object") {
    return null;
  }
  const r = asNumber(color.r);
  const g = asNumber(color.g);
  const b = asNumber(color.b);
  if (r == null || g == null || b == null) {
    return null;
  }
  const scale = r > 1 || g > 1 || b > 1 ? 1 : 255;
  const a = asNumber(color.a);
  const alpha = a == null ? 1 : a > 1 ? a / 255 : a;
  return `rgba(${Math.round(r * scale)}, ${Math.round(g * scale)}, ${Math.round(b * scale)}, ${alpha})`;
}

function metadataFromMessage(message: any): KeyValue[] {
  const raw = message?.metadata;
  if (!raw) {
    return [];
  }
  if (Array.isArray(raw)) {
    return raw
      .map((entry) => {
        if (!entry || typeof entry !== "object") {
          return null;
        }
        const key = entry.key != null ? String(entry.key) : "";
        const value = entry.value != null ? String(entry.value) : "";
        return key ? { key, value } : null;
      })
      .filter(Boolean);
  }
  return [];
}

function velocityFromMessage(message: any): ?{| x: number, y: number, z: number |} {
  const velocity = message?.velocity;
  if (!velocity || typeof velocity !== "object") {
    return null;
  }
  const x = asNumber(velocity.x);
  const y = asNumber(velocity.y);
  const z = asNumber(velocity.z);
  if (x == null || y == null) {
    return null;
  }
  return { x, y, z: z == null ? 0 : z };
}

export function extractFixFromMessage(message: any, topic: string, receiveTime: Time): ?MapFix {
  if (!message || typeof message !== "object") {
    return null;
  }
  const latitude = asNumber(message.latitude);
  const longitude = asNumber(message.longitude);
  if (latitude == null || longitude == null) {
    return null;
  }
  const frameId =
    (typeof message.frame_id === "string" && message.frame_id) ||
    (typeof message.header?.frame_id === "string" && message.header.frame_id) ||
    "";
  return {
    latitude,
    longitude,
    altitude: asNumber(message.altitude),
    frameId,
    heading: asNumber(message.heading),
    velocity: velocityFromMessage(message),
    color: colorToCss(message.color),
    metadata: metadataFromMessage(message),
    receiveTime,
    topic,
  };
}

export function extractFixesFromMessage(message: any, datatype: string, topic: string, receiveTime: Time): MapFix[] {
  if (isLocationFixesDatatype(datatype) || Array.isArray(message?.fixes)) {
    const fixes = Array.isArray(message?.fixes) ? message.fixes : [];
    return fixes.map((fix) => extractFixFromMessage(fix, topic, receiveTime)).filter(Boolean);
  }
  const single = extractFixFromMessage(message, topic, receiveTime);
  return single ? [single] : [];
}

function parseGeoJsonValue(value: mixed): any {
  if (value == null) {
    return null;
  }
  if (typeof value === "object") {
    return value;
  }
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch (_error) {
    return null;
  }
}

export function extractGeoJsonFromMessage(message: any, topic: string, receiveTime: Time): ?MapGeoFeature {
  const parsed = parseGeoJsonValue(message?.geojson != null ? message.geojson : message);
  if (!parsed || typeof parsed !== "object" || typeof parsed.type !== "string") {
    return null;
  }
  return { geojson: parsed, receiveTime, topic };
}

export function topicHasHeading(fixes: $ReadOnlyArray<MapFix>): boolean {
  return fixes.some((fix) => fix.heading != null);
}

export function topicHasVelocity(fixes: $ReadOnlyArray<MapFix>): boolean {
  return fixes.some((fix) => fix.velocity != null);
}

export function resolvePointStyle(style: PointStyle, hasHeading: boolean): PointStyle {
  const resolved = style === "auto" ? (hasHeading ? "arrowhead" : "dot") : style;
  if (resolved === "arrowhead" && !hasHeading) {
    return "dot";
  }
  return resolved;
}

function timeAtOrBefore(time: Time, currentTime: ?Time): boolean {
  if (!currentTime) {
    return true;
  }
  return !TimeUtil.isGreaterThan(time, currentTime);
}

export function filterFixesByTimeRange(
  fixes: $ReadOnlyArray<MapFix>,
  mode: TimeRangeMode,
  currentTime: ?Time,
  seconds: number
): MapFix[] {
  if (mode === "all") {
    return fixes.slice();
  }
  const upToNow = fixes.filter((fix) => timeAtOrBefore(fix.receiveTime, currentTime));
  if (mode === "latest") {
    return upToNow.length ? [upToNow[upToNow.length - 1]] : [];
  }
  if (mode === "lastN") {
    if (!currentTime) {
      return upToNow;
    }
    const windowSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 30;
    return upToNow.filter((fix) => {
      const delta = toSec(subtractTimes(currentTime, fix.receiveTime));
      return delta <= windowSeconds && delta >= 0;
    });
  }
  return upToNow;
}

export function filterGeoJsonByTimeRange(
  features: $ReadOnlyArray<MapGeoFeature>,
  mode: TimeRangeMode,
  currentTime: ?Time,
  seconds: number
): MapGeoFeature[] {
  const asFixes = features.map((feature) => ({
    latitude: 0,
    longitude: 0,
    altitude: null,
    frameId: "",
    heading: null,
    velocity: null,
    color: null,
    metadata: [],
    receiveTime: feature.receiveTime,
    topic: feature.topic,
  }));
  const kept = new Set(filterFixesByTimeRange(asFixes, mode, currentTime, seconds).map((fix) => fix.receiveTime));
  return features.filter((feature) => kept.has(feature.receiveTime));
}

export function mergeTopicConfig(saved: ?$Shape<MapTopicConfig>): MapTopicConfig {
  return { ...DEFAULT_TOPIC_CONFIG, ...(saved || {}) };
}

export function orderedTopics(available: string[], topicOrder: string[]): string[] {
  const remaining = available.slice();
  const ordered = [];
  for (const topic of topicOrder) {
    const index = remaining.indexOf(topic);
    if (index >= 0) {
      ordered.push(topic);
      remaining.splice(index, 1);
    }
  }
  return ordered.concat(remaining);
}

export const GEOJSON_STYLE_KEYS = [
  "stroke",
  "color",
  "weight",
  "opacity",
  "lineCap",
  "lineJoin",
  "dashArray",
  "dashOffset",
  "fill",
  "fillColor",
  "fillOpacity",
  "fillRule",
];

export function leafletStyleFromProperties(properties: any, fallbackColor: string): { [string]: any } {
  const style = { color: fallbackColor, weight: 3, opacity: 1, fillOpacity: 0.2 };
  const raw = properties && typeof properties === "object" ? properties.style : null;
  if (!raw || typeof raw !== "object") {
    return style;
  }
  for (const key of GEOJSON_STYLE_KEYS) {
    if (raw[key] != null) {
      style[key] = raw[key];
    }
  }
  return style;
}

export function tooltipRowsForGeoJson(properties: any): KeyValue[] {
  const rows = [];
  if (!properties || typeof properties !== "object") {
    return rows;
  }
  if (properties.name != null) {
    rows.push({ key: "Name", value: String(properties.name) });
  }
  const metadata = properties.metadata;
  if (typeof metadata === "string") {
    rows.push({ key: "Metadata", value: metadata });
  } else if (Array.isArray(metadata)) {
    metadata.forEach((entry) => {
      if (entry && typeof entry === "object" && entry.key != null) {
        rows.push({ key: String(entry.key), value: entry.value != null ? String(entry.value) : "" });
      }
    });
  } else if (metadata && typeof metadata === "object") {
    Object.keys(metadata).forEach((key) => {
      rows.push({ key, value: metadata[key] != null ? String(metadata[key]) : "" });
    });
  }
  return rows;
}

export function tooltipHtml(rows: KeyValue[]): string {
  if (!rows.length) {
    return "";
  }
  return rows.map((row) => `<div><strong>${escapeHtml(row.key)}</strong>: ${escapeHtml(row.value)}</div>`).join("");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function headingArrowOffset(headingRad: number, lengthPx: number): {| x: number, y: number |} {
  // Heading is radians clockwise from north. Screen y grows downward.
  return { x: Math.sin(headingRad) * lengthPx, y: -Math.cos(headingRad) * lengthPx };
}

export function velocityPixels(velocity: {| x: number, y: number, z: number |}): {| x: number, y: number |} {
  const speed = Math.sqrt(velocity.x * velocity.x + velocity.y * velocity.y);
  if (speed === 0) {
    return { x: 0, y: 0 };
  }
  const length = Math.min(80, Math.max(12, speed * 10));
  return { x: (velocity.x / speed) * length, y: -(velocity.y / speed) * length };
}

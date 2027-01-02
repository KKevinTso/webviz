// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { isImageAnnotationsMessage } from "./annotations";

export type InspectableAnnotation = {|
  id: string,
  kind: string,
  x: number,
  y: number,
  radius: number,
  metadata: { [string]: string },
  details: any,
|};

function metadataPairs(value: any): { [string]: string } {
  const out = {};
  if (!value) {
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (item && item.key != null) {
        out[String(item.key)] = String(item.value);
      }
    }
    return out;
  }
  if (typeof value === "object") {
    Object.keys(value).forEach((key) => {
      out[key] = String(value[key]);
    });
  }
  return out;
}

export function mergeAnnotationMetadata(messageMetadata: any, annotationMetadata: any): { [string]: string } {
  return { ...metadataPairs(messageMetadata), ...metadataPairs(annotationMetadata) };
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  if (length2 === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function collectInspectableAnnotations(
  messages: Array<{ topic?: string, message: any }>
): InspectableAnnotation[] {
  const items: InspectableAnnotation[] = [];
  messages.forEach((entry, messageIndex) => {
    const message = entry.message;
    if (!message) {
      return;
    }
    if (isImageAnnotationsMessage(message)) {
      (message.circles || []).forEach((circle, index) => {
        const position = circle.position || {};
        items.push({
          id: `${entry.topic || "annotations"}-circle-${messageIndex}-${index}`,
          kind: "circle",
          x: Number(position.x) || 0,
          y: Number(position.y) || 0,
          radius: Math.max(4, (Number(circle.diameter) || 0) / 2),
          metadata: mergeAnnotationMetadata(message.metadata, circle.metadata),
          details: circle,
        });
      });
      (message.points || []).forEach((points, index) => {
        const list = points.points || [];
        const first = list[0] || {};
        items.push({
          id: `${entry.topic || "annotations"}-points-${messageIndex}-${index}`,
          kind: "points",
          x: Number(first.x) || 0,
          y: Number(first.y) || 0,
          radius: Math.max(6, Number(points.thickness) || 4),
          metadata: mergeAnnotationMetadata(message.metadata, points.metadata),
          details: points,
        });
      });
      (message.texts || []).forEach((text, index) => {
        const position = text.position || {};
        items.push({
          id: `${entry.topic || "annotations"}-text-${messageIndex}-${index}`,
          kind: "text",
          x: Number(position.x) || 0,
          y: Number(position.y) || 0,
          radius: Math.max(8, Number(text.font_size) || 12),
          metadata: mergeAnnotationMetadata(message.metadata, text.metadata),
          details: text,
        });
      });
      return;
    }
    const markers = Array.isArray(message.markers)
      ? message.markers
      : message.points || message.position
      ? [message]
      : [];
    markers.forEach((marker, index) => {
      const position = marker.position || (marker.points && marker.points[0]) || {};
      items.push({
        id: `${entry.topic || "marker"}-${messageIndex}-${index}`,
        kind: "marker",
        x: Number(position.x) || 0,
        y: Number(position.y) || 0,
        radius: Math.max(6, Number(marker.scale) || 8),
        metadata: mergeAnnotationMetadata(message.metadata, marker.metadata),
        details: marker,
      });
    });
  });
  return items;
}

export function hitTestAnnotation(items: InspectableAnnotation[], x: number, y: number): ?InspectableAnnotation {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (
      item.kind === "points" &&
      item.details &&
      Array.isArray(item.details.points) &&
      item.details.points.length > 1
    ) {
      const points = item.details.points;
      for (let p = 1; p < points.length; p++) {
        if (distanceToSegment(x, y, points[p - 1].x, points[p - 1].y, points[p].x, points[p].y) <= item.radius) {
          return item;
        }
      }
    }
    if (Math.hypot(x - item.x, y - item.y) <= item.radius) {
      return item;
    }
  }
  return null;
}

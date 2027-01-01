// @flow
//
//  Copyright (c) 2026-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import CameraModel from "./CameraModel";
import type { Message } from "webviz-core/src/players/types";

function toRGBA(color: any): string {
  if (!color) {
    return "rgba(255, 255, 255, 1)";
  }
  const { r, g, b, a } = color;
  return `rgba(${Math.round((r || 0) * (r <= 1 ? 255 : 1))}, ${Math.round((g || 0) * (g <= 1 ? 255 : 1))}, ${Math.round(
    (b || 0) * (b <= 1 ? 255 : 1)
  )}, ${a == null ? 1 : a})`;
}

function mapPoint(cameraModel: ?CameraModel, point: any): { x: number, y: number } {
  const x = point && point.x != null ? point.x : 0;
  const y = point && point.y != null ? point.y : 0;
  if (cameraModel) {
    return cameraModel.unrectifyPoint({ x, y, z: 0 });
  }
  return { x, y };
}

function paintCircle(ctx, annotation, cameraModel) {
  const { x, y } = mapPoint(cameraModel, annotation.position);
  const radius = (annotation.diameter || annotation.scale || 0) / (annotation.diameter != null ? 2 : 1);
  ctx.beginPath();
  ctx.arc(x, y, Math.max(radius, 1), 0, 2 * Math.PI);
  if (annotation.fill_color && (annotation.fill_color.a == null || annotation.fill_color.a > 0)) {
    ctx.fillStyle = toRGBA(annotation.fill_color);
    ctx.fill();
  }
  ctx.lineWidth = annotation.thickness || 1;
  ctx.strokeStyle = toRGBA(annotation.outline_color);
  ctx.stroke();
}

function paintPoints(ctx, annotation, cameraModel) {
  const points = annotation.points || [];
  if (!points.length) {
    return;
  }
  const type = annotation.type;
  ctx.lineWidth = annotation.thickness || 1;
  ctx.strokeStyle = toRGBA(annotation.outline_color);
  ctx.fillStyle = toRGBA(annotation.fill_color || annotation.outline_color);
  if (type === 1 || type == null) {
    const size = annotation.thickness || 3;
    for (let i = 0; i < points.length; i++) {
      const { x, y } = mapPoint(cameraModel, points[i]);
      const color = annotation.outline_colors && annotation.outline_colors[i];
      ctx.fillStyle = toRGBA(color || annotation.outline_color || annotation.fill_color);
      ctx.beginPath();
      ctx.arc(x, y, size, 0, 2 * Math.PI);
      ctx.fill();
    }
    return;
  }
  ctx.beginPath();
  const first = mapPoint(cameraModel, points[0]);
  ctx.moveTo(first.x, first.y);
  if (type === 4) {
    for (let i = 0; i + 1 < points.length; i += 2) {
      const a = mapPoint(cameraModel, points[i]);
      const b = mapPoint(cameraModel, points[i + 1]);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    return;
  }
  for (let i = 1; i < points.length; i++) {
    const p = mapPoint(cameraModel, points[i]);
    ctx.lineTo(p.x, p.y);
  }
  if (type === 2) {
    ctx.closePath();
    if (annotation.fill_color && annotation.fill_color.a) {
      ctx.fillStyle = toRGBA(annotation.fill_color);
      ctx.fill();
    }
  }
  ctx.stroke();
}

function paintText(ctx, annotation, cameraModel) {
  const { x, y } = mapPoint(cameraModel, annotation.position);
  const fontSize = annotation.font_size || (annotation.scale ? annotation.scale * 12 : 12);
  const text = annotation.text && annotation.text.data != null ? annotation.text.data : annotation.text || "";
  ctx.font = `${fontSize}px sans-serif`;
  ctx.textBaseline = "bottom";
  const metrics = ctx.measureText(text);
  const background = annotation.background_color || (annotation.filled ? annotation.fill_color : null);
  if (background && (background.a == null || background.a > 0)) {
    ctx.fillStyle = toRGBA(background);
    ctx.fillRect(x, y - fontSize * 1.2, Math.ceil(metrics.width + 8), Math.ceil(fontSize * 1.2));
  }
  ctx.fillStyle = toRGBA(annotation.text_color || annotation.outline_color);
  ctx.fillText(text, x + 4, y);
}

export function isImageAnnotationsMessage(message: any): boolean {
  return !!(
    message &&
    (Array.isArray(message.circles) || Array.isArray(message.points) || Array.isArray(message.texts))
  );
}

export function paintImageAnnotations(ctx: CanvasRenderingContext2D, messages: Message[], cameraModel: ?CameraModel) {
  for (const { message } of messages) {
    if (!isImageAnnotationsMessage(message)) {
      continue;
    }
    ctx.save();
    try {
      for (const circle of message.circles || []) {
        paintCircle(ctx, circle, cameraModel);
      }
      for (const points of message.points || []) {
        paintPoints(ctx, points, cameraModel);
      }
      for (const text of message.texts || []) {
        paintText(ctx, text, cameraModel);
      }
    } catch (error) {
      console.warn("Unable to paint ImageAnnotations", error, message);
    }
    ctx.restore();
  }
}

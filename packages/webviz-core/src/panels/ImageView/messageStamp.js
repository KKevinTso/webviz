// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Time } from "rosbag";

function toTime(value: any): ?Time {
  if (!value || typeof value !== "object") {
    return null;
  }
  const sec = Number(value.sec);
  const nsec = Number(value.nsec);
  if (!Number.isFinite(sec) || !Number.isFinite(nsec)) {
    return null;
  }
  return { sec, nsec };
}

export function stampFromImageRelatedMessage(message: any): ?Time {
  if (!message) {
    return null;
  }
  const headerStamp = toTime(message.header && message.header.stamp);
  if (headerStamp) {
    return headerStamp;
  }
  const timestamp = toTime(message.timestamp);
  if (timestamp) {
    return timestamp;
  }
  const firstAnnotation =
    (Array.isArray(message.circles) && message.circles[0]) ||
    (Array.isArray(message.points) && message.points[0]) ||
    (Array.isArray(message.texts) && message.texts[0]);
  if (firstAnnotation) {
    const annotationStamp = toTime(firstAnnotation.timestamp);
    if (annotationStamp) {
      return annotationStamp;
    }
  }
  const firstEntity = Array.isArray(message.entities) && message.entities[0];
  if (firstEntity) {
    const entityStamp = toTime(firstEntity.timestamp);
    if (entityStamp) {
      return entityStamp;
    }
  }
  const firstMarker = Array.isArray(message.markers) && message.markers[0];
  if (firstMarker) {
    return stampFromImageRelatedMessage(firstMarker);
  }
  return null;
}

export function stampsEqual(a: ?Time, b: ?Time): boolean {
  return !!a && !!b && a.sec === b.sec && a.nsec === b.nsec;
}

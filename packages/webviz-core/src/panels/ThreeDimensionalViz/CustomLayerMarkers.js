// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { MarkerCollector, MarkerProvider } from "webviz-core/src/types/Scene";

export default class CustomLayerMarkers implements MarkerProvider {
  markers: any[];

  constructor(markers: any[] = []) {
    this.markers = markers;
  }

  setMarkers(markers: any[]) {
    this.markers = markers || [];
  }

  renderMarkers(add: MarkerCollector): void {
    this.markers.forEach((marker) => {
      if (marker.type === 0) {
        add.arrow(marker);
      } else if (marker.type === 1) {
        add.cube(marker);
      } else if (marker.type === 2) {
        add.sphere(marker);
      } else if (marker.type === 3) {
        add.cylinder(marker);
      } else if (marker.type === 4) {
        add.lineStrip(marker);
      } else if (marker.type === 5) {
        add.lineList(marker);
      } else if (marker.type === 8) {
        add.points(marker);
      } else if (marker.type === 9) {
        add.text(marker);
      } else if (marker.type === 11) {
        add.triangleList(marker);
      }
    });
  }
}

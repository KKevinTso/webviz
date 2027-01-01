// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { CustomLayerMarker } from "webviz-core/src/panels/ThreeDimensionalViz/urdf/urdfToScene";
import type { MarkerCollector, MarkerProvider } from "webviz-core/src/types/Scene";

export default class CustomLayerMarkers implements MarkerProvider {
  markers: CustomLayerMarker[];

  constructor(markers: CustomLayerMarker[] = []) {
    this.markers = markers;
  }

  setMarkers(markers: CustomLayerMarker[]) {
    this.markers = markers || [];
  }

  renderMarkers(add: MarkerCollector): void {
    this.markers.forEach((marker) => {
      if (marker.type === 1) {
        add.cube(marker);
      } else if (marker.type === 2) {
        add.sphere(marker);
      } else if (marker.type === 3) {
        add.cylinder(marker);
      }
    });
  }
}

// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { specForLayer, tileXYToQuadKey } from "./mapLayers";
import {
  extractFixesFromMessage,
  extractGeoJsonFromMessage,
  filterFixesByTimeRange,
  isMapDatatype,
  leafletStyleFromProperties,
  resolvePointStyle,
  tooltipRowsForGeoJson,
} from "./mapMessages";

const t = (sec) => ({ sec, nsec: 0 });

describe("Map messages", () => {
  it("recognizes documented location and GeoJSON datatypes", () => {
    expect(isMapDatatype("sensor_msgs/NavSatFix")).toBe(true);
    expect(isMapDatatype("sensor_msgs/msg/NavSatFix")).toBe(true);
    expect(isMapDatatype("foxglove.LocationFix")).toBe(true);
    expect(isMapDatatype("foxglove.GeoJSON")).toBe(true);
    expect(isMapDatatype("foxglove.LocationFixes")).toBe(true);
    expect(isMapDatatype("turtlesim/Pose")).toBe(false);
  });

  it("reads NavSatFix latitude and longitude", () => {
    const fixes = extractFixesFromMessage(
      { header: { frame_id: "gps" }, latitude: 37.77, longitude: -122.42, altitude: 12 },
      "sensor_msgs/NavSatFix",
      "/gps/fix",
      t(1)
    );
    expect(fixes).toHaveLength(1);
    expect(fixes[0].latitude).toBeCloseTo(37.77);
    expect(fixes[0].frameId).toBe("gps");
    expect(fixes[0].heading).toBeNull();
  });

  it("reads LocationFix heading, velocity, color, and metadata", () => {
    const fixes = extractFixesFromMessage(
      {
        frame_id: "base",
        latitude: 37.78,
        longitude: -122.41,
        heading: 1.2,
        velocity: { x: 1, y: 2, z: 0 },
        color: { r: 1, g: 0, b: 0, a: 1 },
        metadata: [{ key: "Zone", value: "north" }],
      },
      "foxglove.LocationFix",
      "/location",
      t(2)
    );
    expect(fixes[0].heading).toBeCloseTo(1.2);
    expect(fixes[0].velocity).toEqual({ x: 1, y: 2, z: 0 });
    expect(fixes[0].metadata[0]).toEqual({ key: "Zone", value: "north" });
  });

  it("expands LocationFixes and parses GeoJSON strings", () => {
    const fixes = extractFixesFromMessage(
      {
        fixes: [{ frame_id: "front", latitude: 1, longitude: 2 }, { frame_id: "rear", latitude: 3, longitude: 4 }],
      },
      "foxglove.LocationFixes",
      "/locations",
      t(3)
    );
    expect(fixes.map((fix) => fix.frameId)).toEqual(["front", "rear"]);

    const feature = extractGeoJsonFromMessage(
      {
        geojson: JSON.stringify({
          type: "Feature",
          properties: { name: "dock", metadata: { Zone: "north" }, style: { color: "#ff0000", weight: 4 } },
          geometry: { type: "Point", coordinates: [-122.4, 37.7] },
        }),
      },
      "/map",
      t(4)
    );
    expect(feature && feature.geojson.properties.name).toBe("dock");
    expect(tooltipRowsForGeoJson(feature && feature.geojson.properties)).toEqual([
      { key: "Name", value: "dock" },
      { key: "Zone", value: "north" },
    ]);
    expect(leafletStyleFromProperties(feature && feature.geojson.properties, "#000").color).toBe("#ff0000");
  });

  it("filters time ranges and falls back from arrowhead without heading", () => {
    const fixes = [
      extractFixesFromMessage({ latitude: 1, longitude: 1 }, "foxglove.LocationFix", "/a", t(1))[0],
      extractFixesFromMessage({ latitude: 2, longitude: 2 }, "foxglove.LocationFix", "/a", t(5))[0],
      extractFixesFromMessage({ latitude: 3, longitude: 3 }, "foxglove.LocationFix", "/a", t(9))[0],
    ];
    expect(filterFixesByTimeRange(fixes, "latest", t(6), 30).map((fix) => fix.latitude)).toEqual([2]);
    expect(filterFixesByTimeRange(fixes, "allPrevious", t(6), 30).map((fix) => fix.latitude)).toEqual([1, 2]);
    expect(filterFixesByTimeRange(fixes, "lastN", t(6), 2).map((fix) => fix.latitude)).toEqual([2]);
    expect(filterFixesByTimeRange(fixes, "all", t(6), 30)).toHaveLength(3);
    expect(resolvePointStyle("auto", true)).toBe("arrowhead");
    expect(resolvePointStyle("arrowhead", false)).toBe("dot");
  });

  it("builds public tile specs and quadkeys", () => {
    expect(specForLayer("street", "", 19).url).toContain("{z}/{x}/{y}");
    expect(specForLayer("satellite", "", 19).url).toContain("World_Imagery");
    expect(specForLayer("shadedRelief", "", 19).url).toContain("GEBCO");
    expect(specForLayer("custom", "https://tiles.example/{z}/{x}/{y}.png", 12).maxZoom).toBe(12);
    expect(tileXYToQuadKey(3, 5, 3)).toBe("213");
  });
});

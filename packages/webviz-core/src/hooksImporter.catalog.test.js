// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { panelsByCategory } from "webviz-core/src/hooksImporter";
import { getGlobalHooks } from "webviz-core/src/loadWebviz";

const PUBLIC_PANEL_TITLES = [
  "3D",
  "Image",
  "Plot",
  "State Transitions",
  "Raw Messages",
  "Map",
  "Log",
  "Audio",
  "Data Source Info",
  "Diagnostics",
  "Gauge",
  "Indicator",
  "Markdown",
  "Parameters",
  "Publish",
  "Service Call",
  "Table",
  "Teleop",
  "Transform Tree",
  "Topic Graph",
  "Tab",
  "Variable Slider",
];

describe("panel catalog", () => {
  it("lists every public local panel and keeps existing WebViz panels", () => {
    const catalog = panelsByCategory();
    const titles = catalog.panels.map((item) => item.title);
    expect(titles).toEqual(PUBLIC_PANEL_TITLES);
    expect(
      getGlobalHooks()
        .panelCategories()
        .map(({ key }) => key)
    ).toEqual(["panels", "webviz", "debugging"]);

    const available = catalog.panels.filter((item) => item.component && !item.notYetAvailable);
    const unavailable = catalog.panels.filter((item) => item.notYetAvailable);
    expect(available.map((item) => item.title)).toEqual([
      "3D",
      "Image",
      "Plot",
      "State Transitions",
      "Raw Messages",
      "Map",
      "Log",
      "Audio",
      "Data Source Info",
      "Diagnostics",
      "Gauge",
      "Indicator",
      "Markdown",
      "Parameters",
      "Publish",
      "Service Call",
      "Table",
      "Teleop",
      "Transform Tree",
      "Topic Graph",
      "Tab",
      "Variable Slider",
    ]);
    expect(unavailable.map((item) => item.title)).toEqual([]);
    unavailable.forEach((item) => {
      expect(item.component).toBeUndefined();
    });

    expect(catalog.webviz.map((item) => item.title)).toEqual([
      "2D Plot",
      "Diagnostics – Detail",
      "Global Variables",
      "Global Variable Dropdown",
      "User Scripts",
      "Notes",
      "Webviz Internals",
      "rosout",
    ]);
    expect(catalog.panels.find((item) => item.title === "Log").component.panelType).toBe("Log");
    expect(catalog.webviz.find((item) => item.title === "rosout").component.panelType).toBe("RosOut");
    expect(catalog.panels.find((item) => item.title === "3D").component.panelType).toBe("3D Panel");
    expect(catalog.panels.find((item) => item.title === "Transform Tree").component.panelType).toBe("TransformTree");
    expect(catalog.panels.find((item) => item.title === "Image").component.panelType).toBe("ImageViewPanel");
    expect(catalog.panels.find((item) => item.title === "Map").component.panelType).toBe("Map");
    expect(catalog.panels.find((item) => item.title === "Gauge").component.panelType).toBe("Gauge");
    expect(catalog.panels.find((item) => item.title === "Indicator").component.panelType).toBe("Indicator");
    expect(catalog.panels.find((item) => item.title === "Markdown").component.panelType).toBe("Markdown");
    expect(catalog.panels.find((item) => item.title === "Parameters").component.panelType).toBe("Parameters");
    expect(catalog.panels.find((item) => item.title === "Service Call").component.panelType).toBe("ServiceCall");
    expect(catalog.panels.find((item) => item.title === "Teleop").component.panelType).toBe("Teleop");
    expect(catalog.panels.find((item) => item.title === "Topic Graph").component.panelType).toBe("TopicGraph");
    expect(catalog.panels.find((item) => item.title === "Variable Slider").component.panelType).toBe(
      "GlobalVariableSliderPanel"
    );
  });
});

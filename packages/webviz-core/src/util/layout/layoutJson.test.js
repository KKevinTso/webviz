// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  normalizeImportedLayout,
  parseLayoutJsonText,
  serializeLayoutForExport,
} from "webviz-core/src/util/layout/layoutJson";

const samplePanels = {
  layout: {
    direction: "row",
    first: "RawMessages!abc",
    second: "Plot!def",
    splitPercentage: 40,
  },
  savedProps: {
    "RawMessages!abc": { topicPath: "/turtle1/pose" },
    "Plot!def": { paths: [{ value: "/turtle1/pose.x", enabled: true }] },
  },
  globalVariables: { robot_id: 7 },
  userNodes: {},
  linkedGlobalVariables: [],
  playbackConfig: { speed: 1, messageOrder: "receiveTime", timeDisplayMethod: "ROS" },
  version: 19,
};

describe("layoutJson", () => {
  it("exports panel configs, variables, playback settings, and a configById alias", () => {
    const exported = serializeLayoutForExport(samplePanels);
    expect(exported.layout).toEqual(samplePanels.layout);
    expect(exported.savedProps).toEqual(samplePanels.savedProps);
    expect(exported.configById).toEqual(samplePanels.savedProps);
    expect(exported.globalVariables).toEqual({ robot_id: 7 });
    expect(exported.playbackConfig).toEqual(samplePanels.playbackConfig);
    expect(exported.version).toEqual(19);
  });

  it("imports mosaic JSON that stores panel configs in configById", () => {
    const imported = normalizeImportedLayout({
      layout: samplePanels.layout,
      configById: samplePanels.savedProps,
      variables: { robot_id: 7 },
      playbackConfig: { speed: 1 },
    });
    expect(imported.layout).toEqual(samplePanels.layout);
    expect(imported.savedProps).toEqual(samplePanels.savedProps);
    expect(imported.globalVariables).toEqual({ robot_id: 7 });
    expect(imported.playbackConfig).toEqual({ speed: 1 });
  });

  it("prefers savedProps when both savedProps and configById are present", () => {
    const imported = normalizeImportedLayout({
      layout: "RawMessages!abc",
      savedProps: { "RawMessages!abc": { topicPath: "/from-saved" } },
      configById: { "RawMessages!abc": { topicPath: "/from-config" } },
    });
    expect(imported.savedProps["RawMessages!abc"].topicPath).toEqual("/from-saved");
  });

  it("parses pretty-printed layout JSON text", () => {
    const text = JSON.stringify(serializeLayoutForExport(samplePanels), null, 2);
    const imported = parseLayoutJsonText(text);
    expect(imported.savedProps).toEqual(samplePanels.savedProps);
    expect(imported.globalVariables).toEqual({ robot_id: 7 });
  });

  it("rejects non-object layout JSON", () => {
    expect(() => normalizeImportedLayout(["not", "a", "layout"])).toThrow("Layout JSON must be an object");
  });
});

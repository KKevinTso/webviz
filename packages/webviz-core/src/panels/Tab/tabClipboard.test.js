// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  cloneTabPayload,
  parseTabClipboard,
  serializeTab,
  TAB_CLIPBOARD_KIND,
} from "webviz-core/src/panels/Tab/tabClipboard";

describe("tab clipboard", () => {
  const savedProps = {
    "RawMessages!src": { topicPath: "/turtle1/pose" },
    "Plot!src": { paths: [{ value: "/turtle1/pose.x" }] },
    "Tab!nested": {
      activeTabIdx: 0,
      tabs: [{ title: "Inner", layout: "RawMessages!src" }],
    },
    "NodePlayground!src": { selectedNodeId: "script-1" },
  };
  const userNodes = {
    "script-1": { name: "pose", sourceCode: "export default () => {};" },
  };

  it("serializes a tab with nested panel configs and user scripts", () => {
    const payload = serializeTab({
      tab: {
        title: "Sensors",
        layout: { direction: "row", first: "Plot!src", second: "NodePlayground!src" },
      },
      savedProps,
      userNodes,
    });
    expect(payload.kind).toEqual(TAB_CLIPBOARD_KIND);
    expect(payload.title).toEqual("Sensors");
    expect(payload.savedProps["Plot!src"].paths[0].value).toEqual("/turtle1/pose.x");
    expect(payload.savedProps["NodePlayground!src"].selectedNodeId).toEqual("script-1");
    expect(payload.userNodes["script-1"].name).toEqual("pose");
  });

  it("clones a tab onto new panel and script ids while keeping configuration", () => {
    const payload = serializeTab({
      tab: { title: "Nested", layout: "Tab!nested" },
      savedProps,
      userNodes,
    });
    const cloned = cloneTabPayload(payload);
    expect(cloned.tab.title).toEqual("Nested");
    expect(cloned.tab.layout).not.toEqual("Tab!nested");
    const nestedId = cloned.tab.layout;
    expect(typeof nestedId).toEqual("string");
    const nestedConfig = cloned.savedProps[nestedId];
    expect(nestedConfig.tabs[0].title).toEqual("Inner");
    const rawId = nestedConfig.tabs[0].layout;
    expect(rawId).not.toEqual("RawMessages!src");
    expect(cloned.savedProps[rawId].topicPath).toEqual("/turtle1/pose");
  });

  it("parses a copied tab and rejects unrelated clipboard text", () => {
    const payload = serializeTab({
      tab: { title: "Pose", layout: "RawMessages!src" },
      savedProps,
      userNodes: {},
    });
    expect(parseTabClipboard(JSON.stringify(payload)).title).toEqual("Pose");
    expect(parseTabClipboard("not a tab")).toEqual(null);
    expect(parseTabClipboard(JSON.stringify({ kind: "other" }))).toEqual(null);
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mergeTopicGraphConfig } from "./topicGraphConfig";
import { buildTopicGraphModel, fitTransform, layoutTopicGraph } from "./topicGraphModel";

const graph = {
  publishedTopics: [
    { name: "/connected", publisherIds: ["/talker"] },
    { name: "/published_only", publisherIds: ["/talker"] },
  ],
  subscribedTopics: [
    { name: "/connected", subscriberIds: ["/listener"] },
    { name: "/subscribed_only", subscriberIds: ["/listener"] },
  ],
  advertisedServices: [{ name: "/reset", providerIds: ["/listener"] }],
};

describe("Topic Graph model", () => {
  it("uses documented defaults", () => {
    expect(mergeTopicGraphConfig({})).toEqual({
      orientation: "vertical",
      showServices: true,
      topicGroup: "all",
      dataSource: "A",
    });
  });

  it("builds nodes, topics, services, and publish/subscribe arrow direction", () => {
    const model = buildTopicGraphModel(graph, {
      topicGroup: "all",
      showServices: true,
      dataSource: "A",
      comparison: false,
    });
    expect(model.items.map((item) => item.id).sort()).toEqual(
      [
        "node:/listener",
        "node:/talker",
        "service:/reset",
        "topic:/connected",
        "topic:/published_only",
        "topic:/subscribed_only",
      ].sort()
    );
    expect(model.edges).toEqual(
      expect.arrayContaining([
        { id: "pub:/talker->/connected", from: "node:/talker", to: "topic:/connected" },
        { id: "sub:/connected->/listener", from: "topic:/connected", to: "node:/listener" },
        { id: "svc:/listener->/reset", from: "node:/listener", to: "service:/reset" },
      ])
    );
  });

  it("filters topic groups and can hide services", () => {
    const connected = buildTopicGraphModel(graph, {
      topicGroup: "connected",
      showServices: false,
      dataSource: "A",
      comparison: false,
    });
    expect(connected.items.filter((item) => item.kind === "topic").map((item) => item.name)).toEqual(["/connected"]);
    expect(connected.items.some((item) => item.kind === "service")).toBe(false);

    const disconnectedPublished = buildTopicGraphModel(graph, {
      topicGroup: "disconnectedPublished",
      showServices: true,
      dataSource: "A",
      comparison: false,
    });
    expect(disconnectedPublished.items.filter((item) => item.kind === "topic").map((item) => item.name)).toEqual([
      "/published_only",
    ]);
  });

  it("lays the graph out and can fit it in the viewport", () => {
    const model = buildTopicGraphModel(graph, {
      topicGroup: "all",
      showServices: true,
      dataSource: "A",
      comparison: false,
    });
    const vertical = layoutTopicGraph(model, "vertical");
    const horizontal = layoutTopicGraph(model, "horizontal");
    expect(vertical.length).toBe(model.items.length);
    const talker = vertical.find((item) => item.id === "node:/talker");
    const connected = vertical.find((item) => item.id === "topic:/connected");
    expect(talker && connected && talker.y).toBeLessThan(connected ? connected.y : 0);
    const leftTalker = horizontal.find((item) => item.id === "node:/talker");
    const leftConnected = horizontal.find((item) => item.id === "topic:/connected");
    expect(leftTalker && leftConnected && leftTalker.x).toBeLessThan(leftConnected ? leftConnected.x : 0);
    const fit = fitTransform(vertical, { width: 640, height: 400 });
    expect(fit.scale).toBeGreaterThan(0);
  });
});

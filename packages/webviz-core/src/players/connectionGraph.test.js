// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  applyConnectionGraphUpdate,
  connectionGraphFromRosNodes,
  emptyConnectionGraphState,
  snapshotConnectionGraph,
} from "./connectionGraph";

describe("connectionGraph", () => {
  it("replaces publishers, subscribers, and providers and removes names", () => {
    let state = emptyConnectionGraphState();
    state = applyConnectionGraphUpdate(state, {
      publishedTopics: [{ name: "/foo", publisherIds: ["/node_1"] }],
      subscribedTopics: [{ name: "/foo", subscriberIds: ["/node_2"] }],
      advertisedServices: [{ name: "/set_bool", providerIds: ["/node_2"] }],
    });
    state = applyConnectionGraphUpdate(state, {
      publishedTopics: [
        { name: "/foo", publisherIds: ["/node_1", "/node_3"] },
        { name: "/bar", publisherIds: ["/node_1"] },
      ],
      removedTopics: [],
      removedServices: [],
    });
    expect(snapshotConnectionGraph(state)).toEqual({
      publishedTopics: [
        { name: "/bar", publisherIds: ["/node_1"] },
        { name: "/foo", publisherIds: ["/node_1", "/node_3"] },
      ],
      subscribedTopics: [{ name: "/foo", subscriberIds: ["/node_2"] }],
      advertisedServices: [{ name: "/set_bool", providerIds: ["/node_2"] }],
    });

    state = applyConnectionGraphUpdate(state, {
      removedTopics: ["/bar"],
      removedServices: ["/set_bool"],
    });
    expect(snapshotConnectionGraph(state).publishedTopics.map((topic) => topic.name)).toEqual(["/foo"]);
    expect(snapshotConnectionGraph(state).advertisedServices).toEqual([]);
  });

  it("builds a snapshot from ROS node details", () => {
    expect(
      connectionGraphFromRosNodes(
        [
          { name: "/talker", publishing: ["/chatter"], subscribed: [], services: [] },
          { name: "/listener", publishing: [], subscribed: ["/chatter"], services: ["/reset"] },
        ],
        ["/reset"]
      )
    ).toEqual({
      publishedTopics: [{ name: "/chatter", publisherIds: ["/talker"] }],
      subscribedTopics: [{ name: "/chatter", subscriberIds: ["/listener"] }],
      advertisedServices: [{ name: "/reset", providerIds: ["/listener"] }],
    });
  });
});

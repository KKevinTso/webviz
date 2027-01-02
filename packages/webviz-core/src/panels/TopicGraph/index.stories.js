// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { storiesOf } from "@storybook/react";
import React from "react";

import TopicGraph from "webviz-core/src/panels/TopicGraph";
import { DEFAULT_TOPIC_GRAPH_CONFIG } from "webviz-core/src/panels/TopicGraph/topicGraphConfig";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const liveGraph = {
  publishedTopics: [
    { name: "/camera", publisherIds: ["/camera_driver"] },
    { name: "/detections", publisherIds: ["/perception"] },
  ],
  subscribedTopics: [
    { name: "/camera", subscriberIds: ["/perception"] },
    { name: "/detections", subscriberIds: ["/planner"] },
  ],
  advertisedServices: [{ name: "/reset", providerIds: ["/planner"] }],
};

storiesOf("<TopicGraph>", module)
  .add("recorded source", () => {
    return (
      <PanelSetup fixture={{ frame: {}, topics: [], capabilities: [] }}>
        <TopicGraph config={DEFAULT_TOPIC_GRAPH_CONFIG} saveConfig={() => {}} />
      </PanelSetup>
    );
  })
  .add("live source", () => {
    return (
      <PanelSetup
        fixture={{
          frame: {},
          topics: [],
          capabilities: [PlayerCapabilities.connectionGraph],
          activeData: { connectionGraph: liveGraph, connectionGraphReady: true },
        }}>
        <TopicGraph config={DEFAULT_TOPIC_GRAPH_CONFIG} saveConfig={() => {}} />
      </PanelSetup>
    );
  });

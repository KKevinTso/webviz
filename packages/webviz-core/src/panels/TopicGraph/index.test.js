// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";
import { act } from "react-dom/test-utils";

import TopicGraph from "webviz-core/src/panels/TopicGraph";
import { DEFAULT_TOPIC_GRAPH_CONFIG } from "webviz-core/src/panels/TopicGraph/topicGraphConfig";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const liveGraph = {
  publishedTopics: [
    { name: "/camera", publisherIds: ["/camera_driver"] },
    { name: "/debug", publisherIds: ["/camera_driver"] },
  ],
  subscribedTopics: [{ name: "/camera", subscriberIds: ["/perception"] }],
  advertisedServices: [{ name: "/reset", providerIds: ["/perception"] }],
};

function liveFixture(graph = liveGraph) {
  return {
    topics: [],
    datatypes: {},
    frame: {},
    capabilities: [PlayerCapabilities.connectionGraph],
    activeData: { connectionGraph: graph, connectionGraphReady: true },
  };
}

describe("Topic Graph panel", () => {
  it("does not update its state on first render", () => {
    const saveConfig = jest.fn();
    mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <TopicGraph config={DEFAULT_TOPIC_GRAPH_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it("says a live connection is required on a recorded source and does not draw recorded topics", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/turtle1/pose", datatype: "turtlesim/Pose" }],
          datatypes: {},
          frame: {},
          capabilities: [],
        }}>
        <TopicGraph config={DEFAULT_TOPIC_GRAPH_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='topic-graph-status']")
        .hostNodes()
        .text()
    ).toContain("A live connection is required");
    expect(wrapper.find("[data-test='topic-graph-item-topic']").hostNodes()).toHaveLength(0);
    expect(wrapper.find("[data-test='topic-graph-zoom-fit']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='topic-graph-orientation']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='topic-graph-services']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='topic-graph-topic-groups']").hostNodes()).toHaveLength(1);
  });

  it("renders a live graph and documented controls", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={liveFixture()}>
        <TopicGraph config={DEFAULT_TOPIC_GRAPH_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='topic-graph-item-node']").hostNodes()).toHaveLength(2);
    expect(wrapper.find("[data-test='topic-graph-item-topic']").hostNodes()).toHaveLength(2);
    expect(wrapper.find("[data-test='topic-graph-item-service']").hostNodes()).toHaveLength(1);
    const publishEdge = wrapper.find("[data-from='node:/camera_driver'][data-to='topic:/camera']").hostNodes();
    const subscribeEdge = wrapper.find("[data-from='topic:/camera'][data-to='node:/perception']").hostNodes();
    expect(publishEdge).toHaveLength(1);
    expect(subscribeEdge).toHaveLength(1);

    act(() => {
      wrapper
        .find("[data-test='topic-graph-orientation']")
        .hostNodes()
        .simulate("click");
    });
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({ orientation: "horizontal" }));

    act(() => {
      wrapper
        .find("[data-test='topic-graph-services']")
        .hostNodes()
        .simulate("click");
    });
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({ showServices: false }));

    act(() => {
      wrapper
        .find("[data-test='topic-graph-topic-groups']")
        .hostNodes()
        .simulate("click");
    });
    wrapper.update();
    expect(wrapper.find("[data-test='topic-graph-topic-menu']").hostNodes()).toHaveLength(1);
    act(() => {
      wrapper
        .find("[data-test='topic-graph-group-connected']")
        .hostNodes()
        .simulate("change");
    });
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({ topicGroup: "connected" }));
  });

  it("hides services and disconnected topics from config", () => {
    const wrapper = mount(
      <PanelSetup fixture={liveFixture()}>
        <TopicGraph
          config={{ ...DEFAULT_TOPIC_GRAPH_CONFIG, showServices: false, topicGroup: "connected" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='topic-graph-item-service']").hostNodes()).toHaveLength(0);
    expect(wrapper.find("[data-test='topic-graph-item-topic']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='topic-graph-services-label']")
        .hostNodes()
        .text()
    ).toBe("Hiding services");
  });
});

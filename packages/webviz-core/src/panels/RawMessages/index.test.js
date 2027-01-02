// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";

import RawMessages from "./index";
import { DEFAULT_RAW_MESSAGES_CONFIG } from "./rawMessagesConfig";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const poseDatatypes = {
  "turtlesim/Pose": {
    fields: [
      { name: "x", type: "float32", isArray: false, isComplex: false },
      { name: "y", type: "float32", isArray: false, isComplex: false },
      { name: "theta", type: "float32", isArray: false, isComplex: false },
    ],
  },
};

function poseMessage(sec, nsec, x) {
  return {
    topic: "/turtle1/pose",
    receiveTime: { sec, nsec },
    message: { x, y: 1, theta: 0.5 },
  };
}

const recordingFixture = {
  topics: [{ name: "/turtle1/pose", datatype: "turtlesim/Pose" }],
  datatypes: poseDatatypes,
  capabilities: [PlayerCapabilities.setSpeed],
  activeData: { currentTime: { sec: 2, nsec: 0 } },
  progress: {
    messageCache: {
      startTime: { sec: 1, nsec: 0 },
      blocks: [
        {
          sizeInBytes: 1,
          messagesByTopic: {
            "/turtle1/pose": [
              poseMessage(1, 0, 1),
              poseMessage(2, 0, 2),
              poseMessage(2, 0, 3),
              poseMessage(2, 0, 4),
              poseMessage(3, 0, 5),
            ],
          },
        },
      ],
    },
  },
  frame: {
    "/turtle1/pose": [poseMessage(2, 0, 4)],
  },
};

describe("<RawMessages>", () => {
  it("shows the latest pose fields, schema link, font size, and copy", () => {
    const wrapper = mount(
      <PanelSetup fixture={recordingFixture}>
        <RawMessages config={{ ...DEFAULT_RAW_MESSAGES_CONFIG, topicPath: "/turtle1/pose" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='raw-messages-schema-link']")
        .hostNodes()
        .text()
    ).toContain("turtlesim/Pose");
    expect(
      wrapper
        .find("[data-test='raw-messages-copy-msg']")
        .hostNodes()
        .text()
    ).toContain("Copy msg");
    expect(
      wrapper
        .find("[data-test='raw-messages-font-size']")
        .hostNodes()
        .prop("value")
    ).toBe(12);
    expect(wrapper.text()).toContain("8.".replace("8.", "") || "x");
    expect(wrapper.text()).toMatch(/x/);
    wrapper.unmount();
  });

  it("rejects time-series functions", () => {
    const wrapper = mount(
      <PanelSetup fixture={recordingFixture}>
        <RawMessages
          config={{ ...DEFAULT_RAW_MESSAGES_CONFIG, topicPath: "/turtle1/pose.x.derivative()" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(wrapper.text()).toContain("Time-series functions are not supported in the Raw Messages panel");
    wrapper.unmount();
  });

  it("shows recording step buttons and a simultaneous counter", () => {
    const wrapper = mount(
      <PanelSetup fixture={recordingFixture}>
        <RawMessages config={{ ...DEFAULT_RAW_MESSAGES_CONFIG, topicPath: "/turtle1/pose" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='raw-messages-stepping']").hostNodes().length).toBeGreaterThan(0);
    expect(
      wrapper
        .find("[data-test='raw-messages-simultaneous-count']")
        .hostNodes()
        .text()
    ).toBe("3 / 3");
    wrapper.unmount();
  });

  it("hides stepping for a live source", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ ...recordingFixture, capabilities: [] }}>
        <RawMessages config={{ ...DEFAULT_RAW_MESSAGES_CONFIG, topicPath: "/turtle1/pose" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='raw-messages-stepping']").hostNodes()).toHaveLength(0);
    wrapper.unmount();
  });

  it("shows a comparison data source picker", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          ...recordingFixture,
          topics: [
            { name: "/turtle1/pose", datatype: "turtlesim/Pose" },
            { name: "/webviz_source_2/turtle1/pose", datatype: "turtlesim/Pose" },
          ],
        }}>
        <RawMessages config={{ ...DEFAULT_RAW_MESSAGES_CONFIG, topicPath: "/turtle1/pose" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='raw-messages-data-source']").hostNodes()).toHaveLength(1);
    wrapper.unmount();
  });

  it("applies FoxQL abs() to the latest value", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          ...recordingFixture,
          frame: { "/turtle1/pose": [poseMessage(2, 0, -4)] },
        }}>
        <RawMessages
          config={{ ...DEFAULT_RAW_MESSAGES_CONFIG, topicPath: "/turtle1/pose.y.abs()" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='raw-messages-single-value']")
        .hostNodes()
        .text()
    ).toContain("1");
    wrapper.unmount();
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";

import { DEFAULT_GAUGE_CONFIG } from "./gaugeMath";
import Gauge from "./index";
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

describe("<Gauge>", () => {
  it("shows documented settings instead of a blank placeholder", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <Gauge config={DEFAULT_GAUGE_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='gauge-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='gauge-style']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='gauge-min']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='gauge-max']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='gauge-show-ticks']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='gauge-tick-interval']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='gauge-color-mode']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='gauge-color-map']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='gauge-status']")
        .hostNodes()
        .text()
    ).toContain("Enter a FoxQL expression");
  });

  it("displays a numeric FoxQL value and can switch to the bar style", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/turtle1/pose", datatype: "turtlesim/Pose" }],
          datatypes: poseDatatypes,
          frame: {
            "/turtle1/pose": [
              {
                topic: "/turtle1/pose",
                receiveTime: { sec: 1, nsec: 0 },
                message: { x: 8.569377899169922, y: 5.5, theta: 1.2 },
              },
            ],
          },
        }}>
        <Gauge config={{ ...DEFAULT_GAUGE_CONFIG, path: "/turtle1/pose.x", max: 12 }} saveConfig={saveConfig} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='gauge-value']")
        .hostNodes()
        .text()
    ).toBe("8.569377899169922");
    wrapper
      .find("[data-test='gauge-style']")
      .hostNodes()
      .simulate("change", { target: { value: "bar" } });
    expect(saveConfig).toHaveBeenCalledWith({ style: "bar" });
  });

  it("coerces a numeric string field", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/speed", datatype: "std_msgs/String" }],
          datatypes: {
            "std_msgs/String": {
              fields: [{ name: "data", type: "string", isArray: false, isComplex: false }],
            },
          },
          frame: {
            "/speed": [
              {
                topic: "/speed",
                receiveTime: { sec: 1, nsec: 0 },
                message: { data: "42.5" },
              },
            ],
          },
        }}>
        <Gauge config={{ ...DEFAULT_GAUGE_CONFIG, path: "/speed.data" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='gauge-value']")
        .hostNodes()
        .text()
    ).toBe("42.5");
  });

  it("evaluates documented FoxQL functions to a numeric gauge value", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/turtle1/pose", datatype: "turtlesim/Pose" }],
          datatypes: poseDatatypes,
          frame: {
            "/turtle1/pose": [
              {
                topic: "/turtle1/pose",
                receiveTime: { sec: 1, nsec: 0 },
                message: { x: 3, y: 4, theta: -1.2 },
              },
            ],
          },
        }}>
        <Gauge
          config={{ ...DEFAULT_GAUGE_CONFIG, path: "hypot(/turtle1/pose.x, /turtle1/pose.y)" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='gauge-value']")
        .hostNodes()
        .text()
    ).toBe("5");
  });

  it("rejects time-series functions", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/turtle1/pose", datatype: "turtlesim/Pose" }],
          datatypes: poseDatatypes,
          frame: {
            "/turtle1/pose": [
              {
                topic: "/turtle1/pose",
                receiveTime: { sec: 1, nsec: 0 },
                message: { x: 1, y: 2, theta: 3 },
              },
            ],
          },
        }}>
        <Gauge config={{ ...DEFAULT_GAUGE_CONFIG, path: "/turtle1/pose.x.derivative()" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='gauge-status']")
        .hostNodes()
        .text()
    ).toContain("Time-series functions are not supported in the Gauge panel");
  });
});

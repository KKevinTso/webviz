// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";

import Indicator from "./index";
import { DEFAULT_INDICATOR_CONFIG } from "./indicatorMath";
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

const poseFixture = {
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
};

describe("<Indicator>", () => {
  it("shows documented settings instead of a blank placeholder", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <Indicator config={DEFAULT_INDICATOR_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='indicator-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='indicator-style']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='indicator-add-rule']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='indicator-fallback-label']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='indicator-fallback-color']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='indicator-font-size']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='indicator-status']")
        .hostNodes()
        .text()
    ).toContain("Enter a FoxQL expression");
  });

  it("displays a matching rule and can switch to the background style", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={poseFixture}>
        <Indicator
          config={{
            ...DEFAULT_INDICATOR_CONFIG,
            path: "/turtle1/pose.x",
            rules: [{ operator: ">", rawValue: "8", color: "#c62828", label: "Far" }],
            fallbackLabel: "Near",
            fallbackColor: "#2e7d32",
          }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='indicator-label']")
        .hostNodes()
        .text()
    ).toBe("Far");
    expect(
      wrapper
        .find("[data-test='indicator-display']")
        .hostNodes()
        .prop("data-color")
    ).toBe("#c62828");
    expect(wrapper.find("[data-test='indicator-bulb']").hostNodes()).toHaveLength(1);
    wrapper
      .find("[data-test='indicator-style']")
      .hostNodes()
      .simulate("change", { target: { value: "background" } });
    expect(saveConfig).toHaveBeenCalledWith({ style: "background" });
  });

  it("uses the fallback label when no rule matches", () => {
    const wrapper = mount(
      <PanelSetup fixture={poseFixture}>
        <Indicator
          config={{
            ...DEFAULT_INDICATOR_CONFIG,
            path: "/turtle1/pose.x",
            rules: [{ operator: "<", rawValue: "1", color: "#c62828", label: "Low" }],
            fallbackLabel: "Nominal",
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='indicator-label']")
        .hostNodes()
        .text()
    ).toBe("Nominal");
  });

  it("evaluates documented FoxQL functions", () => {
    const wrapper = mount(
      <PanelSetup fixture={poseFixture}>
        <Indicator
          config={{
            ...DEFAULT_INDICATOR_CONFIG,
            path: "hypot(/turtle1/pose.x, /turtle1/pose.y)",
            rules: [{ operator: ">", rawValue: "9", color: "#c62828", label: "Long" }],
            fallbackLabel: "Short",
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='indicator-status']")
        .hostNodes()
        .text()
    ).toContain("10.");
    expect(
      wrapper
        .find("[data-test='indicator-label']")
        .hostNodes()
        .text()
    ).toBe("Long");
  });

  it("rejects time-series functions", () => {
    const wrapper = mount(
      <PanelSetup fixture={poseFixture}>
        <Indicator
          config={{ ...DEFAULT_INDICATOR_CONFIG, path: "/turtle1/pose.x.derivative()" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='indicator-status']")
        .hostNodes()
        .text()
    ).toContain("Time-series functions are not supported in the Indicator panel");
  });

  it("reorders rules with the action menu", () => {
    const saveConfig = jest.fn();
    const rules = [
      { operator: ">", rawValue: "8", color: "#c62828", label: "Far" },
      { operator: ">", rawValue: "1", color: "#2e7d32", label: "Ok" },
    ];
    const wrapper = mount(
      <PanelSetup fixture={poseFixture}>
        <Indicator config={{ ...DEFAULT_INDICATOR_CONFIG, path: "/turtle1/pose.x", rules }} saveConfig={saveConfig} />
      </PanelSetup>
    );
    wrapper
      .find("[data-test='indicator-rule-down-0']")
      .hostNodes()
      .simulate("click");
    expect(saveConfig).toHaveBeenCalledWith({
      rules: [rules[1], rules[0]],
    });
  });
});

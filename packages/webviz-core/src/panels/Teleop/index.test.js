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

import Teleop from "webviz-core/src/panels/Teleop";
import { DEFAULT_TELEOP_CONFIG } from "webviz-core/src/panels/Teleop/teleopConfig";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const twistDatatypes = {
  "geometry_msgs/Twist": {
    fields: [
      { name: "linear", type: "geometry_msgs/Vector3", isArray: false, isComplex: true },
      { name: "angular", type: "geometry_msgs/Vector3", isArray: false, isComplex: true },
    ],
  },
  "geometry_msgs/Vector3": {
    fields: [
      { name: "x", type: "float64", isArray: false, isComplex: false },
      { name: "y", type: "float64", isArray: false, isComplex: false },
      { name: "z", type: "float64", isArray: false, isComplex: false },
    ],
  },
};

function liveFixture(publish: JestMockFn<any, any>) {
  return {
    topics: [{ name: "/cmd_vel", datatype: "geometry_msgs/Twist" }],
    datatypes: twistDatatypes,
    frame: {},
    capabilities: [PlayerCapabilities.advertise],
    publish,
  };
}

describe("Teleop panel", () => {
  it("does not update its state on first render", async () => {
    const saveConfig = jest.fn();
    mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <Teleop config={DEFAULT_TELEOP_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it("shows documented settings, the directional pad, and disables buttons without a live source", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <Teleop config={DEFAULT_TELEOP_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='teleop-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-publish-rate']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-topic']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-stop-on-release']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-up-field']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-down-value']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-left-field']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-right-value']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-stop-field']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-button-up']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-button-down']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-button-left']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-button-right']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='teleop-button-stop']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='teleop-status']")
        .hostNodes()
        .text()
    ).toContain("live connection that supports publishing");
    expect(
      wrapper
        .find("[data-test='teleop-button-up']")
        .hostNodes()
        .props().disabled
    ).toBe(true);
  });

  it("shows helper text when the publish rate is misconfigured", () => {
    const wrapper = mount(
      <PanelSetup fixture={liveFixture(jest.fn())}>
        <Teleop config={{ ...DEFAULT_TELEOP_CONFIG, publishRate: 0 }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='teleop-rate-error']")
        .hostNodes()
        .text()
    ).toContain("greater than 0");
    expect(
      wrapper
        .find("[data-test='teleop-button-up']")
        .hostNodes()
        .props().disabled
    ).toBe(true);
  });

  it("publishes different Twist commands for different pad buttons", () => {
    const publish = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={liveFixture(publish)}>
        <Teleop config={{ ...DEFAULT_TELEOP_CONFIG, stopOnRelease: false }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    act(() => {
      wrapper
        .find("[data-test='teleop-button-up']")
        .hostNodes()
        .simulate("mousedown");
    });
    expect(publish).toHaveBeenCalledWith({
      topic: "/cmd_vel",
      msg: { linear: { x: 1, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } },
    });
    act(() => {
      wrapper
        .find("[data-test='teleop-button-up']")
        .hostNodes()
        .simulate("mouseup");
      window.dispatchEvent(new window.MouseEvent("mouseup"));
    });
    act(() => {
      wrapper
        .find("[data-test='teleop-button-left']")
        .hostNodes()
        .simulate("mousedown");
    });
    expect(publish).toHaveBeenLastCalledWith({
      topic: "/cmd_vel",
      msg: { linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 1 } },
    });
  });

  it("does not send the stop button message on release when stop on release is off", () => {
    const publish = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={liveFixture(publish)}>
        <Teleop config={{ ...DEFAULT_TELEOP_CONFIG, stopOnRelease: false }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    act(() => {
      wrapper
        .find("[data-test='teleop-button-up']")
        .hostNodes()
        .simulate("mousedown");
    });
    act(() => {
      window.dispatchEvent(new window.MouseEvent("mouseup"));
    });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenLastCalledWith({
      topic: "/cmd_vel",
      msg: { linear: { x: 1, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } },
    });
  });

  it("sends the stop button message when a directional button is released", () => {
    const publish = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={liveFixture(publish)}>
        <Teleop config={{ ...DEFAULT_TELEOP_CONFIG, stopOnRelease: true }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    act(() => {
      wrapper
        .find("[data-test='teleop-button-up']")
        .hostNodes()
        .simulate("mousedown");
    });
    act(() => {
      window.dispatchEvent(new window.MouseEvent("mouseup"));
    });
    expect(publish).toHaveBeenLastCalledWith({
      topic: "/cmd_vel",
      msg: { linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } },
    });
  });

  it("publishes the stop button command when the center button is pressed", () => {
    const publish = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={liveFixture(publish)}>
        <Teleop
          config={{ ...DEFAULT_TELEOP_CONFIG, stopButton: { field: "linear-x", value: 0 } }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    act(() => {
      wrapper
        .find("[data-test='teleop-button-stop']")
        .hostNodes()
        .simulate("mousedown");
    });
    expect(publish).toHaveBeenCalledWith({
      topic: "/cmd_vel",
      msg: { linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } },
    });
  });

  it("uses a configured button field and value", () => {
    const publish = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={liveFixture(publish)}>
        <Teleop
          config={{
            ...DEFAULT_TELEOP_CONFIG,
            stopOnRelease: false,
            upButton: { field: "linear-x", value: 0.3 },
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    act(() => {
      wrapper
        .find("[data-test='teleop-button-up']")
        .hostNodes()
        .simulate("mousedown");
    });
    expect(publish).toHaveBeenCalledWith({
      topic: "/cmd_vel",
      msg: { linear: { x: 0.3, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } },
    });
  });

  it("shows the comparison data source picker when slot B topics exist", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [
            { name: "/cmd_vel", datatype: "geometry_msgs/Twist" },
            { name: "/webviz_source_2/cmd_vel", datatype: "geometry_msgs/Twist" },
          ],
          datatypes: twistDatatypes,
          frame: {},
          capabilities: [],
        }}>
        <Teleop config={DEFAULT_TELEOP_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='teleop-data-source']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='teleop-data-source-wrap']")
        .hostNodes()
        .text()
    ).toContain("Data source");
    expect(
      wrapper
        .find("[data-test='teleop-data-source']")
        .hostNodes()
        .text()
    ).toContain("Slot A");
    expect(
      wrapper
        .find("[data-test='teleop-data-source']")
        .hostNodes()
        .text()
    ).toContain("Slot B");
  });
});

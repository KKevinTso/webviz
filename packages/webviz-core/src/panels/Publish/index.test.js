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

import Publish from "webviz-core/src/panels/Publish";
import { DEFAULT_PUBLISH_CONFIG } from "webviz-core/src/panels/Publish/publishConfig";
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
  "std_msgs/String": {
    fields: [{ name: "data", type: "string", isArray: false, isComplex: false }],
  },
};

describe("Publish panel", () => {
  it("does not update its state on first render", async () => {
    const saveConfig = jest.fn();
    mount(
      <PanelSetup
        fixture={{
          topics: [],
          datatypes: { "std_msgs/String": { fields: [{ name: "data", type: "string" }] } },
          frame: {},
          capabilities: [],
        }}>
        <Publish
          config={{
            ...DEFAULT_PUBLISH_CONFIG,
            topicName: "/sample_topic",
            datatype: "std_msgs/String",
            value: `{ "data": "hello" }`,
          }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it("shows documented settings and disables Publish without a live source", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <Publish config={DEFAULT_PUBLISH_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='publish-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='publish-editing-mode']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='publish-button-title']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='publish-button-tooltip']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='publish-button-color']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='publish-editor']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='publish-status']")
        .hostNodes()
        .text()
    ).toContain("live connection that supports publishing");
    expect(
      wrapper
        .find({ dataTest: "publish-button" })
        .first()
        .props().disabled
    ).toBe(true);
  });

  it("hides the editor when Editing mode is off", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <Publish config={{ ...DEFAULT_PUBLISH_CONFIG, advancedView: false }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='publish-editor']").hostNodes()).toHaveLength(0);
    expect(wrapper.find("[data-test='publish-button']").hostNodes()).toHaveLength(1);
  });

  it("infers schema and fills a JSON template when a known topic is chosen", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/turtle1/cmd_vel", datatype: "geometry_msgs/Twist" }],
          datatypes: twistDatatypes,
          frame: {},
          capabilities: [],
        }}>
        <Publish config={DEFAULT_PUBLISH_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    const topicInput = wrapper
      .find("[data-test='publish-topic'] input")
      .hostNodes()
      .first();
    act(() => {
      topicInput.simulate("change", { target: { value: "/turtle1/cmd_vel" } });
    });
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        topicName: "/turtle1/cmd_vel",
        datatype: "geometry_msgs/Twist",
      })
    );
    const last = saveConfig.mock.calls[saveConfig.mock.calls.length - 1][0];
    expect(JSON.parse(last.value).linear.x).toBe(0);
  });

  it("fills a JSON template when a common schema is selected", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <Publish config={DEFAULT_PUBLISH_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    const schema = wrapper.find("Autocomplete").at(3);
    act(() => {
      schema.props().onSelect("geometry_msgs/Twist");
    });
    const last = saveConfig.mock.calls[saveConfig.mock.calls.length - 1][0];
    expect(last.datatype).toBe("geometry_msgs/Twist");
    expect(JSON.parse(last.value)).toEqual({
      linear: { x: 0, y: 0, z: 0 },
      angular: { x: 0, y: 0, z: 0 },
    });
  });

  it("publishes the edited JSON with the button and Ctrl+Enter", () => {
    const publish = jest.fn();
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/cmd_vel", datatype: "geometry_msgs/Twist" }],
          datatypes: twistDatatypes,
          frame: {},
          capabilities: [PlayerCapabilities.advertise],
          publish,
        }}>
        <Publish
          config={{
            ...DEFAULT_PUBLISH_CONFIG,
            topicName: "/cmd_vel",
            datatype: "geometry_msgs/Twist",
            value: `{"linear":{"x":1.5,"y":0,"z":0},"angular":{"x":0,"y":0,"z":0}}`,
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find({ dataTest: "publish-button" })
        .first()
        .props().disabled
    ).toBe(false);
    act(() => {
      wrapper
        .find("[data-test='publish-button']")
        .hostNodes()
        .simulate("click");
    });
    expect(publish).toHaveBeenCalledWith({
      topic: "/cmd_vel",
      msg: { linear: { x: 1.5, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } },
    });

    act(() => {
      wrapper
        .find("[data-test='publish-editor']")
        .hostNodes()
        .simulate("keydown", { key: "Enter", ctrlKey: true, preventDefault: jest.fn() });
    });
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it("applies button title, tooltip, and color settings", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [],
          datatypes: twistDatatypes,
          frame: {},
          capabilities: [PlayerCapabilities.advertise],
        }}>
        <Publish
          config={{
            ...DEFAULT_PUBLISH_CONFIG,
            topicName: "/cmd_vel",
            datatype: "geometry_msgs/Twist",
            value: `{"linear":{"x":0,"y":0,"z":0},"angular":{"x":0,"y":0,"z":0}}`,
            buttonText: "Send twist",
            buttonTooltip: "Send the configured twist",
            buttonColor: "#ff5500",
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    const button = wrapper.find("[data-test='publish-button']").hostNodes();
    expect(button.text()).toBe("Send twist");
    expect(button.props().style.backgroundColor).toBe("#ff5500");
  });
});

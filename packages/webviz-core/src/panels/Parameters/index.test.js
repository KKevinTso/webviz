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

import ParametersPanel from "./index";
import { DEFAULT_PARAMETERS_CONFIG } from "./parametersConfig";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const liveParameters = [
  { name: "/turtlesim/background_r", value: 69 },
  { name: "/robot_name", value: "turtle1" },
  { name: "/enabled", value: true },
];

describe("<ParametersPanel>", () => {
  it("shows the documented filter and the live-connection requirement", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <ParametersPanel config={DEFAULT_PARAMETERS_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='parameters-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='parameters-filter']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='parameters-status']")
        .hostNodes()
        .text()
    ).toContain("does not support reading or setting parameters");
  });

  it("lists live parameters and filters by name as the user types", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [],
          frame: {},
          datatypes: {},
          capabilities: ["parameters"],
          activeData: { parameters: liveParameters, parametersReady: true },
        }}>
        <ParametersPanel config={DEFAULT_PARAMETERS_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='parameters-row']").hostNodes()).toHaveLength(3);
    expect(
      wrapper
        .find("[data-test='parameters-status']")
        .hostNodes()
        .text()
    ).toContain("3 parameters");

    wrapper.setProps({
      children: <ParametersPanel config={{ filter: "turtle" }} saveConfig={saveConfig} />,
    });
    wrapper.update();
    expect(wrapper.find("[data-test='parameters-row']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='parameters-name']")
        .hostNodes()
        .text()
    ).toBe("/turtlesim/background_r");
  });

  it("publishes an edited parameter value", () => {
    const setParameters = jest.fn();
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [],
          frame: {},
          datatypes: {},
          capabilities: ["parameters"],
          activeData: { parameters: liveParameters, parametersReady: true },
          setParameters,
        }}>
        <ParametersPanel config={DEFAULT_PARAMETERS_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    const input = wrapper.find("[data-test='parameters-value-/turtlesim/background_r']").hostNodes();
    act(() => {
      input.simulate("change", { target: { value: "12" } });
    });
    wrapper.update();
    act(() => {
      wrapper
        .find("[data-test='parameters-value-/turtlesim/background_r']")
        .hostNodes()
        .simulate("blur", { target: { value: "12" } });
    });
    expect(setParameters).toHaveBeenCalledWith([{ name: "/turtlesim/background_r", value: 12 }]);
  });

  it("shows the stored value after a parameter update", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [],
          frame: {},
          datatypes: {},
          capabilities: ["parameters"],
          activeData: { parameters: liveParameters, parametersReady: true },
        }}>
        <ParametersPanel config={DEFAULT_PARAMETERS_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='parameters-value-/turtlesim/background_r']")
        .hostNodes()
        .props().value
    ).toBe("69");
    wrapper.setProps({
      children: (
        <PanelSetup
          fixture={{
            topics: [],
            frame: {},
            datatypes: {},
            capabilities: ["parameters"],
            activeData: {
              parameters: [{ name: "/turtlesim/background_r", value: 12 }, liveParameters[1], liveParameters[2]],
              parametersReady: true,
            },
          }}>
          <ParametersPanel config={DEFAULT_PARAMETERS_CONFIG} saveConfig={jest.fn()} />
        </PanelSetup>
      ),
    });
    wrapper.update();
    expect(
      wrapper
        .find("[data-test='parameters-value-/turtlesim/background_r']")
        .hostNodes()
        .props().value
    ).toBe("12");
  });
});

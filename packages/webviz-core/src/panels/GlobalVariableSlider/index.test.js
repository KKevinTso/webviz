// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";

import GlobalVariableSliderPanel from "./index";
import { DEFAULT_VARIABLE_SLIDER_CONFIG } from "./variableSliderConfig";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

function sliderText(wrapper, selector) {
  return wrapper
    .find(selector)
    .hostNodes()
    .text();
}

describe("<GlobalVariableSliderPanel>", () => {
  it("shows documented settings instead of a blank placeholder", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {}, globalVariables: { globalVariable: 3 } }}>
        <GlobalVariableSliderPanel />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='variable-slider-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='variable-slider-name']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='variable-slider-min']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='variable-slider-max']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='variable-slider-step']").hostNodes()).toHaveLength(1);
    expect(sliderText(wrapper, "[data-test='variable-slider-value']")).toBe("3");
    expect(sliderText(wrapper, "[data-test='variable-slider-variable']")).toBe("$globalVariable");
  });

  it("writes the dragged slider value into the named numeric variable", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {}, globalVariables: { speed: 1 } }}>
        <GlobalVariableSliderPanel
          config={{ globalVariableName: "speed", sliderProps: { min: 0, max: 10, step: 1 } }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    wrapper
      .find("[data-test='variable-slider-input']")
      .hostNodes()
      .simulate("change", { target: { value: "7" } });
    wrapper.update();
    expect(sliderText(wrapper, "[data-test='variable-slider-value']")).toBe("7");
    expect(sliderText(wrapper, "[data-test='variable-slider-stored']")).toContain("speed = 7");
  });

  it("updates the slider range and step when min, max, and step change", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {}, globalVariables: { speed: 2 } }}>
        <GlobalVariableSliderPanel
          config={{ globalVariableName: "speed", sliderProps: { min: 0, max: 10, step: 1 } }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    const minInput = wrapper.find("[data-test='variable-slider-min']").hostNodes();
    minInput.simulate("change", { target: { value: "1" } });
    minInput.simulate("blur");
    expect(saveConfig).toHaveBeenCalledWith({
      globalVariableName: "speed",
      sliderProps: { min: 1, max: 10, step: 1 },
    });

    wrapper.setProps({
      children: (
        <GlobalVariableSliderPanel
          config={{ globalVariableName: "speed", sliderProps: { min: 1, max: 4, step: 0.5 } }}
          saveConfig={saveConfig}
        />
      ),
    });
    wrapper.update();
    const range = wrapper.find("[data-test='variable-slider-input']").hostNodes();
    expect(range.prop("min")).toBe(1);
    expect(range.prop("max")).toBe(4);
    expect(range.prop("step")).toBe(0.5);
    expect(sliderText(wrapper, "[data-test='variable-slider-min-label']")).toBe("1");
    expect(sliderText(wrapper, "[data-test='variable-slider-max-label']")).toBe("4");
  });

  it("writes the variable only after the name field is committed", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {}, globalVariables: { globalVariable: 2 } }}>
        <GlobalVariableSliderPanel
          config={{ globalVariableName: "globalVariable", sliderProps: { min: 0, max: 10, step: 1 } }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    const nameInput = wrapper.find("[data-test='variable-slider-name']").hostNodes();
    nameInput.simulate("change", { target: { value: "threshold" } });
    expect(saveConfig).not.toHaveBeenCalled();
    nameInput.simulate("blur");
    expect(saveConfig).toHaveBeenCalledWith({
      globalVariableName: "threshold",
      sliderProps: { min: 0, max: 10, step: 1 },
    });
  });

  it("falls back to default config when panel config is empty", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <GlobalVariableSliderPanel config={{}} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='variable-slider-name']")
        .hostNodes()
        .prop("value")
    ).toBe(DEFAULT_VARIABLE_SLIDER_CONFIG.globalVariableName);
    expect(
      wrapper
        .find("[data-test='variable-slider-input']")
        .hostNodes()
        .prop("min")
    ).toBe(0);
    expect(
      wrapper
        .find("[data-test='variable-slider-input']")
        .hostNodes()
        .prop("max")
    ).toBe(10);
    expect(
      wrapper
        .find("[data-test='variable-slider-input']")
        .hostNodes()
        .prop("step")
    ).toBe(1);
  });
});

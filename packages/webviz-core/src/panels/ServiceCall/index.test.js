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

import tick from "webviz-core/shared/tick";
import ServiceCall from "webviz-core/src/panels/ServiceCall";
import { DEFAULT_SERVICE_CALL_CONFIG } from "webviz-core/src/panels/ServiceCall/serviceCallConfig";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const advertisedServices = [
  {
    id: 1,
    name: "/add",
    type: "example/Add",
    requestEncoding: "json",
    requestSchemaName: "AddRequest",
    requestSchemaEncoding: "jsonschema",
    requestSchema: JSON.stringify({
      type: "object",
      properties: { a: { type: "number" }, b: { type: "number" } },
    }),
    responseEncoding: "json",
    responseSchemaName: "AddResponse",
    responseSchemaEncoding: "jsonschema",
    responseSchema: JSON.stringify({
      type: "object",
      properties: { sum: { type: "number" } },
    }),
  },
];

describe("Service Call panel", () => {
  it("does not update its state on first render", async () => {
    const saveConfig = jest.fn();
    mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <ServiceCall config={DEFAULT_SERVICE_CALL_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it("shows documented settings and disables Call service without a live source", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <ServiceCall config={DEFAULT_SERVICE_CALL_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='service-call-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-service-name']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-layout']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-editing-mode']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-timeout']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-button-title']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-button-tooltip']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-button-color']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-request']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='service-call-response']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='service-call-status']")
        .hostNodes()
        .text()
    ).toContain("live connection that supports service calls");
    expect(
      wrapper
        .find({ dataTest: "service-call-button" })
        .first()
        .props().disabled
    ).toBe(true);
  });

  it("hides request and response when Editing mode is off", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <ServiceCall config={{ ...DEFAULT_SERVICE_CALL_CONFIG, editingMode: false }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='service-call-request']").hostNodes()).toHaveLength(0);
    expect(wrapper.find("[data-test='service-call-response']").hostNodes()).toHaveLength(0);
    expect(wrapper.find("[data-test='service-call-button']").hostNodes()).toHaveLength(1);
  });

  it("places request and response horizontally when Layout is Horizontal", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], datatypes: {}, frame: {}, capabilities: [] }}>
        <ServiceCall config={{ ...DEFAULT_SERVICE_CALL_CONFIG, layout: "horizontal" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='service-call-editors']").hostNodes()).toHaveLength(1);
  });

  it("fills a JSON request template when a listed service is selected", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [],
          datatypes: {},
          frame: {},
          capabilities: [PlayerCapabilities.callService],
          activeData: { services: advertisedServices },
        }}>
        <ServiceCall config={DEFAULT_SERVICE_CALL_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    const picker = wrapper.find("Autocomplete").at(1);
    act(() => {
      picker.props().onSelect("/add");
    });
    const last = saveConfig.mock.calls[saveConfig.mock.calls.length - 1][0];
    expect(last.serviceName).toBe("/add");
    expect(JSON.parse(last.request)).toEqual({ a: 0, b: 0 });
  });

  it("calls the service and shows the response", async () => {
    const callService = jest.fn(() => Promise.resolve({ sum: 5 }));
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [],
          datatypes: {},
          frame: {},
          capabilities: [PlayerCapabilities.callService],
          activeData: { services: advertisedServices },
          callService,
        }}>
        <ServiceCall
          config={{
            ...DEFAULT_SERVICE_CALL_CONFIG,
            serviceName: "/add",
            request: `{"a":2,"b":3}`,
            buttonText: "Add numbers",
            buttonColor: "#ff5500",
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find({ dataTest: "service-call-button" })
        .first()
        .props().disabled
    ).toBe(false);
    expect(
      wrapper
        .find("[data-test='service-call-button']")
        .hostNodes()
        .text()
    ).toBe("Add numbers");
    await act(async () => {
      wrapper
        .find("[data-test='service-call-button']")
        .hostNodes()
        .simulate("click");
      await tick();
    });
    expect(callService).toHaveBeenCalledWith({ service: "/add", payload: { a: 2, b: 3 } });
    wrapper.update();
    expect(
      wrapper
        .find("[data-test='service-call-response']")
        .hostNodes()
        .props().value
    ).toContain('"sum": 5');
  });

  it("shows a timeout error when the response does not arrive in time", async () => {
    jest.useFakeTimers();
    const callService = jest.fn(() => new Promise(() => {}));
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [],
          datatypes: {},
          frame: {},
          capabilities: [PlayerCapabilities.callService],
          callService,
        }}>
        <ServiceCall
          config={{
            ...DEFAULT_SERVICE_CALL_CONFIG,
            serviceName: "/add",
            request: `{"a":1,"b":1}`,
            timeoutSeconds: 0.2,
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    await act(async () => {
      wrapper
        .find("[data-test='service-call-button']")
        .hostNodes()
        .simulate("click");
    });
    await act(async () => {
      jest.advanceTimersByTime(250);
      await Promise.resolve();
    });
    wrapper.update();
    expect(
      wrapper
        .find("[data-test='service-call-call-error']")
        .hostNodes()
        .text()
    ).toContain("timed out");
    jest.useRealTimers();
  });
});

// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import { createMemoryHistory } from "history";
import * as React from "react";
import { act } from "react-dom/test-utils";

import { setSelectedPanelIds } from "webviz-core/src/actions/mosaic";
import { savePanelConfigs } from "webviz-core/src/actions/panels";
import StudioSidebar from "webviz-core/src/components/StudioSidebar";
import createRootReducer from "webviz-core/src/reducers";
import configureStore from "webviz-core/src/store/configureStore.testing";
import PanelSetup from "webviz-core/src/stories/PanelSetup";
import { serializeLayoutForExport } from "webviz-core/src/util/layout/layoutJson";

describe("<StudioSidebar>", () => {
  it("lists topics and writes edited panel settings into layout export", () => {
    const store = configureStore(createRootReducer(createMemoryHistory()));
    store.dispatch(setSelectedPanelIds(["RawMessages!abc"]));
    store.dispatch(
      savePanelConfigs({
        configs: [{ id: "RawMessages!abc", config: { topicPath: "/turtle1/pose" }, override: true }],
      })
    );

    const wrapper = mount(
      <PanelSetup
        store={store}
        fixture={{
          topics: [
            { name: "/turtle1/pose", datatype: "turtlesim/Pose" },
            { name: "/tf", datatype: "tf2_msgs/TFMessage" },
          ],
          frame: {},
        }}>
        <StudioSidebar />
      </PanelSetup>
    );

    wrapper.find("[data-test='studio-sidebar-topics-tab']").simulate("click");
    wrapper.update();
    expect(wrapper.find("[data-test='studio-topic /turtle1/pose']").text()).toContain("/turtle1/pose");
    expect(wrapper.find("[data-test='studio-topic /tf']").text()).toContain("tf2_msgs/TFMessage");

    wrapper.find("[data-test='studio-sidebar-settings-tab']").simulate("click");
    wrapper.update();
    const editor = wrapper.find("[data-test='studio-settings-json']");
    expect(editor.prop("value")).toContain("/turtle1/pose");

    act(() => {
      editor.simulate("change", { target: { value: JSON.stringify({ topicPath: "/turtle1/color_sensor" }, null, 2) } });
    });
    wrapper.update();
    wrapper.find("[data-test='studio-settings-apply']").simulate("click");
    wrapper.update();

    expect(store.getState().persistedState.panels.savedProps["RawMessages!abc"].topicPath).toBe(
      "/turtle1/color_sensor"
    );
    const exported = serializeLayoutForExport(store.getState().persistedState.panels);
    expect(exported.savedProps["RawMessages!abc"].topicPath).toBe("/turtle1/color_sensor");
    expect(exported.configById["RawMessages!abc"].topicPath).toBe("/turtle1/color_sensor");
  });
});

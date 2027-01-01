// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";

import MarkdownPanel from "./index";
import { DEFAULT_MARKDOWN_CONFIG } from "./markdownConfig";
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

const rosoutDatatypes = {
  "rosgraph_msgs/Log": {
    fields: [{ name: "msg", type: "string", isArray: false, isComplex: false }],
  },
};

const rosoutFixture = {
  topics: [{ name: "/rosout", datatype: "rosgraph_msgs/Log" }],
  datatypes: rosoutDatatypes,
  frame: {
    "/rosout": [
      {
        topic: "/rosout",
        receiveTime: { sec: 1, nsec: 0 },
        message: { msg: "**turtle** pose update" },
      },
    ],
  },
};

describe("<MarkdownPanel>", () => {
  it("shows the documented editor, settings, and rendered display", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <MarkdownPanel config={DEFAULT_MARKDOWN_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='markdown-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='markdown-mode']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='markdown-expression']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='markdown-font-size']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='markdown-editor']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='markdown-preview']")
        .hostNodes()
        .html()
    ).toContain("<h1>Markdown</h1>");
  });

  it("updates the rendered display when the Markdown source changes", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <MarkdownPanel config={{ ...DEFAULT_MARKDOWN_CONFIG, markdown: "# Before\n\nHello" }} saveConfig={saveConfig} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='markdown-preview']")
        .hostNodes()
        .html()
    ).toContain("<h1>Before</h1>");
    wrapper
      .find("[data-test='markdown-editor']")
      .hostNodes()
      .simulate("change", { target: { value: "# After\n\n**changed**" } });
    expect(saveConfig).toHaveBeenCalledWith({ markdown: "# After\n\n**changed**" });
    wrapper.setProps({
      children: (
        <MarkdownPanel
          config={{ ...DEFAULT_MARKDOWN_CONFIG, markdown: "# After\n\n**changed**" }}
          saveConfig={saveConfig}
        />
      ),
    });
    wrapper.update();
    expect(
      wrapper
        .find("[data-test='markdown-preview']")
        .hostNodes()
        .html()
    ).toContain("<h1>After</h1>");
    expect(
      wrapper
        .find("[data-test='markdown-preview']")
        .hostNodes()
        .html()
    ).toContain("<strong>changed</strong>");
  });

  it("renders Markdown from a message string field", () => {
    const wrapper = mount(
      <PanelSetup fixture={rosoutFixture}>
        <MarkdownPanel
          config={{ ...DEFAULT_MARKDOWN_CONFIG, renderMode: "message", messagePath: "/rosout.msg" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='markdown-preview']")
        .hostNodes()
        .html()
    ).toContain("<strong>turtle</strong>");
  });

  it("renders a FoxQL string conversion of live pose data", () => {
    const wrapper = mount(
      <PanelSetup fixture={poseFixture}>
        <MarkdownPanel
          config={{
            ...DEFAULT_MARKDOWN_CONFIG,
            renderMode: "message",
            messagePath: "/turtle1/pose.x.string()",
          }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='markdown-preview']")
        .hostNodes()
        .text()
    ).toContain("8.569377899169922");
  });

  it("changes the preview font size", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <MarkdownPanel config={DEFAULT_MARKDOWN_CONFIG} saveConfig={saveConfig} />
      </PanelSetup>
    );
    wrapper
      .find("[data-test='markdown-font-size']")
      .hostNodes()
      .simulate("change", { target: { value: "22" } });
    expect(saveConfig).toHaveBeenCalledWith({ fontSize: 22 });
    wrapper.setProps({
      children: <MarkdownPanel config={{ ...DEFAULT_MARKDOWN_CONFIG, fontSize: 22 }} saveConfig={saveConfig} />,
    });
    wrapper.update();
    expect(
      wrapper
        .find("[data-test='markdown-preview']")
        .hostNodes()
        .prop("data-font-size")
    ).toBe("22");
  });
});

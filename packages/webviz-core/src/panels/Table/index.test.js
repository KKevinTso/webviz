// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";

import Table from "./index";
import { DEFAULT_TABLE_CONFIG } from "./tableConfig";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const trackedDatatypes = {
  "example/TrackedObjects": {
    fields: [{ name: "objects", type: "example/TrackedObject", isArray: true, isComplex: true }],
  },
  "example/TrackedObject": {
    fields: [
      { name: "id", type: "uint32", isArray: false, isComplex: false },
      { name: "type", type: "string", isArray: false, isComplex: false },
      { name: "isMoving", type: "bool", isArray: false, isComplex: false },
      { name: "pose", type: "example/Pose", isArray: false, isComplex: true },
    ],
  },
  "example/Pose": {
    fields: [
      { name: "x", type: "float32", isArray: false, isComplex: false },
      { name: "y", type: "float32", isArray: false, isComplex: false },
    ],
  },
};

const trackedFixture = {
  topics: [{ name: "/perception/tracked_objects", datatype: "example/TrackedObjects" }],
  datatypes: trackedDatatypes,
  frame: {
    "/perception/tracked_objects": [
      {
        topic: "/perception/tracked_objects",
        receiveTime: { sec: 1, nsec: 0 },
        message: {
          objects: [
            { id: 123, type: "human", isMoving: true, pose: { x: 1, y: 2 } },
            { id: 456, type: "car", isMoving: false, pose: { x: 3, y: 4 } },
            { id: 789, type: "car", isMoving: true, pose: { x: 5, y: 6 } },
          ],
        },
      },
    ],
  },
};

const poseDatatypes = {
  "turtlesim/Pose": {
    fields: [
      { name: "x", type: "float32", isArray: false, isComplex: false },
      { name: "y", type: "float32", isArray: false, isComplex: false },
    ],
  },
};

describe("<Table>", () => {
  it("shows documented settings instead of a blank placeholder", () => {
    const wrapper = mount(
      <PanelSetup fixture={{ topics: [], frame: {}, datatypes: {} }}>
        <Table config={DEFAULT_TABLE_CONFIG} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='table-panel']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='table-settings']").hostNodes()).toHaveLength(1);
    expect(wrapper.find("[data-test='table-expression']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='table-status']")
        .hostNodes()
        .text()
    ).toContain("Enter a FoxQL expression");
  });

  it("renders array elements as rows and object fields as columns", () => {
    const wrapper = mount(
      <PanelSetup fixture={trackedFixture}>
        <Table
          config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/perception/tracked_objects.objects" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='table-header id']")
        .hostNodes()
        .text()
    ).toContain("id");
    expect(
      wrapper
        .find("[data-test='table-header type']")
        .hostNodes()
        .text()
    ).toContain("type");
    expect(
      wrapper
        .find("[data-test='table-cell 0 id']")
        .hostNodes()
        .text()
    ).toBe("123");
    expect(
      wrapper
        .find("[data-test='table-cell 1 type']")
        .hostNodes()
        .text()
    ).toBe('"car"');
    expect(
      wrapper
        .find("[data-test='table-cell 2 isMoving']")
        .hostNodes()
        .text()
    ).toBe("true");
  });

  it("updates rows when the FoxQL expression changes", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={trackedFixture}>
        <Table
          config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/perception/tracked_objects.objects" }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    wrapper.setProps({
      children: (
        <Table
          config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/perception/tracked_objects.objects[:].id" }}
          saveConfig={saveConfig}
        />
      ),
    });
    wrapper.update();
    expect(
      wrapper
        .find("[data-test='table-header value']")
        .hostNodes()
        .text()
    ).toContain("value");
    expect(
      wrapper
        .find("[data-test='table-cell 0 value']")
        .hostNodes()
        .text()
    ).toBe("123");
    expect(
      wrapper
        .find("[data-test='table-cell 2 value']")
        .hostNodes()
        .text()
    ).toBe("789");
  });

  it("sorts by clicking a header and multi-sorts with Shift", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={trackedFixture}>
        <Table
          config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/perception/tracked_objects.objects" }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    wrapper
      .find("[data-test='table-header type']")
      .hostNodes()
      .simulate("click");
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        sortBy: [{ column: "type", desc: false }],
      })
    );
    wrapper.setProps({
      children: (
        <Table
          config={{
            ...DEFAULT_TABLE_CONFIG,
            topicPath: "/perception/tracked_objects.objects",
            sortBy: [{ column: "type", desc: false }],
          }}
          saveConfig={saveConfig}
        />
      ),
    });
    wrapper.update();
    wrapper
      .find("[data-test='table-header id']")
      .hostNodes()
      .simulate("click", { shiftKey: true });
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        sortBy: [{ column: "type", desc: false }, { column: "id", desc: false }],
      })
    );
  });

  it("saves expanded rows and nested cells by position", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={trackedFixture}>
        <Table
          config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/perception/tracked_objects.objects" }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    wrapper
      .find("[data-test='table-expand-row 0']")
      .hostNodes()
      .simulate("click");
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        expansion: { "0": "e" },
      })
    );
    wrapper.setProps({
      children: (
        <Table
          config={{
            ...DEFAULT_TABLE_CONFIG,
            topicPath: "/perception/tracked_objects.objects",
            expansion: { "0": "e" },
          }}
          saveConfig={saveConfig}
        />
      ),
    });
    wrapper.update();
    expect(wrapper.find("[data-test='table-row-expanded 0']").hostNodes()).toHaveLength(1);

    wrapper
      .find("[data-test='table-expand 0~pose']")
      .hostNodes()
      .first()
      .simulate("click");
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        expansion: { "0": "e", "0~pose": "e" },
      })
    );
  });

  it("shows real pose values from a topic and can switch the FoxQL expression", () => {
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
                message: { x: 8.569377899169922, y: 5.5 },
              },
            ],
          },
        }}>
        <Table config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/turtle1/pose" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='table-cell 0 x']")
        .hostNodes()
        .text()
    ).toBe("8.569377899169922");
  });

  it("suggests and accepts per-message FoxQL functions", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup fixture={trackedFixture}>
        <Table
          config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/perception/tracked_objects.objects" }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='table-foxql-fn rpy']").hostNodes()).toHaveLength(1);
    wrapper
      .find("[data-test='table-foxql-fn rpy']")
      .hostNodes()
      .simulate("click");
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        topicPath: "/perception/tracked_objects.objects.rpy()",
      })
    );
  });

  it("accepts the per-message FoxQL function rpy and shows roll pitch yaw columns", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [{ name: "/imu", datatype: "sensor_msgs/Imu" }],
          datatypes: {
            "sensor_msgs/Imu": {
              fields: [{ name: "orientation", type: "geometry_msgs/Quaternion", isArray: false, isComplex: true }],
            },
            "geometry_msgs/Quaternion": {
              fields: [
                { name: "x", type: "float64", isArray: false, isComplex: false },
                { name: "y", type: "float64", isArray: false, isComplex: false },
                { name: "z", type: "float64", isArray: false, isComplex: false },
                { name: "w", type: "float64", isArray: false, isComplex: false },
              ],
            },
          },
          frame: {
            "/imu": [
              {
                topic: "/imu",
                receiveTime: { sec: 1, nsec: 0 },
                message: { orientation: { x: 0, y: 0, z: 0, w: 1 } },
              },
            ],
          },
        }}>
        <Table config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/imu.orientation.rpy()" }} saveConfig={jest.fn()} />
      </PanelSetup>
    );
    expect(
      wrapper
        .find("[data-test='table-header roll']")
        .hostNodes()
        .text()
    ).toContain("roll");
    expect(
      wrapper
        .find("[data-test='table-header pitch']")
        .hostNodes()
        .text()
    ).toContain("pitch");
    expect(
      wrapper
        .find("[data-test='table-header yaw']")
        .hostNodes()
        .text()
    ).toContain("yaw");
    expect(
      wrapper
        .find("[data-test='table-cell 0 roll']")
        .hostNodes()
        .text()
    ).toBe("0");
  });

  it("shows the comparison data source picker when slot B topics exist", () => {
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [
            { name: "/turtle1/pose", datatype: "turtlesim/Pose" },
            { name: "/webviz_source_2/turtle1/pose", datatype: "turtlesim/Pose" },
          ],
          datatypes: poseDatatypes,
          frame: {
            "/turtle1/pose": [
              {
                topic: "/turtle1/pose",
                receiveTime: { sec: 1, nsec: 0 },
                message: { x: 1, y: 2 },
              },
            ],
            "/webviz_source_2/turtle1/pose": [
              {
                topic: "/webviz_source_2/turtle1/pose",
                receiveTime: { sec: 1, nsec: 0 },
                message: { x: 9, y: 8 },
              },
            ],
          },
        }}>
        <Table
          config={{ ...DEFAULT_TABLE_CONFIG, topicPath: "/turtle1/pose", dataSource: "B" }}
          saveConfig={jest.fn()}
        />
      </PanelSetup>
    );
    expect(wrapper.find("[data-test='table-data-source']").hostNodes()).toHaveLength(1);
    expect(
      wrapper
        .find("[data-test='table-cell 0 x']")
        .hostNodes()
        .text()
    ).toBe("9");
  });
});

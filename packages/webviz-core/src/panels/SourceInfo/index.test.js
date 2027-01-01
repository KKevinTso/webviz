// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mount } from "enzyme";
import React from "react";

import SourceInfo from "./index";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

describe("<SourceInfo>", () => {
  it("lists documented topic columns and sorts by message count", () => {
    const saveConfig = jest.fn();
    const wrapper = mount(
      <PanelSetup
        fixture={{
          topics: [
            { name: "/turtle1/pose", datatype: "turtlesim/Pose", numMessages: 20, messageEncoding: "ros1" },
            { name: "/rosout", datatype: "rosgraph_msgs/Log", numMessages: 1 },
            {
              name: "/unsupported_json",
              datatype: "json",
              numMessages: 3,
              messageEncoding: "json",
              decoded: false,
            },
          ],
          frame: {},
          activeData: {
            startTime: { sec: 100, nsec: 0 },
            endTime: { sec: 110, nsec: 0 },
            currentTime: { sec: 100, nsec: 0 },
          },
        }}>
        <SourceInfo
          config={{
            sortBy: "topic",
            sortDesc: false,
            columnWidths: { topic: 260, datatype: 220, encoding: 140, messageCount: 120, frequency: 110 },
          }}
          saveConfig={saveConfig}
        />
      </PanelSetup>
    );

    const host = (selector) => wrapper.find(selector).hostNodes();
    expect(
      host("[data-test='data-source-info-header-topic']")
        .first()
        .text()
    ).toContain("Topic name");
    expect(
      host("[data-test='data-source-info-header-datatype']")
        .first()
        .text()
    ).toContain("Datatype");
    expect(
      host("[data-test='data-source-info-header-encoding']")
        .first()
        .text()
    ).toContain("Encoding");
    expect(
      host("[data-test='data-source-info-header-messageCount']")
        .first()
        .text()
    ).toContain("Message count");
    expect(
      host("[data-test='data-source-info-header-frequency']")
        .first()
        .text()
    ).toContain("Frequency");

    const pose = host("[data-topic='/turtle1/pose']").first();
    expect(
      pose
        .find("[data-test='data-source-info-datatype']")
        .hostNodes()
        .text()
    ).toBe("turtlesim/Pose");
    expect(
      pose
        .find("[data-test='data-source-info-encoding']")
        .hostNodes()
        .text()
    ).toBe("ros1");
    expect(
      pose
        .find("[data-test='data-source-info-count']")
        .hostNodes()
        .text()
    ).toBe("20");
    expect(
      pose
        .find("[data-test='data-source-info-frequency']")
        .hostNodes()
        .text()
    ).toBe("2.00 Hz");
    expect(
      host("[data-topic='/unsupported_json']")
        .first()
        .find("[data-test='data-source-info-encoding']")
        .hostNodes()
        .text()
    ).toBe("json (not decoded)");

    host("[data-test='data-source-info-header-messageCount']")
      .first()
      .simulate("click");
    expect(saveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        sortBy: "messageCount",
        sortDesc: false,
      })
    );
    wrapper.unmount();
  });
});

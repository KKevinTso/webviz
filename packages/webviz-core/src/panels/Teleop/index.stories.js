// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { storiesOf } from "@storybook/react";
import React from "react";

import Teleop from "webviz-core/src/panels/Teleop";
import { DEFAULT_TELEOP_CONFIG } from "webviz-core/src/panels/Teleop/teleopConfig";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

storiesOf("<Teleop>", module)
  .add("recorded source", () => {
    return (
      <PanelSetup fixture={{ frame: {}, topics: [], capabilities: [] }}>
        <Teleop config={DEFAULT_TELEOP_CONFIG} saveConfig={() => {}} />
      </PanelSetup>
    );
  })
  .add("live source", () => {
    return (
      <PanelSetup
        fixture={{
          frame: {},
          topics: [{ name: "/cmd_vel", datatype: "geometry_msgs/Twist" }],
          capabilities: [PlayerCapabilities.advertise],
        }}>
        <Teleop config={DEFAULT_TELEOP_CONFIG} saveConfig={() => {}} />
      </PanelSetup>
    );
  });

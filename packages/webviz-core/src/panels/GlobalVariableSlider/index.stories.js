// @flow
//
//  Copyright (c) 2019-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { storiesOf } from "@storybook/react";
import React from "react";

import GlobalVariableSliderPanel from "webviz-core/src/panels/GlobalVariableSlider/index";
import PanelSetup from "webviz-core/src/stories/PanelSetup";

const fixture = {
  topics: [],
  datatypes: {
    Foo: { fields: [] },
  },
  frame: {},
  capabilities: [],
  globalVariables: { globalVariable: 3.5 },
};

storiesOf("<GlobalVariableSliderPanel>", module)
  .add("example", () => {
    return (
      <PanelSetup fixture={fixture}>
        <GlobalVariableSliderPanel />
      </PanelSetup>
    );
  })
  .add("configured range", () => {
    return (
      <PanelSetup fixture={{ ...fixture, globalVariables: { speed: 1.5 } }}>
        <GlobalVariableSliderPanel
          config={{ globalVariableName: "speed", sliderProps: { min: 0, max: 3, step: 0.5 } }}
        />
      </PanelSetup>
    );
  });

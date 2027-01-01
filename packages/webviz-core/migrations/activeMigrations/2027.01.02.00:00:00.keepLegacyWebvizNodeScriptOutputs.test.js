// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import keepLegacyWebvizNodeScriptOutputs from "./2027.01.02.00:00:00.keepLegacyWebvizNodeScriptOutputs";

describe("keepLegacyWebvizNodeScriptOutputs", () => {
  it("keeps historical /webviz_node/ scripts in userNodes", () => {
    const userNodes = {
      abc: {
        name: "/webviz_node/legacy",
        sourceCode: 'export const output = "/webviz_node/legacy";',
      },
    };
    expect(
      keepLegacyWebvizNodeScriptOutputs({
        layout: "Plot!1",
        userNodes,
      }).userNodes
    ).toEqual(userNodes);
  });
});

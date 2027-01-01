// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import fs from "fs";
import path from "path";

import {
  convertMessageWithSchema,
  getRegisteredPanels,
  getTopicConverters,
  getUserScriptUtilities,
  installFoxeBuffer,
  resetExtensionRegistryForTests,
  uninstallExtension,
} from "webviz-core/src/extensions/registry";

describe("local extension registry", () => {
  beforeEach(() => {
    resetExtensionRegistryForTests();
  });

  it("installs the sample foxe and registers a panel plus converters", async () => {
    const foxePath = path.join(__dirname, "../../public/fixtures/webviz-sample-extension.foxe");
    const buffer = fs.readFileSync(foxePath);
    const bytes = Uint8Array.from(buffer);
    const info = await installFoxeBuffer(bytes.buffer);
    expect(info.panels).toEqual(["Pose Text"]);
    expect(getRegisteredPanels()[0].panelType).toBe("webviz-sample-extension.Pose Text");
    expect(getTopicConverters()[0].outputTopic).toBe("/extension/turtle1_x");
    expect(getUserScriptUtilities()[0].name).toBe("add_two.ts");
    expect(convertMessageWithSchema("turtlesim/Pose", "webviz.PoseXY", { x: 1, y: 2, theta: 3 }, {})).toEqual({
      x: 1,
      y: 2,
      theta: 3,
    });

    await uninstallExtension(info.id);
    expect(getRegisteredPanels()).toEqual([]);
  });
});

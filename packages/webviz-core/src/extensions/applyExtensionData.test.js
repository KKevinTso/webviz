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
  augmentMessagesForExtensions,
  computeAliasMappings,
  rewriteSubscriptionsForExtensions,
} from "webviz-core/src/extensions/applyExtensionData";
import { installFoxeBuffer, resetExtensionRegistryForTests } from "webviz-core/src/extensions/registry";

describe("extension topic aliases and converters", () => {
  beforeEach(async () => {
    resetExtensionRegistryForTests();
    const foxePath = path.join(__dirname, "../../public/fixtures/webviz-sample-extension.foxe");
    const buffer = fs.readFileSync(foxePath);
    const bytes = Uint8Array.from(buffer);
    await installFoxeBuffer(bytes.buffer);
  });

  it("rewrites alias and converter subscriptions onto source topics", () => {
    const topics = [{ name: "/turtle1/pose", datatype: "turtlesim/Pose" }];
    const aliases = computeAliasMappings(topics, {});
    expect(aliases).toEqual([{ name: "/pose", sourceTopicName: "/turtle1/pose", datatype: "turtlesim/Pose" }]);
    const rewritten = rewriteSubscriptionsForExtensions(
      [{ topic: "/pose" }, { topic: "/extension/turtle1_x" }],
      aliases
    );
    expect(rewritten.map((item) => item.topic)).toEqual(["/turtle1/pose"]);
  });

  it("emits alias and converter output messages when those topics are subscribed", () => {
    const topics = [{ name: "/turtle1/pose", datatype: "turtlesim/Pose" }];
    const aliases = computeAliasMappings(topics, {});
    const message = {
      topic: "/turtle1/pose",
      receiveTime: { sec: 1, nsec: 0 },
      message: { x: 8.5, y: 1, theta: 0 },
    };
    const result = augmentMessagesForExtensions({
      messages: [message],
      bobjects: [],
      topics,
      datatypes: { "turtlesim/Pose": { fields: [] } },
      aliases,
      subscribedTopics: new Set(["/pose", "/extension/turtle1_x"]),
      converterState: new Map(),
      globalVariables: {},
    });
    expect(result.messages.find((item) => item.topic === "/pose").message.x).toBe(8.5);
    expect(result.messages.find((item) => item.topic === "/extension/turtle1_x").message.x).toBe(8.5);
  });
});

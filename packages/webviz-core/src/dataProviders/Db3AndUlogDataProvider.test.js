// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { CoreDataProviders } from "webviz-core/src/dataProviders/constants";
import createGetDataProvider from "webviz-core/src/dataProviders/createGetDataProvider";
import Db3DataProvider from "webviz-core/src/dataProviders/Db3DataProvider";
import MemoryCacheDataProvider from "webviz-core/src/dataProviders/MemoryCacheDataProvider";
import ParseMessagesDataProvider from "webviz-core/src/dataProviders/ParseMessagesDataProvider";
import RewriteBinaryDataProvider from "webviz-core/src/dataProviders/RewriteBinaryDataProvider";
import UlogDataProvider from "webviz-core/src/dataProviders/UlogDataProvider";

const dummyExtensionPoint = {
  progressCallback() {},
  reportMetadataCallback() {},
  notifyPlayerManager: async () => {},
};

const DB3 = `${__dirname}/../../public/fixtures/example-ros2.db3`;
const ULOG = `${__dirname}/../../public/fixtures/example.ulg`;

function pipelineFor(name: string, args: any, Provider: any) {
  const providers = {
    MemoryCacheDataProvider,
    RewriteBinaryDataProvider,
  };
  providers[name] = Provider;
  return new ParseMessagesDataProvider(
    {},
    [
      {
        name: CoreDataProviders.MemoryCacheDataProvider,
        args: {},
        children: [
          {
            name: CoreDataProviders.RewriteBinaryDataProvider,
            args: {},
            children: [{ name, args, children: [] }],
          },
        ],
      },
    ],
    createGetDataProvider(providers)
  );
}

describe("Db3DataProvider", () => {
  it("opens the public rosbag2 CDR sample and expands BasicTypes fields", async () => {
    const provider = pipelineFor(
      CoreDataProviders.Db3DataProvider,
      { db3Path: { type: "file", file: DB3 } },
      Db3DataProvider
    );
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics.map((topic) => topic.name).sort()).toEqual(["/array_topic", "/test_topic"]);
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/test_topic"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages.length).toBeGreaterThan(0);
    expect(messages.parsedMessages && messages.parsedMessages[0].message).toEqual(
      expect.objectContaining({
        bool_value: expect.any(Boolean),
        float32_value: expect.any(Number),
        int32_value: expect.any(Number),
      })
    );
    await provider.close();
  });
});

describe("UlogDataProvider", () => {
  it("opens the public PX4 sample ULog and expands vehicle_attitude fields", async () => {
    const raw = new UlogDataProvider({ ulogPath: { type: "file", file: ULOG } }, []);
    const result = await raw.initialize(dummyExtensionPoint);
    expect(result.topics.map((topic) => topic.name)).toEqual(expect.arrayContaining(["/vehicle_attitude_0"]));
    const messages = await raw.getMessages(
      { sec: 112, nsec: 0 },
      { sec: 113, nsec: 0 },
      { rosBinaryMessages: ["/vehicle_attitude_0"] }
    );
    expect(messages.rosBinaryMessages && messages.rosBinaryMessages.length).toBeGreaterThan(0);
    await raw.close();
  });
});

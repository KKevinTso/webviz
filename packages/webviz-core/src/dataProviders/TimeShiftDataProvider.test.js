// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import BagDataProvider from "webviz-core/src/dataProviders/BagDataProvider";
import CombinedDataProvider from "webviz-core/src/dataProviders/CombinedDataProvider";
import { CoreDataProviders } from "webviz-core/src/dataProviders/constants";
import createGetDataProvider from "webviz-core/src/dataProviders/createGetDataProvider";
import McapDataProvider from "webviz-core/src/dataProviders/McapDataProvider";
import MemoryCacheDataProvider from "webviz-core/src/dataProviders/MemoryCacheDataProvider";
import ParseMessagesDataProvider from "webviz-core/src/dataProviders/ParseMessagesDataProvider";
import RenameDataProvider from "webviz-core/src/dataProviders/RenameDataProvider";
import RewriteBinaryDataProvider from "webviz-core/src/dataProviders/RewriteBinaryDataProvider";
import TimeShiftDataProvider from "webviz-core/src/dataProviders/TimeShiftDataProvider";
import { $WEBVIZ_SOURCE_2 } from "webviz-core/src/util/globalConstants";

const dummyExtensionPoint = {
  progressCallback() {},
  reportMetadataCallback() {},
  notifyPlayerManager: async () => {},
};

const MCAP = `${__dirname}/../../public/fixtures/example.mcap`;
const BAG = `${__dirname}/../../public/fixtures/example.bag`;

function comparisonPipeline() {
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
            children: [
              {
                name: CoreDataProviders.CombinedDataProvider,
                args: {},
                children: [
                  {
                    name: CoreDataProviders.TimeShiftDataProvider,
                    args: { offsetSec: 0 },
                    children: [
                      {
                        name: CoreDataProviders.McapDataProvider,
                        args: { mcapPath: { type: "file", file: MCAP } },
                        children: [],
                      },
                    ],
                  },
                  {
                    name: CoreDataProviders.RenameDataProvider,
                    args: { topicMapping: { [$WEBVIZ_SOURCE_2]: { excludeTopics: [] } } },
                    children: [
                      {
                        name: CoreDataProviders.TimeShiftDataProvider,
                        args: { offsetSec: 1 },
                        children: [
                          {
                            name: CoreDataProviders.BagDataProvider,
                            args: { bagPath: { type: "file", file: BAG } },
                            children: [],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    createGetDataProvider({
      BagDataProvider,
      CombinedDataProvider,
      McapDataProvider,
      MemoryCacheDataProvider,
      ParseMessagesDataProvider,
      RenameDataProvider,
      RewriteBinaryDataProvider,
      TimeShiftDataProvider,
    })
  );
}

describe("TimeShiftDataProvider", () => {
  it("re-anchors two local sources onto one comparison timeline", async () => {
    const provider = comparisonPipeline();
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.start.sec).toBe(0);
    expect(result.end.sec).toBeGreaterThan(1);
    const topics = result.topics.map((topic) => topic.name);
    expect(topics).toContain("/turtle1/pose");
    expect(topics).toContain(`${$WEBVIZ_SOURCE_2}/turtle1/pose`);

    const messages = await provider.getMessages(
      result.start,
      { sec: 0, nsec: 500000000 },
      {
        parsedMessages: ["/turtle1/pose", `${$WEBVIZ_SOURCE_2}/turtle1/pose`],
        bobjects: [],
      }
    );
    const parsed = messages.parsedMessages || [];
    expect(parsed.some((message) => message.topic === "/turtle1/pose")).toBe(true);
    expect(parsed.every((message) => message.receiveTime.sec === 0)).toBe(true);

    const shifted = await provider.getMessages(
      { sec: 1, nsec: 0 },
      { sec: 1, nsec: 500000000 },
      {
        parsedMessages: [`${$WEBVIZ_SOURCE_2}/turtle1/pose`],
        bobjects: [],
      }
    );
    expect(shifted.parsedMessages && shifted.parsedMessages.length).toBeGreaterThan(0);
    expect(shifted.parsedMessages && shifted.parsedMessages[0].receiveTime.sec).toBe(1);
    await provider.close();
  });
});

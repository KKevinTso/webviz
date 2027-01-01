// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { TimeUtil } from "rosbag";

import { CoreDataProviders } from "webviz-core/src/dataProviders/constants";
import createGetDataProvider from "webviz-core/src/dataProviders/createGetDataProvider";
import McapDataProvider, { logTimeToRosTime } from "webviz-core/src/dataProviders/McapDataProvider";
import MemoryCacheDataProvider from "webviz-core/src/dataProviders/MemoryCacheDataProvider";
import ParseMessagesDataProvider from "webviz-core/src/dataProviders/ParseMessagesDataProvider";
import { fileHasMcapMagic } from "webviz-core/src/dataProviders/readLocalFileBytes";
import RewriteBinaryDataProvider from "webviz-core/src/dataProviders/RewriteBinaryDataProvider";
import { extractStampedTransforms } from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";

const dummyExtensionPoint = {
  progressCallback() {},
  reportMetadataCallback() {},
  notifyPlayerManager: async () => {},
};

const INDEXED = `${__dirname}/../../public/fixtures/example.mcap`;
const UNINDEXED = `${__dirname}/../../public/fixtures/example-unindexed.mcap`;
const MIXED = `${__dirname}/../../public/fixtures/example-mixed-unsupported.mcap`;
const FRAME_TRANSFORM = `${__dirname}/../../public/fixtures/example-frame-transform.mcap`;
const BAG = `${__dirname}/../../public/fixtures/example.bag`;

function pipelineFor(file: string) {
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
                name: CoreDataProviders.McapDataProvider,
                args: { mcapPath: { type: "file", file } },
                children: [],
              },
            ],
          },
        ],
      },
    ],
    createGetDataProvider({
      McapDataProvider,
      MemoryCacheDataProvider,
      RewriteBinaryDataProvider,
    })
  );
}

describe("fileHasMcapMagic", () => {
  it("detects MCAP files by magic even when the extension is .bag", async () => {
    expect(await fileHasMcapMagic(INDEXED)).toBe(true);
    expect(await fileHasMcapMagic(UNINDEXED)).toBe(true);
    expect(await fileHasMcapMagic(BAG)).toBe(false);
  });
});

describe("McapDataProvider", () => {
  it("converts nanosecond log_time to ROS time without losing precision", () => {
    expect(logTimeToRosTime("1396293887844783943")).toEqual({ sec: 1396293887, nsec: 844783943 });
  });

  it("initializes an indexed ROS 1 MCAP converted from example.bag", async () => {
    const provider = new McapDataProvider({ mcapPath: { type: "file", file: INDEXED } }, []);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.start).toEqual({ sec: 1396293887, nsec: 844783943 });
    expect(result.end).toEqual({ sec: 1396293909, nsec: 544870199 });
    expect(result.topics.map(({ name, datatype }) => ({ name, datatype }))).toEqual(
      expect.arrayContaining([
        { name: "/tf", datatype: "tf/tfMessage" },
        { name: "/turtle1/pose", datatype: "turtlesim/Pose" },
        { name: "/rosout", datatype: "rosgraph_msgs/Log" },
      ])
    );
    expect(result.topics.every((topic) => topic.decoded !== false)).toBe(true);
    const { messageDefinitions } = result;
    if (messageDefinitions.type !== "raw") {
      throw new Error("McapDataProvider requires raw message definitions");
    }
    expect(messageDefinitions.messageDefinitionsByTopic["/turtle1/pose"]).toContain("float32 x");
  });

  it("reads /tf messages from indexed and unindexed files using log_time", async () => {
    const start = { sec: 1396293887, nsec: 844783943 };
    const end = { sec: 1396293888, nsec: 60000000 };
    for (const file of [INDEXED, UNINDEXED]) {
      const provider = new McapDataProvider({ mcapPath: { type: "file", file } }, []);
      await provider.initialize(dummyExtensionPoint);
      const messages = await provider.getMessages(start, end, { rosBinaryMessages: ["/tf"] });
      expect(messages.rosBinaryMessages).toEqual([
        { topic: "/tf", receiveTime: { sec: 1396293888, nsec: 56251251 }, message: expect.any(ArrayBuffer) },
        { topic: "/tf", receiveTime: { nsec: 56262848, sec: 1396293888 }, message: expect.any(ArrayBuffer) },
      ]);
    }
  });

  it("latches the latest /turtle1/pose at or before a seek time", async () => {
    const provider = new McapDataProvider({ mcapPath: { type: "file", file: INDEXED } }, []);
    await provider.initialize(dummyExtensionPoint);
    const seekTime = { sec: 1396293888, nsec: 200000000 };
    const lookbackStart = { sec: 1396293887, nsec: 844783943 };
    const messages = await provider.getMessages(lookbackStart, seekTime, { rosBinaryMessages: ["/turtle1/pose"] });
    if (!messages.rosBinaryMessages || messages.rosBinaryMessages.length === 0) {
      throw new Error("expected pose messages before the seek time");
    }
    const last = messages.rosBinaryMessages[messages.rosBinaryMessages.length - 1];
    expect(TimeUtil.isLessThan(seekTime, last.receiveTime)).toBe(false);
    const after = await provider.getMessages(
      { sec: seekTime.sec, nsec: seekTime.nsec + 1 },
      { sec: 1396293909, nsec: 544870199 },
      { rosBinaryMessages: ["/turtle1/pose"] }
    );
    if (after.rosBinaryMessages && after.rosBinaryMessages[0]) {
      const firstAfter = after.rosBinaryMessages[0].receiveTime;
      expect(
        firstAfter.sec > last.receiveTime.sec ||
          (firstAfter.sec === last.receiveTime.sec && firstAfter.nsec > last.receiveTime.nsec)
      ).toBe(true);
    }
  });

  it("opens a mixed file and decodes the JSON channel", async () => {
    const provider = new McapDataProvider({ mcapPath: { type: "file", file: MIXED } }, []);
    const result = await provider.initialize(dummyExtensionPoint);
    const jsonTopic = result.topics.find((topic) => topic.name === "/unsupported_json");
    expect(jsonTopic).toMatchObject({
      name: "/unsupported_json",
      messageEncoding: "json",
      schemaEncoding: "jsonschema",
      decoded: true,
    });
    const pose = await provider.getMessages(result.start, result.end, { rosBinaryMessages: ["/turtle1/pose"] });
    expect(pose.rosBinaryMessages && pose.rosBinaryMessages.length).toBeGreaterThan(0);
    const jsonMessages = await provider.getMessages(result.start, result.end, {
      rosBinaryMessages: ["/unsupported_json"],
    });
    expect(jsonMessages.rosBinaryMessages && jsonMessages.rosBinaryMessages.length).toBeGreaterThan(0);
  });

  it("parses ROS 1 MCAP messages through the existing pipeline", async () => {
    const provider = pipelineFor(INDEXED);
    await provider.initialize(dummyExtensionPoint);
    const start = { sec: 1396293887, nsec: 844783943 };
    const end = { sec: 1396293888, nsec: 60000000 };
    const messages = await provider.getMessages(start, end, { parsedMessages: ["/tf"], bobjects: [] });
    expect(messages.parsedMessages).toHaveLength(2);
    expect(messages.parsedMessages && messages.parsedMessages[0].topic).toBe("/tf");
    expect(messages.parsedMessages && messages.parsedMessages[0].receiveTime).toEqual({
      sec: 1396293888,
      nsec: 56251251,
    });
    await provider.close();
  });

  it("parses the same /tf messages from the unindexed MCAP pipeline", async () => {
    const provider = pipelineFor(UNINDEXED);
    await provider.initialize(dummyExtensionPoint);
    const start = { sec: 1396293887, nsec: 844783943 };
    const end = { sec: 1396293888, nsec: 60000000 };
    const messages = await provider.getMessages(start, end, { parsedMessages: ["/tf"], bobjects: [] });
    expect(messages.parsedMessages).toHaveLength(2);
    expect(messages.parsedMessages && messages.parsedMessages[1].receiveTime).toEqual({
      sec: 1396293888,
      nsec: 56262848,
    });
    await provider.close();
  });
});

describe("unsupported encoding pipeline", () => {
  it("initializes the message pipeline for a mixed MCAP without failing", async () => {
    const provider = pipelineFor(MIXED);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics.find((topic) => topic.name === "/unsupported_json")?.decoded).toBe(true);
    const messages = await provider.getMessages(
      result.start,
      { sec: 1396293888, nsec: 60000000 },
      {
        parsedMessages: ["/turtle1/pose"],
        bobjects: [],
      }
    );
    expect(messages.parsedMessages && messages.parsedMessages.length).toBeGreaterThan(0);
    expect(messages.parsedMessages && messages.parsedMessages[0].message.x).toEqual(expect.any(Number));
    await provider.close();
  });

  it("decodes foxglove.FrameTransform messages from the local fixture", async () => {
    const provider = pipelineFor(FRAME_TRANSFORM);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics.map(({ name, datatype }) => ({ name, datatype }))).toEqual(
      expect.arrayContaining([
        { name: "/transforms", datatype: "foxglove.FrameTransform" },
        { name: "/cube_marker", datatype: "visualization_msgs/Marker" },
      ])
    );
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/transforms"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages.length).toBeGreaterThan(0);
    const stamped = (messages.parsedMessages || []).flatMap((item) =>
      extractStampedTransforms(item.message, "foxglove.FrameTransform", item.receiveTime)
    );
    expect(stamped.map(({ parentFrame, childFrame }) => ({ parentFrame, childFrame }))).toEqual(
      expect.arrayContaining([
        { parentFrame: "world", childFrame: "base_link" },
        { parentFrame: "base_link", childFrame: "cube_frame" },
      ])
    );
    await provider.close();
  });
});

// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import fs from "fs";
import { MessageReader, parseMessageDefinition } from "rosbag";

import { CoreDataProviders } from "webviz-core/src/dataProviders/constants";
import createGetDataProvider from "webviz-core/src/dataProviders/createGetDataProvider";
import McapDataProvider from "webviz-core/src/dataProviders/McapDataProvider";
import MemoryCacheDataProvider from "webviz-core/src/dataProviders/MemoryCacheDataProvider";
import ParseMessagesDataProvider from "webviz-core/src/dataProviders/ParseMessagesDataProvider";
import RewriteBinaryDataProvider from "webviz-core/src/dataProviders/RewriteBinaryDataProvider";
import { decodeCdr } from "webviz-core/src/encodings/cdr";
import McapReader from "webviz-core/src/mcap/McapReader";
import sendNotification from "webviz-core/src/util/sendNotification";

const dummyExtensionPoint = {
  progressCallback() {},
  reportMetadataCallback() {},
  notifyPlayerManager: async () => {},
};

const CDR = `${__dirname}/../../public/fixtures/example-ros2-cdr.mcap`;
const IDL = `${__dirname}/../../public/fixtures/example-ros2-idl.mcap`;
const JSON_FILE = `${__dirname}/../../public/fixtures/example-json.mcap`;
const PROTO = `${__dirname}/../../public/fixtures/example-protobuf.mcap`;
const FLATBUFFER = `${__dirname}/../../public/fixtures/example-flatbuffer.mcap`;
const CAPNP = `${__dirname}/../../public/fixtures/example-capnproto.mcap`;
const CAPNP_INTERFACE = `${__dirname}/../../public/fixtures/example-capnproto-interface.mcap`;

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

function firstMessage(file: string) {
  const reader = new McapReader(fs.readFileSync(file));
  reader.open();
  return { reader, message: reader.readMessages()[0], schema: reader.getSchemas()[0] };
}

describe("encoding decoders", () => {
  it("decodes a ROS 2 CDR Pose payload", () => {
    const { message, schema } = firstMessage(CDR);
    const decoded = decodeCdr(message.data, Buffer.from(schema.data).toString("utf8"));
    expect(decoded.x).toBe(0);
    expect(decoded.y).toBe(0.5);
    expect(decoded.theta).toBeCloseTo(0.25);
  });

  it("parses ROS 2 CDR through the message pipeline", async () => {
    const provider = pipelineFor(CDR);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics[0]).toMatchObject({
      name: "/turtle1/pose",
      datatype: "turtlesim/msg/Pose",
      decoded: true,
      messageEncoding: "cdr",
    });
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/turtle1/pose"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages.length).toBe(20);
    expect(messages.parsedMessages && messages.parsedMessages[3].message).toMatchObject({
      x: 3,
      y: 3.5,
      linear_velocity: 1,
    });
    await provider.close();
  });

  it("parses ROS 2 IDL CDR through the message pipeline", async () => {
    const provider = pipelineFor(IDL);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics[0].decoded).toBe(true);
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/turtle1/pose"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages[1].message.x).toBe(1);
    await provider.close();
  });

  it("parses JSON messages through the message pipeline", async () => {
    const provider = pipelineFor(JSON_FILE);
    const result = await provider.initialize(dummyExtensionPoint);
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/json_status"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message).toMatchObject({
      ok: true,
      count: 2,
      label: "sample-2",
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message.pose.x).toBe(1);
    await provider.close();
  });

  it("parses protobuf messages through the message pipeline", async () => {
    const provider = pipelineFor(PROTO);
    const result = await provider.initialize(dummyExtensionPoint);
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/protobuf_status"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message).toMatchObject({
      ok: true,
      count: 2,
      label: "proto-2",
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message.x).toBeCloseTo(3);
    await provider.close();
  });

  it("parses FlatBuffers messages through the message pipeline", async () => {
    const provider = pipelineFor(FLATBUFFER);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics[0]).toMatchObject({
      name: "/flatbuffer_status",
      decoded: true,
      messageEncoding: "flatbuffer",
      schemaEncoding: "flatbuffer",
    });
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/flatbuffer_status"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message).toMatchObject({
      ok: true,
      count: 2,
      label: "flatbuffer-2",
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message.x).toBeCloseTo(3);
    await provider.close();
  });

  it("parses Cap'n Proto messages through the message pipeline", async () => {
    const provider = pipelineFor(CAPNP);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics[0]).toMatchObject({
      name: "/capnproto_status",
      decoded: true,
      messageEncoding: "capnproto",
      schemaEncoding: "capnproto",
    });
    const messages = await provider.getMessages(result.start, result.end, {
      parsedMessages: ["/capnproto_status"],
      bobjects: [],
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message).toMatchObject({
      ok: true,
      count: 2,
      label: "capnproto-2",
    });
    expect(messages.parsedMessages && messages.parsedMessages[2].message.x).toBeCloseTo(3);
    await provider.close();
  });

  it("keeps an MCAP open when a Cap'n Proto channel cannot be loaded", async () => {
    const provider = new McapDataProvider({ mcapPath: { type: "file", file: CAPNP_INTERFACE } }, []);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.topics[0]).toMatchObject({
      name: "/capnproto_interface",
      decoded: false,
      messageEncoding: "capnproto",
    });
    const messages = await provider.getMessages(result.start, result.end, {
      rosBinaryMessages: ["/capnproto_interface"],
    });
    expect(messages.rosBinaryMessages).toEqual([]);
    expect(sendNotification).toHaveBeenCalledWith(
      "Cannot load MCAP channel",
      expect.stringContaining("interface field"),
      "user",
      "error"
    );
    sendNotification.expectCalledDuringTest();
    await provider.close();
  });

  it("round-trips a decoded CDR message as ROS 1 binary", async () => {
    const provider = new McapDataProvider({ mcapPath: { type: "file", file: CDR } }, []);
    const result = await provider.initialize(dummyExtensionPoint);
    const { messageDefinitions } = result;
    if (messageDefinitions.type !== "raw") {
      throw new Error("expected raw definitions");
    }
    const messages = await provider.getMessages(result.start, result.end, { rosBinaryMessages: ["/turtle1/pose"] });
    const reader = new MessageReader(
      parseMessageDefinition(messageDefinitions.messageDefinitionsByTopic["/turtle1/pose"])
    );
    const parsed = reader.readMessage(Buffer.from(messages.rosBinaryMessages[4].message));
    expect(parsed.x).toBe(4);
  });
});

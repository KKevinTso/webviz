// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import fs from "fs";
import path from "path";

import { crc32 } from "webviz-core/src/mcap/crc32";
import McapReader, { McapReadError } from "webviz-core/src/mcap/McapReader";

const FIXTURE_DIR = path.join(__dirname, "fixtures");

const EXPECTED_MESSAGES = [
  { topic: "/chatter", logTime: "100", publishTime: "90", sequence: 1, payload: "hello-1" },
  { topic: "/status", logTime: "150", publishTime: "140", sequence: 1, payload: "ok" },
  { topic: "/chatter", logTime: "200", publishTime: "190", sequence: 2, payload: "hello-2" },
  { topic: "/chatter", logTime: "300", publishTime: "290", sequence: 3, payload: "hello-3" },
];

function readFixture(name: string): Buffer {
  return fs.readFileSync(path.join(FIXTURE_DIR, name));
}

function openFixture(name: string): McapReader {
  const reader = new McapReader(readFixture(name));
  reader.open();
  return reader;
}

function payloadText(data: Uint8Array): string {
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
}

function decodedMessages(reader: McapReader) {
  const channelsById = new Map(reader.getChannels().map((channel) => [channel.id, channel]));
  return reader.readMessages().map((message) => {
    const channel = channelsById.get(message.channelId);
    if (!channel) {
      throw new Error(`Missing channel ${message.channelId}`);
    }
    return {
      topic: channel.topic,
      logTime: message.logTime,
      publishTime: message.publishTime,
      sequence: message.sequence,
      payload: payloadText(message.data),
    };
  });
}

describe("crc32", () => {
  it("matches the IEEE CRC-32 of a known vector", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });
});

describe("McapReader", () => {
  it("reads magic, header, footer, schema, channel, and messages from an indexed uncompressed file", () => {
    const reader = openFixture("indexed-none.mcap");
    const header = reader.readHeader();
    expect(header.profile).toBe("ros1");
    expect(header.library).toBe("webviz-mcap-fixture");

    const footer = reader.readFooter();
    expect(footer.summaryStart).not.toBe("0");
    expect(footer.summaryCrc).not.toBe(0);

    const schemas = reader.getSchemas();
    expect(schemas).toHaveLength(1);
    expect(schemas[0].id).toBe(1);
    expect(schemas[0].name).toBe("std_msgs/String");
    expect(schemas[0].encoding).toBe("ros1msg");
    expect(payloadText(schemas[0].data)).toBe("uint32 seq\nstring data\n");

    const channels = reader.getChannels();
    expect(channels.map((channel) => channel.topic).sort()).toEqual(["/chatter", "/status"]);
    expect(channels.find((channel) => channel.topic === "/chatter")?.metadata.callerid).toBe("/talker");
    expect(channels.every((channel) => channel.schemaId !== 0)).toBe(true);

    expect(
      reader
        .listTopics()
        .map((topic) => topic.topic)
        .sort()
    ).toEqual(["/chatter", "/status"]);
    expect(decodedMessages(reader)).toEqual(EXPECTED_MESSAGES);

    const summary = reader.readSummary();
    expect(summary.chunkIndexes.length).toBeGreaterThan(0);
    expect(summary.statistics?.messageCount).toBe("4");
    expect(summary.summaryOffsets.length).toBeGreaterThan(0);
    expect(reader.hasChunkIndex()).toBe(true);

    const firstChunk = summary.chunkIndexes[0];
    expect(reader.readMessageIndexesForChunk(firstChunk).length).toBeGreaterThan(0);
  });

  it("skips CRC validation when CRC fields are zero", () => {
    const reader = openFixture("indexed-none-crc0.mcap");
    expect(reader.readFooter().summaryCrc).toBe(0);
    expect(decodedMessages(reader)).toEqual(EXPECTED_MESSAGES);
  });

  it("reads lz4 and zstd chunks to the same messages as the uncompressed fixture", () => {
    const uncompressed = decodedMessages(openFixture("indexed-none.mcap"));
    expect(decodedMessages(openFixture("indexed-lz4.mcap"))).toEqual(uncompressed);
    expect(decodedMessages(openFixture("indexed-zstd.mcap"))).toEqual(uncompressed);
    expect(openFixture("indexed-lz4.mcap").readSummary().chunkIndexes[0].compression).toBe("lz4");
    expect(openFixture("indexed-zstd.mcap").readSummary().chunkIndexes[0].compression).toBe("zstd");
  });

  it("filters indexed reads by topic and log_time", () => {
    const reader = openFixture("indexed-none.mcap");
    const filtered = reader.readMessages({
      topics: ["/chatter"],
      startTime: "150",
      endTime: "250",
    });
    expect(filtered.map((message) => message.logTime)).toEqual(["200"]);
  });

  it("sequentially reads files with no summary or no chunk index", () => {
    const noSummary = openFixture("no-summary.mcap");
    expect(noSummary.readFooter().summaryStart).toBe("0");
    expect(noSummary.hasChunkIndex()).toBe(false);
    expect(
      noSummary
        .listTopics()
        .map((topic) => topic.topic)
        .sort()
    ).toEqual(["/chatter", "/status"]);
    expect(decodedMessages(noSummary)).toEqual(EXPECTED_MESSAGES);

    const noChunkIndex = openFixture("no-chunk-index.mcap");
    expect(noChunkIndex.hasChunkIndex()).toBe(false);
    expect(noChunkIndex.readSummary().channels.length).toBe(2);
    expect(decodedMessages(noChunkIndex)).toEqual(EXPECTED_MESSAGES);
  });

  it("lists attachments and metadata by name", () => {
    const reader = openFixture("attachments-metadata.mcap");
    expect(
      reader
        .listAttachments()
        .map((attachment) => attachment.name)
        .sort()
    ).toEqual(["blob.bin", "calib.txt"]);
    const calib = reader.readAttachment("calib.txt");
    expect(calib.mediaType).toBe("text/plain");
    expect(payloadText(calib.data)).toBe("fx=1");
    const blob = reader.readAttachment("blob.bin");
    expect(Array.from(blob.data)).toEqual([0, 1, 2]);

    expect(
      reader
        .listMetadata()
        .map((entry) => entry.name)
        .sort()
    ).toEqual(["device_info", "session"]);
    expect(reader.readMetadata("device_info").metadata).toEqual({ part_id: "A1", serial: "42" });
    expect(reader.readMetadata("session").metadata).toEqual({ run: "demo" });
  });

  it("rejects a wrong leading magic", () => {
    expect(() => openFixture("bad-magic.mcap")).toThrow(McapReadError);
    expect(() => openFixture("bad-magic.mcap")).toThrow(/leading magic/);
  });

  it("rejects a truncated trailing magic", () => {
    expect(() => openFixture("truncated-trailing-magic.mcap")).toThrow(McapReadError);
    expect(() => openFixture("truncated-trailing-magic.mcap")).toThrow(/trailing magic/);
  });

  it("ignores a Schema record whose id is zero and still reads the remaining messages", () => {
    const reader = openFixture("schema-id-zero.mcap");
    expect(reader.readHeader().profile).toBe("ros1");
    expect(reader.getSchemas().map((schema) => schema.id)).toEqual([1]);
    expect(decodedMessages(reader)).toEqual([
      { topic: "/chatter", logTime: "100", publishTime: "90", sequence: 1, payload: "hello-1" },
    ]);
  });
});

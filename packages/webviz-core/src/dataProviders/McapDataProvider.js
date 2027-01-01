// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { TimeUtil, type Time } from "rosbag";

import { readLocalFileBytes, type LocalFileSource } from "webviz-core/src/dataProviders/readLocalFileBytes";
import { readRemoteFileBytes } from "webviz-core/src/dataProviders/readRemoteFileBytes";
import type {
  DataProvider,
  DataProviderDescriptor,
  ExtensionPoint,
  GetMessagesResult,
  GetMessagesTopics,
  InitializationResult,
} from "webviz-core/src/dataProviders/types";
import { createChannelDecoder, type ChannelDecoder } from "webviz-core/src/encodings/decodeChannel";
import McapReader from "webviz-core/src/mcap/McapReader";
import type { Channel, Schema } from "webviz-core/src/mcap/records";
import { compareUint64, type Uint64 } from "webviz-core/src/mcap/uint64";
import type { Message, Topic } from "webviz-core/src/players/types";
import sendNotification from "webviz-core/src/util/sendNotification";

type McapPath = { type: "file", file: LocalFileSource } | { type: "remoteUrl", url: string };

type Options = {| mcapPath: McapPath |};

const UNDECODED_DEFINITION = "byte dummy\n";

const NS_PER_SEC = 1000000000;

export function logTimeToRosTime(logTime: Uint64): Time {
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const nanos = BigInt(logTime);
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const billion = BigInt(NS_PER_SEC);
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const sec = Number(nanos / billion);
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const nsec = Number(nanos % billion);
  return { sec, nsec };
}

export function rosTimeToLogTime(time: Time): Uint64 {
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  return (BigInt(time.sec) * BigInt(NS_PER_SEC) + BigInt(time.nsec)).toString();
}

export function isDecodedRos1Channel(channel: Channel, schema: ?Schema): boolean {
  return (
    channel.messageEncoding === "ros1" &&
    schema != null &&
    schema.encoding === "ros1msg" &&
    schema.data.byteLength > 0 &&
    schema.name.length > 0
  );
}

// Read a local or remote MCAP file. ROS 1 payloads stay as ROS 1 binary. CDR, JSON,
// protobuf, FlatBuffers, and Cap'n Proto payloads are decoded and rewritten as ROS 1
// binary for the existing RewriteBinary / ParseMessages pipeline. Unsupported encodings stay listed.
export default class McapDataProvider implements DataProvider {
  _options: Options;
  _reader: ?McapReader;
  _decodedTopics: Set<string>;
  _channelTopicById: Map<number, string>;
  _decoderByChannelId: Map<number, ChannelDecoder>;

  constructor(options: Options, children: DataProviderDescriptor[]) {
    if (children.length > 0) {
      throw new Error("McapDataProvider cannot have children");
    }
    this._options = options;
    this._decodedTopics = new Set();
    this._channelTopicById = new Map();
    this._decoderByChannelId = new Map();
  }

  async initialize(extensionPoint: ExtensionPoint): Promise<InitializationResult> {
    let bytes;
    try {
      const { mcapPath } = this._options;
      bytes =
        mcapPath.type === "remoteUrl"
          ? await readRemoteFileBytes(mcapPath.url)
          : await readLocalFileBytes(mcapPath.file);
    } catch (error) {
      sendNotification("Cannot read MCAP file", error.stack || error.message, "user", "error");
      return new Promise(() => {});
    }

    const reader = new McapReader(bytes);
    try {
      reader.open();
    } catch (error) {
      sendNotification(
        "Cannot play invalid MCAP",
        `An error was encountered while opening this MCAP file.\n\n${error.stack || error.message}`,
        "user",
        "error"
      );
      return new Promise(() => {});
    }
    this._reader = reader;

    const schemasById = new Map(reader.getSchemas().map((schema) => [schema.id, schema]));
    const channels = reader.getChannels();
    const messages = reader.readMessages();
    if (channels.length === 0 || messages.length === 0) {
      sendNotification("Cannot play invalid MCAP", "MCAP is empty or has no messages.", "user", "error");
      return new Promise(() => {});
    }

    const countsByChannel = new Map<number, number>();
    const sampleByChannel = new Map<number, Uint8Array>();
    let startLogTime = messages[0].logTime;
    let endLogTime = messages[0].logTime;
    for (const message of messages) {
      countsByChannel.set(message.channelId, (countsByChannel.get(message.channelId) || 0) + 1);
      if (!sampleByChannel.has(message.channelId)) {
        sampleByChannel.set(message.channelId, message.data);
      }
      if (compareUint64(message.logTime, startLogTime) < 0) {
        startLogTime = message.logTime;
      }
      if (compareUint64(message.logTime, endLogTime) > 0) {
        endLogTime = message.logTime;
      }
    }

    const topicsByName: { [string]: Topic } = {};
    const messageDefinitionsByTopic = {};
    const messageDefinitionMd5SumByTopic = {};
    const undecodedTopics = [];
    const loadErrors = [];

    for (const channel of channels) {
      this._channelTopicById.set(channel.id, channel.topic);
      const schema = channel.schemaId === 0 ? undefined : schemasById.get(channel.schemaId);
      const decoder = createChannelDecoder(channel, schema, sampleByChannel.get(channel.id));
      this._decoderByChannelId.set(channel.id, decoder);
      const decoded = decoder.decoded;
      const existing = topicsByName[channel.topic];
      const addedCount = countsByChannel.get(channel.id) || 0;
      if (existing) {
        existing.numMessages = (existing.numMessages || 0) + addedCount;
        if (decoded) {
          existing.decoded = true;
          this._decodedTopics.add(channel.topic);
          if (
            !messageDefinitionsByTopic[channel.topic] ||
            messageDefinitionsByTopic[channel.topic] === UNDECODED_DEFINITION
          ) {
            messageDefinitionsByTopic[channel.topic] = decoder.definition;
            if (channel.metadata.md5sum) {
              messageDefinitionMd5SumByTopic[channel.topic] = channel.metadata.md5sum;
            }
          }
        }
        continue;
      }

      topicsByName[channel.topic] = {
        name: channel.topic,
        datatype: decoder.datatype,
        numMessages: addedCount,
        messageEncoding: channel.messageEncoding,
        schemaEncoding: schema?.encoding,
        decoded,
      };
      if (decoded) {
        this._decodedTopics.add(channel.topic);
        messageDefinitionsByTopic[channel.topic] = decoder.definition;
        if (channel.metadata.md5sum) {
          messageDefinitionMd5SumByTopic[channel.topic] = channel.metadata.md5sum;
        }
      } else {
        undecodedTopics.push(channel.topic);
        if (decoder.loadError) {
          loadErrors.push(`${channel.topic}: ${decoder.loadError}`);
        }
        // Keep a parseable placeholder so the existing ROS 1 pipeline can initialize.
        messageDefinitionsByTopic[channel.topic] = UNDECODED_DEFINITION;
      }
    }

    if (loadErrors.length > 0) {
      sendNotification("Cannot load MCAP channel", loadErrors.join("\n"), "user", "error");
    }
    const undecodedWithoutReason = undecodedTopics.filter(
      (topic) => !loadErrors.some((entry) => entry.startsWith(`${topic}:`))
    );
    if (undecodedWithoutReason.length > 0) {
      sendNotification(
        "Some MCAP channels are not decoded yet",
        `These channels use encodings that are not decoded yet: ${undecodedWithoutReason.join(", ")}`,
        "user",
        "warn"
      );
    }

    const topics = Object.keys(topicsByName)
      .sort()
      .map((name) => topicsByName[name]);

    const fileMetadata = {};
    try {
      for (const listed of reader.listMetadata()) {
        const record = (listed: any).metadata ? listed : reader.readMetadata(listed.name);
        fileMetadata[record.name] = { ...(fileMetadata[record.name] || {}), ...record.metadata };
      }
    } catch (error) {
      sendNotification("Cannot read MCAP metadata", error.message || String(error), "user", "warn");
    }

    extensionPoint.progressCallback({ fullyLoadedFractionRanges: [{ start: 0, end: 1 }] });

    return {
      start: logTimeToRosTime(startLogTime),
      end: logTimeToRosTime(endLogTime),
      topics,
      messageDefinitions: {
        type: "raw",
        messageDefinitionsByTopic,
        messageDefinitionMd5SumByTopic,
      },
      providesParsedMessages: false,
      fileMetadata,
    };
  }

  async getMessages(start: Time, end: Time, subscriptions: GetMessagesTopics): Promise<GetMessagesResult> {
    const reader = this._reader;
    if (!reader) {
      throw new Error("McapDataProvider.getMessages called before initialize");
    }
    const requestedTopics = (subscriptions.rosBinaryMessages || []).filter((topic) => this._decodedTopics.has(topic));
    if (requestedTopics.length === 0) {
      return { rosBinaryMessages: [], parsedMessages: undefined, bobjects: undefined };
    }

    const startLogTime = rosTimeToLogTime(start);
    const endLogTime = rosTimeToLogTime(end);
    const rawMessages = reader.readMessages({
      startTime: startLogTime,
      endTime: endLogTime,
      topics: requestedTopics,
    });

    const messages: Message[] = [];
    const decodeErrors = [];
    for (const raw of rawMessages) {
      const topic = this._channelTopicById.get(raw.channelId);
      if (!topic || !this._decodedTopics.has(topic)) {
        continue;
      }
      const decoder = this._decoderByChannelId.get(raw.channelId);
      if (!decoder || !decoder.decoded) {
        continue;
      }
      try {
        messages.push({
          topic,
          receiveTime: logTimeToRosTime(raw.logTime),
          message: decoder.decodeToRos1(raw.data),
        });
      } catch (error) {
        decodeErrors.push(`${topic}: ${error.message || String(error)}`);
      }
    }
    if (decodeErrors.length > 0) {
      sendNotification("MCAP message decode error", decodeErrors[0], "user", "warn");
    }
    messages.sort((a, b) => TimeUtil.compare(a.receiveTime, b.receiveTime));
    return { rosBinaryMessages: messages, parsedMessages: undefined, bobjects: undefined };
  }

  async close(): Promise<void> {}
}

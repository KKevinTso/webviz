// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { MessageWriter, parseMessageDefinition, TimeUtil, type Time } from "rosbag";

import { readLocalFileBytes, type LocalFileSource } from "webviz-core/src/dataProviders/readLocalFileBytes";
import type {
  DataProvider,
  DataProviderDescriptor,
  ExtensionPoint,
  GetMessagesResult,
  GetMessagesTopics,
  InitializationResult,
} from "webviz-core/src/dataProviders/types";
import type { Message, Topic } from "webviz-core/src/players/types";
import UlogReader from "webviz-core/src/ulog/UlogReader";
import sendNotification from "webviz-core/src/util/sendNotification";

type Options = {| ulogPath: { type: "file", file: LocalFileSource } |};

function usToRosTime(timestampUs: number): Time {
  const nanos = timestampUs * 1000;
  return { sec: Math.floor(nanos / 1e9), nsec: nanos % 1e9 };
}

function rosTimeToUs(time: Time): number {
  return Math.floor((time.sec * 1e9 + time.nsec) / 1000);
}

function sanitizeRos1Value(value: any): any {
  if (typeof value === "number" && Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    return value < 0 ? Number.MIN_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeRos1Value);
  }
  if (value && typeof value === "object" && !(value instanceof Uint8Array)) {
    const next = {};
    for (const key of Object.keys(value)) {
      next[key] = sanitizeRos1Value(value[key]);
    }
    return next;
  }
  return value;
}

function serialize(definition: string, message: any): ArrayBuffer {
  const writer = new MessageWriter(parseMessageDefinition(definition));
  const buffer = writer.writeMessage(sanitizeRos1Value(message));
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

export default class UlogDataProvider implements DataProvider {
  _options: Options;
  _messages: Message[];

  constructor(options: Options, children: DataProviderDescriptor[]) {
    if (children.length > 0) {
      throw new Error("UlogDataProvider cannot have children");
    }
    this._options = options;
    this._messages = [];
  }

  async initialize(extensionPoint: ExtensionPoint): Promise<InitializationResult> {
    let bytes;
    try {
      bytes = await readLocalFileBytes(this._options.ulogPath.file);
    } catch (error) {
      sendNotification("Cannot read ULog file", error.stack || error.message, "user", "error");
      return new Promise(() => {});
    }
    const reader = new UlogReader(bytes);
    try {
      reader.open();
    } catch (error) {
      sendNotification("Cannot play invalid ULog", error.stack || error.message, "user", "error");
      return new Promise(() => {});
    }
    if (reader.messages.length === 0) {
      sendNotification("Cannot play invalid ULog", "ULog has no data messages.", "user", "error");
      return new Promise(() => {});
    }

    const counts = {};
    const messages: Message[] = [];
    for (const entry of reader.messages) {
      counts[entry.topic] = (counts[entry.topic] || 0) + 1;
      const definition = reader.definitionsByTopic[entry.topic];
      if (!definition) {
        continue;
      }
      try {
        messages.push({
          topic: entry.topic,
          receiveTime: usToRosTime(entry.timestampUs),
          message: serialize(definition, entry.message),
        });
      } catch (error) {
        sendNotification("Failed to decode ULog message", `${entry.topic}: ${error.message}`, "user", "warn");
      }
    }
    this._messages = messages;
    if (messages.length === 0) {
      sendNotification("Cannot play invalid ULog", "No decodable ULog messages.", "user", "error");
      return new Promise(() => {});
    }

    const topics: Topic[] = Object.keys(reader.definitionsByTopic)
      .sort()
      .map((name) => ({
        name,
        datatype: reader.datatypeByTopic[name],
        numMessages: counts[name] || 0,
        messageEncoding: "ulog",
        schemaEncoding: "ulog",
        decoded: true,
      }));

    extensionPoint.progressCallback({ fullyLoadedFractionRanges: [{ start: 0, end: 1 }] });
    return {
      start: messages[0].receiveTime,
      end: messages[messages.length - 1].receiveTime,
      topics,
      messageDefinitions: { type: "raw", messageDefinitionsByTopic: reader.definitionsByTopic },
      providesParsedMessages: false,
    };
  }

  async getMessages(start: Time, end: Time, subscriptions: GetMessagesTopics): Promise<GetMessagesResult> {
    const requested = new Set(subscriptions.rosBinaryMessages || []);
    const startUs = rosTimeToUs(start);
    const endUs = rosTimeToUs(end);
    const messages = this._messages.filter((message) => {
      if (!requested.has(message.topic)) {
        return false;
      }
      const timeUs = rosTimeToUs(message.receiveTime);
      return timeUs >= startUs && timeUs <= endUs;
    });
    messages.sort((a, b) => TimeUtil.compare(a.receiveTime, b.receiveTime));
    return { rosBinaryMessages: messages, parsedMessages: undefined, bobjects: undefined };
  }

  async close(): Promise<void> {}
}

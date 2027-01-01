// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { MessageWriter, parseMessageDefinition, TimeUtil, type Time } from "rosbag";
import initSqlJs from "sql.js/dist/sql-asm.js";

import { readLocalFileBytes, type LocalFileSource } from "webviz-core/src/dataProviders/readLocalFileBytes";
import type {
  DataProvider,
  DataProviderDescriptor,
  ExtensionPoint,
  GetMessagesResult,
  GetMessagesTopics,
  InitializationResult,
} from "webviz-core/src/dataProviders/types";
import { decodeCdr } from "webviz-core/src/encodings/cdr";
import { normalizeRos2MsgDefinition } from "webviz-core/src/encodings/rosMsgText";
import type { Message, Topic } from "webviz-core/src/players/types";
import sendNotification from "webviz-core/src/util/sendNotification";

type Options = {| db3Path: { type: "file", file: LocalFileSource } |};

const UNDECODED_DEFINITION = "byte dummy\n";

function nsToRosTime(nanos: string | number): Time {
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const value = BigInt(nanos);
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const billion = BigInt(1000000000);
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  return { sec: Number(value / billion), nsec: Number(value % billion) };
}

function rosTimeToNs(time: Time): string {
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  return (BigInt(time.sec) * BigInt(1000000000) + BigInt(time.nsec)).toString();
}

function compareNs(a: string, b: string): number {
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const left = BigInt(a);
  // $FlowFixMe - Flow 0.110 cannot type BigInt
  const right = BigInt(b);
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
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

export default class Db3DataProvider implements DataProvider {
  _options: Options;
  _messages: Message[];
  _decodedTopics: Set<string>;

  constructor(options: Options, children: DataProviderDescriptor[]) {
    if (children.length > 0) {
      throw new Error("Db3DataProvider cannot have children");
    }
    this._options = options;
    this._messages = [];
    this._decodedTopics = new Set();
  }

  async initialize(extensionPoint: ExtensionPoint): Promise<InitializationResult> {
    let bytes;
    try {
      bytes = await readLocalFileBytes(this._options.db3Path.file);
    } catch (error) {
      sendNotification("Cannot read ROS 2 bag", error.stack || error.message, "user", "error");
      return new Promise(() => {});
    }

    let db;
    try {
      const SQL = await initSqlJs();
      db = new SQL.Database(bytes);
    } catch (error) {
      sendNotification("Cannot play invalid ROS 2 bag", error.stack || error.message, "user", "error");
      return new Promise(() => {});
    }

    const topicRows = db.exec("SELECT id, name, type, serialization_format FROM topics");
    const definitionRows = db.exec("SELECT topic_type, encoding, encoded_message_definition FROM message_definitions");
    const messageRows = db.exec("SELECT topic_id, CAST(timestamp AS TEXT), data FROM messages ORDER BY timestamp");
    db.close();

    if (!topicRows[0] || !messageRows[0] || messageRows[0].values.length === 0) {
      sendNotification("Cannot play invalid ROS 2 bag", "ROS 2 bag is empty.", "user", "error");
      return new Promise(() => {});
    }

    const definitionsByType = {};
    if (definitionRows[0]) {
      for (const row of definitionRows[0].values) {
        definitionsByType[row[0]] = { encoding: row[1], definition: row[2] };
      }
    }

    const topicsById = {};
    const topics: Topic[] = [];
    const messageDefinitionsByTopic = {};
    const undecoded = [];
    for (const row of topicRows[0].values) {
      const [id, name, type, serialization] = row;
      const stored = definitionsByType[type];
      const decoded = serialization === "cdr" && stored && stored.definition;
      const definition = decoded ? normalizeRos2MsgDefinition(stored.definition) : UNDECODED_DEFINITION;
      topicsById[id] = { name, type, decoded, definition };
      topics.push({
        name,
        datatype: type,
        numMessages: 0,
        messageEncoding: serialization,
        schemaEncoding: stored ? stored.encoding : undefined,
        decoded: !!decoded,
      });
      messageDefinitionsByTopic[name] = definition;
      if (decoded) {
        this._decodedTopics.add(name);
      } else {
        undecoded.push(name);
      }
    }

    const messages: Message[] = [];
    for (const row of messageRows[0].values) {
      const topic = topicsById[row[0]];
      if (!topic) {
        continue;
      }
      const topicInfo = topics.find((entry) => entry.name === topic.name);
      if (topicInfo) {
        topicInfo.numMessages = (topicInfo.numMessages || 0) + 1;
      }
      if (!topic.decoded) {
        continue;
      }
      try {
        const payload = row[2] instanceof Uint8Array ? row[2] : new Uint8Array(row[2]);
        const parsed = decodeCdr(payload, topic.definition);
        messages.push({
          topic: topic.name,
          receiveTime: nsToRosTime(String(row[1])),
          message: serialize(topic.definition, parsed),
        });
      } catch (error) {
        sendNotification("Failed to decode ROS 2 message", `${topic.name}: ${error.message}`, "user", "warn");
      }
    }
    this._messages = messages;
    if (messages.length === 0) {
      sendNotification("Cannot play invalid ROS 2 bag", "No decodable ROS 2 messages.", "user", "error");
      return new Promise(() => {});
    }
    if (undecoded.length > 0) {
      sendNotification(
        "Some ROS 2 topics are missing message definitions",
        `Convert the bag to a self-contained MCAP, or provide definitions. Undecoded topics: ${undecoded.join(", ")}`,
        "user",
        "warn"
      );
    }

    extensionPoint.progressCallback({ fullyLoadedFractionRanges: [{ start: 0, end: 1 }] });
    return {
      start: messages[0].receiveTime,
      end: messages[messages.length - 1].receiveTime,
      topics: topics.sort((a, b) => a.name.localeCompare(b.name)),
      messageDefinitions: { type: "raw", messageDefinitionsByTopic },
      providesParsedMessages: false,
    };
  }

  async getMessages(start: Time, end: Time, subscriptions: GetMessagesTopics): Promise<GetMessagesResult> {
    const requested = new Set(
      (subscriptions.rosBinaryMessages || []).filter((topic) => this._decodedTopics.has(topic))
    );
    const startNs = rosTimeToNs(start);
    const endNs = rosTimeToNs(end);
    const messages = this._messages.filter((message) => {
      if (!requested.has(message.topic)) {
        return false;
      }
      const time = rosTimeToNs(message.receiveTime);
      return compareNs(time, startNs) >= 0 && compareNs(time, endNs) <= 0;
    });
    messages.sort((a, b) => TimeUtil.compare(a.receiveTime, b.receiveTime));
    return { rosBinaryMessages: messages, parsedMessages: undefined, bobjects: undefined };
  }

  async close(): Promise<void> {}
}

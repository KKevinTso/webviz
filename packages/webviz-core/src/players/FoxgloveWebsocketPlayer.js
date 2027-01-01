// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { partition } from "lodash";
import { MessageReader, parseMessageDefinition, type Time } from "rosbag";
import uuid from "uuid";

import { decodeCdr } from "webviz-core/src/encodings/cdr";
import { decodeJsonMessage, jsonSchemaToMsgDefinition } from "webviz-core/src/encodings/json";
import { decodeProtobuf, protobufSchemaToMsgDefinition } from "webviz-core/src/encodings/protobuf";
import { ros2idlToMsgDefinition } from "webviz-core/src/encodings/ros2idl";
import { normalizeRos2MsgDefinition } from "webviz-core/src/encodings/rosMsgText";
import {
  type AdvertisePayload,
  type BobjectMessage,
  type Message,
  type Player,
  type PlayerState,
  type PublishPayload,
  type SubscribePayload,
  type Topic,
  type ParsedMessageDefinitionsByTopic,
} from "webviz-core/src/players/types";
import type { RosDatatypes } from "webviz-core/src/types/RosDatatypes";
import { bagConnectionsToDatatypes } from "webviz-core/src/util/bagConnectionsHelper";
import { wrapJsObject } from "webviz-core/src/util/binaryObjects";
import debouncePromise from "webviz-core/src/util/debouncePromise";
import { FREEZE_MESSAGES } from "webviz-core/src/util/globalConstants";
import sendNotification from "webviz-core/src/util/sendNotification";
import { fromMillis, fromNanoSec, type TimestampMethod } from "webviz-core/src/util/time";

const PROTOCOL = "foxglove.websocket.v1";
const NO_WARNINGS = Object.freeze({});
const capabilities = [];

type ChannelInfo = {|
  id: number,
  topic: string,
  encoding: string,
  schemaName: string,
  schema: string,
  schemaEncoding: string,
|};

function decodeBase64(text: string): Uint8Array {
  const binary = typeof atob === "function" ? atob(text) : Buffer.from(text, "base64").toString("binary");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function definitionForChannel(channel: ChannelInfo, sample: ?any): string {
  if (channel.encoding === "ros1") {
    return channel.schema;
  }
  if (channel.encoding === "cdr") {
    if (channel.schemaEncoding === "ros2idl") {
      return ros2idlToMsgDefinition(channel.schemaName, new TextEncoder().encode(channel.schema));
    }
    return normalizeRos2MsgDefinition(channel.schema);
  }
  if (channel.encoding === "json") {
    const schemaBytes = channel.schema ? new TextEncoder().encode(channel.schema) : undefined;
    return jsonSchemaToMsgDefinition(schemaBytes, sample || { data: "" });
  }
  if (channel.encoding === "protobuf") {
    return protobufSchemaToMsgDefinition(channel.schemaName, decodeBase64(channel.schema));
  }
  return "string data";
}

function decodePayload(channel: ChannelInfo, payload: Uint8Array, definition: string): any {
  if (channel.encoding === "ros1") {
    const reader = new MessageReader(parseMessageDefinition(definition), { freeze: FREEZE_MESSAGES });
    return reader.readMessage(Buffer.from(payload));
  }
  if (channel.encoding === "cdr") {
    return decodeCdr(payload, definition);
  }
  if (channel.encoding === "json") {
    return decodeJsonMessage(payload);
  }
  if (channel.encoding === "protobuf") {
    return decodeProtobuf(payload, channel.schemaName, decodeBase64(channel.schema));
  }
  return { data: Array.from(payload) };
}

function readUint64LE(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true);
  const high = view.getUint32(offset + 4, true);
  return high * 2 ** 32 + low;
}

// Subscribes to a Foxglove WebSocket protocol v1 server. Publish is deferred.
export default class FoxgloveWebsocketPlayer implements Player {
  _url: string;
  _ws: ?WebSocket;
  _id: string = uuid.v4();
  _listener: (PlayerState) => Promise<void>;
  _closed: boolean = false;
  _channelsById: Map<number, ChannelInfo> = new Map();
  _subscriptionIdByChannelId: Map<number, number> = new Map();
  _channelIdBySubscriptionId: Map<number, number> = new Map();
  _nextSubscriptionId: number = 1;
  _providerTopics: ?(Topic[]);
  _providerDatatypes: ?RosDatatypes;
  _parsedMessageDefinitionsByTopic: ParsedMessageDefinitionsByTopic = {};
  _definitionByTopic: { [string]: string } = {};
  _requestedSubscriptions: SubscribePayload[] = [];
  _parsedMessages: Message[] = [];
  _bobjects: BobjectMessage[] = [];
  _bobjectTopics: Set<string> = new Set();
  _parsedTopics: Set<string> = new Set();
  _start: ?Time;
  _currentTime: ?Time;
  _receivedBytes: number = 0;
  _messageOrder: TimestampMethod = "receiveTime";
  _serverSupportsTime: boolean = false;

  constructor(url: string) {
    this._url = url;
    this._open();
  }

  _open = () => {
    if (this._closed) {
      return;
    }
    try {
      const socket = new WebSocket(this._url, [PROTOCOL]);
      socket.binaryType = "arraybuffer";
      this._ws = socket;
      socket.onopen = () => {
        this._emitState();
      };
      socket.onmessage = (event) => {
        this._receivedBytes += event.data.byteLength || event.data.length || 0;
        if (typeof event.data === "string") {
          this._handleJson(JSON.parse(event.data));
        } else {
          this._handleBinary(new Uint8Array(event.data));
        }
      };
      socket.onclose = () => {
        this._ws = undefined;
        this._channelsById = new Map();
        this._subscriptionIdByChannelId = new Map();
        this._channelIdBySubscriptionId = new Map();
        this._providerTopics = undefined;
        this._emitState();
        if (!this._closed) {
          setTimeout(this._open, 1000);
        }
      };
      socket.onerror = () => {
        sendNotification("Foxglove WebSocket error", `Could not keep the connection to ${this._url}`, "user", "warn");
      };
    } catch (error) {
      sendNotification("Foxglove WebSocket connection failed", error.message || String(error), "user", "error");
      setTimeout(this._open, 1000);
    }
  };

  _handleJson(message: any) {
    if (message.op === "serverInfo") {
      this._serverSupportsTime = Array.isArray(message.capabilities) && message.capabilities.includes("time");
      this._start = this._start || fromMillis(Date.now());
      this._emitState();
      return;
    }
    if (message.op === "advertise") {
      for (const channel of message.channels || []) {
        this._channelsById.set(channel.id, {
          id: channel.id,
          topic: channel.topic,
          encoding: channel.encoding,
          schemaName: channel.schemaName || channel.encoding,
          schema: channel.schema || "",
          schemaEncoding: channel.schemaEncoding || "",
        });
      }
      this._refreshTopics();
      this.setSubscriptions(this._requestedSubscriptions);
      return;
    }
    if (message.op === "unadvertise") {
      for (const id of message.channelIds || []) {
        this._channelsById.delete(id);
      }
      this._refreshTopics();
      return;
    }
    if (message.op === "status" && message.level === 2) {
      sendNotification("Foxglove WebSocket status", message.message || "server error", "user", "error");
    }
  }

  _refreshTopics() {
    const topics = [];
    const datatypeDescriptions = [];
    this._parsedMessageDefinitionsByTopic = {};
    this._definitionByTopic = {};
    for (const channel of this._channelsById.values()) {
      try {
        const definition = definitionForChannel(channel);
        parseMessageDefinition(definition);
        this._definitionByTopic[channel.topic] = definition;
        this._parsedMessageDefinitionsByTopic[channel.topic] = parseMessageDefinition(definition);
        topics.push({
          name: channel.topic,
          datatype: channel.schemaName,
          messageEncoding: channel.encoding,
          schemaEncoding: channel.schemaEncoding,
          decoded: true,
        });
        datatypeDescriptions.push({ type: channel.schemaName, messageDefinition: definition });
      } catch (error) {
        topics.push({
          name: channel.topic,
          datatype: channel.schemaName || channel.encoding,
          messageEncoding: channel.encoding,
          schemaEncoding: channel.schemaEncoding,
          decoded: false,
        });
      }
    }
    this._providerTopics = topics.sort((a, b) => a.name.localeCompare(b.name));
    this._providerDatatypes = bagConnectionsToDatatypes(datatypeDescriptions);
    this._emitState();
  }

  _handleBinary(bytes: Uint8Array) {
    if (bytes.byteLength < 1) {
      return;
    }
    const opcode = bytes[0];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (opcode === 0x02 && bytes.byteLength >= 9) {
      const nanos = readUint64LE(view, 1);
      this._currentTime = fromNanoSec(nanos);
      this._start = this._start || this._currentTime;
      this._emitState();
      return;
    }
    if (opcode !== 0x01 || bytes.byteLength < 13) {
      return;
    }
    const subscriptionId = view.getUint32(1, true);
    const logTimeNs = readUint64LE(view, 5);
    const channelId = this._channelIdBySubscriptionId.get(subscriptionId);
    if (channelId == null) {
      return;
    }
    const channel = this._channelsById.get(channelId);
    if (!channel) {
      return;
    }
    const definition = this._definitionByTopic[channel.topic];
    if (!definition) {
      return;
    }
    let parsed;
    try {
      parsed = decodePayload(channel, bytes.subarray(13), definition);
    } catch (error) {
      sendNotification("Failed to decode Foxglove WebSocket message", error.message || String(error), "app", "warn");
      return;
    }
    const receiveTime = fromNanoSec(logTimeNs);
    if (!this._serverSupportsTime) {
      this._currentTime = receiveTime;
    }
    this._start = this._start || receiveTime;
    if (this._parsedTopics.has(channel.topic)) {
      this._parsedMessages.push({ topic: channel.topic, receiveTime, message: parsed });
    }
    if (this._bobjectTopics.has(channel.topic) && this._providerDatatypes) {
      this._bobjects.push({
        topic: channel.topic,
        receiveTime,
        message: wrapJsObject(this._providerDatatypes, channel.schemaName, parsed),
      });
    }
    this._emitState();
  }

  _emitState = debouncePromise(() => {
    if (!this._listener || this._closed) {
      return Promise.resolve();
    }
    if (!this._providerTopics || !this._providerDatatypes) {
      return this._listener({
        isPresent: true,
        showSpinner: true,
        showInitializing: !!this._ws,
        progress: {},
        capabilities,
        playerId: this._id,
        activeData: undefined,
      });
    }
    const currentTime = this._currentTime || fromMillis(Date.now());
    const startTime = this._start || currentTime;
    const messages = this._parsedMessages;
    this._parsedMessages = [];
    const bobjects = this._bobjects;
    this._bobjects = [];
    return this._listener({
      isPresent: true,
      showSpinner: !this._ws,
      showInitializing: false,
      progress: {},
      capabilities,
      playerId: this._id,
      activeData: {
        messages,
        bobjects,
        totalBytesReceived: this._receivedBytes,
        messageOrder: this._messageOrder,
        startTime,
        endTime: currentTime,
        currentTime,
        isPlaying: true,
        speed: 1,
        lastSeekTime: 1,
        topics: this._providerTopics,
        datatypes: this._providerDatatypes,
        parsedMessageDefinitionsByTopic: this._parsedMessageDefinitionsByTopic,
        playerWarnings: NO_WARNINGS,
      },
    });
  });

  setListener(listener: (PlayerState) => Promise<void>) {
    this._listener = listener;
    this._emitState();
  }

  close() {
    this._closed = true;
    if (this._ws) {
      this._ws.close();
    }
  }

  setSubscriptions(subscriptions: SubscribePayload[]) {
    this._requestedSubscriptions = subscriptions;
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const [bobjectSubscriptions, parsedSubscriptions] = partition(subscriptions, ({ format }) => format === "bobjects");
    this._bobjectTopics = new Set(bobjectSubscriptions.map(({ topic }) => topic));
    this._parsedTopics = new Set(parsedSubscriptions.map(({ topic }) => topic));
    const wantedTopics = new Set(subscriptions.map(({ topic }) => topic));
    const subscribe = [];
    for (const channel of this._channelsById.values()) {
      if (!wantedTopics.has(channel.topic) || this._subscriptionIdByChannelId.has(channel.id)) {
        continue;
      }
      const subscriptionId = this._nextSubscriptionId++;
      this._subscriptionIdByChannelId.set(channel.id, subscriptionId);
      this._channelIdBySubscriptionId.set(subscriptionId, channel.id);
      subscribe.push({ id: subscriptionId, channelId: channel.id });
    }
    if (subscribe.length > 0) {
      this._ws.send(JSON.stringify({ op: "subscribe", subscriptions: subscribe }));
    }
    const unsubscribe = [];
    for (const [channelId, subscriptionId] of this._subscriptionIdByChannelId.entries()) {
      const channel = this._channelsById.get(channelId);
      if (!channel || !wantedTopics.has(channel.topic)) {
        unsubscribe.push(subscriptionId);
        this._subscriptionIdByChannelId.delete(channelId);
        this._channelIdBySubscriptionId.delete(subscriptionId);
      }
    }
    if (unsubscribe.length > 0) {
      this._ws.send(JSON.stringify({ op: "unsubscribe", subscriptionIds: unsubscribe }));
    }
  }

  setPublishers(_publishers: AdvertisePayload[]) {}
  publish(_request: PublishPayload) {
    sendNotification(
      "Publish is not enabled yet",
      "Foxglove WebSocket publish is deferred until subscribe is stable.",
      "user",
      "warn"
    );
  }
  startPlayback() {}
  pausePlayback() {}
  seekPlayback() {}
  setPlaybackSpeed() {}
  requestBackfill() {}
  setGlobalVariables() {}
  setMessageOrder(order: TimestampMethod) {
    this._messageOrder = order;
  }
}

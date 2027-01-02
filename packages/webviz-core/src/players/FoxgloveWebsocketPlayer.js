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
import { schemaDefinition } from "webviz-core/src/panels/Publish/commonRosSchemas";
import { setAssetFetcher } from "webviz-core/src/players/assetFetch";
import {
  applyConnectionGraphUpdate,
  emptyConnectionGraphState,
  snapshotConnectionGraph,
  type ConnectionGraphState,
} from "webviz-core/src/players/connectionGraph";
import {
  choosePublishEncoding,
  clientPublishFrame,
  encodePublishPayload,
} from "webviz-core/src/players/foxglovePublish";
import {
  decodeServicePayload,
  definitionForServicePayload,
  normalizeAdvertisedService,
  parseServiceCallResponse,
  serviceCallRequestFrame,
} from "webviz-core/src/players/foxgloveServiceCall";
import {
  type AdvertisePayload,
  type BobjectMessage,
  type Message,
  type Parameter,
  type Player,
  PlayerCapabilities,
  type PlayerState,
  type PublishPayload,
  type ServiceCallPayload,
  type ServiceInfo,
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

// Public Foxglove WebSocket subprotocol names. Older bridges use
// foxglove.websocket.v1; current Foxglove SDK and Bridge 3.x servers use
// foxglove.sdk.v1 with the same JSON/binary message format.
const PROTOCOLS = ["foxglove.sdk.v1", "foxglove.websocket.v1"];
const NO_WARNINGS = Object.freeze({});
const EMPTY_DATATYPES = Object.freeze({});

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

type ClientChannel = {|
  id: number,
  topic: string,
  datatype: string,
  encoding: string,
|};

// Subscribes to a Foxglove WebSocket protocol v1 server and can publish when the
// server advertises the public clientPublish capability.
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
  // JSON payloads can fill in fields the advertised schema omitted. Keep those
  // inferred definitions off the provider datatype object so a live connection
  // does not replace datatypes twice within 200ms and raise a warning.
  _jsonWrapDatatypes: ?RosDatatypes;
  _parsedMessageDefinitionsByTopic: ParsedMessageDefinitionsByTopic = {};
  _definitionByTopic: { [string]: string } = {};
  _jsonInferredTopics: Set<string> = new Set();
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
  _capabilities: $Values<typeof PlayerCapabilities>[] = [];
  _supportsParameters: boolean = false;
  _supportsParameterSubscribe: boolean = false;
  _supportsClientPublish: boolean = false;
  _supportsAssets: boolean = false;
  _pendingAssets: Map<number, {| resolve: (Uint8Array) => void, reject: (Error) => void |}> = new Map();
  _nextAssetRequestId: number = 1;
  _supportsServices: boolean = false;
  _supportsConnectionGraph: boolean = false;
  _connectionGraph: ConnectionGraphState = emptyConnectionGraphState();
  _connectionGraphReady: boolean = false;
  _supportedEncodings: string[] = [];
  _servicesById: Map<number, ServiceInfo> = new Map();
  _nextCallId: number = 1;
  _pendingCalls: Map<number, {| resolve: (any) => void, reject: (Error) => void, service: ServiceInfo |}> = new Map();
  _requestedPublishers: AdvertisePayload[] = [];
  _clientChannelsByTopic: Map<string, ClientChannel> = new Map();
  _nextClientChannelId: number = 1;
  _parametersByName: Map<string, Parameter> = new Map();
  _parametersReady: boolean = false;
  _nextParameterRequestId: number = 1;
  _getAllParametersRequestId: ?string;
  _subscribedParameterNames: Set<string> = new Set();
  _emptyProviderTimer: ?TimeoutID;

  constructor(url: string) {
    this._url = url;
    this._open();
  }

  _open = () => {
    if (this._closed) {
      return;
    }
    try {
      const socket = new WebSocket(this._url, PROTOCOLS);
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
        this._providerDatatypes = undefined;
        this._jsonWrapDatatypes = undefined;
        this._capabilities = [];
        this._supportsParameters = false;
        this._supportsParameterSubscribe = false;
        this._supportsClientPublish = false;
        this._supportsAssets = false;
        setAssetFetcher(null);
        this._supportsServices = false;
        this._supportsConnectionGraph = false;
        this._connectionGraph = emptyConnectionGraphState();
        this._connectionGraphReady = false;
        this._supportedEncodings = [];
        this._clientChannelsByTopic = new Map();
        this._servicesById = new Map();
        this._rejectPendingCalls("Foxglove WebSocket connection closed");
        this._parametersByName = new Map();
        this._parametersReady = false;
        this._getAllParametersRequestId = undefined;
        this._subscribedParameterNames = new Set();
        this._clearEmptyProviderTimer();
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

  _sendJson(payload: any) {
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this._ws.send(JSON.stringify(payload));
  }

  _sendBinary(bytes: Uint8Array) {
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) {
      return;
    }
    // Send an ArrayBuffer so the browser emits a binary WebSocket frame.
    // A typed-array view can otherwise be mishandled by intermediaries as text,
    // which makes Foxglove client-publish opcode 0x01 fail JSON parsing.
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    this._ws.send(copy);
  }

  fetchAsset(uri: string): Promise<Uint8Array> {
    if (!this._supportsAssets) {
      return Promise.reject(new Error("This Foxglove WebSocket server did not advertise the assets capability."));
    }
    const requestId = this._nextAssetRequestId++;
    this._sendJson({ op: "fetchAsset", uri, requestId });
    return new Promise((resolve, reject) => {
      this._pendingAssets.set(requestId, { resolve, reject });
    });
  }

  _clearEmptyProviderTimer() {
    if (this._emptyProviderTimer) {
      clearTimeout(this._emptyProviderTimer);
      this._emptyProviderTimer = undefined;
    }
  }

  _ensureEmptyProvider() {
    if (this._providerTopics && this._providerDatatypes) {
      return;
    }
    this._providerTopics = [];
    this._providerDatatypes = EMPTY_DATATYPES;
  }

  _encodingForTopic(topic: string): ?string {
    for (const channel of this._channelsById.values()) {
      if (channel.topic === topic) {
        return channel.encoding;
      }
    }
    return undefined;
  }

  _definitionForPublish(topic: string, datatype: string): ?string {
    return this._definitionByTopic[topic] || schemaDefinition(datatype, this._providerDatatypes || {});
  }

  _syncPublishers() {
    if (!this._supportsClientPublish || !this._ws || this._ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const wanted = new Map();
    for (const publisher of this._requestedPublishers) {
      if (publisher.topic) {
        wanted.set(publisher.topic, publisher);
      }
    }
    const unadvertise = [];
    for (const [topic, channel] of this._clientChannelsByTopic.entries()) {
      const next = wanted.get(topic);
      const encoding = next
        ? choosePublishEncoding(this._encodingForTopic(topic), this._supportedEncodings)
        : channel.encoding;
      if (!next || next.datatype !== channel.datatype || channel.encoding !== encoding) {
        unadvertise.push(channel.id);
        this._clientChannelsByTopic.delete(topic);
      }
    }
    if (unadvertise.length > 0) {
      this._sendJson({ op: "unadvertise", channelIds: unadvertise });
    }
    const advertise = [];
    for (const publisher of wanted.values()) {
      if (this._clientChannelsByTopic.has(publisher.topic)) {
        continue;
      }
      const encoding = choosePublishEncoding(this._encodingForTopic(publisher.topic), this._supportedEncodings);
      const channel: ClientChannel = {
        id: this._nextClientChannelId++,
        topic: publisher.topic,
        datatype: publisher.datatype,
        encoding,
      };
      this._clientChannelsByTopic.set(publisher.topic, channel);
      const payload: any = {
        id: channel.id,
        topic: channel.topic,
        encoding: channel.encoding,
        schemaName: channel.datatype,
      };
      const definition = this._definitionForPublish(channel.topic, channel.datatype);
      if (definition) {
        payload.schema = definition;
        if (channel.encoding === "ros1") {
          payload.schemaEncoding = "ros1msg";
        } else if (channel.encoding === "cdr") {
          payload.schemaEncoding = "ros2msg";
        }
      }
      advertise.push(payload);
    }
    if (advertise.length > 0) {
      this._sendJson({ op: "advertise", channels: advertise });
    }
  }

  _parameterList(): Parameter[] {
    return Array.from(this._parametersByName.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  _serviceList(): ServiceInfo[] {
    return Array.from(this._servicesById.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  _rejectPendingCalls(message: string) {
    for (const pending of this._pendingCalls.values()) {
      pending.reject(new Error(message));
    }
    this._pendingCalls = new Map();
  }

  _handleServiceResponse(bytes: Uint8Array) {
    const parsed = parseServiceCallResponse(bytes);
    if (!parsed) {
      return;
    }
    const pending = this._pendingCalls.get(parsed.callId);
    if (!pending) {
      return;
    }
    this._pendingCalls.delete(parsed.callId);
    try {
      const definition = definitionForServicePayload(
        parsed.encoding,
        pending.service.responseSchemaEncoding || "",
        pending.service.responseSchema || "",
        pending.service.responseSchemaName || ""
      );
      pending.resolve(
        decodeServicePayload(
          parsed.encoding,
          parsed.payload,
          definition,
          pending.service.responseSchemaName || "",
          pending.service.responseSchema || ""
        )
      );
    } catch (error) {
      pending.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  _normalizeParameter(raw: any): ?Parameter {
    if (!raw || typeof raw.name !== "string" || raw.name.length === 0) {
      return undefined;
    }
    const parameter: Parameter = { name: raw.name, value: raw.value };
    if (raw.type === "byte_array" || raw.type === "float64" || raw.type === "float64_array") {
      parameter.type = raw.type;
    }
    return parameter;
  }

  _applyParameterValues(parameters: any[], replaceAll: boolean) {
    if (replaceAll) {
      this._parametersByName = new Map();
    }
    for (const raw of parameters || []) {
      const parameter = this._normalizeParameter(raw);
      if (!parameter) {
        continue;
      }
      if (parameter.value === undefined) {
        this._parametersByName.delete(parameter.name);
      } else {
        this._parametersByName.set(parameter.name, parameter);
      }
    }
    this._parametersReady = true;
    if (this._supportsParameterSubscribe) {
      this._subscribeNewParameters();
    }
    this._clearEmptyProviderTimer();
    this._ensureEmptyProvider();
    this._emitState();
  }

  _requestAllParameters() {
    if (!this._supportsParameters) {
      return;
    }
    const id = `get-all-${this._nextParameterRequestId++}`;
    this._getAllParametersRequestId = id;
    this._sendJson({ op: "getParameters", parameterNames: [], id });
    if (this._supportsParameterSubscribe) {
      this._sendJson({ op: "subscribeParameterUpdates", parameterNames: [] });
    }
  }

  _subscribeNewParameters() {
    if (!this._supportsParameterSubscribe) {
      return;
    }
    const names = [];
    for (const name of this._parametersByName.keys()) {
      if (!this._subscribedParameterNames.has(name)) {
        names.push(name);
        this._subscribedParameterNames.add(name);
      }
    }
    if (names.length > 0) {
      this._sendJson({ op: "subscribeParameterUpdates", parameterNames: names });
    }
  }

  _handleJson(message: any) {
    if (message.op === "serverInfo") {
      const serverCapabilities = Array.isArray(message.capabilities) ? message.capabilities : [];
      this._serverSupportsTime = serverCapabilities.includes("time");
      this._supportsParameters = serverCapabilities.includes("parameters");
      this._supportsParameterSubscribe = serverCapabilities.includes("parametersSubscribe");
      this._supportsClientPublish = serverCapabilities.includes("clientPublish");
      this._supportsAssets = serverCapabilities.includes("assets");
      if (this._supportsAssets) {
        setAssetFetcher((uri) => this.fetchAsset(uri));
      }
      this._supportsServices = serverCapabilities.includes("services");
      this._supportsConnectionGraph = serverCapabilities.includes("connectionGraph");
      this._supportedEncodings =
        Array.isArray(message.supportedEncodings) && message.supportedEncodings.length > 0
          ? message.supportedEncodings.slice()
          : ["json"];
      this._capabilities = [];
      if (this._supportsClientPublish) {
        this._capabilities.push(PlayerCapabilities.advertise);
      }
      if (this._supportsParameters) {
        this._capabilities.push(PlayerCapabilities.parameters);
      }
      if (this._supportsParameterSubscribe) {
        this._capabilities.push(PlayerCapabilities.parametersSubscribe);
      }
      if (this._supportsServices) {
        this._capabilities.push(PlayerCapabilities.callService);
      }
      if (this._supportsConnectionGraph) {
        this._capabilities.push(PlayerCapabilities.connectionGraph);
        this._sendJson({ op: "subscribeConnectionGraph" });
      }
      this._syncPublishers();
      this._start = this._start || fromMillis(Date.now());
      this._requestAllParameters();
      // Wait for the first Advertise before publishing topics. Emitting an empty
      // topic list here and then replacing it when channels arrive trips the
      // "should not change often" warnings on a live publish server.
      this._clearEmptyProviderTimer();
      this._emptyProviderTimer = setTimeout(() => {
        this._emptyProviderTimer = undefined;
        if (!this._providerTopics) {
          this._ensureEmptyProvider();
          this._emitState();
        }
      }, 300);
      this._emitState();
      return;
    }
    if (message.op === "parameterValues") {
      const replaceAll = !!message.id && message.id === this._getAllParametersRequestId;
      if (replaceAll) {
        this._getAllParametersRequestId = undefined;
      }
      this._applyParameterValues(message.parameters || [], replaceAll);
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
      this._clearEmptyProviderTimer();
      this._refreshTopics();
      this.setSubscriptions(this._requestedSubscriptions);
      this._syncPublishers();
      return;
    }
    if (message.op === "unadvertise") {
      for (const id of message.channelIds || []) {
        this._channelsById.delete(id);
      }
      this._refreshTopics();
      return;
    }
    if (message.op === "advertiseServices") {
      for (const raw of message.services || []) {
        const service = normalizeAdvertisedService(raw);
        if (service) {
          this._servicesById.set(service.id, service);
        }
      }
      this._emitState();
      return;
    }
    if (message.op === "unadvertiseServices") {
      for (const id of message.serviceIds || []) {
        this._servicesById.delete(id);
      }
      this._emitState();
      return;
    }
    if (message.op === "connectionGraphUpdate") {
      if (!this._supportsConnectionGraph) {
        return;
      }
      this._connectionGraph = applyConnectionGraphUpdate(this._connectionGraph, message);
      this._connectionGraphReady = true;
      this._emitState();
      return;
    }
    if (message.op === "serviceCallFailure") {
      const pending = this._pendingCalls.get(message.callId);
      if (pending) {
        this._pendingCalls.delete(message.callId);
        pending.reject(new Error(message.message || "Service call failed"));
      }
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
    this._jsonInferredTopics = new Set();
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
    this._jsonWrapDatatypes = undefined;
    this._emitState();
  }

  _handleBinary(bytes: Uint8Array) {
    if (bytes.byteLength < 1) {
      return;
    }
    const opcode = bytes[0];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (opcode === 0x03) {
      this._handleServiceResponse(bytes);
      return;
    }
    if (opcode === 0x04 && bytes.byteLength >= 6) {
      const requestId = view.getUint32(1, true);
      const status = bytes[5];
      const pending = this._pendingAssets.get(requestId);
      if (!pending) {
        return;
      }
      this._pendingAssets.delete(requestId);
      if (status === 0) {
        pending.resolve(bytes.slice(6));
      } else {
        pending.reject(
          new Error(new TextDecoder().decode(bytes.slice(6)) || `Asset fetch failed for request ${requestId}`)
        );
      }
      return;
    }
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
    // JSON schemas from live servers are often incomplete. Infer the datatype
    // from the first payload so bobject readers can see nested TF fields.
    if (channel.encoding === "json") {
      this._ensureJsonMessageDatatype(channel, parsed);
    }
    if (this._parsedTopics.has(channel.topic)) {
      this._parsedMessages.push({ topic: channel.topic, receiveTime, message: parsed });
    }
    if (this._bobjectTopics.has(channel.topic) && this._providerDatatypes) {
      try {
        const datatypes =
          channel.encoding === "json" && this._jsonWrapDatatypes ? this._jsonWrapDatatypes : this._providerDatatypes;
        this._bobjects.push({
          topic: channel.topic,
          receiveTime,
          message: wrapJsObject(datatypes, channel.schemaName, parsed),
        });
      } catch (error) {
        sendNotification("Failed to decode Foxglove WebSocket message", error.message || String(error), "app", "warn");
      }
    }
    this._emitState();
  }

  _ensureJsonMessageDatatype(channel: ChannelInfo, parsed: any) {
    if (this._jsonInferredTopics.has(channel.topic) || !parsed || typeof parsed !== "object") {
      return;
    }
    try {
      const definition = jsonSchemaToMsgDefinition(undefined, parsed);
      const parsedDefinition = parseMessageDefinition(definition);
      this._definitionByTopic[channel.topic] = definition;
      this._parsedMessageDefinitionsByTopic[channel.topic] = parsedDefinition;
      this._jsonInferredTopics.add(channel.topic);
      const descriptions = [];
      for (const existing of this._channelsById.values()) {
        const topicDefinition = this._definitionByTopic[existing.topic];
        if (topicDefinition) {
          descriptions.push({ type: existing.schemaName, messageDefinition: topicDefinition });
        }
      }
      this._jsonWrapDatatypes = bagConnectionsToDatatypes(descriptions);
    } catch (error) {
      this._jsonInferredTopics.add(channel.topic);
    }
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
        capabilities: this._capabilities,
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
      capabilities: this._capabilities,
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
        parameters: this._parameterList(),
        parametersReady: this._parametersReady,
        services: this._serviceList(),
        connectionGraph: this._supportsConnectionGraph ? snapshotConnectionGraph(this._connectionGraph) : undefined,
        connectionGraphReady: this._supportsConnectionGraph ? this._connectionGraphReady : false,
      },
    });
  });

  setListener(listener: (PlayerState) => Promise<void>) {
    this._listener = listener;
    this._emitState();
  }

  close() {
    this._closed = true;
    this._clearEmptyProviderTimer();
    this._rejectPendingCalls("Foxglove WebSocket player closed");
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
      this._sendJson({ op: "subscribe", subscriptions: subscribe });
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
      this._sendJson({ op: "unsubscribe", subscriptionIds: unsubscribe });
    }
  }

  setPublishers(publishers: AdvertisePayload[]) {
    this._requestedPublishers = publishers;
    this._syncPublishers();
  }
  publish(request: PublishPayload) {
    if (!this._supportsClientPublish) {
      sendNotification(
        "Publishing is not supported",
        "This Foxglove WebSocket server did not advertise the clientPublish capability.",
        "user",
        "warn"
      );
      return;
    }
    const channel = this._clientChannelsByTopic.get(request.topic);
    if (!channel) {
      sendNotification("Publish failed", `Topic ${request.topic} is not advertised for publishing.`, "user", "warn");
      return;
    }
    try {
      const definition = this._definitionForPublish(channel.topic, channel.datatype);
      const payload = encodePublishPayload(channel.encoding, request.msg, definition);
      this._sendBinary(clientPublishFrame(channel.id, payload));
    } catch (error) {
      sendNotification("Publish failed", error.message || String(error), "user", "error");
    }
  }
  getParameters(parameterNames: $ReadOnlyArray<string>) {
    if (!this._supportsParameters) {
      return;
    }
    const names = parameterNames.slice();
    const id =
      names.length === 0 ? `get-all-${this._nextParameterRequestId++}` : `get-${this._nextParameterRequestId++}`;
    if (names.length === 0) {
      this._getAllParametersRequestId = id;
    }
    this._sendJson({ op: "getParameters", parameterNames: names, id });
  }
  setParameters(parameters: $ReadOnlyArray<Parameter>) {
    if (!this._supportsParameters) {
      sendNotification(
        "Parameters are not supported",
        "This Foxglove WebSocket server did not advertise the parameters capability.",
        "user",
        "warn"
      );
      return;
    }
    const id = `set-${this._nextParameterRequestId++}`;
    this._sendJson({
      op: "setParameters",
      parameters: parameters.map((parameter) => {
        const payload: any = { name: parameter.name, value: parameter.value };
        if (parameter.type) {
          payload.type = parameter.type;
        }
        return payload;
      }),
      id,
    });
    // Optimistic local update so the panel shows the edited value immediately.
    // The server parameterValues response remains authoritative.
    this._applyParameterValues(parameters, false);
  }
  callService(request: ServiceCallPayload): Promise<any> {
    if (!this._supportsServices) {
      return Promise.reject(new Error("This Foxglove WebSocket server did not advertise the services capability."));
    }
    const service = Array.from(this._servicesById.values()).find((item) => item.name === request.service);
    if (!service) {
      return Promise.reject(new Error(`Service ${request.service} is not advertised.`));
    }
    try {
      const encoding = choosePublishEncoding(service.requestEncoding, this._supportedEncodings);
      const definition = definitionForServicePayload(
        encoding,
        service.requestSchemaEncoding || "",
        service.requestSchema || "",
        service.requestSchemaName || ""
      );
      const payload = encodePublishPayload(encoding, request.payload, definition);
      const callId = this._nextCallId++;
      this._sendBinary(serviceCallRequestFrame(service.id, callId, encoding, payload));
      return new Promise((resolve, reject) => {
        this._pendingCalls.set(callId, { resolve, reject, service });
      });
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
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

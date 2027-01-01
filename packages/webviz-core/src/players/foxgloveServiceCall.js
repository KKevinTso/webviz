// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { MessageReader, parseMessageDefinition } from "rosbag";

import { decodeCdr } from "webviz-core/src/encodings/cdr";
import { decodeJsonMessage, jsonSchemaToMsgDefinition } from "webviz-core/src/encodings/json";
import { decodeProtobuf } from "webviz-core/src/encodings/protobuf";
import { type ServiceInfo } from "webviz-core/src/players/types";
import { FREEZE_MESSAGES } from "webviz-core/src/util/globalConstants";

function decodeBase64(text: string): Uint8Array {
  const binary = typeof atob === "function" ? atob(text) : Buffer.from(text, "base64").toString("binary");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function normalizeAdvertisedService(raw: any): ?ServiceInfo {
  if (!raw || typeof raw.name !== "string" || raw.name.length === 0 || typeof raw.id !== "number") {
    return undefined;
  }
  const request = raw.request || {};
  const response = raw.response || {};
  return {
    id: raw.id,
    name: raw.name,
    type: raw.type || "",
    requestEncoding: request.encoding || "",
    requestSchemaName: request.schemaName || "",
    requestSchemaEncoding: request.schemaEncoding || "",
    requestSchema: request.schema || raw.requestSchema || "",
    responseEncoding: response.encoding || request.encoding || "",
    responseSchemaName: response.schemaName || "",
    responseSchemaEncoding: response.schemaEncoding || "",
    responseSchema: response.schema || raw.responseSchema || "",
  };
}

export function definitionForServicePayload(
  encoding: string,
  schemaEncoding: string,
  schema: string,
  schemaName: string
): ?string {
  if (!schema && encoding !== "json") {
    return undefined;
  }
  if (encoding === "json") {
    const schemaBytes = schema ? new TextEncoder().encode(schema) : undefined;
    try {
      return jsonSchemaToMsgDefinition(schemaBytes, {});
    } catch (e) {
      return undefined;
    }
  }
  if (encoding === "ros1" || schemaEncoding === "ros1msg") {
    return schema;
  }
  if (encoding === "cdr") {
    return schema;
  }
  if (encoding === "protobuf") {
    return schemaName || schema;
  }
  return schema || undefined;
}

export function decodeServicePayload(
  encoding: string,
  payload: Uint8Array,
  definition: ?string,
  schemaName: string,
  schema: string
): any {
  if (encoding === "json") {
    return decodeJsonMessage(payload);
  }
  if (encoding === "ros1") {
    if (!definition) {
      throw new Error("Cannot decode ros1 service payload without a schema");
    }
    const reader = new MessageReader(parseMessageDefinition(definition), { freeze: FREEZE_MESSAGES });
    return reader.readMessage(Buffer.from(payload));
  }
  if (encoding === "cdr") {
    if (!definition) {
      throw new Error("Cannot decode cdr service payload without a schema");
    }
    return decodeCdr(payload, definition);
  }
  if (encoding === "protobuf") {
    if (!schema) {
      throw new Error("Cannot decode protobuf service payload without a schema");
    }
    return decodeProtobuf(payload, schemaName, decodeBase64(schema));
  }
  try {
    return decodeJsonMessage(payload);
  } catch (e) {
    return { data: Array.from(payload) };
  }
}

export function serviceCallRequestFrame(
  serviceId: number,
  callId: number,
  encoding: string,
  payload: Uint8Array
): Uint8Array {
  const encodingBytes = new TextEncoder().encode(encoding);
  const bytes = new Uint8Array(13 + encodingBytes.byteLength + payload.byteLength);
  bytes[0] = 0x02;
  const view = new DataView(bytes.buffer);
  view.setUint32(1, serviceId, true);
  view.setUint32(5, callId, true);
  view.setUint32(9, encodingBytes.byteLength, true);
  bytes.set(encodingBytes, 13);
  bytes.set(payload, 13 + encodingBytes.byteLength);
  return bytes;
}

export function parseServiceCallResponse(
  bytes: Uint8Array
): ?{| serviceId: number, callId: number, encoding: string, payload: Uint8Array |} {
  if (bytes.byteLength < 13 || bytes[0] !== 0x03) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const serviceId = view.getUint32(1, true);
  const callId = view.getUint32(5, true);
  const encodingLength = view.getUint32(9, true);
  if (bytes.byteLength < 13 + encodingLength) {
    return undefined;
  }
  const encoding = new TextDecoder().decode(bytes.subarray(13, 13 + encodingLength));
  return {
    serviceId,
    callId,
    encoding,
    payload: bytes.subarray(13 + encodingLength),
  };
}

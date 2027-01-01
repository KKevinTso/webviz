// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { MessageWriter, parseMessageDefinition } from "rosbag";

import { capnpSchemaToMsgDefinition, decodeCapnp } from "webviz-core/src/encodings/capnproto";
import { decodeCdr } from "webviz-core/src/encodings/cdr";
import { decodeFlatbuffer, flatbufferSchemaToMsgDefinition } from "webviz-core/src/encodings/flatbuffer";
import { decodeJsonMessage, fillJsonMessageDefaults, jsonSchemaToMsgDefinition } from "webviz-core/src/encodings/json";
import { decodeProtobuf, protobufSchemaToMsgDefinition } from "webviz-core/src/encodings/protobuf";
import { ros2idlToMsgDefinition } from "webviz-core/src/encodings/ros2idl";
import { decodeUtf8, normalizeRos2MsgDefinition } from "webviz-core/src/encodings/rosMsgText";
import type { Channel, Schema } from "webviz-core/src/mcap/records";

export type ChannelDecoder = {|
  decoded: boolean,
  definition: string,
  datatype: string,
  decodeToRos1: (payload: Uint8Array) => ArrayBuffer,
  loadError?: string,
|};

function undecoded(datatype: string, loadError?: string): ChannelDecoder {
  return {
    decoded: false,
    definition: "byte dummy\n",
    datatype,
    decodeToRos1: () => new ArrayBuffer(0),
    loadError,
  };
}

function payloadToArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

function writerFor(definition: string): MessageWriter {
  return new MessageWriter(parseMessageDefinition(definition));
}

function serializeWithDefinition(definition: string, message: any): ArrayBuffer {
  const writer = writerFor(definition);
  const buffer = writer.writeMessage(message);
  return payloadToArrayBuffer(buffer);
}

export function createChannelDecoder(channel: Channel, schema: ?Schema, samplePayload: ?Uint8Array): ChannelDecoder {
  const datatype = schema?.name || channel.messageEncoding || "unknown";
  if (
    channel.messageEncoding === "ros1" &&
    schema &&
    schema.encoding === "ros1msg" &&
    schema.data.byteLength > 0 &&
    schema.name.length > 0
  ) {
    return {
      decoded: true,
      definition: decodeUtf8(schema.data),
      datatype: schema.name,
      decodeToRos1: (payload) => payloadToArrayBuffer(payload),
    };
  }

  try {
    if (
      channel.messageEncoding === "cdr" &&
      schema &&
      (schema.encoding === "ros2msg" || schema.encoding === "ros2idl")
    ) {
      const definition =
        schema.encoding === "ros2idl"
          ? ros2idlToMsgDefinition(schema.name, schema.data)
          : normalizeRos2MsgDefinition(decodeUtf8(schema.data));
      parseMessageDefinition(definition);
      return {
        decoded: true,
        definition,
        datatype: schema.name,
        decodeToRos1: (payload) => serializeWithDefinition(definition, decodeCdr(payload, definition)),
      };
    }

    if (channel.messageEncoding === "json") {
      const sample = samplePayload ? decodeJsonMessage(samplePayload) : { data: "" };
      const definition = jsonSchemaToMsgDefinition(
        schema && (schema.encoding === "jsonschema" || schema.encoding === "") ? schema.data : undefined,
        sample
      );
      parseMessageDefinition(definition);
      return {
        decoded: true,
        definition,
        datatype,
        decodeToRos1: (payload) =>
          serializeWithDefinition(definition, fillJsonMessageDefaults(decodeJsonMessage(payload), definition)),
      };
    }

    if (
      channel.messageEncoding === "protobuf" &&
      schema &&
      schema.encoding === "protobuf" &&
      schema.data.byteLength > 0
    ) {
      const definition = protobufSchemaToMsgDefinition(schema.name, schema.data);
      parseMessageDefinition(definition);
      return {
        decoded: true,
        definition,
        datatype: schema.name,
        decodeToRos1: (payload) =>
          serializeWithDefinition(definition, decodeProtobuf(payload, schema.name, schema.data)),
      };
    }

    if (
      channel.messageEncoding === "flatbuffer" &&
      schema &&
      schema.encoding === "flatbuffer" &&
      schema.data.byteLength > 0
    ) {
      const definition = flatbufferSchemaToMsgDefinition(schema.name, schema.data);
      parseMessageDefinition(definition);
      return {
        decoded: true,
        definition,
        datatype: schema.name,
        decodeToRos1: (payload) =>
          serializeWithDefinition(definition, decodeFlatbuffer(payload, schema.name, schema.data)),
      };
    }

    if (
      channel.messageEncoding === "capnproto" &&
      schema &&
      schema.encoding === "capnproto" &&
      schema.data.byteLength > 0
    ) {
      const definition = capnpSchemaToMsgDefinition(schema.name, schema.data);
      parseMessageDefinition(definition);
      return {
        decoded: true,
        definition,
        datatype: schema.name,
        decodeToRos1: (payload) => serializeWithDefinition(definition, decodeCapnp(payload, schema.name, schema.data)),
      };
    }
  } catch (error) {
    const loadError =
      channel.messageEncoding === "capnproto" || channel.messageEncoding === "flatbuffer"
        ? error.message || String(error)
        : undefined;
    return undecoded(datatype, loadError);
  }

  return undecoded(datatype);
}

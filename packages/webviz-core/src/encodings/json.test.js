// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { MessageReader, MessageWriter, parseMessageDefinition } from "rosbag";

import { fillJsonMessageDefaults, jsonSchemaToMsgDefinition } from "./json";
import { format } from "webviz-core/src/util/formatTime";

describe("fillJsonMessageDefaults", () => {
  it("fills omitted nested timestamp fields so JSON can round-trip as ROS 1", () => {
    const schema = Buffer.from(
      JSON.stringify({
        title: "foxglove.LocationFix",
        type: "object",
        properties: {
          timestamp: {
            type: "object",
            properties: {
              sec: { type: "integer" },
              nsec: { type: "integer" },
            },
          },
          latitude: { type: "number" },
          longitude: { type: "number" },
        },
      })
    );
    const definition = jsonSchemaToMsgDefinition(schema, { latitude: 37.355, longitude: -5.938 });
    const filled = fillJsonMessageDefaults({ latitude: 37.355, longitude: -5.938 }, definition);
    expect(filled.timestamp).toEqual({ sec: 0, nsec: 0 });

    const writer = new MessageWriter(parseMessageDefinition(definition));
    const reader = new MessageReader(parseMessageDefinition(definition));
    const parsed = reader.readMessage(Buffer.from(writer.writeMessage(filled)));
    expect(parsed.latitude).toBeCloseTo(37.355);
    expect(parsed.longitude).toBeCloseTo(-5.938);
    expect(["bigint", "number"]).toContain(typeof parsed.timestamp.sec);
    expect(() => format(parsed.timestamp, "UTC")).not.toThrow();
  });

  it("formats integer timestamp fields that deserialize as BigInt", () => {
    const schema = Buffer.from(
      JSON.stringify({
        title: "foxglove.FrameTransform",
        type: "object",
        properties: {
          timestamp: {
            type: "object",
            properties: {
              sec: { type: "integer" },
              nsec: { type: "integer" },
            },
          },
          parent_frame_id: { type: "string" },
          child_frame_id: { type: "string" },
        },
      })
    );
    const message = {
      timestamp: { sec: 1676480552, nsec: 943000000 },
      parent_frame_id: "root",
      child_frame_id: "base_link",
    };
    const definition = jsonSchemaToMsgDefinition(schema, message);
    const writer = new MessageWriter(parseMessageDefinition(definition));
    const reader = new MessageReader(parseMessageDefinition(definition));
    const parsed = reader.readMessage(Buffer.from(writer.writeMessage(fillJsonMessageDefaults(message, definition))));
    expect(parsed.parent_frame_id).toBe("root");
    expect(() => format(parsed.timestamp, "UTC")).not.toThrow();
    expect(format(parsed.timestamp, "UTC")).toContain("2023-02-15");
  });
});

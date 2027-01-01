// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import fs from "fs";

import { decodeCdr } from "webviz-core/src/encodings/cdr";
import { createChannelDecoder } from "webviz-core/src/encodings/decodeChannel";
import McapReader from "webviz-core/src/mcap/McapReader";

const FILE = `${__dirname}/../../public/fixtures/example-diagnostics-ros2.mcap`;

describe("diagnostics ros2 decode", () => {
  it("decodes DiagnosticArray CDR including nested status values", () => {
    const reader = new McapReader(fs.readFileSync(FILE));
    const summary = reader.readSummary();
    const decoder = createChannelDecoder(summary.channels[0], summary.schemas[0]);
    expect(decoder.decoded).toBe(true);
    expect(decoder.datatype).toBe("diagnostic_msgs/msg/DiagnosticArray");
    const messages = reader.readMessages({});
    const decoded = decodeCdr(messages[0].data, decoder.definition);
    expect(decoded.status.map((status) => status.name)).toEqual(["Camera", "Controller", "Planner", "IMU", "Battery"]);
    expect(decoded.status[3].values.find((kv) => kv.key === "voltage").value).toBe("12.34567");
    expect(() => decoder.decodeToRos1(messages[0].data)).not.toThrow();
  });
});

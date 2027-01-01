// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { choosePublishEncoding, clientPublishFrame, encodePublishPayload } from "./foxglovePublish";
import { decodeCdr } from "webviz-core/src/encodings/cdr";

describe("foxglovePublish", () => {
  it("prefers the topic encoding when the server supports it", () => {
    expect(choosePublishEncoding("ros1", ["json", "ros1"])).toBe("ros1");
    expect(choosePublishEncoding("protobuf", ["json", "cdr"])).toBe("json");
    expect(choosePublishEncoding(undefined, ["cdr"])).toBe("cdr");
  });

  it("encodes JSON payloads", () => {
    const bytes = encodePublishPayload("json", { data: "hi" });
    expect(JSON.parse(new TextDecoder().decode(bytes))).toEqual({ data: "hi" });
  });

  it("encodes ROS 1 payloads from a schema definition", () => {
    const bytes = encodePublishPayload("ros1", { data: "hi" }, "string data");
    expect(bytes.byteLength).toBeGreaterThan(0);
  });

  it("encodes CDR payloads that decode back to the message", () => {
    const definition = "string data";
    const bytes = encodePublishPayload("cdr", { data: "hello" }, definition);
    expect(decodeCdr(bytes, definition)).toEqual({ data: "hello" });
  });

  it("builds a client message data frame", () => {
    const payload = new Uint8Array([1, 2, 3]);
    const frame = clientPublishFrame(7, payload);
    expect(frame[0]).toBe(0x01);
    expect(new DataView(frame.buffer).getUint32(1, true)).toBe(7);
    expect(Array.from(frame.subarray(5))).toEqual([1, 2, 3]);
  });
});

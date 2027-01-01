// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  decodeServicePayload,
  normalizeAdvertisedService,
  parseServiceCallResponse,
  serviceCallRequestFrame,
} from "./foxgloveServiceCall";

describe("foxgloveServiceCall", () => {
  it("normalizes advertised services and encodes a request frame", () => {
    const service = normalizeAdvertisedService({
      id: 2,
      name: "/set_bool",
      type: "std_srvs/SetBool",
      request: { encoding: "json", schemaName: "SetBoolRequest", schemaEncoding: "jsonschema", schema: "{}" },
      response: { encoding: "json", schemaName: "SetBoolResponse", schemaEncoding: "jsonschema", schema: "{}" },
    });
    expect(service && service.name).toBe("/set_bool");
    const payload = new TextEncoder().encode(JSON.stringify({ data: true }));
    const frame = serviceCallRequestFrame(2, 7, "json", payload);
    expect(frame[0]).toBe(0x02);
    const view = new DataView(frame.buffer);
    expect(view.getUint32(1, true)).toBe(2);
    expect(view.getUint32(5, true)).toBe(7);
  });

  it("parses a JSON service response", () => {
    const encoding = new TextEncoder().encode("json");
    const payload = new TextEncoder().encode(JSON.stringify({ success: true, message: "ok" }));
    const bytes = new Uint8Array(13 + encoding.byteLength + payload.byteLength);
    bytes[0] = 0x03;
    const view = new DataView(bytes.buffer);
    view.setUint32(1, 2, true);
    view.setUint32(5, 7, true);
    view.setUint32(9, encoding.byteLength, true);
    bytes.set(encoding, 13);
    bytes.set(payload, 13 + encoding.byteLength);
    const parsed = parseServiceCallResponse(bytes);
    expect(parsed && parsed.callId).toBe(7);
    expect(decodeServicePayload("json", parsed.payload, undefined, "", "")).toEqual({ success: true, message: "ok" });
  });
});

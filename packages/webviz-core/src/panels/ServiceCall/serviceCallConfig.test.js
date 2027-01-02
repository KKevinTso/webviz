// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  DEFAULT_SERVICE_CALL_CONFIG,
  formatServiceResponse,
  mergeServiceCallConfig,
  parseServiceRequestJson,
} from "./serviceCallConfig";

describe("serviceCallConfig", () => {
  it("fills documented defaults", () => {
    expect(mergeServiceCallConfig()).toEqual(DEFAULT_SERVICE_CALL_CONFIG);
    expect(mergeServiceCallConfig({ layout: "sideways", timeoutSeconds: -1 })).toEqual(DEFAULT_SERVICE_CALL_CONFIG);
    expect(mergeServiceCallConfig({ layout: "horizontal", timeoutSeconds: 2.5 }).layout).toBe("horizontal");
    expect(mergeServiceCallConfig({ timeoutSeconds: 2.5 }).timeoutSeconds).toBe(2.5);
  });

  it("parses a JSON object request", () => {
    expect(parseServiceRequestJson(`{"data": true}`)).toEqual({ parsedObject: { data: true }, error: null });
    expect(parseServiceRequestJson("[]").error).toContain("object");
    expect(parseServiceRequestJson("{").error).toBeTruthy();
  });

  it("formats a response for the Response input", () => {
    expect(formatServiceResponse({ success: true })).toContain('"success": true');
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { DEFAULT_PUBLISH_CONFIG, mergePublishConfig, parsePublishJson } from "./publishConfig";

describe("publishConfig", () => {
  it("fills documented defaults", () => {
    expect(mergePublishConfig({})).toEqual(DEFAULT_PUBLISH_CONFIG);
    expect(mergePublishConfig({ buttonText: "Send", advancedView: false }).buttonText).toBe("Send");
    expect(mergePublishConfig({ advancedView: false }).advancedView).toBe(false);
  });

  it("requires a JSON object", () => {
    expect(parsePublishJson(`{"data":"hi"}`).parsedObject).toEqual({ data: "hi" });
    expect(parsePublishJson("[]").error).toContain("array");
    expect(parsePublishJson("null").error).toContain("null");
    expect(parsePublishJson("1").error).toContain("number");
    expect(parsePublishJson("{").error).toBeTruthy();
  });
});

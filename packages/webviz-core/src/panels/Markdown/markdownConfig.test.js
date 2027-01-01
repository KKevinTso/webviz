// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { DEFAULT_MARKDOWN_CONFIG, markdownFromValue, mergeMarkdownConfig } from "./markdownConfig";

describe("markdownConfig", () => {
  it("fills documented defaults", () => {
    expect(mergeMarkdownConfig({})).toEqual(DEFAULT_MARKDOWN_CONFIG);
    expect(mergeMarkdownConfig({ renderMode: "message", fontSize: 20, messagePath: "/rosout.msg" })).toEqual({
      ...DEFAULT_MARKDOWN_CONFIG,
      renderMode: "message",
      fontSize: 20,
      messagePath: "/rosout.msg",
    });
  });

  it("converts message values into Markdown text", () => {
    expect(markdownFromValue("**pose**")).toBe("**pose**");
    expect(markdownFromValue(8.569377899169922)).toBe("8.569377899169922");
    expect(markdownFromValue(true)).toBe("true");
    expect(markdownFromValue({ x: 1 })).toContain('"x": 1');
  });
});

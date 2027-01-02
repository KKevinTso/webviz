// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  comparisonAvailable,
  DEFAULT_RAW_MESSAGES_CONFIG,
  mergeRawMessagesConfig,
  pathForDataSource,
} from "./rawMessagesConfig";

describe("rawMessagesConfig", () => {
  it("fills documented defaults and keeps a valid font size", () => {
    expect(mergeRawMessagesConfig({})).toEqual(DEFAULT_RAW_MESSAGES_CONFIG);
    expect(mergeRawMessagesConfig({ fontSize: 18, dataSource: "B" })).toMatchObject({
      fontSize: 18,
      dataSource: "B",
    });
    expect(mergeRawMessagesConfig({ fontSize: 0 }).fontSize).toBe(12);
  });

  it("rewrites comparison slot B paths", () => {
    expect(comparisonAvailable([{ name: "/turtle1/pose" }])).toBe(false);
    expect(comparisonAvailable([{ name: "/webviz_source_2/turtle1/pose" }])).toBe(true);
    expect(pathForDataSource("/turtle1/pose.x", "B", true)).toBe("/webviz_source_2/turtle1/pose.x");
    expect(pathForDataSource("/turtle1/pose.x", "A", true)).toBe("/turtle1/pose.x");
  });
});

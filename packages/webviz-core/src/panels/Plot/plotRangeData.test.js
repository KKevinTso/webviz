// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mergePlotItemsByPath } from "./plotRangeData";

const sampleItem = (value) => ({
  queriedData: [{ value, path: "/topic.value" }],
  receiveTime: { sec: 1, nsec: 0 },
  headerStamp: undefined,
});

describe("mergePlotItemsByPath", () => {
  it("uses block data once every streamed path is present in the blocks", () => {
    const streamed = { "/topic.value": [[sampleItem(1)]] };
    const blocks = { "/topic.value": [[sampleItem(1), sampleItem(2)]] };
    expect(mergePlotItemsByPath(streamed, blocks)).toBe(blocks);
  });

  it("keeps streamed fallback data until blocks contain the path", () => {
    const streamed = { "/topic.value": [[sampleItem(1)]] };
    const blocks = {};
    expect(mergePlotItemsByPath(streamed, blocks)).toEqual(streamed);
  });
});

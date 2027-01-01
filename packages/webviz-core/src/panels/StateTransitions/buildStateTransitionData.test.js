// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { buildStateTransitionData, flattenPlotRanges } from "./buildStateTransitionData";

const item = (sec, value, constantName) => ({
  queriedData: [{ value, path: "/state.level", constantName }],
  receiveTime: { sec, nsec: 0 },
  headerStamp: { sec, nsec: 0 },
});

describe("buildStateTransitionData", () => {
  it("flattens preloaded ranges in order", () => {
    expect(flattenPlotRanges([[item(1, 1)], [item(2, 2)]]).map(({ receiveTime }) => receiveTime.sec)).toEqual([1, 2]);
  });

  it("keeps discrete changes across the recording and labels enum constants", () => {
    const { data, tooltips } = buildStateTransitionData(
      [{ value: "/state.level", timestampMethod: "receiveTime" }],
      {
        "/state.level": [[item(10, 2, "INFO"), item(11, 2, "INFO"), item(12, 4, "WARN")]],
      },
      { sec: 10, nsec: 0 },
      5
    );

    expect(data.datasets).toHaveLength(1);
    expect(data.datasets[0].data.map(({ x }) => x)).toEqual([5, 2, 1, 0]);
    expect(tooltips.map(({ x, value }) => [x, value])).toEqual([[2, 4], [1, 2], [0, 2]]);
    expect(data.datasets[0].data.find(({ x }) => x === 0).label).toBe("INFO (2)");
    expect(data.datasets[0].data.find(({ x }) => x === 2).label).toBe("WARN (4)");
  });
});

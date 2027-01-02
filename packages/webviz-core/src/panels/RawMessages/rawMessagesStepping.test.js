// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  collectTopicMessages,
  lastIndexAtOrBefore,
  simultaneousLabel,
  simultaneousRange,
  stepTarget,
} from "./rawMessagesStepping";

const messages = [
  { topic: "/pose", receiveTime: { sec: 1, nsec: 0 }, message: { x: 1 } },
  { topic: "/pose", receiveTime: { sec: 2, nsec: 0 }, message: { x: 2 } },
  { topic: "/pose", receiveTime: { sec: 2, nsec: 0 }, message: { x: 3 } },
  { topic: "/pose", receiveTime: { sec: 2, nsec: 0 }, message: { x: 4 } },
  { topic: "/pose", receiveTime: { sec: 3, nsec: 0 }, message: { x: 5 } },
];

describe("rawMessagesStepping", () => {
  it("collects topic messages from blocks and finds the latest index", () => {
    const collected = collectTopicMessages(
      [{ "/pose": messages.slice(0, 2) }, { "/pose": messages.slice(2) }],
      "/pose"
    );
    expect(collected).toHaveLength(5);
    expect(lastIndexAtOrBefore(collected, { sec: 2, nsec: 0 })).toBe(3);
  });

  it("counts simultaneous messages and steps through the group first", () => {
    expect(simultaneousRange(messages, 2)).toEqual({ start: 1, end: 3 });
    expect(simultaneousLabel(messages, 2)).toBe("2 / 3");
    expect(stepTarget(messages, 1, "next")).toEqual({ index: 2, time: { sec: 2, nsec: 0 } });
    expect(stepTarget(messages, 3, "next")).toEqual({ index: 4, time: { sec: 3, nsec: 0 } });
    expect(stepTarget(messages, 1, "previous")).toEqual({ index: 0, time: { sec: 1, nsec: 0 } });
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  buildSourceInfoRows,
  formatFrequency,
  formatMessageCount,
  liveFrequency,
  mergeSourceInfoConfig,
  nextSortState,
  recordedFrequency,
  snapshotSortValues,
  sortSourceInfoRows,
  topicEncoding,
} from "./sourceInfoTable";

describe("sourceInfoTable", () => {
  const topics = [
    {
      name: "/turtle1/pose",
      datatype: "turtlesim/Pose",
      numMessages: 1344,
      messageEncoding: "ros1",
    },
    {
      name: "/unsupported_json",
      datatype: "json",
      numMessages: 3,
      messageEncoding: "json",
      schemaEncoding: "jsonschema",
      decoded: false,
    },
    {
      name: "/rosout",
      datatype: "rosgraph_msgs/Log",
      numMessages: 1,
    },
  ];

  it("fills documented topic fields and recorded statistics", () => {
    const rows = buildSourceInfoRows(topics, 21.7, null, null);
    expect(rows[0]).toEqual({
      topic: "/turtle1/pose",
      datatype: "turtlesim/Pose",
      encoding: "ros1",
      messageCount: 1344,
      frequency: 1344 / 21.7,
      decoded: true,
    });
    expect(rows[1].encoding).toBe("json (not decoded)");
    expect(rows[2].encoding).toBe("ros1");
    expect(formatMessageCount(rows[0].messageCount)).toBe("1344");
    expect(formatFrequency(rows[0].frequency)).toBe("61.94 Hz");
    expect(formatMessageCount(null)).toBe("—");
    expect(formatFrequency(null)).toBe("—");
  });

  it("sorts by a column and keeps a snapshot for count and frequency", () => {
    const rows = buildSourceInfoRows(topics, 10, null, null);
    const byCount = sortSourceInfoRows(rows, "messageCount", true, snapshotSortValues(rows, "messageCount"));
    expect(byCount.map((row) => row.topic)).toEqual(["/turtle1/pose", "/unsupported_json", "/rosout"]);

    const snapshot = snapshotSortValues(rows, "messageCount");
    const updated = rows.map((row) => (row.topic === "/rosout" ? { ...row, messageCount: 9999, frequency: 999 } : row));
    const frozen = sortSourceInfoRows(updated, "messageCount", true, snapshot);
    expect(frozen.map((row) => row.topic)).toEqual(["/turtle1/pose", "/unsupported_json", "/rosout"]);
    expect(frozen.find((row) => row.topic === "/rosout").messageCount).toBe(9999);

    const resorted = nextSortState({ sortBy: "messageCount", sortDesc: true }, "messageCount", updated);
    expect(resorted.sortDesc).toBe(false);
    expect(resorted.snapshot && resorted.snapshot["/rosout"]).toBe(9999);
  });

  it("estimates live frequency from recent receive times", () => {
    expect(liveFrequency([1, 1.1, 1.2, 1.3], 1.3)).toBeCloseTo(10);
    expect(recordedFrequency(20, 2)).toBe(10);
    expect(topicEncoding({ name: "/x", datatype: "std_msgs/String" })).toBe("ros1");
    expect(mergeSourceInfoConfig({ sortBy: "frequency", sortDesc: true, columnWidths: { topic: 20 } })).toEqual({
      sortBy: "frequency",
      sortDesc: true,
      columnWidths: {
        topic: 64,
        datatype: 220,
        encoding: 140,
        messageCount: 120,
        frequency: 110,
      },
    });
  });
});

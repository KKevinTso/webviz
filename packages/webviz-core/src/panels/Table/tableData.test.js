// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { mergeTableConfig, withTopicPath } from "./tableConfig";
import {
  applyFoxqlFunction,
  columnsFromRows,
  comparisonAvailable,
  formatCellValue,
  nextSortBy,
  pathForDataSource,
  rowsFromQueriedData,
  sortRows,
  suggestedFoxqlFunctions,
} from "./tableData";

describe("tableData", () => {
  it("turns an array message field into one row per element", () => {
    expect(rowsFromQueriedData([{ value: [{ id: 1 }, { id: 2 }] }])).toEqual([{ id: 1 }, { id: 2 }]);
    expect(rowsFromQueriedData([{ value: { 0: { id: 1 }, 1: { id: 2 }, length: 2 } }])).toEqual([{ id: 1 }, { id: 2 }]);
    expect(rowsFromQueriedData([{ value: { id: 1 } }, { value: { id: 2 } }])).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it("uses object fields as columns and a value column for primitives", () => {
    expect(columnsFromRows([{ id: 123, type: "human" }, { id: 456, isMoving: false }])).toEqual([
      "id",
      "type",
      "isMoving",
    ]);
    expect(columnsFromRows([1, 2, 3])).toEqual(["value"]);
  });

  it("sorts rows by one column and by multiple columns", () => {
    const rows = [{ type: "car", id: 2 }, { type: "human", id: 1 }, { type: "car", id: 1 }];
    expect(sortRows(rows, [{ column: "id", desc: false }]).map(({ row }) => row.id)).toEqual([1, 1, 2]);
    expect(
      sortRows(rows, [{ column: "type", desc: false }, { column: "id", desc: true }]).map(
        ({ row }) => `${row.type}:${row.id}`
      )
    ).toEqual(["car:2", "car:1", "human:1"]);
  });

  it("cycles sort on click and adds columns when Shift is held", () => {
    expect(nextSortBy([], "id", false)).toEqual([{ column: "id", desc: false }]);
    expect(nextSortBy([{ column: "id", desc: false }], "id", false)).toEqual([{ column: "id", desc: true }]);
    expect(nextSortBy([{ column: "id", desc: true }], "id", false)).toEqual([]);
    expect(nextSortBy([{ column: "id", desc: false }], "type", true)).toEqual([
      { column: "id", desc: false },
      { column: "type", desc: false },
    ]);
  });

  it("rewrites a path onto slot B when comparison topics exist", () => {
    expect(comparisonAvailable([{ name: "/turtle1/pose" }])).toBe(false);
    expect(comparisonAvailable([{ name: "/webviz_source_2/turtle1/pose" }])).toBe(true);
    expect(pathForDataSource("/tf.transforms[:]", "B", true)).toBe("/webviz_source_2/tf.transforms[:]");
    expect(pathForDataSource("/tf.transforms[:]", "A", true)).toBe("/tf.transforms[:]");
  });

  it("suggests per-message FoxQL functions such as rpy", () => {
    expect(suggestedFoxqlFunctions("/tf.transforms[:].transform.rotation")).toContain(
      "/tf.transforms[:].transform.rotation.rpy()"
    );
    expect(applyFoxqlFunction("/tf.transforms[:].transform.rotation", "rpy")).toBe(
      "/tf.transforms[:].transform.rotation.rpy()"
    );
  });

  it("formats nested cells without dropping scalar values", () => {
    expect(formatCellValue("car")).toBe('"car"');
    expect(formatCellValue(true)).toBe("true");
    expect(formatCellValue({ sec: 1, nsec: 2 })).toBe("1.000000002");
  });

  it("merges topic_path from the public Table config", () => {
    expect(mergeTableConfig({ topic_path: "/tf.transforms" }).topicPath).toBe("/tf.transforms");
    expect(withTopicPath(mergeTableConfig({ topicPath: "/a", expansion: { "0": "e" } }), "/b").expansion).toEqual({});
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { TableSort } from "./tableConfig";
import parseRosPath from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import { $WEBVIZ_SOURCE_2 } from "webviz-core/src/util/globalConstants";

export const TABLE_VALUE_COLUMN = "value";

export const TABLE_FOXQL_FUNCTIONS = ["rpy", "ypr", "yrp", "norm", "length", "string"];

export function isPlainObject(value: mixed): boolean {
  return value != null && typeof value === "object" && !Array.isArray(value) && !ArrayBuffer.isView(value);
}

export function isTimeLike(value: mixed): boolean {
  return (
    isPlainObject(value) &&
    typeof value.sec === "number" &&
    typeof value.nsec === "number" &&
    Object.keys(value).every((key) => key === "sec" || key === "nsec")
  );
}

function asRowArray(value: mixed): ?(mixed[]) {
  if (Array.isArray(value)) {
    return value.slice();
  }
  if (
    value != null &&
    typeof value === "object" &&
    typeof value.length === "number" &&
    !isTimeLike(value) &&
    typeof value !== "string"
  ) {
    try {
      return Array.from(value);
    } catch (_) {
      return null;
    }
  }
  return null;
}

export function rowsFromQueriedData(items: ?$ReadOnlyArray<{| value: mixed |}>): mixed[] {
  if (!items || items.length === 0) {
    return [];
  }
  if (items.length === 1) {
    const arrayRows = asRowArray(items[0].value);
    if (arrayRows) {
      return arrayRows;
    }
  }
  return items.map((item) => item.value);
}

export function columnsFromRows(rows: mixed[]): string[] {
  if (rows.length === 0) {
    return [];
  }
  const columns = [];
  const seen = new Set();
  let sawObject = false;
  for (const row of rows) {
    if (isPlainObject(row) && !isTimeLike(row)) {
      sawObject = true;
      for (const key of Object.keys(row)) {
        if (!seen.has(key) && !key.endsWith("webviz_enum")) {
          seen.add(key);
          columns.push(key);
        }
      }
    }
  }
  if (!sawObject) {
    return [TABLE_VALUE_COLUMN];
  }
  return columns;
}

export function cellValue(row: mixed, column: string): mixed {
  if (column === TABLE_VALUE_COLUMN) {
    return row;
  }
  if (isPlainObject(row)) {
    return row[column];
  }
  return undefined;
}

function compareValues(left: mixed, right: mixed): number {
  if (left == null && right == null) {
    return 0;
  }
  if (left == null) {
    return -1;
  }
  if (right == null) {
    return 1;
  }
  if (typeof left === "number" && typeof right === "number") {
    if (left === right) {
      return 0;
    }
    return left < right ? -1 : 1;
  }
  if (typeof left === "boolean" && typeof right === "boolean") {
    return Number(left) - Number(right);
  }
  if (isTimeLike(left) && isTimeLike(right)) {
    if (left.sec !== right.sec) {
      return left.sec < right.sec ? -1 : 1;
    }
    if (left.nsec === right.nsec) {
      return 0;
    }
    return left.nsec < right.nsec ? -1 : 1;
  }
  const leftText = formatCellValue(left);
  const rightText = formatCellValue(right);
  if (leftText === rightText) {
    return 0;
  }
  return leftText < rightText ? -1 : 1;
}

export function sortRows(rows: mixed[], sortBy: TableSort[]): Array<{| row: mixed, index: number |}> {
  const indexed = rows.map((row, index) => ({ row, index }));
  if (!sortBy.length) {
    return indexed;
  }
  return indexed.slice().sort((left, right) => {
    for (const sort of sortBy) {
      const compared = compareValues(cellValue(left.row, sort.column), cellValue(right.row, sort.column));
      if (compared !== 0) {
        return sort.desc ? -compared : compared;
      }
    }
    return left.index - right.index;
  });
}

export function nextSortBy(sortBy: TableSort[], column: string, shiftKey: boolean): TableSort[] {
  const existing = sortBy.find((item) => item.column === column);
  if (!shiftKey) {
    if (!existing) {
      return [{ column, desc: false }];
    }
    if (!existing.desc) {
      return [{ column, desc: true }];
    }
    return [];
  }
  if (!existing) {
    return sortBy.concat([{ column, desc: false }]);
  }
  if (!existing.desc) {
    return sortBy.map((item) => (item.column === column ? { column, desc: true } : item));
  }
  return sortBy.filter((item) => item.column !== column);
}

export function formatCellValue(value: mixed): string {
  if (value == null) {
    return value === null ? "null" : "";
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (isTimeLike(value)) {
    return `${value.sec}.${String(value.nsec).padStart(9, "0")}`;
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    return `[${value.length}]`;
  }
  if (isPlainObject(value)) {
    return "{...}";
  }
  return String(value);
}

export function comparisonAvailable(topics: $ReadOnlyArray<{| name: string |}>): boolean {
  return topics.some((topic) => topic.name === $WEBVIZ_SOURCE_2 || topic.name.startsWith(`${$WEBVIZ_SOURCE_2}/`));
}

export function pathForDataSource(path: string, dataSource: string, comparison: boolean): string {
  if (!comparison || dataSource !== "B" || !path) {
    return path;
  }
  const parsed = parseRosPath(path);
  if (!parsed || !parsed.topicName) {
    return path;
  }
  if (parsed.topicName === $WEBVIZ_SOURCE_2 || parsed.topicName.startsWith(`${$WEBVIZ_SOURCE_2}/`)) {
    return path;
  }
  return `${$WEBVIZ_SOURCE_2}${parsed.topicName}${path.slice(parsed.topicName.length)}`;
}

export function suggestedFoxqlFunctions(path: string): string[] {
  const trimmed = path.trim();
  if (!trimmed || trimmed.endsWith("()")) {
    return [];
  }
  return TABLE_FOXQL_FUNCTIONS.map((name) => `${trimmed}.${name}()`);
}

export function applyFoxqlFunction(path: string, name: string): string {
  const trimmed = path.trim();
  if (!trimmed) {
    return trimmed;
  }
  if (trimmed.endsWith(`.${name}()`)) {
    return trimmed;
  }
  return `${trimmed}.${name}()`;
}

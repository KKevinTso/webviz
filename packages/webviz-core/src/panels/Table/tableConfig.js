// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type TableSort = {|
  column: string,
  desc: boolean,
|};

export type TableDataSource = "A" | "B";

export type TableConfig = {|
  topicPath: string,
  topic_path: string,
  expansion: { [string]: "e" },
  sortBy: TableSort[],
  dataSource: TableDataSource,
|};

export const DEFAULT_TABLE_CONFIG: TableConfig = {
  topicPath: "",
  topic_path: "",
  expansion: {},
  sortBy: [],
  dataSource: "A",
};

function asExpansion(value: mixed): { [string]: "e" } {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const expansion = {};
  for (const key of Object.keys(value)) {
    if (value[key] === "e") {
      expansion[key] = "e";
    }
  }
  return expansion;
}

function asSortBy(value: mixed): TableSort[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item) => item && typeof item.column === "string" && item.column.length > 0)
    .map((item) => ({ column: item.column, desc: Boolean(item.desc) }));
}

export function mergeTableConfig(config: ?$Shape<TableConfig> | { [string]: mixed }): TableConfig {
  const raw = config || {};
  const topicPath =
    (typeof raw.topicPath === "string" && raw.topicPath) ||
    (typeof raw.topic_path === "string" && raw.topic_path) ||
    "";
  return {
    ...DEFAULT_TABLE_CONFIG,
    ...raw,
    topicPath,
    topic_path: topicPath,
    expansion: asExpansion(raw.expansion),
    sortBy: asSortBy(raw.sortBy),
    dataSource: raw.dataSource === "B" ? "B" : "A",
  };
}

export function withTopicPath(config: TableConfig, topicPath: string): TableConfig {
  const changed = topicPath !== config.topicPath;
  return {
    ...config,
    topicPath,
    topic_path: topicPath,
    expansion: changed ? {} : config.expansion,
    sortBy: changed ? [] : config.sortBy,
  };
}

export function toggleExpansion(expansion: { [string]: "e" }, key: string): { [string]: "e" } {
  const next = { ...expansion };
  if (next[key] === "e") {
    delete next[key];
  } else {
    next[key] = "e";
  }
  return next;
}

export function isExpanded(expansion: { [string]: "e" }, key: string): boolean {
  return expansion[key] === "e";
}

export function cellExpansionKey(rowKey: string, column: string): string {
  return `${rowKey}~${column}`;
}

export function nestedExpansionKey(parentKey: string, part: string | number): string {
  return `${parentKey}~${String(part)}`;
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import parseRosPath from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import { $WEBVIZ_SOURCE_2 } from "webviz-core/src/util/globalConstants";

export const CUSTOM_METHOD = "custom";
export const PREV_MSG_METHOD = "previous message";
export const OTHER_SOURCE_METHOD = "other source";

export type RawMessagesDataSource = "A" | "B";

export type RawMessagesConfig = {|
  topicPath: string,
  diffMethod: "custom" | "previous message" | "other source",
  diffTopicPath: string,
  diffEnabled: boolean,
  showFullMessageForDiff: boolean,
  convertedSchema: string,
  fontSize: number,
  dataSource: RawMessagesDataSource,
  expandedFields: string[],
  expandAll: ?boolean,
|};

export const DEFAULT_RAW_MESSAGES_CONFIG: RawMessagesConfig = {
  topicPath: "",
  diffTopicPath: "",
  diffMethod: CUSTOM_METHOD,
  diffEnabled: false,
  showFullMessageForDiff: false,
  convertedSchema: "",
  fontSize: 12,
  dataSource: "A",
  expandedFields: [],
  expandAll: false,
};

export function finiteFontSize(value: mixed, fallback: number = DEFAULT_RAW_MESSAGES_CONFIG.fontSize): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return fallback;
  }
  return numeric;
}

export function mergeRawMessagesConfig(config: ?$Shape<RawMessagesConfig> | { [string]: mixed }): RawMessagesConfig {
  const raw = config || {};
  const diffMethod =
    raw.diffMethod === PREV_MSG_METHOD || raw.diffMethod === OTHER_SOURCE_METHOD || raw.diffMethod === CUSTOM_METHOD
      ? raw.diffMethod
      : DEFAULT_RAW_MESSAGES_CONFIG.diffMethod;
  const expandedFields = Array.isArray(raw.expandedFields)
    ? raw.expandedFields.filter((item) => typeof item === "string")
    : DEFAULT_RAW_MESSAGES_CONFIG.expandedFields;
  return {
    topicPath: typeof raw.topicPath === "string" ? raw.topicPath : DEFAULT_RAW_MESSAGES_CONFIG.topicPath,
    diffTopicPath:
      typeof raw.diffTopicPath === "string" ? raw.diffTopicPath : DEFAULT_RAW_MESSAGES_CONFIG.diffTopicPath,
    diffMethod,
    diffEnabled: raw.diffEnabled === true,
    showFullMessageForDiff: raw.showFullMessageForDiff === true,
    convertedSchema: typeof raw.convertedSchema === "string" ? raw.convertedSchema : "",
    fontSize: finiteFontSize(raw.fontSize),
    dataSource: raw.dataSource === "B" ? "B" : "A",
    expandedFields,
    expandAll: raw.expandAll === true ? true : raw.expandAll === null ? null : false,
  };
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

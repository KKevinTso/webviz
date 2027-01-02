// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { $WEBVIZ_SOURCE_2 } from "webviz-core/src/util/globalConstants";

export const TOPIC_GROUPS = [
  "all",
  "none",
  "published",
  "subscribed",
  "connected",
  "disconnectedPublished",
  "disconnectedSubscribed",
];

export const TOPIC_GROUP_LABELS = {
  all: "All topics",
  none: "No topics",
  published: "Published topics",
  subscribed: "Subscribed topics",
  connected: "Connected topics",
  disconnectedPublished: "Disconnected published topics",
  disconnectedSubscribed: "Disconnected subscribed topics",
};

export type TopicGroup =
  | "all"
  | "none"
  | "published"
  | "subscribed"
  | "connected"
  | "disconnectedPublished"
  | "disconnectedSubscribed";
export type TopicGraphOrientation = "vertical" | "horizontal";
export type TopicGraphDataSource = "A" | "B";

export type TopicGraphConfig = {|
  orientation: TopicGraphOrientation,
  showServices: boolean,
  topicGroup: TopicGroup,
  dataSource: TopicGraphDataSource,
|};

export const DEFAULT_TOPIC_GRAPH_CONFIG: TopicGraphConfig = {
  orientation: "vertical",
  showServices: true,
  topicGroup: "all",
  dataSource: "A",
};

export function mergeTopicGraphConfig(config: ?$Shape<TopicGraphConfig> | { [string]: mixed }): TopicGraphConfig {
  const raw = config || {};
  const topicGroup = TOPIC_GROUPS.includes(((raw.topicGroup: any): string))
    ? raw.topicGroup
    : DEFAULT_TOPIC_GRAPH_CONFIG.topicGroup;
  return {
    orientation: raw.orientation === "horizontal" ? "horizontal" : "vertical",
    showServices: raw.showServices !== false,
    topicGroup: ((topicGroup: any): TopicGroup),
    dataSource: raw.dataSource === "B" ? "B" : "A",
  };
}

export function comparisonAvailable(topics: $ReadOnlyArray<{ name: string }>): boolean {
  return topics.some((topic) => topic.name === $WEBVIZ_SOURCE_2 || topic.name.startsWith(`${$WEBVIZ_SOURCE_2}/`));
}

export function nameForDataSource(name: string, dataSource: TopicGraphDataSource, comparison: boolean): ?string {
  if (!comparison) {
    return name;
  }
  const prefixed = name === $WEBVIZ_SOURCE_2 || name.startsWith(`${$WEBVIZ_SOURCE_2}/`);
  if (dataSource === "B") {
    return prefixed ? name : null;
  }
  return prefixed ? null : name;
}

export function displayNameForDataSource(name: string, dataSource: TopicGraphDataSource, comparison: boolean): string {
  if (comparison && dataSource === "B" && name.startsWith(`${$WEBVIZ_SOURCE_2}/`)) {
    return name.slice($WEBVIZ_SOURCE_2.length);
  }
  if (comparison && dataSource === "B" && name === $WEBVIZ_SOURCE_2) {
    return "/";
  }
  return name;
}

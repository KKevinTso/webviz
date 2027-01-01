// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { type Topic } from "webviz-core/src/players/types";
import { toSec } from "webviz-core/src/util/time";

export type SourceInfoColumnId = "topic" | "datatype" | "encoding" | "messageCount" | "frequency";

export type SourceInfoColumn = {|
  id: SourceInfoColumnId,
  label: string,
|};

export type SourceInfoConfig = {|
  sortBy: SourceInfoColumnId,
  sortDesc: boolean,
  columnWidths: { [SourceInfoColumnId]: number },
|};

export type LiveTopicStats = {|
  count: number,
  times: number[],
|};

export type SourceInfoRow = {|
  topic: string,
  datatype: string,
  encoding: string,
  messageCount: ?number,
  frequency: ?number,
  decoded: boolean,
|};

export const SOURCE_INFO_COLUMNS: SourceInfoColumn[] = [
  { id: "topic", label: "Topic name" },
  { id: "datatype", label: "Datatype" },
  { id: "encoding", label: "Encoding" },
  { id: "messageCount", label: "Message count" },
  { id: "frequency", label: "Frequency" },
];

export const MIN_COLUMN_WIDTH = 64;

// Sized so the default layout panel at the 1600px acceptance window shows
// every documented column without horizontal scrolling. Users can still drag
// a divider to resize a column.
export const DEFAULT_COLUMN_WIDTHS: { [SourceInfoColumnId]: number } = {
  topic: 180,
  datatype: 160,
  encoding: 84,
  messageCount: 116,
  frequency: 92,
};

export const DEFAULT_SOURCE_INFO_CONFIG: SourceInfoConfig = {
  sortBy: "topic",
  sortDesc: false,
  columnWidths: DEFAULT_COLUMN_WIDTHS,
};

const COLUMN_IDS = SOURCE_INFO_COLUMNS.map((column) => column.id);
const LIVE_FREQUENCY_WINDOW_SEC = 5;

function isColumnId(value: mixed): boolean {
  return typeof value === "string" && COLUMN_IDS.includes(value);
}

export function mergeSourceInfoConfig(config: any): SourceInfoConfig {
  const incoming = config && typeof config === "object" ? config : {};
  const widths = { ...DEFAULT_COLUMN_WIDTHS };
  if (incoming.columnWidths && typeof incoming.columnWidths === "object") {
    COLUMN_IDS.forEach((id) => {
      const width = incoming.columnWidths[id];
      if (typeof width === "number" && Number.isFinite(width)) {
        widths[id] = Math.max(MIN_COLUMN_WIDTH, width);
      }
    });
  }
  return {
    sortBy: isColumnId(incoming.sortBy) ? incoming.sortBy : DEFAULT_SOURCE_INFO_CONFIG.sortBy,
    sortDesc: incoming.sortDesc === true,
    columnWidths: widths,
  };
}

export function topicEncoding(topic: Topic): string {
  if (topic.decoded === false) {
    return `${topic.messageEncoding || "unknown"} (not decoded)`;
  }
  if (topic.messageEncoding) {
    return topic.messageEncoding;
  }
  // ROS 1 bag and Rosbridge topics do not carry an MCAP encoding field.
  return "ros1";
}

export function recordedFrequency(numMessages: ?number, durationSec: ?number): ?number {
  if (numMessages == null || durationSec == null || !(durationSec > 0)) {
    return null;
  }
  return numMessages / durationSec;
}

export function liveFrequency(times: $ReadOnlyArray<number>, nowSec: ?number): ?number {
  if (!times.length) {
    return null;
  }
  const latest = nowSec != null ? nowSec : times[times.length - 1];
  const windowStart = latest - LIVE_FREQUENCY_WINDOW_SEC;
  const inWindow = times.filter((time) => time >= windowStart && time <= latest);
  if (inWindow.length < 2) {
    return inWindow.length === 1 ? 0 : null;
  }
  const span = inWindow[inWindow.length - 1] - inWindow[0];
  if (!(span > 0)) {
    return null;
  }
  return (inWindow.length - 1) / span;
}

export function buildSourceInfoRows(
  topics: $ReadOnlyArray<Topic>,
  durationSec: ?number,
  liveStatsByTopic: ?{ [string]: LiveTopicStats },
  nowSec: ?number
): SourceInfoRow[] {
  return topics.map((topic) => {
    const live = liveStatsByTopic ? liveStatsByTopic[topic.name] : undefined;
    const messageCount = topic.numMessages != null ? topic.numMessages : live ? live.count : null;
    const frequency =
      topic.numMessages != null
        ? recordedFrequency(topic.numMessages, durationSec)
        : live
        ? liveFrequency(live.times, nowSec)
        : null;
    return {
      topic: topic.name,
      datatype: topic.datatype || "",
      encoding: topicEncoding(topic),
      messageCount,
      frequency,
      decoded: topic.decoded !== false,
    };
  });
}

function compareNullable(a: mixed, b: mixed): number {
  const aMissing = a == null || a === "";
  const bMissing = b == null || b === "";
  if (aMissing && bMissing) {
    return 0;
  }
  if (aMissing) {
    return 1;
  }
  if (bMissing) {
    return -1;
  }
  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }
  return String(a).localeCompare(String(b));
}

export function snapshotSortValues(
  rows: $ReadOnlyArray<SourceInfoRow>,
  column: SourceInfoColumnId
): ?{ [string]: mixed } {
  if (column !== "messageCount" && column !== "frequency") {
    return null;
  }
  const snapshot = {};
  rows.forEach((row) => {
    snapshot[row.topic] = column === "messageCount" ? row.messageCount : row.frequency;
  });
  return snapshot;
}

export function sortSourceInfoRows(
  rows: $ReadOnlyArray<SourceInfoRow>,
  sortBy: SourceInfoColumnId,
  sortDesc: boolean,
  snapshot: ?{ [string]: mixed }
): SourceInfoRow[] {
  const sorted = rows.slice();
  sorted.sort((left, right) => {
    const leftValue =
      snapshot && (sortBy === "messageCount" || sortBy === "frequency") ? snapshot[left.topic] : left[sortBy];
    const rightValue =
      snapshot && (sortBy === "messageCount" || sortBy === "frequency") ? snapshot[right.topic] : right[sortBy];
    const compared = compareNullable(leftValue, rightValue);
    if (compared !== 0) {
      return sortDesc ? -compared : compared;
    }
    return left.topic.localeCompare(right.topic);
  });
  return sorted;
}

export function nextSortState(
  current: {| sortBy: SourceInfoColumnId, sortDesc: boolean |},
  column: SourceInfoColumnId,
  rows: $ReadOnlyArray<SourceInfoRow>
): {| sortBy: SourceInfoColumnId, sortDesc: boolean, snapshot: ?{ [string]: mixed } |} {
  const sortDesc = current.sortBy === column ? !current.sortDesc : false;
  return {
    sortBy: column,
    sortDesc,
    snapshot: snapshotSortValues(rows, column),
  };
}

export function formatMessageCount(value: ?number): string {
  return value == null ? "—" : String(value);
}

export function formatFrequency(value: ?number): string {
  return value == null ? "—" : `${value.toFixed(2)} Hz`;
}

export function durationSeconds(startTime: any, endTime: any): ?number {
  if (!startTime || !endTime) {
    return null;
  }
  const duration = toSec(endTime) - toSec(startTime);
  return duration > 0 ? duration : null;
}

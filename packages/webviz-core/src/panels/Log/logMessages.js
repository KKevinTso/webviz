// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import moment from "moment-timezone";
import { TimeUtil, type Time } from "rosbag";

import { formatDate, formatTimeRaw } from "webviz-core/src/util/formatTime";
import { toDate } from "webviz-core/src/util/time";

export const LOG_DATATYPES = [
  "rosgraph_msgs/Log",
  "rcl_interfaces/msg/Log",
  "rcl_interfaces/Log",
  "foxglove.Log",
  "foxglove_msgs/Log",
  "foxglove_msgs/msg/Log",
  "foxglove::Log",
];

export type CanonicalLevel = "UNKNOWN" | "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";

export type LogVisibility = {|
  level: boolean,
  date: boolean,
  time: boolean,
  timezone: boolean,
  name: boolean,
  sourceLocation: boolean,
|};

export type LogConfig = {|
  topic: string,
  minLogLevel: CanonicalLevel,
  fontSize: number,
  hiddenNamespaces: string[],
  searchTerms: string[],
  visibility: LogVisibility,
|};

export type ParsedLog = {|
  id: string,
  receiveTime: Time,
  stamp: Time,
  level: CanonicalLevel,
  levelLabel: string,
  name: string,
  message: string,
  file: string,
  line: number,
  datatype: string,
|};

export const LEVEL_RANK: { [CanonicalLevel]: number } = {
  UNKNOWN: 0,
  DEBUG: 1,
  INFO: 2,
  WARN: 3,
  ERROR: 4,
  FATAL: 5,
};

export const MIN_LEVEL_OPTIONS: CanonicalLevel[] = ["DEBUG", "INFO", "WARN", "ERROR", "FATAL"];

export const DEFAULT_VISIBILITY: LogVisibility = {
  level: true,
  date: true,
  time: true,
  timezone: true,
  name: true,
  sourceLocation: false,
};

export const DEFAULT_LOG_CONFIG: LogConfig = {
  topic: "",
  minLogLevel: "DEBUG",
  fontSize: 12,
  hiddenNamespaces: [],
  searchTerms: [],
  visibility: DEFAULT_VISIBILITY,
};

export function isLogDatatype(datatype: ?string): boolean {
  return !!datatype && LOG_DATATYPES.includes(datatype);
}

function asNumber(value: any): number {
  if (value == null || value === "") {
    return 0;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  const numeric = Number(typeof value === "object" && value.toString ? value.toString() : value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function asString(value: any): string {
  return value == null ? "" : String(value);
}

function readTime(value: any): ?Time {
  if (!value || typeof value !== "object") {
    return null;
  }
  if (value.stamp) {
    return readTime(value.stamp);
  }
  const sec = value.sec != null ? value.sec : value.seconds;
  const nsec = value.nsec != null ? value.nsec : value.nanosec != null ? value.nanosec : value.nanoseconds;
  if (sec == null && nsec == null) {
    return null;
  }
  return { sec: asNumber(sec), nsec: asNumber(nsec) };
}

function isFoxgloveLog(datatype: string): boolean {
  return (
    datatype === "foxglove.Log" ||
    datatype === "foxglove_msgs/Log" ||
    datatype === "foxglove_msgs/msg/Log" ||
    datatype === "foxglove::Log"
  );
}

function isRos2Log(datatype: string): boolean {
  return datatype === "rcl_interfaces/msg/Log" || datatype === "rcl_interfaces/Log";
}

export function canonicalLevel(level: any, datatype: string): { level: CanonicalLevel, label: string } {
  const numeric = asNumber(level);
  if (isFoxgloveLog(datatype)) {
    switch (numeric) {
      case 1:
        return { level: "DEBUG", label: "DEBUG" };
      case 2:
        return { level: "INFO", label: "INFO" };
      case 3:
        return { level: "WARN", label: "WARNING" };
      case 4:
        return { level: "ERROR", label: "ERROR" };
      case 5:
        return { level: "FATAL", label: "FATAL" };
      default:
        return { level: "UNKNOWN", label: "UNKNOWN" };
    }
  }
  if (isRos2Log(datatype)) {
    if (numeric >= 50) {
      return { level: "FATAL", label: "FATAL" };
    }
    if (numeric >= 40) {
      return { level: "ERROR", label: "ERROR" };
    }
    if (numeric >= 30) {
      return { level: "WARN", label: "WARN" };
    }
    if (numeric >= 20) {
      return { level: "INFO", label: "INFO" };
    }
    if (numeric >= 10) {
      return { level: "DEBUG", label: "DEBUG" };
    }
    return { level: "UNKNOWN", label: "UNKNOWN" };
  }
  switch (numeric) {
    case 1:
      return { level: "DEBUG", label: "DEBUG" };
    case 2:
      return { level: "INFO", label: "INFO" };
    case 4:
      return { level: "WARN", label: "WARN" };
    case 8:
      return { level: "ERROR", label: "ERROR" };
    case 16:
      return { level: "FATAL", label: "FATAL" };
    default:
      return { level: "UNKNOWN", label: "UNKNOWN" };
  }
}

export function parseLogMessage(message: any, datatype: string, receiveTime: Time, index: number): ?ParsedLog {
  if (!message || typeof message !== "object") {
    return null;
  }
  const stamp = readTime(message.header) || readTime(message.stamp) || readTime(message.timestamp) || receiveTime;
  const { level, label } = canonicalLevel(message.level, datatype);
  const text = message.msg != null ? message.msg : message.message;
  return {
    id: `${receiveTime.sec}.${receiveTime.nsec}.${index}.${asString(message.name)}`,
    receiveTime,
    stamp,
    level,
    levelLabel: label,
    name: asString(message.name),
    message: asString(text),
    file: asString(message.file),
    line: asNumber(message.line),
    datatype,
  };
}

export function mergeLogConfig(config: any): LogConfig {
  const visibility = { ...DEFAULT_VISIBILITY, ...(config && config.visibility) };
  return {
    topic: (config && config.topic) || "",
    minLogLevel: (config && config.minLogLevel) || "DEBUG",
    fontSize: config && Number.isFinite(config.fontSize) ? config.fontSize : 12,
    hiddenNamespaces: (config && config.hiddenNamespaces) || [],
    searchTerms: (config && config.searchTerms) || [],
    visibility,
  };
}

export function messageMatchesSearch(entry: ParsedLog, searchTerms: string[]): boolean {
  if (!searchTerms.length) {
    return true;
  }
  const haystack = entry.message.toLowerCase();
  return searchTerms.some((term) => haystack.includes(term.toLowerCase()));
}

export function filterLogs(entries: ParsedLog[], config: LogConfig): ParsedLog[] {
  const hidden = new Set(config.hiddenNamespaces);
  const minRank = LEVEL_RANK[config.minLogLevel] != null ? LEVEL_RANK[config.minLogLevel] : 1;
  return entries.filter((entry) => {
    if (LEVEL_RANK[entry.level] < minRank) {
      return false;
    }
    if (entry.name && hidden.has(entry.name)) {
      return false;
    }
    return messageMatchesSearch(entry, config.searchTerms);
  });
}

function padLevel(label: string): string {
  return label.length >= 5 ? label : `${" ".repeat(5 - label.length)}${label}`;
}

function formatTodParts(
  stamp: Time,
  visibility: LogVisibility,
  timezone: ?string
): { date: string, time: string, zone: string } {
  const zoneName = timezone || moment.tz.guess();
  const stamped = moment.tz(toDate(stamp), zoneName);
  return {
    date: visibility.date ? formatDate(stamp, zoneName) : "",
    time: visibility.time ? stamped.format("h:mm:ss.SSS A") : "",
    zone: visibility.timezone ? stamped.format("z") : "",
  };
}

export function formatLogLine(
  entry: ParsedLog,
  visibility: LogVisibility,
  timeDisplayMethod: "ROS" | "TOD",
  timezone: ?string
): string {
  const parts = [];
  if (visibility.level) {
    parts.push(`[${padLevel(entry.levelLabel)}]`);
  }
  if (timeDisplayMethod === "ROS") {
    if (visibility.time) {
      parts.push(`[${formatTimeRaw(entry.stamp)}]`);
    }
  } else {
    const tod = formatTodParts(entry.stamp, visibility, timezone);
    const timestamp = [tod.date, tod.time, tod.zone].filter(Boolean).join(" ");
    if (timestamp) {
      parts.push(`[${timestamp}]`);
    }
  }
  if (visibility.name && entry.name) {
    parts.push(`[${entry.name}]`);
  }
  if (visibility.sourceLocation && entry.file) {
    parts.push(entry.line ? `[${entry.file}:${entry.line}]` : `[${entry.file}]`);
  }
  if (!parts.length) {
    return entry.message;
  }
  return `${parts.join("")}: ${entry.message}`;
}

export function namespacesFromLogs(entries: ParsedLog[]): string[] {
  const names = [];
  const seen = new Set();
  entries.forEach((entry) => {
    if (entry.name && !seen.has(entry.name)) {
      seen.add(entry.name);
      names.push(entry.name);
    }
  });
  return names.sort();
}

export function currentTimeLineIndex(entries: ParsedLog[], currentTime: ?Time): number {
  if (!currentTime) {
    return entries.length;
  }
  const index = entries.findIndex((entry) => TimeUtil.isGreaterThan(entry.receiveTime, currentTime));
  return index === -1 ? entries.length : index;
}

export function nearestLogIndex(entries: ParsedLog[], time: ?Time): number {
  if (!time || !entries.length) {
    return -1;
  }
  let best = 0;
  for (let i = 0; i < entries.length; ++i) {
    if (TimeUtil.isLessThan(entries[i].receiveTime, time) || TimeUtil.areSame(entries[i].receiveTime, time)) {
      best = i;
    } else {
      break;
    }
  }
  return best;
}

export function isWarningOrAbove(level: CanonicalLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK.WARN;
}

export function isErrorOrAbove(level: CanonicalLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK.ERROR;
}

export function pickDefaultTopic(topics: Array<{ name: string, datatype: string }>, configured: string): string {
  if (configured && topics.some((topic) => topic.name === configured)) {
    return configured;
  }
  const logs = topics.filter((topic) => isLogDatatype(topic.datatype));
  const rosout = logs.find((topic) => topic.name === "/rosout" || topic.name === "/rosout_agg");
  return (rosout && rosout.name) || (logs[0] && logs[0].name) || configured || "";
}

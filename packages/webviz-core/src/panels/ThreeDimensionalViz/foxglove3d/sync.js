// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { TimeUtil, type Time } from "rosbag";

import { parseMessage, stampOf } from "./parseMessage";
import type { Message } from "webviz-core/src/players/types";

export const SCENE_SYNC_BUFFER_LIMIT = 250;

export function stampKey(stamp: Time): string {
  return `${stamp.sec}.${stamp.nsec}`;
}

export function messageStamp(message: Message): ?Time {
  return stampOf(parseMessage(message.message));
}

function receivedBy(message: Message, currentTime: ?Time): boolean {
  if (!currentTime || !message.receiveTime) {
    return true;
  }
  return TimeUtil.isLessThan(message.receiveTime, currentTime) || TimeUtil.areSame(message.receiveTime, currentTime);
}

export function synchronizeTopics(
  topics: $ReadOnlyArray<string>,
  messagesByTopic: { [string]: Message[] },
  currentTime?: ?Time
): {|
  matched: ?{ [string]: Message },
  waiting: boolean,
  stamps: { [string]: ?Time },
|} {
  const visible: { [string]: Message[] } = {};
  const stamps: { [string]: ?Time } = {};
  for (const topic of topics) {
    visible[topic] = (messagesByTopic[topic] || []).filter((item) => receivedBy(item, currentTime));
    const latest = visible[topic][visible[topic].length - 1];
    stamps[topic] = latest ? messageStamp(latest) : null;
  }
  if (topics.length < 2) {
    return { matched: null, waiting: false, stamps };
  }
  const keys = [];
  const seen = new Set();
  for (const topic of topics) {
    for (const item of visible[topic]) {
      const stamp = messageStamp(item);
      if (!stamp) {
        continue;
      }
      const key = stampKey(stamp);
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(stamp);
      }
    }
  }
  keys.sort((a, b) => TimeUtil.compare(a, b));
  const newest = keys.slice(-SCENE_SYNC_BUFFER_LIMIT);
  for (let index = newest.length - 1; index >= 0; index--) {
    const stamp = newest[index];
    const matched = {};
    let complete = true;
    for (const topic of topics) {
      const found = visible[topic].find((item) => {
        const thisStamp = messageStamp(item);
        return thisStamp && TimeUtil.areSame(stamp, thisStamp);
      });
      if (!found) {
        complete = false;
        break;
      }
      matched[topic] = found;
    }
    if (complete) {
      return { matched, waiting: false, stamps };
    }
  }
  return { matched: null, waiting: true, stamps };
}

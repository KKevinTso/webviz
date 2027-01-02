// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { TimeUtil, type Time } from "rosbag";

import type { Message } from "webviz-core/src/players/types";

export type StepMessage = {|
  message: Message,
  index: number,
|};

export function collectTopicMessages(
  blocks: $ReadOnlyArray<{ [topicName: string]: $ReadOnlyArray<Message> }>,
  topicName: string
): Message[] {
  const messages = [];
  if (!topicName) {
    return messages;
  }
  for (const block of blocks) {
    const topicMessages = block[topicName];
    if (!topicMessages) {
      continue;
    }
    for (const message of topicMessages) {
      messages.push(message);
    }
  }
  return messages;
}

export function lastIndexAtOrBefore(messages: $ReadOnlyArray<Message>, currentTime: ?Time): number {
  if (!currentTime || messages.length === 0) {
    return -1;
  }
  let found = -1;
  for (let i = 0; i < messages.length; i++) {
    if (TimeUtil.isLessThan(currentTime, messages[i].receiveTime)) {
      break;
    }
    found = i;
  }
  return found;
}

export function simultaneousRange(messages: $ReadOnlyArray<Message>, index: number): {| start: number, end: number |} {
  if (index < 0 || index >= messages.length) {
    return { start: -1, end: -1 };
  }
  const stamp = messages[index].receiveTime;
  let start = index;
  let end = index;
  while (start > 0 && TimeUtil.areSame(messages[start - 1].receiveTime, stamp)) {
    start -= 1;
  }
  while (end + 1 < messages.length && TimeUtil.areSame(messages[end + 1].receiveTime, stamp)) {
    end += 1;
  }
  return { start, end };
}

export function stepTarget(
  messages: $ReadOnlyArray<Message>,
  currentIndex: number,
  direction: "previous" | "next"
): ?{| index: number, time: Time |} {
  if (messages.length === 0) {
    return undefined;
  }
  if (currentIndex < 0) {
    const fallback = direction === "next" ? 0 : messages.length - 1;
    return { index: fallback, time: messages[fallback].receiveTime };
  }
  const nextIndex = direction === "next" ? currentIndex + 1 : currentIndex - 1;
  if (nextIndex < 0 || nextIndex >= messages.length) {
    return undefined;
  }
  return { index: nextIndex, time: messages[nextIndex].receiveTime };
}

export function simultaneousLabel(messages: $ReadOnlyArray<Message>, index: number): ?string {
  const range = simultaneousRange(messages, index);
  if (range.start < 0) {
    return undefined;
  }
  const count = range.end - range.start + 1;
  if (count <= 1) {
    return undefined;
  }
  return `${index - range.start + 1} / ${count}`;
}

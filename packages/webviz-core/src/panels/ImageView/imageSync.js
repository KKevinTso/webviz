// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { groupBy, mapValues } from "lodash";
import { TimeUtil, type Time } from "rosbag";

import { stampFromImageRelatedMessage } from "./messageStamp";
import type { Message } from "webviz-core/src/players/types";
import { deepParse, isBobject, maybeGetBobjectHeaderStamp } from "webviz-core/src/util/binaryObjects";

export const IMAGE_SYNC_BUFFER_LIMIT = 250;

export function stampFromPipelineMessage(message: mixed): ?Time {
  if (message == null) {
    return null;
  }
  const headerStamp = maybeGetBobjectHeaderStamp(message);
  if (headerStamp) {
    return headerStamp;
  }
  try {
    const parsed = isBobject(message) ? deepParse(message) : message;
    return stampFromImageRelatedMessage(parsed);
  } catch (_error) {
    return stampFromImageRelatedMessage(message);
  }
}

function uniqueStampsNewestFirst(messagesByTopic: { [topic: string]: Message[] }): Time[] {
  const stamps = [];
  const seen = new Set();
  for (const topic of Object.keys(messagesByTopic)) {
    for (const item of messagesByTopic[topic]) {
      const stamp = stampFromPipelineMessage(item.message);
      if (!stamp) {
        continue;
      }
      const key = `${stamp.sec}.${stamp.nsec}`;
      if (!seen.has(key)) {
        seen.add(key);
        stamps.push(stamp);
      }
    }
  }
  return stamps.sort((a, b) => -TimeUtil.compare(a, b));
}

function trimToNewestStamps(messagesByTopic: { [topic: string]: Message[] }): { [topic: string]: Message[] } {
  const newest = uniqueStampsNewestFirst(messagesByTopic).slice(0, IMAGE_SYNC_BUFFER_LIMIT);
  if (!newest.length) {
    return messagesByTopic;
  }
  const oldestKept = newest[newest.length - 1];
  return mapValues(messagesByTopic, (messages) =>
    messages.filter((item) => {
      const stamp = stampFromPipelineMessage(item.message);
      return stamp && !TimeUtil.isLessThan(stamp, oldestKept);
    })
  );
}

function getSynchronizedMessages(
  stamp: Time,
  topics: $ReadOnlyArray<string>,
  messages: { [topic: string]: Message[] }
): ?{ [topic: string]: Message } {
  const synchronizedMessages = {};
  for (const topic of topics) {
    const matchingMessage = (messages[topic] || []).find((item) => {
      const thisStamp = stampFromPipelineMessage(item.message);
      return thisStamp && TimeUtil.areSame(stamp, thisStamp);
    });
    if (!matchingMessage) {
      return null;
    }
    synchronizedMessages[topic] = matchingMessage;
  }
  return synchronizedMessages;
}

type ReducedValue = {|
  messagesByTopic: { [topic: string]: Message[] },
  synchronizedMessages: ?{ [topic: string]: Message },
|};

function getSynchronizedState(
  topics: $ReadOnlyArray<string>,
  { messagesByTopic, synchronizedMessages }: ReducedValue
): ReducedValue {
  const trimmed = trimToNewestStamps(messagesByTopic);
  let newSynchronizedMessages = synchronizedMessages;
  for (const stamp of uniqueStampsNewestFirst(trimmed)) {
    const syncedMsgs = getSynchronizedMessages(stamp, topics, trimmed);
    if (syncedMsgs) {
      newSynchronizedMessages = syncedMsgs;
      break;
    }
  }
  return { messagesByTopic: trimmed, synchronizedMessages: newSynchronizedMessages };
}

export function getImageSynchronizingReducers(topics: $ReadOnlyArray<string>) {
  return {
    restore(previousValue: ?ReducedValue) {
      const messagesByTopic = {};
      for (const topic of topics) {
        messagesByTopic[topic] = (previousValue && previousValue.messagesByTopic[topic]) || [];
      }
      return getSynchronizedState(topics, { messagesByTopic, synchronizedMessages: null });
    },
    addBobjects({ messagesByTopic, synchronizedMessages }: ReducedValue, newMessages: $ReadOnlyArray<Message>) {
      const incoming = groupBy(newMessages, "topic");
      const nextMessagesByTopic = {};
      Object.keys(messagesByTopic).forEach((topic) => {
        nextMessagesByTopic[topic] = messagesByTopic[topic].concat(incoming[topic] ?? []);
      });
      return getSynchronizedState(topics, {
        messagesByTopic: nextMessagesByTopic,
        synchronizedMessages,
      });
    },
  };
}

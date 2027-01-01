// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Message, Topic } from "webviz-core/src/players/types";
import { deepParse, isBobject } from "webviz-core/src/util/binaryObjects";

export function parsedMessageObject(message: any): any {
  if (isBobject(message)) {
    return deepParse(message);
  }
  return message;
}

export function toMessageEvent(message: Message, schemaName: string): any {
  const parsed = parsedMessageObject(message.message);
  return {
    topic: message.topic,
    schemaName,
    receiveTime: message.receiveTime,
    publishTime: message.receiveTime,
    message: parsed,
    sizeInBytes: 0,
  };
}

export function schemaNameForTopic(topics: $ReadOnlyArray<Topic>, topicName: string): string {
  const topic = topics.find((item) => item.name === topicName);
  return topic ? topic.datatype : "";
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { parsedMessageObject, toMessageEvent } from "webviz-core/src/extensions/messageEvents";
import { getTopicAliasFns, getTopicConverters } from "webviz-core/src/extensions/registry";
import {
  datatypesFromSchemaDescription,
  inferDatatypesFromMessage,
} from "webviz-core/src/extensions/schemaFromDescription";
import type { Message, SubscribePayload, Topic } from "webviz-core/src/players/types";
import type { RosDatatypes } from "webviz-core/src/types/RosDatatypes";
import { wrapJsObject } from "webviz-core/src/util/binaryObjects";

export type AliasMapping = {| name: string, sourceTopicName: string, datatype: string |};

export function computeAliasMappings(topics: $ReadOnlyArray<Topic>, globalVariables: any): AliasMapping[] {
  const mappings: AliasMapping[] = [];
  const topicByName = {};
  topics.forEach((topic) => {
    topicByName[topic.name] = topic;
  });
  for (const aliasFn of getTopicAliasFns()) {
    let aliases = [];
    try {
      aliases =
        aliasFn.fn({
          topics: topics.map((topic) => ({ name: topic.name, schemaName: topic.datatype })),
          globalVariables: globalVariables || {},
        }) || [];
    } catch (_error) {
      aliases = [];
    }
    for (const alias of aliases) {
      if (!alias || !alias.name || !alias.sourceTopicName) {
        continue;
      }
      const source = topicByName[alias.sourceTopicName];
      mappings.push({
        name: alias.name,
        sourceTopicName: alias.sourceTopicName,
        datatype: source ? source.datatype : "",
      });
    }
  }
  return mappings;
}

export function rewriteSubscriptionsForExtensions(
  subscriptions: SubscribePayload[],
  aliases: AliasMapping[]
): SubscribePayload[] {
  const converters = getTopicConverters();
  const aliasByName = {};
  aliases.forEach((alias) => {
    aliasByName[alias.name] = alias;
  });
  const rewritten: SubscribePayload[] = [];
  const seen = new Set();
  const add = (subscription: SubscribePayload) => {
    const key = `${subscription.topic}:${subscription.requester?.name || ""}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    rewritten.push(subscription);
  };

  for (const subscription of subscriptions) {
    const alias = aliasByName[subscription.topic];
    if (alias) {
      add({ ...subscription, topic: alias.sourceTopicName });
      continue;
    }
    const converter = converters.find((item) => item.outputTopic === subscription.topic);
    if (converter) {
      converter.inputTopics.forEach((topic) => {
        add({ topic, requester: subscription.requester });
      });
      continue;
    }
    add(subscription);
  }
  return rewritten;
}

function asArray(value: any): any[] {
  if (value == null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

export function augmentMessagesForExtensions({
  messages,
  bobjects,
  topics,
  datatypes,
  aliases,
  subscribedTopics,
  converterState,
  globalVariables,
}: {|
  messages: $ReadOnlyArray<Message>,
  bobjects: $ReadOnlyArray<Message>,
  topics: $ReadOnlyArray<Topic>,
  datatypes: RosDatatypes,
  aliases: AliasMapping[],
  subscribedTopics: Set<string>,
  converterState: Map<string, (event: any) => any>,
  globalVariables: any,
|}): {|
  messages: Message[],
  bobjects: Message[],
  topics: Topic[],
  datatypes: RosDatatypes,
|} {
  const nextMessages = messages.slice();
  const nextBobjects = bobjects.slice();
  const nextTopics = topics.slice();
  const nextDatatypes = { ...datatypes };
  const topicNames = new Set(nextTopics.map((topic) => topic.name));

  const sourceMessagesByTopic: { [string]: Message[] } = {};
  for (const message of messages) {
    if (!sourceMessagesByTopic[message.topic]) {
      sourceMessagesByTopic[message.topic] = [];
    }
    sourceMessagesByTopic[message.topic].push(message);
  }
  const sourceBobjectsByTopic: { [string]: Message[] } = {};
  for (const message of bobjects) {
    if (!sourceBobjectsByTopic[message.topic]) {
      sourceBobjectsByTopic[message.topic] = [];
    }
    sourceBobjectsByTopic[message.topic].push(message);
  }

  for (const alias of aliases) {
    if (!topicNames.has(alias.name)) {
      nextTopics.push({
        name: alias.name,
        datatype: alias.datatype,
        originalTopic: alias.sourceTopicName,
      });
      topicNames.add(alias.name);
    }
    if (!subscribedTopics.has(alias.name)) {
      continue;
    }
    for (const message of sourceMessagesByTopic[alias.sourceTopicName] || []) {
      nextMessages.push({ ...message, topic: alias.name });
    }
    for (const message of sourceBobjectsByTopic[alias.sourceTopicName] || []) {
      nextBobjects.push({ ...message, topic: alias.name });
    }
  }

  for (const converter of getTopicConverters()) {
    if (!topicNames.has(converter.outputTopic)) {
      nextTopics.push({
        name: converter.outputTopic,
        datatype: converter.outputSchemaName,
        inputTopics: converter.inputTopics,
      });
      topicNames.add(converter.outputTopic);
    }
    if (converter.outputSchemaDescription && !nextDatatypes[converter.outputSchemaName]) {
      Object.assign(
        nextDatatypes,
        datatypesFromSchemaDescription(converter.outputSchemaName, converter.outputSchemaDescription)
      );
    }
    if (!subscribedTopics.has(converter.outputTopic)) {
      continue;
    }
    let run = converterState.get(converter.outputTopic);
    if (!run) {
      run = converter.create(globalVariables || {});
      converterState.set(converter.outputTopic, run);
    }
    const inputSet = new Set(converter.inputTopics);
    for (const message of messages) {
      if (!inputSet.has(message.topic)) {
        continue;
      }
      const sourceTopic = topics.find((topic) => topic.name === message.topic);
      const event = toMessageEvent(message, sourceTopic ? sourceTopic.datatype : "");
      let produced;
      try {
        produced = run(event);
      } catch (_error) {
        produced = undefined;
      }
      for (const output of asArray(produced)) {
        if (output == null) {
          continue;
        }
        if (!nextDatatypes[converter.outputSchemaName]) {
          Object.assign(nextDatatypes, inferDatatypesFromMessage(converter.outputSchemaName, output));
        }
        const parsed = { topic: converter.outputTopic, receiveTime: message.receiveTime, message: output };
        nextMessages.push(parsed);
        if (nextDatatypes[converter.outputSchemaName]) {
          try {
            nextBobjects.push({
              topic: converter.outputTopic,
              receiveTime: message.receiveTime,
              message: wrapJsObject(nextDatatypes, converter.outputSchemaName, output),
            });
          } catch (_error) {
            nextBobjects.push({
              topic: converter.outputTopic,
              receiveTime: message.receiveTime,
              message: output,
            });
          }
        }
      }
    }
  }

  return {
    messages: nextMessages,
    bobjects: nextBobjects,
    topics: nextTopics,
    datatypes: nextDatatypes,
  };
}

export function parsedOrOriginal(message: any): any {
  return parsedMessageObject(message);
}

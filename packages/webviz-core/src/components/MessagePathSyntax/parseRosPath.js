// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { memoize, uniq } from "lodash";
import { Parser, Grammar } from "nearley";

import type { MessagePathPart, RosPath } from "./constants";
import grammar from "./grammar.ne";
import {
  collectFoxqlTopics,
  firstFoxqlSelection,
  parseFoxql,
  remapFoxqlTopics,
  type FoxqlNode,
  type FoxqlPart,
} from "./parseFoxql";
const grammarObj = Grammar.fromCompiled(grammar);

function foxqlPartsToMessagePath(parts: FoxqlPart[]): MessagePathPart[] {
  const messagePath: MessagePathPart[] = [];
  for (const part of parts) {
    if (part.type === "name") {
      messagePath.push({ type: "name", name: part.name });
    } else if (part.type === "slice") {
      const start = part.start == null ? 0 : part.start;
      const end = part.single ? start : part.end == null ? Infinity : part.end;
      messagePath.push({ type: "slice", start, end });
    } else if (part.type === "filter") {
      let value: any = undefined;
      if (part.value) {
        if (part.value.kind === "variable") {
          value = part.value.value;
        } else if (part.value.kind === "null") {
          value = null;
        } else if (part.value.kind === "enum") {
          value = part.value.value;
        } else {
          value = part.value.value;
        }
      }
      messagePath.push({
        type: "filter",
        path: part.path,
        value,
        nameLoc: part.nameLoc,
        valueLoc: part.valueLoc,
        repr: part.repr,
        operator: part.op,
      });
    }
  }
  return messagePath;
}

function foxqlToRosPath(ast: FoxqlNode, incomplete: boolean): ?RosPath {
  const topics = collectFoxqlTopics(ast);
  const selection = firstFoxqlSelection(ast);
  if (!selection && topics.length === 0) {
    return undefined;
  }
  const topicName = selection ? selection.topicName : topics[0] || "";
  const messagePath = selection ? foxqlPartsToMessagePath(selection.parts) : [];
  let modifier = null;
  if (selection) {
    const legacy = selection.parts.filter((part) => part.type === "call" && part.legacy);
    if (legacy.length === 1 && selection.parts[selection.parts.length - 1] === legacy[0]) {
      modifier = legacy[0].name;
    }
  }
  return {
    topicName,
    messagePath,
    modifier,
    foxql: ast,
    foxqlIncomplete: incomplete,
    topics,
  };
}

const parseGrammarPath: (path: string) => ?RosPath = (path: string): ?RosPath => {
  const parser = new Parser(grammarObj);
  try {
    return parser.feed(path).results[0];
  } catch (_) {
    return undefined;
  }
};

const parseRosPath: (path: string) => ?RosPath = memoize(
  (path: string): ?RosPath => {
    // Need to create a new Parser object for every new string to parse (should be cheap).
    const grammarPath = parseGrammarPath(path);
    if (grammarPath) {
      return grammarPath;
    }
    const foxql = parseFoxql(path);
    if (!foxql) {
      return undefined;
    }
    return foxqlToRosPath(foxql.ast, foxql.incomplete);
  }
);
export default parseRosPath;

export function getTopicsFromPaths(paths: string[]): string[] {
  const topics = [];
  for (const path of paths) {
    const rosPath = parseRosPath(path);
    if (!rosPath) {
      continue;
    }
    if (rosPath.topics && rosPath.topics.length > 0) {
      topics.push(...rosPath.topics);
    } else if (rosPath.topicName) {
      topics.push(rosPath.topicName);
    }
  }
  return uniq(topics);
}

// Match a parsed topic to a provider topic. `battery` and `/battery` refer to the same
// channel when only one of those names is present.
export function resolveTopicName(topicName: string, topicNames: $ReadOnlyArray<string>): string {
  if (topicNames.includes(topicName)) {
    return topicName;
  }
  const alternate = topicName.startsWith("/") ? topicName.slice(1) : `/${topicName}`;
  if (alternate && topicNames.includes(alternate)) {
    return alternate;
  }
  return topicName;
}

export function resolveRosPathTopic(rosPath: RosPath, topicNames: $ReadOnlyArray<string>): RosPath {
  const topicName = resolveTopicName(rosPath.topicName, topicNames);
  const topics = (rosPath.topics || [rosPath.topicName]).map((name) => resolveTopicName(name, topicNames));
  let foxql = rosPath.foxql;
  if (foxql) {
    foxql = remapFoxqlTopics(foxql, (name) => resolveTopicName(name, topicNames));
  }
  if (topicName === rosPath.topicName && foxql === rosPath.foxql) {
    return rosPath;
  }
  return { ...rosPath, topicName, topics, foxql };
}

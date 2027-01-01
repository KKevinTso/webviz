// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";

import {
  buildTransformHistoryFromBlocks,
  emptyTransformHistory,
  getTransformTopics,
  type TransformHistory,
} from "./transformMessages";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import useBlocksByTopicWithFallback from "webviz-core/src/PanelAPI/useBlocksByTopicWithFallback";

const NO_FRAMES_TO_IGNORE = new Set<string>();

export default function useTransformHistory(framesToIgnore: Set<string> = NO_FRAMES_TO_IGNORE): TransformHistory {
  const { topics, playerId } = useMessagePipeline(
    React.useCallback(
      ({ playerState: { activeData, playerId: currentPlayerId } }) => ({
        topics: (activeData && activeData.topics) || [],
        playerId: currentPlayerId || "",
      }),
      []
    )
  );
  const transformTopics = React.useMemo(() => getTransformTopics(topics), [topics]);
  const topicDatatypes = React.useMemo(() => {
    const datatypes = {};
    for (const topic of topics) {
      datatypes[topic.name] = topic.datatype;
    }
    return datatypes;
  }, [topics]);
  const blocks = useBlocksByTopicWithFallback(transformTopics);
  return React.useMemo(() => {
    if (!playerId) {
      return emptyTransformHistory();
    }
    return buildTransformHistoryFromBlocks(blocks, topicDatatypes, framesToIgnore);
  }, [blocks, topicDatatypes, framesToIgnore, playerId]);
}

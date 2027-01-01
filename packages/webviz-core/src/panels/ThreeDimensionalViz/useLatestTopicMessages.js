// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";
import { type Time, TimeUtil } from "rosbag";

import useBlocksByTopicWithFallback from "webviz-core/src/PanelAPI/useBlocksByTopicWithFallback";
import type { Frame } from "webviz-core/src/players/types";

// Collect the latest message at or before currentTime for each topic.
// Blocks remain available while paused, including single-message bags.
export default function useLatestTopicMessages(topics: $ReadOnlyArray<string>, currentTime: Time): Frame {
  const blocks = useBlocksByTopicWithFallback(topics);
  return React.useMemo(() => {
    const frame = {};
    for (const topic of topics) {
      let latest = null;
      for (const block of blocks) {
        for (const message of block[topic] || []) {
          if (!TimeUtil.isLessThan(currentTime, message.receiveTime)) {
            latest = message;
          }
        }
      }
      if (latest) {
        frame[topic] = [latest];
      }
    }
    return frame;
  }, [blocks, topics, currentTime]);
}

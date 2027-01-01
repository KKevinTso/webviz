// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import memoizeWeak from "memoize-weak";

import { type MessageHistoryItemsByPath } from "webviz-core/src/components/MessageHistoryDEPRECATED";
import { getTooltipItemForMessageHistoryItem } from "webviz-core/src/components/TimeBasedChart/utils";
import type { PlotDataByPath } from "webviz-core/src/panels/Plot/PlotChart";

// messagePathItems contains the whole parsed message, and we don't need to cache all of that.
// Instead, throw away everything but what we need (the timestamps).
export const getPlotDataByPath = (itemsByPath: MessageHistoryItemsByPath): PlotDataByPath => {
  const ret: PlotDataByPath = {};
  Object.keys(itemsByPath).forEach((path) => {
    ret[path] = [itemsByPath[path].map(getTooltipItemForMessageHistoryItem)];
  });
  return ret;
};

const getMessagePathItemsForBlock = memoizeWeak(
  (decodeMessagePathsForMessagesByTopic, block): PlotDataByPath => {
    return Object.freeze(getPlotDataByPath(decodeMessagePathsForMessagesByTopic(block)));
  }
);

export function getBlockItemsByPath(decodeMessagePathsForMessagesByTopic: any, blocks: any): PlotDataByPath {
  const ret = {};
  const lastBlockIndexForPath = {};
  blocks.forEach((block, i) => {
    const messagePathItemsForBlock: PlotDataByPath = getMessagePathItemsForBlock(
      decodeMessagePathsForMessagesByTopic,
      block
    );
    Object.keys(messagePathItemsForBlock).forEach((path) => {
      const existingItems = ret[path] || [];
      // getMessagePathItemsForBlock returns an array of exactly one range of items.
      const [pathItems] = messagePathItemsForBlock[path];
      if (lastBlockIndexForPath[path] === i - 1) {
        // If we are continuing directly from the previous block index (i - 1) then add to the
        // existing range, otherwise start a new range
        const currentRange = existingItems[existingItems.length - 1];
        for (const item of pathItems) {
          currentRange.push(item);
        }
      } else {
        // Start a new contiguous range. Make a copy so we can extend it.
        existingItems.push(pathItems.slice());
      }
      ret[path] = existingItems;
      lastBlockIndexForPath[path] = i;
    });
  });
  return ret;
}

// If every streaming key is in the blocks, just use the blocks object for a stable identity.
export function mergePlotItemsByPath(
  streamedItemsByPath: PlotDataByPath,
  blockItemsByPath: PlotDataByPath
): PlotDataByPath {
  return Object.keys(streamedItemsByPath).every((path) => blockItemsByPath[path] != null)
    ? blockItemsByPath
    : { ...streamedItemsByPath, ...blockItemsByPath };
}

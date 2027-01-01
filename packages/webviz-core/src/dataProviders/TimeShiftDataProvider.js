// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { TimeUtil, type Time } from "rosbag";

import type { BlockCache } from "webviz-core/src/dataProviders/MemoryCacheDataProvider";
import type {
  DataProvider,
  DataProviderDescriptor,
  ExtensionPoint,
  GetDataProvider,
  GetMessagesResult,
  GetMessagesTopics,
  InitializationResult,
} from "webviz-core/src/dataProviders/types";
import type { BobjectMessage, Message, Progress } from "webviz-core/src/players/types";
import { clampTime, fromSec, subtractTimes } from "webviz-core/src/util/time";

type Args = {|
  offsetSec?: number,
|};

// Re-anchor one comparison source so its start is `offsetSec` on the shared timeline.
// Foxglove comparison mode starts every source at time zero; a later offset shifts that source.
export default class TimeShiftDataProvider implements DataProvider {
  _provider: DataProvider;
  _offset: Time;
  _childStart: Time;
  _childEnd: Time;
  _initialized: boolean;

  constructor(args: Args, children: DataProviderDescriptor[], getDataProvider: GetDataProvider) {
    if (children.length !== 1) {
      throw new Error(`Incorrect number of children to TimeShiftDataProvider: ${children.length}`);
    }
    const offsetSec = args.offsetSec || 0;
    if (!Number.isFinite(offsetSec) || offsetSec < 0) {
      throw new Error("Comparison start offset must be a finite number of seconds at or after zero");
    }
    this._provider = getDataProvider(children[0]);
    this._offset = fromSec(offsetSec);
    this._childStart = { sec: 0, nsec: 0 };
    this._childEnd = { sec: 0, nsec: 0 };
    this._initialized = false;
  }

  _toShared(time: Time): Time {
    return TimeUtil.add(this._offset, subtractTimes(time, this._childStart));
  }

  _toChild(time: Time): Time {
    return TimeUtil.add(this._childStart, subtractTimes(time, this._offset));
  }

  _mapMessage<T: Message | BobjectMessage>(message: T): T {
    return { ...message, receiveTime: this._toShared(message.receiveTime) };
  }

  _mapCache(cache: BlockCache): BlockCache {
    return {
      startTime: this._toShared(cache.startTime),
      blocks: cache.blocks.map((block) => {
        if (!block) {
          return block;
        }
        const messagesByTopic = {};
        for (const topic of Object.keys(block.messagesByTopic)) {
          messagesByTopic[topic] = block.messagesByTopic[topic].map((message) => this._mapMessage(message));
        }
        return { messagesByTopic, sizeInBytes: block.sizeInBytes };
      }),
    };
  }

  async initialize(extensionPoint: ExtensionPoint): Promise<InitializationResult> {
    const result = await this._provider.initialize({
      ...extensionPoint,
      progressCallback: (progress: Progress) => {
        extensionPoint.progressCallback({
          fullyLoadedFractionRanges: progress.fullyLoadedFractionRanges,
          messageCache:
            this._initialized && progress.messageCache ? this._mapCache(progress.messageCache) : progress.messageCache,
        });
      },
    });
    this._childStart = result.start;
    this._childEnd = result.end;
    this._initialized = true;
    return {
      ...result,
      start: this._offset,
      end: this._toShared(result.end),
    };
  }

  async getMessages(start: Time, end: Time, topics: GetMessagesTopics): Promise<GetMessagesResult> {
    const childStart = clampTime(this._toChild(start), this._childStart, this._childEnd);
    const childEnd = clampTime(this._toChild(end), this._childStart, this._childEnd);
    const result = await this._provider.getMessages(childStart, childEnd, topics);
    const mapAndFilter = (messages) => {
      if (!messages) {
        return messages;
      }
      return messages
        .map((message) => this._mapMessage(message))
        .filter(
          (message) =>
            !TimeUtil.isLessThan(message.receiveTime, start) && !TimeUtil.isLessThan(end, message.receiveTime)
        );
    };
    return {
      parsedMessages: mapAndFilter(result.parsedMessages),
      rosBinaryMessages: mapAndFilter(result.rosBinaryMessages),
      bobjects: mapAndFilter(result.bobjects),
    };
  }

  async close(): Promise<void> {
    return this._provider.close();
  }
}

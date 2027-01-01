// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Time } from "rosbag";

import {
  augmentMessagesForExtensions,
  computeAliasMappings,
  rewriteSubscriptionsForExtensions,
} from "webviz-core/src/extensions/applyExtensionData";
import { subscribeExtensionRegistry } from "webviz-core/src/extensions/registry";
import type { GlobalVariables } from "webviz-core/src/hooks/useGlobalVariables";
import type {
  AdvertisePayload,
  Player,
  PlayerState,
  PublishPayload,
  SubscribePayload,
} from "webviz-core/src/players/types";
import type { TimestampMethod } from "webviz-core/src/util/time";

export default class ExtensionPlayer implements Player {
  _player: Player;
  _subscriptions: SubscribePayload[] = [];
  _listener: ?(PlayerState) => Promise<void>;
  _lastPlayerState: ?PlayerState;
  _globalVariables: GlobalVariables = {};
  _converterState: Map<string, (event: any) => any> = new Map();
  _unsubscribeRegistry: () => void;
  _lastTopics: any = null;
  _lastDatatypes: any = null;

  constructor(player: Player) {
    this._player = player;
    this._unsubscribeRegistry = subscribeExtensionRegistry(() => {
      this._converterState = new Map();
      this.setSubscriptions(this._subscriptions);
      // Ask the upstream player for a fresh frame. Do not re-emit the previous
      // player state here: MessagePipeline rejects a second emit before render.
      this._player.requestBackfill();
    });
  }

  setListener(listener: (PlayerState) => Promise<void>) {
    this._listener = listener;
    this._player.setListener(async (playerState: PlayerState) => {
      this._lastPlayerState = playerState;
      return this._emit(playerState, listener);
    });
  }

  async _emit(playerState: PlayerState, listener: (PlayerState) => Promise<void>) {
    const { activeData } = playerState;
    if (!activeData) {
      return listener(playerState);
    }
    const aliases = computeAliasMappings(activeData.topics, this._globalVariables);
    const subscribedTopics = new Set(this._subscriptions.map((subscription) => subscription.topic));
    const augmented = augmentMessagesForExtensions({
      messages: activeData.messages,
      bobjects: activeData.bobjects,
      topics: activeData.topics,
      datatypes: activeData.datatypes,
      aliases,
      subscribedTopics,
      converterState: this._converterState,
      globalVariables: this._globalVariables,
    });
    const topicsUnchanged =
      this._lastTopics &&
      this._lastTopics.length === augmented.topics.length &&
      this._lastTopics.every((topic, index) => topic.name === augmented.topics[index].name);
    const datatypesUnchanged =
      this._lastDatatypes && Object.keys(this._lastDatatypes).length === Object.keys(augmented.datatypes).length;
    const topics = topicsUnchanged ? this._lastTopics : augmented.topics;
    const datatypes = datatypesUnchanged ? this._lastDatatypes : augmented.datatypes;
    this._lastTopics = topics;
    this._lastDatatypes = datatypes;
    return listener({
      ...playerState,
      activeData: {
        ...activeData,
        messages: augmented.messages,
        bobjects: augmented.bobjects,
        topics,
        datatypes,
      },
    });
  }

  setSubscriptions(subscriptions: SubscribePayload[]) {
    this._subscriptions = subscriptions;
    const topics = this._lastPlayerState?.activeData?.topics || [];
    const aliases = computeAliasMappings(topics, this._globalVariables);
    this._player.setSubscriptions(rewriteSubscriptionsForExtensions(subscriptions, aliases));
  }

  setPublishers(publishers: AdvertisePayload[]) {
    this._player.setPublishers(publishers);
  }
  publish(request: PublishPayload) {
    this._player.publish(request);
  }
  getParameters(parameterNames: $ReadOnlyArray<string>) {
    this._player.getParameters(parameterNames);
  }
  setParameters(parameters: $ReadOnlyArray<any>) {
    this._player.setParameters(parameters);
  }
  callService(request: any): Promise<any> {
    return this._player.callService(request);
  }
  startPlayback() {
    this._player.startPlayback();
  }
  pausePlayback() {
    this._player.pausePlayback();
  }
  seekPlayback(time: Time, backfillDuration: ?Time) {
    this._converterState = new Map();
    this._player.seekPlayback(time, backfillDuration);
  }
  setPlaybackSpeed(speedFraction: number) {
    this._player.setPlaybackSpeed(speedFraction);
  }
  requestBackfill() {
    this._player.requestBackfill();
  }
  setGlobalVariables(globalVariables: GlobalVariables) {
    this._globalVariables = globalVariables;
    this._converterState = new Map();
    this._player.setGlobalVariables(globalVariables);
  }
  setMessageOrder(order: TimestampMethod) {
    this._player.setMessageOrder(order);
  }
  setUserNodes(nodes: any): Promise<void> {
    if (typeof this._player.setUserNodes === "function") {
      return this._player.setUserNodes(nodes);
    }
    return Promise.resolve();
  }
  close() {
    this._unsubscribeRegistry();
    this._player.close();
  }
}

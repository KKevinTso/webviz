// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { ConnectionGraphSnapshot } from "webviz-core/src/players/types";

export type ConnectionGraphState = {|
  publishedTopics: Map<string, string[]>,
  subscribedTopics: Map<string, string[]>,
  advertisedServices: Map<string, string[]>,
|};

export function emptyConnectionGraphState(): ConnectionGraphState {
  return {
    publishedTopics: new Map(),
    subscribedTopics: new Map(),
    advertisedServices: new Map(),
  };
}

function stringList(value: mixed): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item) => typeof item === "string" && item.length > 0);
}

function replaceNamedIds(target: Map<string, string[]>, entries: mixed, idKey: string) {
  if (!Array.isArray(entries)) {
    return;
  }
  for (const entry of entries) {
    if (!entry || typeof entry.name !== "string" || entry.name.length === 0) {
      continue;
    }
    target.set(entry.name, stringList(entry[idKey]));
  }
}

// Applies a public Foxglove WebSocket connectionGraphUpdate. Topic and service
// entries replace previous publisher, subscriber, or provider lists. Removed
// names drop both sides of a topic and any advertised service.
export function applyConnectionGraphUpdate(state: ConnectionGraphState, update: any): ConnectionGraphState {
  const next: ConnectionGraphState = {
    publishedTopics: new Map(state.publishedTopics),
    subscribedTopics: new Map(state.subscribedTopics),
    advertisedServices: new Map(state.advertisedServices),
  };
  replaceNamedIds(next.publishedTopics, update && update.publishedTopics, "publisherIds");
  replaceNamedIds(next.subscribedTopics, update && update.subscribedTopics, "subscriberIds");
  replaceNamedIds(next.advertisedServices, update && update.advertisedServices, "providerIds");
  const removedTopics = update && Array.isArray(update.removedTopics) ? update.removedTopics : [];
  for (const name of removedTopics) {
    if (typeof name === "string") {
      next.publishedTopics.delete(name);
      next.subscribedTopics.delete(name);
    }
  }
  const removedServices = update && Array.isArray(update.removedServices) ? update.removedServices : [];
  for (const name of removedServices) {
    if (typeof name === "string") {
      next.advertisedServices.delete(name);
    }
  }
  return next;
}

function snapshotEntries(map: Map<string, string[]>, idKey: string): Array<{ name: string, [string]: any }> {
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, ids]) => ({ name, [idKey]: ids.slice().sort() }));
}

export function snapshotConnectionGraph(state: ConnectionGraphState): ConnectionGraphSnapshot {
  return {
    publishedTopics: snapshotEntries(state.publishedTopics, "publisherIds"),
    subscribedTopics: snapshotEntries(state.subscribedTopics, "subscriberIds"),
    advertisedServices: snapshotEntries(state.advertisedServices, "providerIds"),
  };
}

function addId(map: { [string]: string[] }, name: string, id: string) {
  if (!name || !id) {
    return;
  }
  const current = map[name] || [];
  if (!current.includes(id)) {
    current.push(id);
  }
  map[name] = current;
}

// Builds a connection graph snapshot from ROS node details returned by rosapi.
export function connectionGraphFromRosNodes(
  nodes: $ReadOnlyArray<{|
    name: string,
    publishing?: $ReadOnlyArray<string>,
    subscribed?: $ReadOnlyArray<string>,
    subscribing?: $ReadOnlyArray<string>,
    services?: $ReadOnlyArray<string>,
  |}>,
  serviceNames?: $ReadOnlyArray<string>
): ConnectionGraphSnapshot {
  const published: { [string]: string[] } = {};
  const subscribed: { [string]: string[] } = {};
  const services: { [string]: string[] } = {};
  for (const node of nodes) {
    const nodeName = node && node.name;
    if (!nodeName) {
      continue;
    }
    for (const topic of node.publishing || []) {
      addId(published, topic, nodeName);
    }
    for (const topic of node.subscribed || node.subscribing || []) {
      addId(subscribed, topic, nodeName);
    }
    for (const service of node.services || []) {
      addId(services, service, nodeName);
    }
  }
  for (const service of serviceNames || []) {
    if (service && !services[service]) {
      services[service] = [];
    }
  }
  return snapshotConnectionGraph({
    publishedTopics: new Map(Object.keys(published).map((name) => [name, published[name]])),
    subscribedTopics: new Map(Object.keys(subscribed).map((name) => [name, subscribed[name]])),
    advertisedServices: new Map(Object.keys(services).map((name) => [name, services[name]])),
  });
}

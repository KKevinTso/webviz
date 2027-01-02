// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  displayNameForDataSource,
  nameForDataSource,
  type TopicGraphDataSource,
  type TopicGraphOrientation,
  type TopicGroup,
} from "./topicGraphConfig";
import type { ConnectionGraphSnapshot } from "webviz-core/src/players/types";

export type GraphNodeKind = "node" | "topic" | "service";

export type GraphItem = {|
  id: string,
  kind: GraphNodeKind,
  name: string,
  label: string,
  publisherIds: string[],
  subscriberIds: string[],
  providerIds: string[],
|};

export type GraphEdge = {|
  id: string,
  from: string,
  to: string,
|};

export type LaidOutItem = {|
  ...GraphItem,
  x: number,
  y: number,
  width: number,
  height: number,
|};

export type TopicGraphModel = {|
  items: GraphItem[],
  edges: GraphEdge[],
|};

function uniqueSorted(values: $ReadOnlyArray<string>): string[] {
  return Array.from(new Set(values.filter(Boolean))).sort();
}

function topicVisible(group: TopicGroup, publishers: string[], subscribers: string[]): boolean {
  const published = publishers.length > 0;
  const subscribed = subscribers.length > 0;
  if (group === "none") {
    return false;
  }
  if (group === "all") {
    return true;
  }
  if (group === "published") {
    return published;
  }
  if (group === "subscribed") {
    return subscribed;
  }
  if (group === "connected") {
    return published && subscribed;
  }
  if (group === "disconnectedPublished") {
    return published && !subscribed;
  }
  return subscribed && !published;
}

export function buildTopicGraphModel(
  graph: ?ConnectionGraphSnapshot,
  options: {|
    topicGroup: TopicGroup,
    showServices: boolean,
    dataSource: TopicGraphDataSource,
    comparison: boolean,
  |}
): TopicGraphModel {
  const published = new Map<string, string[]>();
  const subscribed = new Map<string, string[]>();
  const services = new Map<string, string[]>();
  const nodeIds = new Set<string>();

  const acceptName = (name: string) => nameForDataSource(name, options.dataSource, options.comparison);
  const acceptId = (id: string) => nameForDataSource(id, options.dataSource, options.comparison);

  for (const topic of (graph && graph.publishedTopics) || []) {
    const name = acceptName(topic.name);
    if (!name) {
      continue;
    }
    const ids = uniqueSorted((topic.publisherIds || []).map(acceptId).filter(Boolean));
    published.set(name, ids);
    ids.forEach((id) => nodeIds.add(id));
  }
  for (const topic of (graph && graph.subscribedTopics) || []) {
    const name = acceptName(topic.name);
    if (!name) {
      continue;
    }
    const ids = uniqueSorted((topic.subscriberIds || []).map(acceptId).filter(Boolean));
    subscribed.set(name, ids);
    ids.forEach((id) => nodeIds.add(id));
  }
  for (const service of (graph && graph.advertisedServices) || []) {
    const name = acceptName(service.name);
    if (!name) {
      continue;
    }
    const ids = uniqueSorted((service.providerIds || []).map(acceptId).filter(Boolean));
    services.set(name, ids);
    ids.forEach((id) => nodeIds.add(id));
  }

  const topicNames = uniqueSorted([...published.keys(), ...subscribed.keys()]);
  const items: GraphItem[] = [];
  const edges: GraphEdge[] = [];

  for (const nodeId of uniqueSorted(Array.from(nodeIds))) {
    items.push({
      id: `node:${nodeId}`,
      kind: "node",
      name: nodeId,
      label: displayNameForDataSource(nodeId, options.dataSource, options.comparison),
      publisherIds: [],
      subscriberIds: [],
      providerIds: [],
    });
  }

  for (const topicName of topicNames) {
    const publisherIds = published.get(topicName) || [];
    const subscriberIds = subscribed.get(topicName) || [];
    if (!topicVisible(options.topicGroup, publisherIds, subscriberIds)) {
      continue;
    }
    const topicId = `topic:${topicName}`;
    items.push({
      id: topicId,
      kind: "topic",
      name: topicName,
      label: displayNameForDataSource(topicName, options.dataSource, options.comparison),
      publisherIds,
      subscriberIds,
      providerIds: [],
    });
    for (const publisherId of publisherIds) {
      edges.push({
        id: `pub:${publisherId}->${topicName}`,
        from: `node:${publisherId}`,
        to: topicId,
      });
    }
    for (const subscriberId of subscriberIds) {
      edges.push({
        id: `sub:${topicName}->${subscriberId}`,
        from: topicId,
        to: `node:${subscriberId}`,
      });
    }
  }

  if (options.showServices) {
    for (const serviceName of uniqueSorted(Array.from(services.keys()))) {
      const providerIds = services.get(serviceName) || [];
      const serviceId = `service:${serviceName}`;
      items.push({
        id: serviceId,
        kind: "service",
        name: serviceName,
        label: displayNameForDataSource(serviceName, options.dataSource, options.comparison),
        publisherIds: [],
        subscriberIds: [],
        providerIds,
      });
      for (const providerId of providerIds) {
        edges.push({
          id: `svc:${providerId}->${serviceName}`,
          from: `node:${providerId}`,
          to: serviceId,
        });
      }
    }
  }

  const visibleIds = new Set(items.map((item) => item.id));
  return {
    items,
    edges: edges.filter((edge) => visibleIds.has(edge.from) && visibleIds.has(edge.to)),
  };
}

function itemSize(item: GraphItem): {| width: number, height: number |} {
  const width = Math.max(96, Math.min(280, item.label.length * 7.2 + 24));
  return { width, height: 28 };
}

function assignRanks(items: GraphItem[], edges: GraphEdge[]): Map<string, number> {
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  items.forEach((item) => {
    incoming.set(item.id, []);
    outgoing.set(item.id, []);
  });
  edges.forEach((edge) => {
    if (incoming.has(edge.to) && outgoing.has(edge.from)) {
      incoming.get(edge.to).push(edge.from);
      outgoing.get(edge.from).push(edge.to);
    }
  });
  const ranks = new Map<string, number>();
  const roots = items.filter((item) => (incoming.get(item.id) || []).length === 0).map((item) => item.id);
  const queue = roots.length > 0 ? roots.slice() : items.map((item) => item.id);
  queue.forEach((id) => ranks.set(id, 0));
  let index = 0;
  while (index < queue.length) {
    const id = queue[index++];
    const rank = ranks.get(id) || 0;
    for (const next of outgoing.get(id) || []) {
      const nextRank = Math.max(ranks.get(next) || 0, rank + 1);
      if (!ranks.has(next) || nextRank > (ranks.get(next) || 0)) {
        ranks.set(next, nextRank);
        queue.push(next);
      }
    }
  }
  items.forEach((item) => {
    if (!ranks.has(item.id)) {
      ranks.set(item.id, item.kind === "service" ? 1 : 0);
    }
  });
  return ranks;
}

export function layoutTopicGraph(
  model: TopicGraphModel,
  orientation: TopicGraphOrientation,
  offsets: { [string]: { x: number, y: number } } = {}
): LaidOutItem[] {
  const ranks = assignRanks(model.items, model.edges);
  const byRank = new Map<number, GraphItem[]>();
  model.items.forEach((item) => {
    const rank = ranks.get(item.id) || 0;
    const list = byRank.get(rank) || [];
    list.push(item);
    byRank.set(rank, list);
  });
  const rankIds = Array.from(byRank.keys()).sort((a, b) => a - b);
  const laidOut: LaidOutItem[] = [];
  const gap = 36;
  const rankGap = 72;
  rankIds.forEach((rank, rankIndex) => {
    const row = (byRank.get(rank) || []).slice().sort((a, b) => a.label.localeCompare(b.label));
    const sizes = row.map(itemSize);
    const total =
      sizes.reduce((sum, size) => sum + (orientation === "vertical" ? size.width : size.height), 0) +
      gap * Math.max(0, row.length - 1);
    let cursor = -total / 2;
    row.forEach((item, itemIndex) => {
      const size = sizes[itemIndex];
      const offset = offsets[item.id] || { x: 0, y: 0 };
      const along = cursor;
      cursor += (orientation === "vertical" ? size.width : size.height) + gap;
      const x = (orientation === "vertical" ? along : rankIndex * (280 + rankGap)) + offset.x;
      const y = (orientation === "vertical" ? rankIndex * rankGap : along) + offset.y;
      laidOut.push({
        ...item,
        x,
        y,
        width: size.width,
        height: size.height,
      });
    });
  });
  return laidOut;
}

export function graphBounds(
  items: $ReadOnlyArray<LaidOutItem>
): {|
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
|} {
  if (items.length === 0) {
    return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  items.forEach((item) => {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.width);
    maxY = Math.max(maxY, item.y + item.height);
  });
  return { minX, minY, maxX, maxY };
}

export function fitTransform(
  items: $ReadOnlyArray<LaidOutItem>,
  viewport: {| width: number, height: number |},
  padding: number = 32
): {| x: number, y: number, scale: number |} {
  const bounds = graphBounds(items);
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(
    1.6,
    Math.max(0.15, Math.min((viewport.width - padding * 2) / width, (viewport.height - padding * 2) / height))
  );
  return {
    scale,
    x: viewport.width / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
    y: viewport.height / 2 - ((bounds.minY + bounds.maxY) / 2) * scale,
  };
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";
import { type Time } from "rosbag";

import { TimeUtil } from "rosbag";

import { collectMeshUrls, convertTopicMessage } from "./sceneConvert";
import { CAMERA_INFO_DATATYPES, isFoxglove3dDatatype, MARKER_DATATYPES } from "./datatypes";
import { loadDracoDecoder } from "./compressedPointCloud";
import { parseMessage } from "./parseMessage";
import { synchronizeTopics } from "./sync";
import { loadMeshUrl, type LoadedMesh } from "webviz-core/src/panels/ImageView/meshLoad";
import { resolvedAssetUrl } from "webviz-core/src/panels/ThreeDimensionalViz/packageUrl";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import useLatestTopicMessages from "webviz-core/src/panels/ThreeDimensionalViz/useLatestTopicMessages";
import useBlocksByTopicWithFallback from "webviz-core/src/PanelAPI/useBlocksByTopicWithFallback";
import type { Topic } from "webviz-core/src/players/types";

export function extra3dTopics(topics: Topic[], hiddenTopics: { [string]: boolean } = {}): string[] {
  return topics.filter((topic) => isFoxglove3dDatatype(topic.datatype) && !hiddenTopics[topic.name]).map((topic) => topic.name);
}

export function markerMeshTopics(topics: Topic[]): string[] {
  return topics.filter((topic) => MARKER_DATATYPES.has(topic.datatype)).map((topic) => topic.name);
}

export default function useFoxglove3dScene({
  topics,
  currentTime,
  transforms,
  rootTf,
  hiddenTopics,
  meshUpAxis,
  ignoreColladaUpAxis,
  syncTimestamps,
  topicSync,
  extraMeshUrls,
  labelScale,
}: {
  topics: Topic[],
  currentTime: Time,
  transforms: Transforms,
  rootTf: ?string,
  hiddenTopics: { [string]: boolean },
  meshUpAxis: "y" | "z",
  ignoreColladaUpAxis: boolean,
  syncTimestamps: boolean,
  topicSync: { [string]: boolean },
  extraMeshUrls: string[],
  labelScale?: number,
}): {|
  markers: any[],
  errors: string[],
  status: string,
  meshes: { [string]: LoadedMesh },
  subscribeTopics: string[],
  syncStatus: string,
  cameraInfo: any,
|} {
  const subscribeTopics = React.useMemo(
    () => [
      ...new Set([
        ...extra3dTopics(topics, hiddenTopics),
        ...markerMeshTopics(topics).filter((topic) => !hiddenTopics[topic]),
      ]),
    ],
    [hiddenTopics, topics]
  );
  const latest = useLatestTopicMessages(subscribeTopics, currentTime);
  const syncTopicNames = React.useMemo(
    () => (syncTimestamps ? subscribeTopics.filter((topic) => topicSync[topic]) : []),
    [subscribeTopics, syncTimestamps, topicSync]
  );
  const blocks = useBlocksByTopicWithFallback(syncTopicNames);
  const [meshes, setMeshes] = React.useState<{ [string]: LoadedMesh }>({});
  const [dracoReady, setDracoReady] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    loadDracoDecoder()
      .then(() => {
        if (!cancelled) {
          setDracoReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDracoReady(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const latestItems = React.useMemo(() => {
    return subscribeTopics
      .map((topic) => {
        const item = latest[topic] && latest[topic][0];
        const datatype = (topics.find((entry) => entry.name === topic) || {}).datatype || (item && item.datatype) || "";
        return item ? { topic, datatype, message: item.message } : null;
      })
      .filter(Boolean);
  }, [latest, subscribeTopics, topics]);

  const meshUrls = React.useMemo(() => {
    const urls = new Set(extraMeshUrls.map((url) => resolvedAssetUrl(url)));
    collectMeshUrls(latestItems).forEach((url) => urls.add(url));
    return [...urls].filter(Boolean);
  }, [extraMeshUrls, latestItems]);

  React.useEffect(() => {
    let cancelled = false;
    meshUrls.forEach((url) => {
      if (meshes[url]) {
        return;
      }
      loadMeshUrl(url, url)
        .then((mesh) => {
          if (!cancelled) {
            setMeshes((current) => ({ ...current, [url]: mesh }));
          }
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [meshUrls, meshes]);

  const syncState = React.useMemo(() => {
    if (!syncTimestamps || syncTopicNames.length < 2) {
      return { matched: null, waiting: false, stamps: {} };
    }
    const messagesByTopic = {};
    for (const topic of syncTopicNames) {
      messagesByTopic[topic] = [];
    }
    for (const block of blocks) {
      for (const topic of syncTopicNames) {
        for (const message of block[topic] || []) {
          if (
            message.receiveTime &&
            TimeUtil.isGreaterThan(message.receiveTime, currentTime)
          ) {
            continue;
          }
          messagesByTopic[topic].push(message);
        }
      }
    }
    return synchronizeTopics(syncTopicNames, messagesByTopic, currentTime);
  }, [blocks, currentTime, syncTopicNames, syncTimestamps]);

  const cameraInfo = React.useMemo(() => {
    const infoTopic = topics.find((topic) => CAMERA_INFO_DATATYPES.has(topic.datatype));
    if (!infoTopic) {
      return null;
    }
    const item = latest[infoTopic.name] && latest[infoTopic.name][0];
    return item ? parseMessage(item.message) : null;
  }, [latest, topics]);

  return React.useMemo(() => {
    if (!rootTf) {
      return {
        markers: [],
        errors: [],
        status: "",
        meshes,
        subscribeTopics,
        syncStatus: "",
        cameraInfo,
      };
    }
    const markers = [];
    const errors = [];
    const statuses = [];
    const waiting =
      syncTimestamps && syncTopicNames.length >= 2 && (syncState.waiting || !syncState.matched);
    for (const item of latestItems) {
      if (hiddenTopics[item.topic]) {
        continue;
      }
      if (waiting && topicSync[item.topic]) {
        continue;
      }
      const source =
        syncState.matched && topicSync[item.topic] && syncState.matched[item.topic]
          ? syncState.matched[item.topic]
          : item;
      const converted = convertTopicMessage({
        topic: item.topic,
        datatype: item.datatype,
        message: source.message,
        transforms,
        rootTf,
        meshes,
        meshUpAxis,
        ignoreColladaUpAxis,
        cameraInfo,
        imageDistance: 2,
        labelScale: labelScale == null ? 1 : labelScale,
      });
      markers.push(...converted.markers);
      errors.push(...converted.errors);
      if (converted.status) {
        statuses.push(converted.status);
      }
    }
    const stampText = Object.keys(syncState.stamps)
      .map((topic) => {
        const stamp = syncState.stamps[topic];
        return `${topic}=${stamp ? `${stamp.sec}.${String(stamp.nsec).padStart(9, "0")}` : "none"}`;
      })
      .join(" ");
    const syncStatus = waiting
      ? `Waiting for timestamp alignment. ${stampText}`
      : syncTimestamps && syncTopicNames.length >= 2
      ? `Timestamps aligned. ${stampText}`
      : "";
    if (!dracoReady && latestItems.some((item) => String(item.datatype).includes("CompressedPointCloud"))) {
      errors.push("Draco decoder is still loading");
    }
    return {
      markers,
      errors,
      status: statuses.join(" · "),
      meshes,
      subscribeTopics,
      syncStatus,
      cameraInfo,
    };
  }, [
    cameraInfo,
    dracoReady,
    hiddenTopics,
    ignoreColladaUpAxis,
    labelScale,
    latestItems,
    meshUpAxis,
    meshes,
    rootTf,
    subscribeTopics,
    syncState,
    syncTimestamps,
    syncTopicNames.length,
    topicSync,
    transforms,
  ]);
}

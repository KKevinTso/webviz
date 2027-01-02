// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";
import { TimeUtil, type Time } from "rosbag";

import { loadDracoDecoder } from "./compressedPointCloud";
import {
  CAMERA_INFO_DATATYPES,
  isFoxglove3dDatatype,
  MARKER_DATATYPES,
  OCCUPANCY_DATATYPES,
  OCCUPANCY_UPDATE_DATATYPES,
  VIDEO_DATATYPES,
} from "./datatypes";
import { bytesOf, parseMessage } from "./parseMessage";
import { collectMeshUrls, convertTopicMessage } from "./sceneConvert";
import { synchronizeTopics } from "./sync";
import useBlocksByTopicWithFallback from "webviz-core/src/PanelAPI/useBlocksByTopicWithFallback";
import VideoFrameDecoder from "webviz-core/src/panels/ImageView/decodeVideo";
import { loadMeshUrl, type LoadedMesh } from "webviz-core/src/panels/ImageView/meshLoad";
import { resolvedAssetUrl } from "webviz-core/src/panels/ThreeDimensionalViz/packageUrl";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import useLatestTopicMessages from "webviz-core/src/panels/ThreeDimensionalViz/useLatestTopicMessages";
import type { Topic } from "webviz-core/src/players/types";

export function extra3dTopics(topics: Topic[], hiddenTopics: { [string]: boolean } = {}): string[] {
  return topics
    .filter((topic) => isFoxglove3dDatatype(topic.datatype) && !hiddenTopics[topic.name])
    .map((topic) => topic.name);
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
  imageRenderMode,
  projectionFrame,
  imageDistance,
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
  imageRenderMode?: string,
  projectionFrame?: string,
  imageDistance?: number,
}): {|
  markers: any[],
  errors: string[],
  status: string,
  meshes: { [string]: LoadedMesh },
  meshErrors: { [string]: string },
  subscribeTopics: string[],
  syncStatus: string,
  cameraInfo: any,
|} {
  const subscribeTopics = React.useMemo(
    () => [
      ...new Set([
        ...extra3dTopics(topics, hiddenTopics),
        ...markerMeshTopics(topics).filter((topic) => !hiddenTopics[topic]),
        ...topics
          .filter((topic) => !hiddenTopics[topic.name] && OCCUPANCY_DATATYPES.has(topic.datatype))
          .map((topic) => `${topic.name}_updates`)
          .filter((name) => topics.some((topic) => topic.name === name)),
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
  const [meshErrors, setMeshErrors] = React.useState<{ [string]: string }>({});
  const [dracoReady, setDracoReady] = React.useState(false);
  const [videoFrames, setVideoFrames] = React.useState<{ [string]: any }>({});
  const videoDecoderRef = React.useRef(null);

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
      // A failed URL must not be retried on every live frame. The catch below
      // writes meshErrors, and retrying a cached rejection would setState in a loop.
      if (meshes[url] || meshErrors[url]) {
        return;
      }
      loadMeshUrl(url, url)
        .then((mesh) => {
          if (!cancelled) {
            setMeshes((current) => ({ ...current, [url]: mesh }));
            setMeshErrors((current) => {
              if (!current[url]) {
                return current;
              }
              const next = { ...current };
              delete next[url];
              return next;
            });
          }
        })
        .catch((error) => {
          if (!cancelled) {
            const message = error.message || String(error);
            setMeshErrors((current) => (current[url] === message ? current : { ...current, [url]: message }));
          }
        });
    });
    return () => {
      cancelled = true;
    };
  }, [meshUrls, meshes, meshErrors]);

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
          if (message.receiveTime && TimeUtil.isGreaterThan(message.receiveTime, currentTime)) {
            continue;
          }
          messagesByTopic[topic].push(message);
        }
      }
    }
    return synchronizeTopics(syncTopicNames, messagesByTopic, currentTime);
  }, [blocks, currentTime, syncTopicNames, syncTimestamps]);

  React.useEffect(() => {
    let cancelled = false;
    const videoItems = latestItems.filter((item) => VIDEO_DATATYPES.has(item.datatype));
    if (!videoItems.length) {
      return undefined;
    }
    if (!videoDecoderRef.current) {
      videoDecoderRef.current = new VideoFrameDecoder();
    }
    (async () => {
      for (const item of videoItems) {
        const parsed = parseMessage(item.message);
        try {
          const bitmap = await videoDecoderRef.current.decode(parsed.format || "h264", bytesOf(parsed.data), 0);
          if (!bitmap || cancelled) {
            continue;
          }
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext("2d");
          if (!context) {
            continue;
          }
          context.drawImage(bitmap, 0, 0);
          const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height);
          if (!cancelled) {
            setVideoFrames((current) => ({
              ...current,
              [item.topic]: {
                header: parsed.header || { frame_id: parsed.frame_id, stamp: parsed.timestamp },
                frame_id: parsed.frame_id,
                width: bitmap.width,
                height: bitmap.height,
                encoding: "rgb8",
                data: pixels.data.filter((_, index) => index % 4 !== 3),
              },
            }));
          }
        } catch (error) {
          if (!cancelled) {
            setVideoFrames((current) => ({
              ...current,
              [item.topic]: {
                decodeError: (error && error.message) || videoDecoderRef.current.lastError || "Video decode failed",
              },
            }));
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [latestItems]);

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
        meshErrors,
        subscribeTopics,
        syncStatus: "",
        cameraInfo,
      };
    }
    const markers = [];
    const errors = [];
    const statuses = [];
    const waiting = syncTimestamps && syncTopicNames.length >= 2 && (syncState.waiting || !syncState.matched);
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
      const updates = latestItems
        .filter((entry) => OCCUPANCY_UPDATE_DATATYPES.has(entry.datatype) && entry.topic === `${item.topic}_updates`)
        .map((entry) => parseMessage(entry.message));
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
        imageDistance: imageDistance == null ? 2 : imageDistance,
        labelScale: labelScale == null ? 1 : labelScale,
        imageRenderMode,
        projectionFrame,
        occupancyUpdates: updates,
        decodedImage: videoFrames[item.topic],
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
      meshErrors,
      subscribeTopics,
      syncStatus,
      cameraInfo,
    };
  }, [
    cameraInfo,
    dracoReady,
    hiddenTopics,
    imageDistance,
    imageRenderMode,
    projectionFrame,
    videoFrames,
    ignoreColladaUpAxis,
    labelScale,
    latestItems,
    meshUpAxis,
    meshes,
    meshErrors,
    rootTf,
    subscribeTopics,
    syncState,
    syncTimestamps,
    syncTopicNames.length,
    topicSync,
    transforms,
  ]);
}

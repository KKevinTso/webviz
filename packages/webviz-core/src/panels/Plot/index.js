// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { compact, uniq } from "lodash";
import React, { useEffect, useCallback, useMemo, useRef, useState } from "react";
import { hot } from "react-hot-loader/root";
import { type Time, TimeUtil } from "rosbag";

import helpContent from "./index.help.md";
import Flex from "webviz-core/src/components/Flex";
import { getTopicsFromPaths } from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import { useDecodeMessagePathsForMessagesByTopic } from "webviz-core/src/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import { useBlocksByTopic, useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import type { BasePlotPath, PlotPath } from "webviz-core/src/panels/Plot/internalTypes";
import PlotChart, { getDatasetsAndTooltips } from "webviz-core/src/panels/Plot/PlotChart";
import PlotLegend from "webviz-core/src/panels/Plot/PlotLegend";
import PlotMenu, { downloadCsvFile } from "webviz-core/src/panels/Plot/PlotMenu";
import {
  getBlockItemsByPath,
  getPlotDataByPath,
  mergePlotItemsByPath,
} from "webviz-core/src/panels/Plot/plotRangeData";
import { readDroppedFieldPath } from "webviz-core/src/panels/RawMessages/rawMessagesDrag";
import type { PanelConfig } from "webviz-core/src/types/panels";
import { useShallowMemo, useGetCurrentValue } from "webviz-core/src/util/hooks";
import { fromSec, subtractTimes, toSec } from "webviz-core/src/util/time";

export const plotableRosTypes = [
  "bool",
  "int8",
  "uint8",
  "int16",
  "uint16",
  "int32",
  "uint32",
  "int64",
  "uint64",
  "float32",
  "float64",
  "time",
  "duration",
  "string",
  "json",
  // We plot the length of arrays.
  "array",
];

// X-axis values:
export type PlotXAxisVal =
  | "timestamp" // Message playback time. Preloaded.
  | "index" // Message-path value index. One "current" message at playback time.
  | "custom" // Message path data. Preloaded.
  | "currentCustom"; // Message path data. One "current" message at playback time.

export type PlotConfig = {
  paths: PlotPath[],
  minYValue: string,
  maxYValue: string,
  showLegend: boolean,
  xAxisVal: PlotXAxisVal,
  xAxisPath?: BasePlotPath,
  followingViewWidth?: string,
};

export function openSiblingPlotPanel(
  openSiblingPanel: (string, cb: (PanelConfig) => PanelConfig) => void,
  topicName: string
) {
  openSiblingPanel(
    "Plot",
    (config: PlotConfig) =>
      ({
        ...config,
        paths: uniq(
          config.paths
            .concat([{ value: topicName, enabled: true, timestampMethod: "receiveTime" }])
            .filter(({ value }) => value)
        ),
      }: PlotConfig)
  );
}

type Props = {
  config: PlotConfig,
  saveConfig: ($Shape<PlotConfig>) => void,
};

const ZERO_TIME = { sec: 0, nsec: 0 };

function Plot(props: Props) {
  const { saveConfig, config } = props;
  const { followingViewWidth, paths: yAxisPaths, minYValue, maxYValue, showLegend, xAxisVal, xAxisPath } = config;
  // Note that the below values are refs since they are only used in callbacks and are not rendered anywhere.
  const currentMinY = useRef(null);
  const currentMaxY = useRef(null);
  const currentViewWidth = useRef(null);

  const saveCurrentView = useCallback((minY: number, maxY: number, width: ?number) => {
    currentMinY.current = minY;
    currentMaxY.current = maxY;
    currentViewWidth.current = width;
  }, []);

  const setWidth = useCallback(
    () =>
      saveConfig({
        followingViewWidth: currentViewWidth.current != null ? currentViewWidth.current.toString() : "",
      }),
    [saveConfig]
  );

  const setMinMax = useCallback(
    () =>
      saveConfig({
        minYValue: currentMinY.current != null ? currentMinY.current.toString() : "",
        maxYValue: currentMaxY.current != null ? currentMaxY.current.toString() : "",
      }),
    [currentMaxY, currentMinY, saveConfig]
  );

  useEffect(() => {
    if (!yAxisPaths.length) {
      saveConfig({ paths: [{ value: "", enabled: true, timestampMethod: "receiveTime" }] });
    }
  });

  const showSingleCurrentMessage = xAxisVal === "currentCustom" || xAxisVal === "index";
  const historySize = showSingleCurrentMessage ? 1 : Infinity;

  const allPaths = yAxisPaths.map(({ value }) => value).concat(compact([xAxisPath?.value]));
  const memoizedPaths: string[] = useShallowMemo<string[]>(allPaths);
  const subscribeTopics = useMemo(() => getTopicsFromPaths(memoizedPaths), [memoizedPaths]);
  const messagesByTopic = useMessagesByTopic({
    topics: subscribeTopics,
    historySize,
    // This subscription is used for two purposes:
    //  1. A fallback for preloading when blocks are not available (nodes, websocket.)
    //  2. Playback-synced plotting of index/custom data.
    preloadingFallback: !showSingleCurrentMessage,
    format: "bobjects",
  });

  const decodeMessagePathsForMessagesByTopic = useDecodeMessagePathsForMessagesByTopic(memoizedPaths);

  const streamedItemsByPath = useMemo(() => getPlotDataByPath(decodeMessagePathsForMessagesByTopic(messagesByTopic)), [
    decodeMessagePathsForMessagesByTopic,
    messagesByTopic,
  ]);

  const blocks = useBlocksByTopic(subscribeTopics);
  const blockItemsByPath = useMemo(
    () => (showSingleCurrentMessage ? {} : getBlockItemsByPath(decodeMessagePathsForMessagesByTopic, blocks)),
    [showSingleCurrentMessage, decodeMessagePathsForMessagesByTopic, blocks]
  );
  const { startTime } = useDataSourceInfo();

  const mergedItems = useMemo(() => mergePlotItemsByPath(streamedItemsByPath, blockItemsByPath), [
    streamedItemsByPath,
    blockItemsByPath,
  ]);

  // Don't filter out disabled paths when passing into getDatasetsAndTooltips, because we still want
  // easy access to the history when turning the disabled paths back on.
  const { datasets, tooltips, pathsWithMismatchedDataLengths } = useMemo(
    // TODO(steel): This memoization isn't quite ideal: getDatasetsAndTooltips is a bit expensive
    // with lots of preloaded data, and when we preload a new block we re-generate the datasets for
    // the whole timeline. We should try to use block memoization here.
    () => getDatasetsAndTooltips(yAxisPaths, mergedItems, startTime || ZERO_TIME, xAxisVal, xAxisPath),
    [yAxisPaths, mergedItems, startTime, xAxisVal, xAxisPath]
  );

  const { currentTime, endTime, seekPlayback: seek } = useMessagePipeline(
    useCallback(
      ({ seekPlayback, playerState: { activeData } }) => ({
        currentTime: activeData?.currentTime,
        endTime: activeData?.endTime,
        seekPlayback,
      }),
      []
    )
  );
  // Min/max x-values and playback position indicator are only used for preloaded plots. In non-
  // preloaded plots min x-value is always the last seek time, and the max x-value is the current
  // playback time.
  const timeToXValueForPreloading = (t: ?Time): ?number => {
    if (xAxisVal === "timestamp" && t && startTime) {
      return toSec(subtractTimes(t, startTime));
    }
  };
  const preloadingDisplayTime = timeToXValueForPreloading(currentTime);
  const preloadingStartTime = timeToXValueForPreloading(startTime); // zero or undefined
  const preloadingEndTime = timeToXValueForPreloading(endTime);
  const hasPreloadingDisplayTime = preloadingDisplayTime != null;
  const defaultView = useMemo(() => {
    if (hasPreloadingDisplayTime) {
      if (followingViewWidth != null && parseFloat(followingViewWidth) > 0) {
        // Will be ignored in TimeBasedChart for non-preloading plots and non-timestamp plots.
        return { type: "following", width: parseFloat(followingViewWidth) };
      } else if (preloadingStartTime != null && preloadingEndTime != null) {
        return { type: "fixed", minXValue: preloadingStartTime, maxXValue: preloadingEndTime };
      }
    }
    return undefined;
  }, [followingViewWidth, hasPreloadingDisplayTime, preloadingEndTime, preloadingStartTime]);

  const onClick = useCallback((_, __, { X_AXIS_ID: seekSeconds }) => {
    if (!startTime || seekSeconds == null || !seek || xAxisVal !== "timestamp") {
      return;
    }
    // The player validates and clamps the time.
    const seekTime = TimeUtil.add(startTime, fromSec(seekSeconds));
    seek(seekTime);
  }, [seek, startTime, xAxisVal]);

  // We want to avoid rerendering the plot menu every frame, but datasets and tooltips change frequently.
  const getDatasets = useGetCurrentValue(datasets);
  const getTooltips = useGetCurrentValue(tooltips);

  const plotMenu = useMemo(
    () => (
      <PlotMenu
        displayWidth={followingViewWidth || ""}
        minYValue={minYValue}
        maxYValue={maxYValue}
        saveConfig={saveConfig}
        setMinMax={setMinMax}
        setWidth={setWidth}
        xAxisVal={xAxisVal}
        getDatasets={getDatasets}
        getTooltips={getTooltips}
      />
    ),
    [followingViewWidth, minYValue, maxYValue, saveConfig, setMinMax, setWidth, xAxisVal, getDatasets, getTooltips]
  );

  const onContextMenu = useCallback((event) => {
    event.preventDefault();
    downloadCsvFile(datasets, tooltips, xAxisVal);
  }, [datasets, tooltips, xAxisVal]);

  const [dragOver, setDragOver] = useState(false);

  return (
    <div
      data-test="plot-panel"
      data-drag-over={dragOver ? "true" : "false"}
      onContextMenu={onContextMenu}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDragOver(false);
        const dropped = readDroppedFieldPath(event.dataTransfer);
        if (!dropped) {
          return;
        }
        saveConfig({
          paths: uniq(
            yAxisPaths
              .concat([{ value: dropped, enabled: true, timestampMethod: "receiveTime" }])
              .filter(({ value }) => value)
          ),
        });
      }}
      style={{ display: "flex", flex: "1 1 auto", minHeight: 0 }}>
      <Flex col clip center style={{ position: "relative" }}>
        <PanelToolbar helpContent={helpContent} floating menuContent={plotMenu} />
        <PlotChart
          paths={yAxisPaths}
          minYValue={parseFloat(minYValue)}
          maxYValue={parseFloat(maxYValue)}
          saveCurrentView={saveCurrentView}
          datasets={datasets}
          tooltips={tooltips}
          xAxisVal={xAxisVal}
          currentTime={preloadingDisplayTime}
          onClick={onClick}
          defaultView={defaultView}
        />
        <PlotLegend
          paths={yAxisPaths}
          saveConfig={saveConfig}
          showLegend={showLegend}
          xAxisVal={xAxisVal}
          xAxisPath={xAxisPath}
          pathsWithMismatchedDataLengths={pathsWithMismatchedDataLengths}
        />
      </Flex>
    </div>
  );
}
Plot.panelType = "Plot";
Plot.defaultConfig = {
  paths: [{ value: "", enabled: true, timestampMethod: "receiveTime" }],
  minYValue: "",
  maxYValue: "",
  showLegend: true,
  xAxisVal: "timestamp",
};
Plot.shortcuts = [
  { description: "Reset", keys: ["double click"] },
  { description: "Pan", keys: ["drag"] },
  { description: "Zoom", keys: ["scroll horizontally"] },
  { description: "Zoom vertically", keys: ["v" + "scroll"] },
  { description: "Zoom both vertically and horizontally", keys: ["b" + "scroll"] },
  { description: "Zoom to percentage (10% - 100%)", keys: ["⌘", "1|2|...|9|0"] },
];

export default hot(Panel<PlotConfig>(Plot));

// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { uniq } from "lodash";
import React, { useCallback, useMemo } from "react";
import { hot } from "react-hot-loader/root";
import { TimeUtil } from "rosbag";
import styled, { css } from "styled-components";
import tinycolor from "tinycolor2";

import { buildStateTransitionData } from "./buildStateTransitionData";
import helpContent from "./index.help.md";
import Button from "webviz-core/src/components/Button";
import Dimensions from "webviz-core/src/components/Dimensions";
import MessagePathInput from "webviz-core/src/components/MessagePathSyntax/MessagePathInput";
import { getTopicsFromPaths } from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import { useDecodeMessagePathsForMessagesByTopic } from "webviz-core/src/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import TimeBasedChart from "webviz-core/src/components/TimeBasedChart";
import { useBlocksByTopic, useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import {
  getBlockItemsByPath,
  getPlotDataByPath,
  mergePlotItemsByPath,
} from "webviz-core/src/panels/Plot/plotRangeData";
import mixins from "webviz-core/src/styles/mixins.module.scss";
import type { PanelConfig } from "webviz-core/src/types/panels";
import { useShallowMemo } from "webviz-core/src/util/hooks";
import { colors } from "webviz-core/src/util/sharedStyleConstants";
import type { TimestampMethod } from "webviz-core/src/util/time";
import { fromSec, subtractTimes, toSec } from "webviz-core/src/util/time";

export const transitionableRosTypes = [
  "bool",
  "int8",
  "uint8",
  "int16",
  "uint16",
  "int32",
  "uint32",
  "int64",
  "uint64",
  "string",
  "json",
];

const SRoot = styled.div`
  display: flex;
  flex-grow: 1;
  z-index: 0; // create new stacking context
  overflow: hidden;
`;

const SAddButton = styled.div`
  position: absolute;
  top: 30px;
  right: 5px;
  opacity: ${({ show }) => (show ? 1 : 0)};
  transition: opacity 0.1s ease-in-out;
  z-index: 1;
`;

const SChartContainerOuter = styled.div`
  width: 100%;
  flex-grow: 1;
  overflow-x: hidden;
  overflow-y: auto;
`;

const SChartContainerInner = styled.div`
  position: relative;
  margin-top: 10px;
`;

const inputColor = tinycolor(colors.DARK3)
  .setAlpha(0.7)
  .toHexString();
const inputColorBright = tinycolor(colors.DARK3)
  .lighten(8)
  .toHexString();
const inputLeft = 20;
const SInputContainer = styled.div`
  display: flex;
  position: absolute;
  padding-left: ${inputLeft}px;
  margin-top: -2px;
  height: 20px;
  padding-right: 4px;
  max-width: calc(100% - ${inputLeft}px);
  min-width: min(100%, 150px); // Don't let it get too small.
  overflow: hidden;
  line-height: 20px;

  &:hover {
    background: ${inputColor};
  }

  // Move over the first input on hover for the toolbar.
  ${({ shrink }) =>
    shrink &&
    css`
      max-width: calc(100% - 150px);
    `}
`;

const SInputDelete = styled.div`
  display: none;
  position: absolute;
  left: ${inputLeft}px;
  transform: translateX(-100%);
  user-select: none;
  height: 20px;
  line-height: 20px;
  padding: 0 6px;
  background: ${inputColor};
  cursor: pointer;

  &:hover {
    background ${inputColorBright};
  }

  ${SInputContainer}:hover & {
    display: block;
  }
`;

const yAxes = [
  {
    ticks: {
      fontFamily: mixins.monospaceFont,
      fontSize: 10,
      fontColor: "#eee",
      maxRotation: 0,
    },
    type: "category",
    offset: true,
  },
];

const plugins = {
  datalabels: {
    anchor: "center",
    align: -45,
    offset: 6,
    clip: true,
    font: {
      family: "'Inter UI', -apple-system, sans-serif",
      size: 10,
      weight: "bold",
    },
  },
  multicolorLineYOffset: 6,
};

const scaleOptions = {
  // Hide all y-axis ticks since each bar on the y-axis is just a separate path.
  yAxisTicks: "hide",
};

const ZERO_TIME = { sec: 0, nsec: 0 };

export type StateTransitionPath = { value: string, timestampMethod: TimestampMethod };
export type StateTransitionConfig = { paths: StateTransitionPath[] };

export function openSiblingStateTransitionsPanel(
  openSiblingPanel: (string, cb: (PanelConfig) => PanelConfig) => void,
  topicName: string
) {
  openSiblingPanel("StateTransitions", (config: StateTransitionConfig) => {
    return ({
      ...config,
      paths: uniq(config.paths.concat([{ value: topicName, enabled: true, timestampMethod: "receiveTime" }])),
    }: StateTransitionConfig);
  });
}

type Props = {
  config: StateTransitionConfig,
  saveConfig: ($Shape<StateTransitionConfig>) => void,
  isHovered: boolean,
};

const StateTransitions = (props: Props) => {
  const { config, saveConfig, isHovered } = props;
  const { paths } = config;
  const onlyTopicsHeight = paths.length * 55;
  const heightPerTopic = paths.length ? onlyTopicsHeight / paths.length : 55;
  const xAxisHeight = 30;
  const height = Math.max(80, onlyTopicsHeight + xAxisHeight);

  const onInputChange = useCallback((value: string, index: ?number) => {
    if (index == null) {
      throw new Error("index not set");
    }
    const newPaths = config.paths.slice();
    newPaths[index] = { ...newPaths[index], value: value.trim() };
    saveConfig({ paths: newPaths });
  }, [config.paths, saveConfig]);

  const onInputTimestampMethodChange = useCallback((value: TimestampMethod, index: ?number) => {
    if (index == null) {
      throw new Error("index not set");
    }
    const newPaths = config.paths.slice();
    newPaths[index] = { ...newPaths[index], timestampMethod: value };
    saveConfig({ paths: newPaths });
  }, [config.paths, saveConfig]);

  const pathValues = useMemo(() => paths.map(({ value }) => value), [paths]);
  const memoizedPaths: string[] = useShallowMemo<string[]>(pathValues);
  const subscribeTopics = useMemo(() => getTopicsFromPaths(memoizedPaths), [memoizedPaths]);
  const messagesByTopic = useMessagesByTopic({
    topics: subscribeTopics,
    historySize: Infinity,
    preloadingFallback: true,
    format: "bobjects",
  });
  const decodeMessagePathsForMessagesByTopic = useDecodeMessagePathsForMessagesByTopic(memoizedPaths);
  const streamedItemsByPath = useMemo(() => getPlotDataByPath(decodeMessagePathsForMessagesByTopic(messagesByTopic)), [
    decodeMessagePathsForMessagesByTopic,
    messagesByTopic,
  ]);
  const blocks = useBlocksByTopic(subscribeTopics);
  const blockItemsByPath = useMemo(() => getBlockItemsByPath(decodeMessagePathsForMessagesByTopic, blocks), [
    decodeMessagePathsForMessagesByTopic,
    blocks,
  ]);
  const mergedItems = useMemo(() => mergePlotItemsByPath(streamedItemsByPath, blockItemsByPath), [
    streamedItemsByPath,
    blockItemsByPath,
  ]);

  const { startTime } = useDataSourceInfo();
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

  const resolvedStartTime = startTime || ZERO_TIME;
  const endTimeSeconds = endTime && startTime ? toSec(subtractTimes(endTime, startTime)) : undefined;
  const { data, tooltips } = useMemo(
    () => buildStateTransitionData(paths, mergedItems, resolvedStartTime, endTimeSeconds),
    [paths, mergedItems, resolvedStartTime, endTimeSeconds]
  );

  const currentTimeSeconds = currentTime && startTime ? toSec(subtractTimes(currentTime, startTime)) : undefined;
  const defaultView = useMemo(() => {
    if (endTimeSeconds != null) {
      return { type: "fixed", minXValue: 0, maxXValue: endTimeSeconds };
    }
    return undefined;
  }, [endTimeSeconds]);

  const onClick = useCallback((_, __, { X_AXIS_ID: seekSeconds }) => {
    if (!startTime || seekSeconds == null || !seek) {
      return;
    }
    seek(TimeUtil.add(startTime, fromSec(seekSeconds)));
  }, [seek, startTime]);

  const marginRight = 20;

  return (
    <SRoot data-test="state-transitions-panel">
      <PanelToolbar floating helpContent={helpContent} />
      <SAddButton show={isHovered}>
        <Button
          onClick={() =>
            saveConfig({
              paths: [...config.paths, { value: "", timestampMethod: "receiveTime" }],
            })
          }>
          add
        </Button>
      </SAddButton>
      <SChartContainerOuter>
        <Dimensions>
          {({ width }) => (
            <SChartContainerInner style={{ width: width - marginRight, height }} data-test="state-transitions-chart">
              <TimeBasedChart
                zoom
                isSynced
                width={width - marginRight}
                height={height}
                data={data}
                type="multicolorLine"
                xAxisIsPlaybackTime
                yAxes={yAxes}
                plugins={plugins}
                scaleOptions={scaleOptions}
                tooltips={tooltips}
                currentTime={currentTimeSeconds}
                defaultView={defaultView}
                onClick={onClick}
              />

              {paths.map(({ value: path, timestampMethod }, index) => (
                <SInputContainer key={index} style={{ top: index * heightPerTopic }} shrink={index === 0 && isHovered}>
                  <SInputDelete
                    onClick={() => {
                      const newPaths = config.paths.slice();
                      newPaths.splice(index, 1);
                      saveConfig({ paths: newPaths });
                    }}>
                    ✕
                  </SInputDelete>
                  <MessagePathInput
                    path={path}
                    onChange={onInputChange}
                    index={index}
                    autoSize
                    validTypes={transitionableRosTypes}
                    noMultiSlices
                    timestampMethod={timestampMethod}
                    onTimestampMethodChange={onInputTimestampMethodChange}
                  />
                </SInputContainer>
              ))}
            </SChartContainerInner>
          )}
        </Dimensions>
      </SChartContainerOuter>
    </SRoot>
  );
};

StateTransitions.panelType = "StateTransitions";
StateTransitions.defaultConfig = { paths: [] };

export default hot(Panel<StateTransitionConfig>(StateTransitions));

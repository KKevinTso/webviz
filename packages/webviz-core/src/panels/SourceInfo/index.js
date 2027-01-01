// @flow
//
//  Copyright (c) 2019-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { type Node, type SyntheticMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import helpContent from "./index.help.md";
import {
  buildSourceInfoRows,
  durationSeconds,
  formatFrequency,
  formatMessageCount,
  mergeSourceInfoConfig,
  MIN_COLUMN_WIDTH,
  nextSortState,
  snapshotSortValues,
  sortSourceInfoRows,
  SOURCE_INFO_COLUMNS,
  type LiveTopicStats,
  type SourceInfoColumnId,
  type SourceInfoConfig,
  type SourceInfoRow,
  DEFAULT_SOURCE_INFO_CONFIG,
} from "./sourceInfoTable";
import EmptyState from "webviz-core/src/components/EmptyState";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import SelectableTimestamp from "webviz-core/src/components/SelectableTimestamp";
import { useDataSourceInfo, useMessageReducer } from "webviz-core/src/PanelAPI";
import clipboard from "webviz-core/src/util/clipboard";
import { formatDuration } from "webviz-core/src/util/formatTime";
import { subtractTimes, toSec } from "webviz-core/src/util/time";

type Props = {|
  config: SourceInfoConfig,
  saveConfig: (SourceInfoConfig) => void,
|};

const SPanel = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
`;

const SMeta = styled.div`
  flex: 0 0 auto;
  border-bottom: 1px solid #333;
  padding: 4px 8px 6px;
  font-size: 12px;
  color: #ccc;
`;

const STableWrap = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
`;

const STable = styled.div`
  display: inline-block;
  min-width: 100%;
`;

const SHeaderRow = styled.div`
  display: flex;
  position: sticky;
  top: 0;
  z-index: 1;
  background: #1b1b1b;
  border-bottom: 1px solid #444;
`;

const SHeaderCell = styled.div`
  position: relative;
  flex: 0 0 auto;
  padding: 6px 10px 6px 8px;
  font-size: 12px;
  font-weight: 600;
  color: #ddd;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const SResizeHandle = styled.div`
  position: absolute;
  top: 0;
  right: 0;
  width: 7px;
  height: 100%;
  cursor: col-resize;
`;

const SRow = styled.div`
  display: flex;
  &:nth-child(even) {
    background: #2a2a2a;
  }
`;

const SCell = styled.div`
  flex: 0 0 auto;
  padding: 3px 8px;
  font-size: 13px;
  line-height: 1.5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const EMPTY_LIVE_STATS = {};

function restoreLiveStats(): { [string]: LiveTopicStats } {
  return {};
}

function addLiveMessages(
  previous: { [string]: LiveTopicStats },
  messages: $ReadOnlyArray<{ topic: string, receiveTime: { sec: number, nsec: number } }>
): { [string]: LiveTopicStats } {
  const next = { ...previous };
  messages.forEach((message) => {
    const current = next[message.topic] || { count: 0, times: [] };
    const time = toSec(message.receiveTime);
    next[message.topic] = {
      count: current.count + 1,
      times: current.times.concat(time).slice(-64),
    };
  });
  return next;
}

function SourceInfo({ config: rawConfig, saveConfig }: Props): Node {
  const config = useMemo(() => mergeSourceInfoConfig(rawConfig), [rawConfig]);
  const { topics } = useDataSourceInfo();
  const { startTime, endTime, currentTime } = useMessagePipeline(
    useCallback(
      ({ playerState: { activeData } }) =>
        activeData
          ? {
              startTime: activeData.startTime,
              endTime: activeData.endTime,
              currentTime: activeData.currentTime,
            }
          : { startTime: undefined, endTime: undefined, currentTime: undefined },
      []
    )
  );

  const liveTopics = useMemo(() => topics.filter((topic) => topic.numMessages == null).map((topic) => topic.name), [
    topics,
  ]);
  const liveStats = useMessageReducer({
    topics: liveTopics,
    restore: restoreLiveStats,
    addMessages: addLiveMessages,
  });

  const durationSec = durationSeconds(startTime, endTime);
  const rows = useMemo(
    () =>
      buildSourceInfoRows(
        topics,
        durationSec,
        liveTopics.length ? liveStats : EMPTY_LIVE_STATS,
        currentTime ? toSec(currentTime) : null
      ),
    [currentTime, durationSec, liveStats, liveTopics.length, topics]
  );

  const [sortSnapshot, setSortSnapshot] = useState<?{ [string]: mixed }>(null);
  const [draftWidths, setDraftWidths] = useState(config.columnWidths);
  const dragRef = useRef<?{| column: SourceInfoColumnId, startX: number, startWidth: number |}>(null);
  const snapshotSortByRef = useRef<?SourceInfoColumnId>(null);

  useEffect(() => {
    setDraftWidths((previous) => {
      const next = config.columnWidths;
      if (
        previous.topic === next.topic &&
        previous.datatype === next.datatype &&
        previous.encoding === next.encoding &&
        previous.messageCount === next.messageCount &&
        previous.frequency === next.frequency
      ) {
        return previous;
      }
      return next;
    });
  }, [config.columnWidths]);

  useEffect(() => {
    const needsSnapshot = config.sortBy === "messageCount" || config.sortBy === "frequency";
    if (!needsSnapshot) {
      snapshotSortByRef.current = null;
      setSortSnapshot((previous) => (previous == null ? previous : null));
      return;
    }
    if (snapshotSortByRef.current !== config.sortBy) {
      snapshotSortByRef.current = config.sortBy;
      setSortSnapshot(snapshotSortValues(rows, config.sortBy));
    }
  }, [config.sortBy, rows]);

  const sortedRows = useMemo(() => sortSourceInfoRows(rows, config.sortBy, config.sortDesc, sortSnapshot), [
    config.sortBy,
    config.sortDesc,
    rows,
    sortSnapshot,
  ]);

  const onHeaderClick = useCallback((column: SourceInfoColumnId) => {
    const next = nextSortState({ sortBy: config.sortBy, sortDesc: config.sortDesc }, column, rows);
    snapshotSortByRef.current = next.snapshot ? next.sortBy : null;
    setSortSnapshot(next.snapshot);
    saveConfig({ ...config, sortBy: next.sortBy, sortDesc: next.sortDesc });
  }, [config, rows, saveConfig]);

  const onResizeStart = useCallback((column: SourceInfoColumnId, event: SyntheticMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { column, startX: event.clientX, startWidth: draftWidths[column] };

    const onMove = (moveEvent: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) {
        return;
      }
      const width = Math.max(MIN_COLUMN_WIDTH, drag.startWidth + moveEvent.clientX - drag.startX);
      setDraftWidths((previous) => ({ ...previous, [drag.column]: width }));
    };
    const onUp = (upEvent: MouseEvent) => {
      const drag = dragRef.current;
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (!drag) {
        return;
      }
      const width = Math.max(MIN_COLUMN_WIDTH, drag.startWidth + upEvent.clientX - drag.startX);
      const columnWidths = { ...config.columnWidths, [drag.column]: width };
      setDraftWidths(columnWidths);
      saveConfig({ ...config, columnWidths });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [config, draftWidths, saveConfig]);

  if (!startTime || !endTime) {
    return (
      <SPanel>
        <PanelToolbar floating helpContent={helpContent} />
        <EmptyState>Waiting for data source...</EmptyState>
      </SPanel>
    );
  }

  const duration = subtractTimes(endTime, startTime);
  return (
    <SPanel data-test="data-source-info-panel">
      <PanelToolbar floating helpContent={helpContent} />
      <SMeta>
        <div>
          Start time:{" "}
          <SelectableTimestamp
            startTime={startTime}
            endTime={endTime}
            currentTime={startTime}
            pausePlayback={() => {}}
            seekPlayback={() => {}}
          />
        </div>
        <div>
          End time:{" "}
          <SelectableTimestamp
            startTime={startTime}
            endTime={endTime}
            currentTime={endTime}
            pausePlayback={() => {}}
            seekPlayback={() => {}}
          />
        </div>
        <div>Duration: {formatDuration(duration)}</div>
      </SMeta>
      <STableWrap>
        <STable data-test="data-source-info-table">
          <SHeaderRow>
            {SOURCE_INFO_COLUMNS.map((column) => {
              const width = draftWidths[column.id];
              const sorted = config.sortBy === column.id;
              const arrow = sorted ? (config.sortDesc ? " ↓" : " ↑") : "";
              return (
                <SHeaderCell
                  key={column.id}
                  style={{ width }}
                  data-test={`data-source-info-header-${column.id}`}
                  title={`Sort by ${column.label}`}
                  onClick={() => onHeaderClick(column.id)}>
                  {column.label}
                  {arrow}
                  <SResizeHandle
                    data-test={`data-source-info-resize-${column.id}`}
                    onClick={(event) => event.stopPropagation()}
                    onMouseDown={(event) => onResizeStart(column.id, event)}
                  />
                </SHeaderCell>
              );
            })}
          </SHeaderRow>
          {sortedRows.map((row: SourceInfoRow) => (
            <SRow key={row.topic} data-test="data-source-info-row" data-topic={row.topic}>
              <SCell
                style={{ width: draftWidths.topic }}
                data-test="data-source-info-topic"
                title={`Click to copy topic name ${row.topic} to clipboard.`}
                onClick={() => clipboard.copy(row.topic)}>
                {row.topic}
              </SCell>
              <SCell
                style={{ width: draftWidths.datatype }}
                data-test="data-source-info-datatype"
                title={`Click to copy datatype ${row.datatype} to clipboard.`}
                onClick={() => clipboard.copy(row.datatype)}>
                {row.datatype}
              </SCell>
              <SCell style={{ width: draftWidths.encoding }} data-test="data-source-info-encoding" title={row.encoding}>
                {row.encoding}
              </SCell>
              <SCell style={{ width: draftWidths.messageCount }} data-test="data-source-info-count">
                {formatMessageCount(row.messageCount)}
              </SCell>
              <SCell style={{ width: draftWidths.frequency }} data-test="data-source-info-frequency">
                {formatFrequency(row.frequency)}
              </SCell>
            </SRow>
          ))}
        </STable>
      </STableWrap>
    </SPanel>
  );
}

SourceInfo.panelType = "SourceInfo";
SourceInfo.defaultConfig = DEFAULT_SOURCE_INFO_CONFIG;

export default hot(Panel<SourceInfoConfig>(SourceInfo));

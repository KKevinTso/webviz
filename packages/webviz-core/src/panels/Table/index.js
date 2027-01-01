// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import helpContent from "./index.help.md";
import {
  cellExpansionKey,
  DEFAULT_TABLE_CONFIG,
  isExpanded,
  mergeTableConfig,
  nestedExpansionKey,
  toggleExpansion,
  withTopicPath,
  type TableConfig,
} from "./tableConfig";
import {
  applyFoxqlFunction,
  cellValue,
  columnsFromRows,
  comparisonAvailable,
  formatCellValue,
  isPlainObject,
  isTimeLike,
  nextSortBy,
  pathForDataSource,
  rowsFromQueriedData,
  sortRows,
  suggestedFoxqlFunctions,
  TABLE_FOXQL_FUNCTIONS,
  TABLE_VALUE_COLUMN,
} from "./tableData";
import EmptyState from "webviz-core/src/components/EmptyState";
import { foxqlHasTimeSeries } from "webviz-core/src/components/MessagePathSyntax/evaluateFoxql";
import MessagePathInput from "webviz-core/src/components/MessagePathSyntax/MessagePathInput";
import parseRosPath, { resolveRosPathTopic } from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import { useCachedGetMessagePathDataItems } from "webviz-core/src/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import { useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import { deepParse, isArrayView, isBobject } from "webviz-core/src/util/binaryObjects";

export const TABLE_TOPIC_DRAG_TYPE = "application/x-webviz-foxql-topic";

type Props = {|
  config: TableConfig,
  saveConfig: ($Shape<TableConfig>) => void,
|};

const SPanel = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
`;

const SRoot = styled.div`
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
`;

const SSettings = styled.div`
  width: 260px;
  flex: 0 0 260px;
  overflow: auto;
  background: #1b1b1b;
  border-right: 1px solid #333;
  padding: 8px;
  font-size: 12px;
  color: #ddd;
`;

const SLabel = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
`;

const SMain = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #141414;
`;

const SStatus = styled.div`
  padding: 6px 10px;
  border-bottom: 1px solid #333;
  font-size: 12px;
  color: #ddd;
`;

const STableWrap = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
`;

const STable = styled.table`
  border-collapse: collapse;
  width: max-content;
  min-width: 100%;
  font-size: 12px;
  color: #eee;
`;

const STh = styled.th`
  position: sticky;
  top: 0;
  background: #222;
  text-align: left;
  padding: 6px 8px;
  border-bottom: 1px solid #333;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  min-width: 72px;
`;

const STd = styled.td`
  padding: 4px 8px;
  border-bottom: 1px solid #2a2a2a;
  vertical-align: top;
  font-family: Menlo, Consolas, monospace;
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const SExpand = styled.button`
  background: transparent;
  color: #ccc;
  border: 0;
  cursor: pointer;
  padding: 0 4px 0 0;
`;

const SNested = styled.div`
  padding: 4px 0 4px 12px;
`;

const SSuggest = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 8px;
`;

const SChip = styled.button`
  background: #2a2a2a;
  color: #eee;
  border: 1px solid #444;
  padding: 2px 6px;
  cursor: pointer;
  font-size: 11px;
`;

const SHint = styled.div`
  color: #999;
  font-size: 11px;
  line-height: 1.4;
  margin-bottom: 8px;
`;

const SSource = styled.select`
  margin-left: 8px;
  background: #222;
  color: #eee;
  border: 1px solid #444;
  height: 22px;
`;

function readValue(value: mixed): mixed {
  if (isBobject(value) || isArrayView(value)) {
    return deepParse(value);
  }
  return value;
}

function NestedValue({
  value,
  expansion,
  expansionKey,
  onToggle,
}: {|
  value: mixed,
  expansion: { [string]: "e" },
  expansionKey: string,
  onToggle: (string) => void,
|}) {
  const parsed = readValue(value);
  if (Array.isArray(parsed) || ArrayBuffer.isView(parsed)) {
    const expanded = isExpanded(expansion, expansionKey);
    const items = Array.from(parsed);
    return (
      <div>
        <SExpand type="button" data-test={`table-expand ${expansionKey}`} onClick={() => onToggle(expansionKey)}>
          {expanded ? "▾" : "▸"} [{items.length}]
        </SExpand>
        {expanded ? (
          <SNested>
            {items.map((item, index) => (
              <div key={index} data-test={`table-nested-item ${expansionKey}~${index}`}>
                <NestedValue
                  value={item}
                  expansion={expansion}
                  expansionKey={nestedExpansionKey(expansionKey, index)}
                  onToggle={onToggle}
                />
              </div>
            ))}
          </SNested>
        ) : null}
      </div>
    );
  }
  if (isPlainObject(parsed) && !isTimeLike(parsed)) {
    const expanded = isExpanded(expansion, expansionKey);
    const keys = Object.keys(parsed).filter((key) => !key.endsWith("webviz_enum"));
    return (
      <div>
        <SExpand type="button" data-test={`table-expand ${expansionKey}`} onClick={() => onToggle(expansionKey)}>
          {expanded ? "▾" : "▸"} {"{...}"}
        </SExpand>
        {expanded ? (
          <SNested>
            <STable>
              <tbody>
                {keys.map((key) => (
                  <tr key={key}>
                    <STd>{key}</STd>
                    <STd data-test={`table-nested-cell ${expansionKey}~${key}`}>
                      <NestedValue
                        value={parsed[key]}
                        expansion={expansion}
                        expansionKey={nestedExpansionKey(expansionKey, key)}
                        onToggle={onToggle}
                      />
                    </STd>
                  </tr>
                ))}
              </tbody>
            </STable>
          </SNested>
        ) : null}
      </div>
    );
  }
  return <span>{formatCellValue(parsed)}</span>;
}

function TablePanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergeTableConfig(rawConfig);
  const { topics } = useDataSourceInfo();
  const comparison = comparisonAvailable(topics);
  const [dragOver, setDragOver] = useState(false);

  const saveMerged = useCallback((patch: $Shape<TableConfig>) => {
    saveConfig(mergeTableConfig({ ...config, ...patch }));
  }, [config, saveConfig]);

  const onTopicPathChange = useCallback((topicPath: string) => {
    saveConfig(withTopicPath(config, topicPath));
  }, [config, saveConfig]);

  const evaluationPath = pathForDataSource(config.topicPath, config.dataSource, comparison);
  const parsedPath = useMemo(() => {
    if (!evaluationPath) {
      return null;
    }
    const parsed = parseRosPath(evaluationPath);
    return parsed ? resolveRosPathTopic(parsed, topics.map(({ name }) => name)) : parsed;
  }, [evaluationPath, topics]);
  const topicName = parsedPath && parsedPath.topicName ? parsedPath.topicName : "";
  const subscribeTopics = useMemo(() => (topicName ? [topicName] : []), [topicName]);
  const messagesByTopic = useMessagesByTopic({
    topics: subscribeTopics,
    historySize: 1,
    format: "bobjects",
  });
  const cachedGetMessagePathDataItems = useCachedGetMessagePathDataItems(evaluationPath ? [evaluationPath] : []);
  const { requestBackfill } = useMessagePipeline(
    useCallback((messagePipeline) => ({ requestBackfill: messagePipeline.requestBackfill }), [])
  );
  useEffect(() => {
    if (subscribeTopics.length > 0 && requestBackfill) {
      requestBackfill();
    }
  }, [requestBackfill, subscribeTopics]);
  useEffect(() => {
    if (!topicName || !requestBackfill) {
      return undefined;
    }
    const timer = setTimeout(() => requestBackfill(), 50);
    return () => clearTimeout(timer);
  }, [requestBackfill, topicName]);
  const timeSeries = parsedPath && parsedPath.foxql ? foxqlHasTimeSeries(parsedPath.foxql) : false;

  const queriedItems = useMemo(() => {
    const history = topicName ? messagesByTopic[topicName] || [] : [];
    const message = history[history.length - 1];
    if (!message || !evaluationPath) {
      return [];
    }
    const queriedData = cachedGetMessagePathDataItems(evaluationPath, message);
    if (!queriedData) {
      return [];
    }
    return queriedData.map((item) => ({ value: readValue(item.value) }));
  }, [cachedGetMessagePathDataItems, evaluationPath, messagesByTopic, topicName]);

  const rows = useMemo(() => rowsFromQueriedData(queriedItems), [queriedItems]);
  const columns = useMemo(() => columnsFromRows(rows), [rows]);
  const sortedRows = useMemo(() => sortRows(rows, config.sortBy), [config.sortBy, rows]);

  const onToggleExpand = useCallback((key: string) => {
    saveMerged({ expansion: toggleExpansion(config.expansion, key) });
  }, [config.expansion, saveMerged]);

  const onHeaderClick = useCallback((column: string, shiftKey: boolean) => {
    saveMerged({ sortBy: nextSortBy(config.sortBy, column, shiftKey) });
  }, [config.sortBy, saveMerged]);

  const status = (() => {
    if (!config.topicPath) {
      return "Enter a FoxQL expression";
    }
    if (!parsedPath) {
      return "Invalid FoxQL expression";
    }
    if (timeSeries) {
      return "Time-series functions are not supported in the Table panel";
    }
    const history = topicName ? messagesByTopic[topicName] || [] : [];
    if (!history.length) {
      return `Waiting for ${evaluationPath}`;
    }
    if (rows.length === 0) {
      return `No rows from ${evaluationPath}`;
    }
    return `${rows.length} row${rows.length === 1 ? "" : "s"} from ${evaluationPath}`;
  })();

  const suggestions = suggestedFoxqlFunctions(config.topicPath);

  return (
    <SPanel
      data-test="table-panel"
      data-drag-over={dragOver ? "true" : "false"}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const dropped = event.dataTransfer.getData(TABLE_TOPIC_DRAG_TYPE) || event.dataTransfer.getData("text/plain");
        if (dropped) {
          onTopicPathChange(dropped);
        }
      }}>
      <PanelToolbar helpContent={helpContent}>
        {comparison ? (
          <SSource
            data-test="table-data-source"
            value={config.dataSource}
            onChange={(event) => saveMerged({ dataSource: event.target.value === "B" ? "B" : "A" })}>
            <option value="A">Slot A</option>
            <option value="B">Slot B</option>
          </SSource>
        ) : (
          <span style={{ marginLeft: 8, fontSize: 12 }}>Table</span>
        )}
      </PanelToolbar>
      <SRoot>
        <SSettings data-test="table-settings">
          <SLabel>
            Expression
            <div data-test="table-expression">
              <MessagePathInput
                path={config.topicPath}
                onChange={onTopicPathChange}
                placeholder="FoxQL expression"
                hideTimestampWarning
              />
            </div>
          </SLabel>
          <SHint>FoxQL selects the topic and the array inside each message. Each array element becomes a row.</SHint>
          {suggestions.length > 0 ? (
            <div data-test="table-foxql-suggestions">
              <SHint>Per-message FoxQL functions</SHint>
              <SSuggest>
                {TABLE_FOXQL_FUNCTIONS.map((name) => (
                  <SChip
                    key={name}
                    type="button"
                    data-test={`table-foxql-fn ${name}`}
                    onClick={() => onTopicPathChange(applyFoxqlFunction(config.topicPath, name))}>
                    .{name}()
                  </SChip>
                ))}
              </SSuggest>
            </div>
          ) : null}
          <SHint>Click a column header to sort. Hold Shift to multi-sort. Expand rows and nested cells.</SHint>
        </SSettings>
        <SMain>
          <SStatus data-test="table-status">{status}</SStatus>
          {!config.topicPath ? (
            <EmptyState>Enter a FoxQL expression</EmptyState>
          ) : !parsedPath || timeSeries ? (
            <EmptyState>{status}</EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState>{status}</EmptyState>
          ) : (
            <STableWrap>
              <STable data-test="table-grid">
                <thead>
                  <tr>
                    <STh aria-label="Expand row" />
                    {columns.map((column) => {
                      const sort = config.sortBy.find((item) => item.column === column);
                      const sortIndex = config.sortBy.findIndex((item) => item.column === column);
                      const marker = sort ? (sort.desc ? " ↓" : " ↑") : "";
                      const order = sort && config.sortBy.length > 1 ? ` ${sortIndex + 1}` : "";
                      return (
                        <STh
                          key={column}
                          data-test={`table-header ${column}`}
                          data-sort={sort ? (sort.desc ? "desc" : "asc") : ""}
                          onClick={(event) => onHeaderClick(column, event.shiftKey)}>
                          {column === TABLE_VALUE_COLUMN ? "value" : column}
                          {marker}
                          {order}
                        </STh>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map(({ row, index }) => {
                    const rowKey = String(index);
                    const rowExpanded = isExpanded(config.expansion, rowKey);
                    return (
                      <React.Fragment key={rowKey}>
                        <tr data-test={`table-row ${rowKey}`} data-row-index={rowKey}>
                          <STd>
                            <SExpand
                              type="button"
                              data-test={`table-expand-row ${rowKey}`}
                              onClick={() => onToggleExpand(rowKey)}>
                              {rowExpanded ? "▾" : "▸"}
                            </SExpand>
                          </STd>
                          {columns.map((column) => {
                            const value = readValue(cellValue(row, column));
                            const nested = (isPlainObject(value) && !isTimeLike(value)) || Array.isArray(value);
                            const key = cellExpansionKey(rowKey, column);
                            return (
                              <STd key={column} data-test={`table-cell ${rowKey} ${column}`}>
                                {nested ? (
                                  <NestedValue
                                    value={value}
                                    expansion={config.expansion}
                                    expansionKey={key}
                                    onToggle={onToggleExpand}
                                  />
                                ) : (
                                  formatCellValue(value)
                                )}
                              </STd>
                            );
                          })}
                        </tr>
                        {rowExpanded ? (
                          <tr data-test={`table-row-expanded ${rowKey}`}>
                            <STd colSpan={columns.length + 1}>
                              <NestedValue
                                value={row}
                                expansion={config.expansion}
                                expansionKey={rowKey}
                                onToggle={onToggleExpand}
                              />
                            </STd>
                          </tr>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </STable>
            </STableWrap>
          )}
        </SMain>
      </SRoot>
    </SPanel>
  );
}

TablePanel.panelType = "Table";
TablePanel.defaultConfig = DEFAULT_TABLE_CONFIG;

export default hot(Panel<TableConfig>(TablePanel));

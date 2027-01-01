// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import { drawGauge } from "./gaugeDraw";
import {
  coerceGaugeNumber,
  DEFAULT_GAUGE_CONFIG,
  formatGaugeValue,
  mergeGaugeConfig,
  originIsSet,
  type GaugeConfig,
} from "./gaugeMath";
import helpContent from "./index.help.md";
import Dimensions from "webviz-core/src/components/Dimensions";
import EmptyState from "webviz-core/src/components/EmptyState";
import { evaluateFoxql, foxqlHasTimeSeries } from "webviz-core/src/components/MessagePathSyntax/evaluateFoxql";
import MessagePathInput from "webviz-core/src/components/MessagePathSyntax/MessagePathInput";
import { collectFoxqlTopics, parseFoxql } from "webviz-core/src/components/MessagePathSyntax/parseFoxql";
import parseRosPath, { resolveRosPathTopic } from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import { useCachedGetMessagePathDataItems } from "webviz-core/src/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import useGlobalVariables from "webviz-core/src/hooks/useGlobalVariables";
import { useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import { deepParse, isBobject } from "webviz-core/src/util/binaryObjects";

type Props = {|
  config: GaugeConfig,
  saveConfig: ($Shape<GaugeConfig>) => void,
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
  width: 250px;
  flex: 0 0 250px;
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

const SCheck = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
`;

const SMain = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #141414;
`;

const SCanvasWrap = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
`;

const SStatus = styled.div`
  padding: 6px 10px;
  border-bottom: 1px solid #333;
  font-size: 12px;
  color: #ddd;
`;

const SValue = styled.span`
  font-variant-numeric: tabular-nums;
`;

const GAUGE_PATH_TYPES = [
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
  "string",
  "json",
  "array",
  "message",
];

function firstResultValue(items: ?$ReadOnlyArray<{| value: mixed |}>): mixed {
  if (!items || items.length === 0) {
    return undefined;
  }
  const raw = items[0].value;
  return isBobject(raw) ? deepParse(raw) : raw;
}

function Gauge({ config: rawConfig, saveConfig }: Props) {
  const config = mergeGaugeConfig(rawConfig);
  const { globalVariables } = useGlobalVariables();
  const { topics: providerTopics } = useDataSourceInfo();
  const canvasRef = useRef<?HTMLCanvasElement>(null);
  const path = config.path.trim();
  const parsedFoxql = useMemo(() => (path ? parseFoxql(path) : null), [path]);
  const parsedRos = useMemo(() => {
    if (!path) {
      return null;
    }
    const parsed = parseRosPath(path);
    return parsed ? resolveRosPathTopic(parsed, providerTopics.map(({ name }) => name)) : parsed;
  }, [path, providerTopics]);
  const foxqlTopics = parsedFoxql ? collectFoxqlTopics(parsedFoxql.ast) : [];
  const standalone = Boolean(parsedFoxql && foxqlTopics.length === 0);
  const subscribeKey = (() => {
    if (!parsedRos || standalone) {
      return "";
    }
    if (parsedRos.topics && parsedRos.topics.length > 0) {
      return parsedRos.topics.join("\n");
    }
    return parsedRos.topicName || "";
  })();
  const subscribeTopics = useMemo(() => (subscribeKey ? subscribeKey.split("\n") : []), [subscribeKey]);
  const messagesByTopic = useMessagesByTopic({
    topics: subscribeTopics,
    historySize: 1,
    format: "bobjects",
  });
  const cachedGetMessagePathDataItems = useCachedGetMessagePathDataItems(path ? [path] : []);
  const { requestBackfill } = useMessagePipeline(
    useCallback((messagePipeline) => ({ requestBackfill: messagePipeline.requestBackfill }), [])
  );
  useEffect(() => {
    if (subscribeTopics.length > 0 && requestBackfill) {
      requestBackfill();
    }
  }, [requestBackfill, subscribeKey, subscribeTopics]);
  useEffect(() => {
    if (!subscribeKey || !requestBackfill) {
      return undefined;
    }
    const timer = setTimeout(() => requestBackfill(), 50);
    return () => clearTimeout(timer);
  }, [requestBackfill, subscribeKey]);

  const evaluation = useMemo(() => {
    if (!path) {
      return { value: null, error: "Enter a FoxQL expression" };
    }
    if (!parsedRos && !parsedFoxql) {
      return { value: null, error: "Invalid FoxQL expression" };
    }
    if (parsedFoxql && foxqlHasTimeSeries(parsedFoxql.ast)) {
      return { value: null, error: "Time-series functions are not supported in the Gauge panel" };
    }
    if (standalone && parsedFoxql) {
      const items = evaluateFoxql(parsedFoxql.ast, {}, globalVariables);
      const coerced = coerceGaugeNumber(firstResultValue(items));
      if (coerced == null) {
        return { value: null, error: "Expression did not produce a numeric value" };
      }
      return { value: coerced, error: null };
    }
    const topicName = subscribeTopics[0];
    const history = topicName ? messagesByTopic[topicName] || [] : [];
    const message = history[history.length - 1];
    if (!message) {
      return {
        value: null,
        error: `Waiting for ${path}`,
      };
    }
    const queriedData = cachedGetMessagePathDataItems(path, message);
    if (!queriedData || queriedData.length === 0) {
      return { value: null, error: "Expression did not produce a numeric value" };
    }
    const coerced = coerceGaugeNumber(firstResultValue(queriedData));
    if (coerced == null) {
      return { value: null, error: "Expression did not produce a numeric value" };
    }
    return { value: coerced, error: null };
  }, [
    cachedGetMessagePathDataItems,
    globalVariables,
    messagesByTopic,
    parsedFoxql,
    parsedRos,
    path,
    standalone,
    subscribeTopics,
  ]);

  const redraw = useCallback((width: number, height: number) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const nextWidth = Math.max(1, Math.round(width));
    const nextHeight = Math.max(1, Math.round(height));
    if (canvas.width !== nextWidth) {
      canvas.width = nextWidth;
    }
    if (canvas.height !== nextHeight) {
      canvas.height = nextHeight;
    }
    drawGauge(canvas, evaluation.value, config);
  }, [config, evaluation.value]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas && canvas.parentElement;
    if (!canvas || !parent) {
      return;
    }
    redraw(parent.clientWidth, parent.clientHeight);
  }, [config, evaluation.value, redraw]);

  const originSet = originIsSet(config);

  return (
    <SPanel data-test="gauge-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="gauge-settings">
          <SLabel>
            Expression
            <div data-test="gauge-expression">
              <MessagePathInput
                path={config.path}
                onChange={(nextPath) => saveConfig({ path: nextPath })}
                validTypes={GAUGE_PATH_TYPES}
                placeholder="FoxQL expression"
                hideTimestampWarning
              />
            </div>
          </SLabel>
          <SLabel>
            Style
            <select
              data-test="gauge-style"
              value={config.style}
              onChange={(event) => saveConfig({ style: event.target.value })}>
              <option value="dial">Dial</option>
              <option value="bar">Bar</option>
            </select>
          </SLabel>
          <SLabel>
            Min
            <input
              data-test="gauge-min"
              type="number"
              value={config.min}
              onChange={(event) => saveConfig({ min: Number(event.target.value) })}
            />
          </SLabel>
          <SLabel>
            Max
            <input
              data-test="gauge-max"
              type="number"
              value={config.max}
              onChange={(event) => saveConfig({ max: Number(event.target.value) })}
            />
          </SLabel>
          <SCheck>
            <input
              data-test="gauge-show-ticks"
              type="checkbox"
              checked={config.showTicks}
              onChange={(event) => saveConfig({ showTicks: event.target.checked })}
            />
            Show ticks
          </SCheck>
          <SLabel>
            Tick interval
            <input
              data-test="gauge-tick-interval"
              type="number"
              min="0"
              step="any"
              value={config.tickInterval}
              onChange={(event) =>
                saveConfig({ tickInterval: Number(event.target.value) || DEFAULT_GAUGE_CONFIG.tickInterval })
              }
            />
          </SLabel>
          <SLabel>
            Color mode
            <select
              data-test="gauge-color-mode"
              value={config.colorMode}
              onChange={(event) => saveConfig({ colorMode: event.target.value })}>
              <option value="colormap">Colormap</option>
              <option value="gradient">Gradient</option>
            </select>
          </SLabel>
          <SLabel>
            Color map
            <select
              data-test="gauge-color-map"
              value={config.colorMap}
              onChange={(event) => saveConfig({ colorMap: event.target.value })}>
              <option value="red-yellow-green">Red to green</option>
              <option value="rainbow">Rainbow</option>
              <option value="turbo">Turbo</option>
            </select>
          </SLabel>
          <SLabel>
            Gradient
            <span>
              <input
                data-test="gauge-gradient-start"
                type="color"
                value={config.gradient[0]}
                onChange={(event) => saveConfig({ gradient: [event.target.value, config.gradient[1]] })}
              />
              <input
                data-test="gauge-gradient-end"
                type="color"
                value={config.gradient[1]}
                onChange={(event) => saveConfig({ gradient: [config.gradient[0], event.target.value] })}
              />
            </span>
          </SLabel>
          <SCheck>
            <input
              data-test="gauge-reverse"
              type="checkbox"
              checked={config.reverse}
              onChange={(event) => saveConfig({ reverse: event.target.checked })}
            />
            Reverse Colors
          </SCheck>
          <SCheck>
            <input
              data-test="gauge-reverse-direction"
              type="checkbox"
              checked={config.reverseDirection}
              onChange={(event) => saveConfig({ reverseDirection: event.target.checked })}
            />
            Reverse Direction
          </SCheck>
          <SLabel>
            Origin
            <input
              data-test="gauge-origin"
              type="number"
              placeholder="Min"
              value={config.origin == null ? "" : config.origin}
              onChange={(event) =>
                saveConfig({ origin: event.target.value === "" ? null : Number(event.target.value) })
              }
            />
          </SLabel>
          <SCheck>
            <input
              data-test="gauge-mirror-color"
              type="checkbox"
              checked={config.mirrorColorAtOrigin}
              disabled={!originSet}
              onChange={(event) => saveConfig({ mirrorColorAtOrigin: event.target.checked })}
            />
            Mirror color at origin
          </SCheck>
        </SSettings>
        <SMain>
          <SStatus data-test="gauge-status">
            {evaluation.error ? (
              evaluation.error
            ) : (
              <>
                Value: <SValue data-test="gauge-value">{formatGaugeValue(evaluation.value)}</SValue>
              </>
            )}
          </SStatus>
          {evaluation.error && !path ? (
            <EmptyState>Enter a FoxQL expression</EmptyState>
          ) : (
            <SCanvasWrap data-test="gauge-canvas-wrap">
              <Dimensions>
                {({ width, height }) => {
                  redraw(width, height);
                  return (
                    <canvas
                      data-test="gauge-canvas"
                      data-style={config.style}
                      data-value={evaluation.value == null ? "" : String(evaluation.value)}
                      data-show-ticks={config.showTicks ? "true" : "false"}
                      ref={canvasRef}
                      style={{ width: "100%", height: "100%", display: "block" }}
                    />
                  );
                }}
              </Dimensions>
            </SCanvasWrap>
          )}
        </SMain>
      </SRoot>
    </SPanel>
  );
}

Gauge.panelType = "Gauge";
Gauge.defaultConfig = DEFAULT_GAUGE_CONFIG;

export default hot(Panel<GaugeConfig>(Gauge));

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
  COMPARISON_OPTIONS,
  DEFAULT_INDICATOR_CONFIG,
  DEFAULT_INDICATOR_RULE,
  contrastTextColor,
  formatIndicatorValue,
  mergeIndicatorConfig,
  mergeIndicatorRule,
  moveRule,
  resolveIndicatorDisplay,
  resolvedColor,
  type IndicatorConfig,
  type IndicatorRule,
} from "./indicatorMath";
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
  config: IndicatorConfig,
  saveConfig: ($Shape<IndicatorConfig>) => void,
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
  width: 280px;
  flex: 0 0 280px;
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

  input,
  select {
    background: #111;
    color: #eee;
    border: 1px solid #444;
    padding: 4px 6px;
  }

  input[type="color"] {
    width: 56px;
    height: 28px;
    padding: 0;
    background: transparent;
  }
`;

const SSection = styled.div`
  margin: 8px 0 6px;
  font-weight: 600;
`;

const SRule = styled.div`
  border: 1px solid #3a3a3a;
  background: #222;
  padding: 8px;
  margin-bottom: 8px;
`;

const SRuleHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  cursor: grab;
`;

const SActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`;

const SButton = styled.button`
  background: #333;
  color: #eee;
  border: 1px solid #555;
  padding: 2px 6px;
  cursor: pointer;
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

const SDisplay = styled.div`
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: 16px;
`;

const SBulbRow = styled.div`
  display: flex;
  align-items: center;
  gap: 16px;
`;

const SBulb = styled.div`
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.35);
  box-shadow: 0 0 18px rgba(0, 0, 0, 0.45);
`;

const INDICATOR_PATH_TYPES = [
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

function Indicator({ config: rawConfig, saveConfig }: Props) {
  const config = mergeIndicatorConfig(rawConfig);
  const { globalVariables } = useGlobalVariables();
  const { topics: providerTopics } = useDataSourceInfo();
  const [dragIndex, setDragIndex] = useState<?number>(null);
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
      return { value: undefined, error: "Enter a FoxQL expression" };
    }
    if (!parsedRos && !parsedFoxql) {
      return { value: undefined, error: "Invalid FoxQL expression" };
    }
    if (parsedFoxql && foxqlHasTimeSeries(parsedFoxql.ast)) {
      return { value: undefined, error: "Time-series functions are not supported in the Indicator panel" };
    }
    if (standalone && parsedFoxql) {
      const items = evaluateFoxql(parsedFoxql.ast, {}, globalVariables);
      const value = firstResultValue(items);
      if (value === undefined) {
        return { value: undefined, error: "Expression did not produce a value" };
      }
      return { value, error: null };
    }
    const topicName = subscribeTopics[0];
    const history = topicName ? messagesByTopic[topicName] || [] : [];
    const message = history[history.length - 1];
    if (!message) {
      return { value: undefined, error: `Waiting for ${path}` };
    }
    const queriedData = cachedGetMessagePathDataItems(path, message);
    if (!queriedData || queriedData.length === 0) {
      return { value: undefined, error: "Expression did not produce a value" };
    }
    return { value: firstResultValue(queriedData), error: null };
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

  const display = evaluation.error ? null : resolveIndicatorDisplay(evaluation.value, config);
  const textColor = display ? contrastTextColor(display.color) : "#ddd";

  const saveRules = (rules: IndicatorRule[]) => {
    saveConfig({ rules });
  };

  const updateRule = (index: number, patch: $Shape<IndicatorRule>) => {
    saveRules(
      config.rules.map((rule, ruleIndex) => (ruleIndex === index ? mergeIndicatorRule({ ...rule, ...patch }) : rule))
    );
  };

  return (
    <SPanel data-test="indicator-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="indicator-settings">
          <SLabel>
            Expression
            <div data-test="indicator-expression">
              <MessagePathInput
                path={config.path}
                onChange={(nextPath) => saveConfig({ path: nextPath })}
                validTypes={INDICATOR_PATH_TYPES}
                placeholder="FoxQL expression"
                hideTimestampWarning
              />
            </div>
          </SLabel>
          <SLabel>
            Style
            <select
              data-test="indicator-style"
              value={config.style}
              onChange={(event) => saveConfig({ style: event.target.value })}>
              <option value="bulb">Bulb</option>
              <option value="background">Background</option>
            </select>
          </SLabel>
          <SLabel>
            Font size
            <input
              data-test="indicator-font-size"
              type="number"
              min="1"
              step="1"
              value={config.fontSize}
              onChange={(event) =>
                saveConfig({ fontSize: Number(event.target.value) || DEFAULT_INDICATOR_CONFIG.fontSize })
              }
            />
          </SLabel>
          <SSection>Rules (first matching rule wins)</SSection>
          {config.rules.map((rule, index) => (
            <SRule
              key={`rule-${index}`}
              data-test={`indicator-rule-${index}`}
              draggable
              onDragStart={() => setDragIndex(index)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (dragIndex != null) {
                  saveRules(moveRule(config.rules, dragIndex, index));
                }
                setDragIndex(null);
              }}>
              <SRuleHeader>
                <span>Rule {index + 1}</span>
                <SActions>
                  <SButton
                    type="button"
                    data-test={`indicator-rule-up-${index}`}
                    disabled={index === 0}
                    onClick={() => saveRules(moveRule(config.rules, index, index - 1))}>
                    Move up
                  </SButton>
                  <SButton
                    type="button"
                    data-test={`indicator-rule-down-${index}`}
                    disabled={index === config.rules.length - 1}
                    onClick={() => saveRules(moveRule(config.rules, index, index + 1))}>
                    Move down
                  </SButton>
                  <SButton
                    type="button"
                    data-test={`indicator-rule-delete-${index}`}
                    onClick={() => saveRules(config.rules.filter((_, ruleIndex) => ruleIndex !== index))}>
                    Delete
                  </SButton>
                </SActions>
              </SRuleHeader>
              <SLabel>
                Comparison
                <select
                  data-test={`indicator-rule-operator-${index}`}
                  value={rule.operator}
                  onChange={(event) => updateRule(index, { operator: event.target.value })}>
                  {COMPARISON_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </SLabel>
              <SLabel>
                Compare with
                <input
                  data-test={`indicator-rule-value-${index}`}
                  value={rule.rawValue}
                  onChange={(event) => updateRule(index, { rawValue: event.target.value })}
                />
              </SLabel>
              <SLabel>
                Color
                <span>
                  <input
                    data-test={`indicator-rule-color-${index}`}
                    type="color"
                    value={resolvedColor(rule.color, DEFAULT_INDICATOR_RULE.color)}
                    onChange={(event) => updateRule(index, { color: event.target.value })}
                  />
                  <input
                    data-test={`indicator-rule-color-text-${index}`}
                    value={rule.color}
                    onChange={(event) => updateRule(index, { color: event.target.value })}
                  />
                </span>
              </SLabel>
              <SLabel>
                Label
                <input
                  data-test={`indicator-rule-label-${index}`}
                  value={rule.label}
                  onChange={(event) => updateRule(index, { label: event.target.value })}
                />
              </SLabel>
            </SRule>
          ))}
          <SButton
            type="button"
            data-test="indicator-add-rule"
            onClick={() => saveRules(config.rules.concat([DEFAULT_INDICATOR_RULE]))}>
            Add rule
          </SButton>
          <SLabel>
            Fallback label
            <input
              data-test="indicator-fallback-label"
              value={config.fallbackLabel}
              onChange={(event) => saveConfig({ fallbackLabel: event.target.value })}
            />
          </SLabel>
          <SLabel>
            Fallback color
            <span>
              <input
                data-test="indicator-fallback-color"
                type="color"
                value={resolvedColor(config.fallbackColor, DEFAULT_INDICATOR_CONFIG.fallbackColor)}
                onChange={(event) => saveConfig({ fallbackColor: event.target.value })}
              />
              <input
                data-test="indicator-fallback-color-text"
                value={config.fallbackColor}
                onChange={(event) => saveConfig({ fallbackColor: event.target.value })}
              />
            </span>
          </SLabel>
        </SSettings>
        <SMain>
          <SStatus data-test="indicator-status">
            {evaluation.error ? evaluation.error : `Value: ${formatIndicatorValue(evaluation.value)}`}
          </SStatus>
          {evaluation.error && !path ? (
            <EmptyState>Enter a FoxQL expression</EmptyState>
          ) : (
            <SDisplay
              data-test="indicator-display"
              data-style={config.style}
              data-color={display ? display.color : ""}
              data-label={display ? display.label : ""}
              style={
                config.style === "background" && display ? { background: display.color, color: textColor } : undefined
              }>
              {evaluation.error ? (
                <div data-test="indicator-label">{evaluation.error}</div>
              ) : config.style === "background" ? (
                <div data-test="indicator-label" style={{ fontSize: config.fontSize, fontWeight: 600 }}>
                  {display ? display.label : ""}
                </div>
              ) : (
                <SBulbRow>
                  <SBulb data-test="indicator-bulb" style={{ background: display ? display.color : "#616161" }} />
                  <div data-test="indicator-label" style={{ fontSize: config.fontSize, fontWeight: 600 }}>
                    {display ? display.label : ""}
                  </div>
                </SBulbRow>
              )}
            </SDisplay>
          )}
        </SMain>
      </SRoot>
    </SPanel>
  );
}

Indicator.panelType = "Indicator";
Indicator.defaultConfig = DEFAULT_INDICATOR_CONFIG;

export default hot(Panel<IndicatorConfig>(Indicator));

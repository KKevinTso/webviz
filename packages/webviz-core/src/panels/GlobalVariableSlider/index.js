// @flow
//
//  Copyright (c) 2019-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.
import React, { type Node as ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import helpContent from "./index.help.md";
import {
  DEFAULT_VARIABLE_SLIDER_CONFIG,
  formatSliderValue,
  mergeVariableSliderConfig,
  normalizeVariableName,
  numericVariableValue,
  snapSliderValue,
  type VariableSliderConfig,
} from "./variableSliderConfig";
import EmptyState from "webviz-core/src/components/EmptyState";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import useGlobalVariables from "webviz-core/src/hooks/useGlobalVariables";

export type GlobalVariableSliderConfig = VariableSliderConfig;

type Props = {|
  config: GlobalVariableSliderConfig,
  saveConfig: ($Shape<GlobalVariableSliderConfig>) => void,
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
  width: 220px;
  flex: 0 0 220px;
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

  input {
    background: #111;
    color: #eee;
    border: 1px solid #444;
    padding: 4px 6px;
  }
`;

const SMain = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 16px 18px;
  background: #141414;
`;

const SName = styled.div`
  font-size: 13px;
  color: #bbb;
  margin-bottom: 6px;
`;

const SValue = styled.div`
  font-size: 28px;
  font-variant-numeric: tabular-nums;
  color: #fff;
  margin-bottom: 12px;
`;

const SRange = styled.input`
  width: 100%;
`;

const SEnds = styled.div`
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 12px;
  color: #aaa;
  font-variant-numeric: tabular-nums;
`;

const SHint = styled.div`
  margin-top: 10px;
  font-size: 14px;
  color: #ddd;
  font-variant-numeric: tabular-nums;
`;

function NumberSetting(props: {| label: string, dataTest: string, value: number, onCommit: (number) => void |}) {
  const [draft, setDraft] = useState(String(props.value));
  useEffect(() => {
    setDraft(String(props.value));
  }, [props.value]);
  const commit = useCallback(() => {
    const parsed = Number(draft);
    if (Number.isFinite(parsed)) {
      props.onCommit(parsed);
    } else {
      setDraft(String(props.value));
    }
  }, [draft, props]);
  return (
    <SLabel>
      {props.label}
      <input
        data-test={props.dataTest}
        type="number"
        step="any"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          }
        }}
      />
    </SLabel>
  );
}

function GlobalVariableSliderPanel(props: Props): ReactNode {
  const { config: rawConfig, saveConfig } = props;
  const config = useMemo(() => mergeVariableSliderConfig(rawConfig), [rawConfig]);
  const { min, max, step } = config.sliderProps;
  const variableName = config.globalVariableName;
  const { globalVariables, setGlobalVariables } = useGlobalVariables();
  const storedValue = variableName ? globalVariables[variableName] : undefined;
  const numericValue = numericVariableValue(storedValue, min);
  const sliderValue = snapSliderValue(numericValue, min, max, step);

  const writeVariable = useCallback((name: string, value: number) => {
    if (!name) {
      return;
    }
    setGlobalVariables({ [name]: value });
  }, [setGlobalVariables]);

  useEffect(() => {
    if (!variableName) {
      return;
    }
    if (storedValue === undefined || typeof storedValue !== "number" || !Number.isFinite(storedValue)) {
      writeVariable(variableName, sliderValue);
      return;
    }
    if (storedValue !== sliderValue) {
      writeVariable(variableName, sliderValue);
    }
  }, [sliderValue, storedValue, variableName, writeVariable]);

  const persistConfig = useCallback((next: $Shape<GlobalVariableSliderConfig>) => {
    const merged = mergeVariableSliderConfig({
      ...config,
      ...next,
      sliderProps: { ...config.sliderProps, ...(next.sliderProps || {}) },
    });
    saveConfig(merged);
  }, [config, saveConfig]);

  const [nameDraft, setNameDraft] = useState(variableName);
  useEffect(() => {
    setNameDraft(variableName);
  }, [variableName]);

  const commitName = useCallback(() => {
    const nextName = normalizeVariableName(nameDraft);
    setNameDraft(nextName);
    if (nextName === variableName) {
      return;
    }
    persistConfig({ globalVariableName: nextName });
    if (nextName) {
      writeVariable(nextName, sliderValue);
    }
  }, [nameDraft, persistConfig, sliderValue, variableName, writeVariable]);

  const onSliderChange = useCallback((event: SyntheticInputEvent<HTMLInputElement>) => {
    const nextValue = snapSliderValue(Number(event.target.value), min, max, step);
    writeVariable(variableName, nextValue);
  }, [max, min, step, variableName, writeVariable]);

  return (
    <SPanel data-test="variable-slider-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="variable-slider-settings">
          <SLabel>
            Variable name
            <input
              data-test="variable-slider-name"
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={commitName}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  commitName();
                }
              }}
              placeholder="variable"
            />
          </SLabel>
          <NumberSetting
            label="Min"
            dataTest="variable-slider-min"
            value={min}
            onCommit={(nextMin) => persistConfig({ sliderProps: { min: nextMin } })}
          />
          <NumberSetting
            label="Max"
            dataTest="variable-slider-max"
            value={max}
            onCommit={(nextMax) => persistConfig({ sliderProps: { max: nextMax } })}
          />
          <NumberSetting
            label="Step"
            dataTest="variable-slider-step"
            value={step}
            onCommit={(nextStep) => persistConfig({ sliderProps: { step: nextStep } })}
          />
        </SSettings>
        <SMain>
          {!variableName ? (
            <EmptyState>Enter a variable name</EmptyState>
          ) : (
            <>
              <SName data-test="variable-slider-variable">{`$${variableName}`}</SName>
              <SValue data-test="variable-slider-value">{formatSliderValue(sliderValue)}</SValue>
              <SRange
                data-test="variable-slider-input"
                type="range"
                min={min}
                max={max}
                step={step}
                value={sliderValue}
                data-min={String(min)}
                data-max={String(max)}
                data-step={String(step)}
                onChange={onSliderChange}
              />
              <SEnds>
                <span data-test="variable-slider-min-label">{formatSliderValue(min)}</span>
                <span data-test="variable-slider-max-label">{formatSliderValue(max)}</span>
              </SEnds>
              <SHint data-test="variable-slider-stored">
                {`Variable ${variableName} = ${formatSliderValue(
                  numericVariableValue(globalVariables[variableName], sliderValue)
                )}`}
              </SHint>
            </>
          )}
        </SMain>
      </SRoot>
    </SPanel>
  );
}

GlobalVariableSliderPanel.panelType = "GlobalVariableSliderPanel";
GlobalVariableSliderPanel.defaultConfig = DEFAULT_VARIABLE_SLIDER_CONFIG;

export default hot(Panel<GlobalVariableSliderConfig>(GlobalVariableSliderPanel));

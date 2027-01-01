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
import { DEFAULT_PARAMETERS_CONFIG, mergeParametersConfig, type ParametersConfig } from "./parametersConfig";
import { filterParameters, formatParameterValue, parameterKind, parseEditedValue } from "./parametersValue";
import EmptyState from "webviz-core/src/components/EmptyState";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import useDataSourceInfo from "webviz-core/src/PanelAPI/useDataSourceInfo";
import { type Parameter, PlayerCapabilities } from "webviz-core/src/players/types";

type Props = {|
  config: ParametersConfig,
  saveConfig: ($Shape<ParametersConfig>) => void,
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
  width: 240px;
  flex: 0 0 240px;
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
  background: #141414;
`;

const SStatus = styled.div`
  padding: 8px 10px;
  border-bottom: 1px solid #333;
  color: #bbb;
  font-size: 12px;
`;

const SList = styled.div`
  flex: 1 1 auto;
  overflow: auto;
`;

const SRow = styled.div`
  display: grid;
  grid-template-columns: minmax(160px, 1.2fr) minmax(180px, 2fr) 110px;
  gap: 8px;
  align-items: start;
  padding: 8px 10px;
  border-bottom: 1px solid #2a2a2a;
  font-size: 12px;
  color: #eee;
`;

const SName = styled.div`
  word-break: break-all;
  padding-top: 4px;
`;

const SType = styled.div`
  color: #9aa;
  padding-top: 4px;
`;

const SInput = styled.input`
  width: 100%;
  background: #111;
  color: #eee;
  border: 1px solid #444;
  padding: 4px 6px;
`;

const STextArea = styled.textarea`
  width: 100%;
  min-height: 48px;
  background: #111;
  color: #eee;
  border: 1px solid #444;
  padding: 4px 6px;
  resize: vertical;
`;

const SError = styled.div`
  color: #f88;
  margin-top: 4px;
`;

function ParameterEditor({
  parameter,
  disabled,
  onCommit,
}: {|
  parameter: Parameter,
  disabled: boolean,
  onCommit: (Parameter) => void,
|}) {
  const kind = parameterKind(parameter);
  const formatted = formatParameterValue(parameter);
  const [draft, setDraft] = useState(formatted);
  const [error, setError] = useState<?string>(null);

  useEffect(() => {
    setDraft(formatted);
    setError(null);
  }, [formatted, parameter.name]);

  const commit = useCallback((text: string, booleanValue?: boolean) => {
    if (disabled) {
      return;
    }
    if (kind === "boolean") {
      onCommit({ ...parameter, value: booleanValue === true });
      setError(null);
      return;
    }
    const parsed = parseEditedValue(kind, text, parameter);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    setError(null);
    const next: Parameter = { name: parameter.name, value: parsed.value };
    if (parsed.type) {
      next.type = parsed.type;
    }
    onCommit(next);
  }, [disabled, kind, onCommit, parameter]);

  if (kind === "boolean") {
    return (
      <label>
        <input
          data-test={`parameters-value-${parameter.name}`}
          type="checkbox"
          disabled={disabled}
          checked={parameter.value === true}
          onChange={(event) => commit("", event.target.checked)}
        />{" "}
        {parameter.value === true ? "true" : "false"}
      </label>
    );
  }

  if (kind === "array" || kind === "object" || kind === "float64_array") {
    return (
      <div>
        <STextArea
          data-test={`parameters-value-${parameter.name}`}
          disabled={disabled}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
        />
        {error ? <SError>{error}</SError> : null}
      </div>
    );
  }

  return (
    <div>
      <SInput
        data-test={`parameters-value-${parameter.name}`}
        disabled={disabled}
        type={kind === "number" || kind === "float64" ? "number" : "text"}
        step={kind === "number" || kind === "float64" ? "any" : undefined}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit(event.currentTarget.value);
          }
        }}
      />
      {error ? <SError>{error}</SError> : null}
    </div>
  );
}

function ParametersPanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergeParametersConfig(rawConfig);
  const { capabilities, playerId } = useDataSourceInfo();
  const supportsParameters = capabilities.includes(PlayerCapabilities.parameters);
  const { parameters, parametersReady, getParameters, setParameters, isPresent } = useMessagePipeline(
    useCallback(
      (messagePipeline) => ({
        parameters: messagePipeline.playerState.activeData?.parameters || [],
        parametersReady: !!messagePipeline.playerState.activeData?.parametersReady,
        getParameters: messagePipeline.getParameters,
        setParameters: messagePipeline.setParameters,
        isPresent: messagePipeline.playerState.isPresent,
      }),
      []
    )
  );

  useEffect(() => {
    if (supportsParameters) {
      getParameters([]);
    }
  }, [getParameters, playerId, supportsParameters]);

  const visible = useMemo(() => filterParameters(parameters, config.filter), [config.filter, parameters]);

  const onCommit = useCallback((parameter: Parameter) => {
    setParameters([parameter]);
  }, [setParameters]);

  let status = "Requires a live connection that supports parameters.";
  if (!isPresent) {
    status = "Requires a live connection that supports parameters.";
  } else if (!supportsParameters) {
    status = "This data source does not support reading or setting parameters.";
  } else if (!parametersReady) {
    status = "Waiting for parameters from the connected data source.";
  } else if (parameters.length === 0) {
    status = "No parameters are currently set.";
  } else if (visible.length === 0) {
    status = `No parameters match “${config.filter}”.`;
  } else {
    status = `${visible.length} parameter${visible.length === 1 ? "" : "s"}`;
  }

  return (
    <SPanel data-test="parameters-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="parameters-settings">
          <SLabel>
            Filter by parameter name
            <input
              data-test="parameters-filter"
              value={config.filter}
              placeholder="Filter by parameter name"
              onChange={(event) => saveConfig({ filter: event.target.value })}
            />
          </SLabel>
        </SSettings>
        <SMain>
          <SStatus data-test="parameters-status">{status}</SStatus>
          {!supportsParameters ? (
            <EmptyState>
              Read and set parameters from the connected data source. Requires a live connection that supports
              parameters.
            </EmptyState>
          ) : parametersReady && visible.length === 0 ? (
            <EmptyState>{status}</EmptyState>
          ) : (
            <SList data-test="parameters-list">
              <SRow>
                <strong>Name</strong>
                <strong>Value</strong>
                <strong>Type</strong>
              </SRow>
              {visible.map((parameter) => (
                <SRow key={parameter.name} data-test="parameters-row" data-name={parameter.name}>
                  <SName data-test="parameters-name">{parameter.name}</SName>
                  <ParameterEditor parameter={parameter} disabled={!supportsParameters} onCommit={onCommit} />
                  <SType data-test="parameters-type">{parameter.type || parameterKind(parameter)}</SType>
                </SRow>
              ))}
            </SList>
          )}
        </SMain>
      </SRoot>
    </SPanel>
  );
}

ParametersPanel.panelType = "Parameters";
ParametersPanel.defaultConfig = DEFAULT_PARAMETERS_CONFIG;

export default hot(Panel<ParametersConfig>(ParametersPanel));

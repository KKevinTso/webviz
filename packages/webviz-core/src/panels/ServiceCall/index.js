// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { useCallback, useMemo, useState } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import helpContent from "./index.help.md";
import {
  DEFAULT_SERVICE_CALL_CONFIG,
  formatServiceResponse,
  mergeServiceCallConfig,
  parseServiceRequestJson,
  type ServiceCallConfig,
} from "./serviceCallConfig";
import { jsonTemplateForService, requestLooksUnset } from "./serviceCallTemplate";
import Autocomplete from "webviz-core/src/components/Autocomplete";
import Button from "webviz-core/src/components/Button";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import useDataSourceInfo from "webviz-core/src/PanelAPI/useDataSourceInfo";
import { PlayerCapabilities, type ServiceInfo } from "webviz-core/src/players/types";

type Props = {|
  config: ServiceCallConfig,
  saveConfig: ($Shape<ServiceCallConfig>) => void,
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

  input,
  textarea,
  select {
    background: #111;
    color: #eee;
    border: 1px solid #444;
    padding: 4px 6px;
  }
`;

const SCheckbox = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
`;

const SMain = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #141414;
  padding: 10px;
  gap: 8px;
`;

const SRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  font-size: 12px;
  color: #ddd;
`;

const SEditors = styled.div`
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  gap: 8px;
  flex-direction: ${(props) => (props.horizontal ? "row" : "column")};
`;

const SEditorBlock = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  gap: 4px;
  font-size: 12px;
  color: #ddd;
`;

const SEditor = styled.textarea`
  flex: 1 1 auto;
  min-height: 80px;
  width: 100%;
  resize: none;
  background: #111;
  color: #eee;
  border: 1px solid #444;
  padding: 8px;
  font-family: monospace;
  font-size: 12px;
`;

const SError = styled.div`
  color: #f88;
  font-size: 12px;
`;

const SStatus = styled.div`
  color: #bbb;
  font-size: 12px;
`;

const SButtonRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: ${(props) => (props.centered ? "center" : "flex-end")};
  gap: 8px;
  flex: ${(props) => (props.centered ? "1 1 auto" : "0 0 auto")};
`;

function getServiceName(service: ServiceInfo): string {
  return service.name;
}

function withTimeout(promise: Promise<any>, timeoutSeconds: number): Promise<any> {
  if (!(timeoutSeconds > 0)) {
    return promise;
  }
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Service call timed out after ${timeoutSeconds} seconds`));
    }, timeoutSeconds * 1000);
  });
  return Promise.race([promise, timeout]).then(
    (value) => {
      if (timer) {
        clearTimeout(timer);
      }
      return value;
    },
    (error) => {
      if (timer) {
        clearTimeout(timer);
      }
      throw error;
    }
  );
}

function ServiceCallPanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergeServiceCallConfig(rawConfig);
  const { capabilities } = useDataSourceInfo();
  const canCall = capabilities.includes(PlayerCapabilities.callService);
  const { services, callService } = useMessagePipeline(
    useCallback(
      (messagePipeline) => ({
        services: messagePipeline.playerState.activeData?.services || [],
        callService: messagePipeline.callService,
      }),
      []
    )
  );
  const { parsedObject, error } = parseServiceRequestJson(config.request);
  const [responseText, setResponseText] = useState("");
  const [callError, setCallError] = useState("");
  const [calling, setCalling] = useState(false);

  const selectedService = useMemo(() => services.find((item) => item.name === config.serviceName), [
    config.serviceName,
    services,
  ]);

  const onSelectService = useCallback((serviceName: string) => {
    const matched = services.find((item) => item.name === serviceName);
    const next: $Shape<ServiceCallConfig> = { serviceName };
    if (matched && requestLooksUnset(config.request)) {
      next.request = jsonTemplateForService(matched);
    }
    saveConfig(next);
  }, [config.request, saveConfig, services]);

  const invokeService = useCallback(async () => {
    if (!canCall || !config.serviceName || !parsedObject || calling) {
      return;
    }
    setCalling(true);
    setCallError("");
    try {
      const result = await withTimeout(
        callService({ service: config.serviceName, payload: parsedObject }),
        config.timeoutSeconds
      );
      setResponseText(formatServiceResponse(result));
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      setCallError(message);
      setResponseText(message);
    } finally {
      setCalling(false);
    }
  }, [callService, calling, canCall, config.serviceName, config.timeoutSeconds, parsedObject]);

  const buttonDisabled = !canCall || !config.serviceName || !parsedObject || calling;
  const tooltip = canCall ? config.buttonTooltip : "Connect to a data source that supports service calls";
  const buttonStyle = canCall && !buttonDisabled ? { backgroundColor: config.buttonColor } : {};

  const serviceNameField = (
    <Autocomplete
      placeholder="Choose a service"
      items={services}
      hasError={false}
      onChange={(_event, serviceName) => {
        const matched = services.find((item) => item.name === serviceName);
        if (matched) {
          onSelectService(serviceName);
        } else {
          saveConfig({ serviceName });
        }
      }}
      onSelect={onSelectService}
      selectedItem={selectedService || { name: config.serviceName }}
      getItemText={getServiceName}
      getItemValue={getServiceName}
      inputStyle={{ width: "100%" }}
    />
  );

  return (
    <SPanel data-test="service-call-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="service-call-settings">
          <div>General</div>
          <SLabel>
            Service name
            <div data-test="service-call-service-name">{serviceNameField}</div>
          </SLabel>
          <SLabel>
            Layout
            <select
              data-test="service-call-layout"
              value={config.layout}
              onChange={(event) =>
                saveConfig({ layout: event.target.value === "horizontal" ? "horizontal" : "vertical" })
              }>
              <option value="vertical">Vertical</option>
              <option value="horizontal">Horizontal</option>
            </select>
          </SLabel>
          <SCheckbox>
            <input
              data-test="service-call-editing-mode"
              type="checkbox"
              checked={config.editingMode}
              onChange={(event) => saveConfig({ editingMode: event.target.checked })}
            />
            Editing mode
          </SCheckbox>
          <SLabel>
            Timeout
            <input
              data-test="service-call-timeout"
              type="number"
              min="0"
              step="0.1"
              value={config.timeoutSeconds}
              onChange={(event) => {
                const next = Number(event.target.value);
                saveConfig({
                  timeoutSeconds: Number.isFinite(next) ? next : DEFAULT_SERVICE_CALL_CONFIG.timeoutSeconds,
                });
              }}
            />
          </SLabel>
          <div>Button</div>
          <SLabel>
            Title
            <input
              data-test="service-call-button-title"
              value={config.buttonText}
              placeholder="Call service"
              onChange={(event) => saveConfig({ buttonText: event.target.value })}
            />
          </SLabel>
          <SLabel>
            Tooltip
            <input
              data-test="service-call-button-tooltip"
              value={config.buttonTooltip}
              onChange={(event) => saveConfig({ buttonTooltip: event.target.value })}
            />
          </SLabel>
          <SLabel>
            Color
            <input
              data-test="service-call-button-color"
              value={config.buttonColor}
              placeholder="#00A871"
              onChange={(event) => saveConfig({ buttonColor: event.target.value })}
            />
          </SLabel>
        </SSettings>
        <SMain>
          {config.editingMode ? (
            <>
              <SRow>
                <span>Service name</span>
                <div data-test="service-call-service-picker" style={{ flex: 1 }}>
                  {serviceNameField}
                </div>
              </SRow>
              <SEditors horizontal={config.layout === "horizontal"} data-test="service-call-editors">
                <SEditorBlock>
                  <span>Request</span>
                  <SEditor
                    data-test="service-call-request"
                    placeholder="Format the service request using valid JSON"
                    value={config.request || ""}
                    onChange={(event) => saveConfig({ request: event.target.value })}
                  />
                </SEditorBlock>
                <SEditorBlock>
                  <span>Response</span>
                  <SEditor data-test="service-call-response" readOnly value={responseText} />
                </SEditorBlock>
              </SEditors>
              {error ? <SError data-test="service-call-error">{error}</SError> : null}
              {callError ? <SError data-test="service-call-call-error">{callError}</SError> : null}
            </>
          ) : null}
          {!canCall ? (
            <SStatus data-test="service-call-status">Requires a live connection that supports service calls.</SStatus>
          ) : null}
          <SButtonRow centered={!config.editingMode}>
            <Button
              dataTest="service-call-button"
              style={buttonStyle}
              tooltip={tooltip}
              disabled={buttonDisabled}
              isPrimary={false}
              onClick={invokeService}>
              {calling ? "Calling…" : config.buttonText || "Call service"}
            </Button>
          </SButtonRow>
        </SMain>
      </SRoot>
    </SPanel>
  );
}

ServiceCallPanel.panelType = "ServiceCall";
ServiceCallPanel.defaultConfig = DEFAULT_SERVICE_CALL_CONFIG;

export default hot(Panel<ServiceCallConfig>(ServiceCallPanel));

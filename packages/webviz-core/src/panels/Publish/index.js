// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { useCallback, useMemo, useRef } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import { COMMON_ROS_SCHEMA_NAMES } from "./commonRosSchemas";
import helpContent from "./index.help.md";
import { DEFAULT_PUBLISH_CONFIG, mergePublishConfig, parsePublishJson, type PublishConfig } from "./publishConfig";
import { jsonTemplateForSchema, schemasShareTemplate } from "./publishTemplate";
import Autocomplete from "webviz-core/src/components/Autocomplete";
import Button from "webviz-core/src/components/Button";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import Publisher from "webviz-core/src/components/Publisher";
import useDataSourceInfo from "webviz-core/src/PanelAPI/useDataSourceInfo";
import { PlayerCapabilities, type Topic } from "webviz-core/src/players/types";

type Props = {|
  config: PublishConfig,
  saveConfig: ($Shape<PublishConfig>) => void,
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
  textarea {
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

function getTopicName(topic: Topic): string {
  return topic.name;
}

function PublishPanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergePublishConfig(rawConfig);
  const { topics, datatypes, capabilities } = useDataSourceInfo();
  const publisher = useRef<?Publisher>(null);
  const canPublish = capabilities.includes(PlayerCapabilities.advertise);
  const { parsedObject, error } = parsePublishJson(config.value);
  const schemaNames = useMemo(() => {
    const names = new Set([...COMMON_ROS_SCHEMA_NAMES, ...Object.keys(datatypes || {})]);
    return Array.from(names).sort();
  }, [datatypes]);

  const applySchema = useCallback((datatype: string, keepValue: boolean) => {
    const next: $Shape<PublishConfig> = { datatype };
    if (!keepValue) {
      next.value = jsonTemplateForSchema(datatype, datatypes);
    }
    saveConfig(next);
  }, [datatypes, saveConfig]);

  const onSelectTopic = useCallback((topicName: string, topic: ?Topic) => {
    const matched = topic || topics.find((item) => item.name === topicName);
    if (!matched) {
      saveConfig({ topicName });
      return;
    }
    const keepValue = schemasShareTemplate(config.datatype, matched.datatype) && !!config.value;
    const next: $Shape<PublishConfig> = { topicName, datatype: matched.datatype };
    if (!keepValue) {
      next.value = jsonTemplateForSchema(matched.datatype, datatypes);
    }
    saveConfig(next);
  }, [config.datatype, config.value, datatypes, saveConfig, topics]);

  const publishMessage = useCallback(() => {
    if (!canPublish || !config.topicName || !parsedObject || !publisher.current) {
      return;
    }
    publisher.current.publish(parsedObject);
  }, [canPublish, config.topicName, parsedObject]);

  const onEditorKeyDown = useCallback((event: SyntheticKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      publishMessage();
    }
  }, [publishMessage]);

  const buttonDisabled = !canPublish || !config.topicName || !parsedObject;
  const tooltip = canPublish ? config.buttonTooltip : "Connect to a data source that supports publishing";
  const buttonStyle = canPublish && !buttonDisabled ? { backgroundColor: config.buttonColor } : {};

  const topicAndSchema = (
    <>
      <SLabel>
        Topic
        <Autocomplete
          placeholder="Choose a topic"
          items={topics}
          hasError={false}
          onChange={(_event, topicName) => {
            const matched = topics.find((item) => item.name === topicName);
            if (matched) {
              onSelectTopic(topicName, matched);
            } else {
              saveConfig({ topicName });
            }
          }}
          onSelect={onSelectTopic}
          selectedItem={{ name: config.topicName }}
          getItemText={getTopicName}
          getItemValue={getTopicName}
          inputStyle={{ width: "100%" }}
        />
      </SLabel>
      <SLabel>
        Schema name
        <Autocomplete
          clearOnFocus
          placeholder="Choose a schema"
          items={schemaNames}
          hasError={false}
          onChange={(_event, datatype) => saveConfig({ datatype })}
          onSelect={(datatype) => {
            applySchema(datatype, schemasShareTemplate(config.datatype, datatype) && !!config.value);
          }}
          selectedItem={config.datatype}
          inputStyle={{ width: "100%" }}
        />
      </SLabel>
    </>
  );

  return (
    <SPanel data-test="publish-panel">
      {config.topicName && config.datatype ? (
        <Publisher ref={publisher} name="Publish" topic={config.topicName} datatype={config.datatype} />
      ) : null}
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="publish-settings">
          <div>General</div>
          <SCheckbox>
            <input
              data-test="publish-editing-mode"
              type="checkbox"
              checked={config.advancedView}
              onChange={(event) => saveConfig({ advancedView: event.target.checked })}
            />
            Editing mode
          </SCheckbox>
          <SLabel>
            Button title
            <input
              data-test="publish-button-title"
              value={config.buttonText}
              placeholder="Publish"
              onChange={(event) => saveConfig({ buttonText: event.target.value })}
            />
          </SLabel>
          <SLabel>
            Button tooltip
            <input
              data-test="publish-button-tooltip"
              value={config.buttonTooltip}
              onChange={(event) => saveConfig({ buttonTooltip: event.target.value })}
            />
          </SLabel>
          <SLabel>
            Button color
            <input
              data-test="publish-button-color"
              value={config.buttonColor}
              placeholder="#00A871"
              onChange={(event) => saveConfig({ buttonColor: event.target.value })}
            />
          </SLabel>
          {topicAndSchema}
        </SSettings>
        <SMain>
          {config.advancedView ? (
            <>
              <SRow>
                <span>Topic</span>
                <div data-test="publish-topic" style={{ flex: 1 }}>
                  <Autocomplete
                    placeholder="Choose a topic"
                    items={topics}
                    hasError={false}
                    onChange={(_event, topicName) => {
                      const matched = topics.find((item) => item.name === topicName);
                      if (matched) {
                        onSelectTopic(topicName, matched);
                      } else {
                        saveConfig({ topicName });
                      }
                    }}
                    onSelect={onSelectTopic}
                    selectedItem={{ name: config.topicName }}
                    getItemText={getTopicName}
                    getItemValue={getTopicName}
                  />
                </div>
              </SRow>
              <SRow>
                <span>Schema name</span>
                <div data-test="publish-schema" style={{ flex: 1 }}>
                  <Autocomplete
                    clearOnFocus
                    placeholder="Choose a schema"
                    items={schemaNames}
                    hasError={false}
                    onChange={(_event, datatype) => saveConfig({ datatype })}
                    onSelect={(datatype) => {
                      applySchema(datatype, schemasShareTemplate(config.datatype, datatype) && !!config.value);
                    }}
                    selectedItem={config.datatype}
                  />
                </div>
              </SRow>
              <SEditor
                data-test="publish-editor"
                placeholder="Enter message content as JSON"
                value={config.value || ""}
                onChange={(event) => saveConfig({ value: event.target.value })}
                onKeyDown={onEditorKeyDown}
              />
              {error ? <SError data-test="publish-error">{error}</SError> : null}
            </>
          ) : null}
          {!canPublish ? (
            <SStatus data-test="publish-status">Requires a live connection that supports publishing.</SStatus>
          ) : null}
          <SButtonRow centered={!config.advancedView}>
            <Button
              dataTest="publish-button"
              style={buttonStyle}
              tooltip={tooltip}
              disabled={buttonDisabled}
              isPrimary={false}
              onClick={publishMessage}>
              {config.buttonText || "Publish"}
            </Button>
          </SButtonRow>
        </SMain>
      </SRoot>
    </SPanel>
  );
}

PublishPanel.panelType = "Publish";
PublishPanel.defaultConfig = DEFAULT_PUBLISH_CONFIG;

export default hot(Panel<PublishConfig>(PublishPanel));

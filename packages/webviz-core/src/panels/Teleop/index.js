// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import helpContent from "./index.help.md";
import {
  DEFAULT_TELEOP_CONFIG,
  TELEOP_FIELDS,
  TELEOP_FIELD_LABELS,
  buttonConfigForName,
  comparisonAvailable,
  formatTwist,
  mergeTeleopConfig,
  publishRateError,
  topicForDataSource,
  twistDatatypeForConnection,
  twistFromButton,
  type TeleopButtonName,
  type TeleopConfig,
  type TeleopField,
} from "./teleopConfig";
import Autocomplete from "webviz-core/src/components/Autocomplete";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import Publisher from "webviz-core/src/components/Publisher";
import useDataSourceInfo from "webviz-core/src/PanelAPI/useDataSourceInfo";
import { PlayerCapabilities, type Topic } from "webviz-core/src/players/types";

type Props = {|
  config: TeleopConfig,
  saveConfig: ($Shape<TeleopConfig>) => void,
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

  input,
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

const SButtonSettings = styled.div`
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
`;

const SMain = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: #141414;
  padding: 12px;
  gap: 10px;
`;

const SStatus = styled.div`
  color: #bbb;
  font-size: 12px;
  text-align: center;
`;

const SError = styled.div`
  color: #f88;
  font-size: 12px;
`;

const SPad = styled.div`
  display: grid;
  grid-template-columns: 72px 72px 72px;
  grid-template-rows: 72px 72px 72px;
  gap: 8px;
`;

const SPadButton = styled.button`
  background: ${(props) => (props.active ? "#2f6fed" : "#2a2a2a")};
  color: #eee;
  border: 1px solid #555;
  border-radius: 6px;
  font-size: 13px;
  cursor: ${(props) => (props.disabled ? "not-allowed" : "pointer")};
  opacity: ${(props) => (props.disabled ? 0.45 : 1)};
`;

const SSourceWrap = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: 8px;
  font-size: 12px;
  color: #ddd;
  flex-shrink: 0;
`;

const SSource = styled.select`
  min-width: 92px;
  background: #222;
  color: #eee;
  border: 1px solid #444;
  height: 22px;
  padding: 0 6px;
  font-size: 12px;
  line-height: 20px;
  margin: 0;
`;

const SLast = styled.div`
  color: #9ad;
  font-size: 12px;
  font-family: monospace;
  text-align: center;
  max-width: 420px;
`;

function getTopicName(topic: Topic): string {
  return topic.name;
}

function ButtonSetting({
  name,
  label,
  button,
  onChange,
}: {|
  name: string,
  label: string,
  button: {| field: TeleopField, value: number |},
  onChange: (next: {| field: TeleopField, value: number |}) => void,
|}) {
  return (
    <SLabel>
      {label}
      <SButtonSettings>
        <select
          data-test={`teleop-${name}-field`}
          value={button.field}
          onChange={(event) => onChange({ field: ((event.target.value: any): TeleopField), value: button.value })}>
          {TELEOP_FIELDS.map((field) => (
            <option key={field} value={field}>
              {TELEOP_FIELD_LABELS[field]}
            </option>
          ))}
        </select>
        <input
          data-test={`teleop-${name}-value`}
          type="number"
          step="any"
          value={String(button.value)}
          onChange={(event) => onChange({ field: button.field, value: Number(event.target.value) })}
        />
      </SButtonSettings>
    </SLabel>
  );
}

function TeleopPanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergeTeleopConfig(rawConfig);
  const { topics, capabilities } = useDataSourceInfo();
  const publisher = useRef<?Publisher>(null);
  const holdName = useRef<?TeleopButtonName>(null);
  const intervalId = useRef<?IntervalID>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const [activeButton, setActiveButton] = useState<?TeleopButtonName>(null);
  const [lastCommand, setLastCommand] = useState("");
  const canPublish = capabilities.includes(PlayerCapabilities.advertise);
  const comparison = comparisonAvailable(topics);
  const publishTopic = topicForDataSource(config.topic, config.dataSource, comparison);
  const datatype = useMemo(() => twistDatatypeForConnection(publishTopic, topics), [publishTopic, topics]);
  const rateError = publishRateError(config.publishRate);
  const canSend = canPublish && !!publishTopic && !rateError;

  const saveMerged = useCallback((patch: $Shape<TeleopConfig> | { [string]: mixed }) => {
    saveConfig(mergeTeleopConfig({ ...configRef.current, ...patch }));
  }, [saveConfig]);

  const publishButton = useCallback((name: TeleopButtonName) => {
    if (!publisher.current) {
      return;
    }
    const message = twistFromButton(buttonConfigForName(configRef.current, name));
    publisher.current.publish(message);
    setLastCommand(formatTwist(message));
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (intervalId.current != null) {
      clearInterval(intervalId.current);
      intervalId.current = null;
    }
  }, []);

  const releaseHold = useCallback((sendStop: boolean) => {
    const held = holdName.current;
    holdName.current = null;
    clearHoldTimer();
    setActiveButton(null);
    if (sendStop && held && held !== "stop" && configRef.current.stopOnRelease) {
      publishButton("stop");
    }
  }, [clearHoldTimer, publishButton]);

  const startHold = useCallback((name: TeleopButtonName) => {
    if (!canSend) {
      return;
    }
    releaseHold(false);
    holdName.current = name;
    setActiveButton(name);
    publishButton(name);
    if (name === "stop") {
      return;
    }
    const rate = configRef.current.publishRate;
    if (publishRateError(rate)) {
      return;
    }
    intervalId.current = setInterval(() => {
      if (holdName.current === name) {
        publishButton(name);
      }
    }, 1000 / rate);
  }, [canSend, publishButton, releaseHold]);

  useEffect(() => {
    const onPointerUp = () => {
      if (holdName.current) {
        releaseHold(true);
      }
    };
    window.addEventListener("mouseup", onPointerUp);
    window.addEventListener("touchend", onPointerUp);
    return () => {
      window.removeEventListener("mouseup", onPointerUp);
      window.removeEventListener("touchend", onPointerUp);
      clearHoldTimer();
    };
  }, [clearHoldTimer, releaseHold]);

  const padButton = (name: TeleopButtonName, label: string, gridArea: string) => (
    <SPadButton
      type="button"
      data-test={`teleop-button-${name}`}
      disabled={!canSend}
      active={activeButton === name}
      style={{ gridArea }}
      onMouseDown={(event) => {
        event.preventDefault();
        startHold(name);
      }}
      onTouchStart={(event) => {
        event.preventDefault();
        startHold(name);
      }}>
      {label}
    </SPadButton>
  );

  return (
    <SPanel data-test="teleop-panel">
      {publishTopic ? <Publisher ref={publisher} name="Teleop" topic={publishTopic} datatype={datatype} /> : null}
      <PanelToolbar helpContent={helpContent}>
        {comparison ? (
          <SSourceWrap data-test="teleop-data-source-wrap">
            Data source
            <SSource
              data-test="teleop-data-source"
              value={config.dataSource}
              onChange={(event) => saveMerged({ dataSource: event.target.value === "B" ? "B" : "A" })}>
              <option value="A">Slot A</option>
              <option value="B">Slot B</option>
            </SSource>
          </SSourceWrap>
        ) : (
          <span style={{ marginLeft: 8, fontSize: 12 }}>Teleop</span>
        )}
      </PanelToolbar>
      <SRoot>
        <SSettings data-test="teleop-settings">
          <div>General</div>
          <SLabel>
            Publish rate
            <input
              data-test="teleop-publish-rate"
              type="number"
              step="any"
              value={String(config.publishRate)}
              onChange={(event) => saveMerged({ publishRate: Number(event.target.value) })}
            />
          </SLabel>
          {rateError ? <SError data-test="teleop-rate-error">{rateError}</SError> : null}
          <SLabel>
            Topic
            <div data-test="teleop-topic">
              <Autocomplete
                placeholder="Choose a topic"
                items={topics}
                hasError={false}
                onChange={(_event, topic) => saveMerged({ topic })}
                onSelect={(topic) => saveMerged({ topic })}
                selectedItem={{ name: config.topic }}
                getItemText={getTopicName}
                getItemValue={getTopicName}
                inputStyle={{ width: "100%" }}
              />
            </div>
          </SLabel>
          <SCheckbox>
            <input
              data-test="teleop-stop-on-release"
              type="checkbox"
              checked={config.stopOnRelease}
              onChange={(event) => saveMerged({ stopOnRelease: event.target.checked })}
            />
            Stop on release
          </SCheckbox>
          <ButtonSetting
            name="up"
            label="Up button"
            button={config.upButton}
            onChange={(upButton) => saveMerged({ upButton })}
          />
          <ButtonSetting
            name="down"
            label="Down button"
            button={config.downButton}
            onChange={(downButton) => saveMerged({ downButton })}
          />
          <ButtonSetting
            name="left"
            label="Left button"
            button={config.leftButton}
            onChange={(leftButton) => saveMerged({ leftButton })}
          />
          <ButtonSetting
            name="right"
            label="Right button"
            button={config.rightButton}
            onChange={(rightButton) => saveMerged({ rightButton })}
          />
          <ButtonSetting
            name="stop"
            label="Stop button"
            button={config.stopButton}
            onChange={(stopButton) => saveMerged({ stopButton })}
          />
        </SSettings>
        <SMain>
          {!canPublish ? (
            <SStatus data-test="teleop-status">Requires a live connection that supports publishing.</SStatus>
          ) : null}
          {canPublish && !publishTopic ? (
            <SStatus data-test="teleop-status">Set a topic to publish Twist messages.</SStatus>
          ) : null}
          <SPad data-test="teleop-pad">
            {padButton("up", "Up", "1 / 2")}
            {padButton("left", "Left", "2 / 1")}
            {padButton("stop", "Stop", "2 / 2")}
            {padButton("right", "Right", "2 / 3")}
            {padButton("down", "Down", "3 / 2")}
          </SPad>
          {lastCommand ? <SLast data-test="teleop-last-command">{lastCommand}</SLast> : null}
        </SMain>
      </SRoot>
    </SPanel>
  );
}

TeleopPanel.panelType = "Teleop";
TeleopPanel.defaultConfig = DEFAULT_TELEOP_CONFIG;

export default hot(Panel<TeleopConfig>(TeleopPanel));

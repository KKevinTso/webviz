// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";
import { hot } from "react-hot-loader/root";
import { useSelector } from "react-redux";
import { TimeUtil, type Time } from "rosbag";
import styled from "styled-components";

import helpContent from "./index.help.md";
import {
  currentTimeLineIndex,
  DEFAULT_LOG_CONFIG,
  filterLogs,
  formatLogLine,
  isErrorOrAbove,
  isLogDatatype,
  isWarningOrAbove,
  mergeLogConfig,
  MIN_LEVEL_OPTIONS,
  namespacesFromLogs,
  nearestLogIndex,
  parseLogMessage,
  pickDefaultTopic,
  type CanonicalLevel,
  type LogConfig,
} from "./logMessages";
import EmptyState from "webviz-core/src/components/EmptyState";
import { useClearHoverValue, useHoverValue, useSetHoverValue } from "webviz-core/src/components/HoverBar/context";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import { usePanelContext } from "webviz-core/src/components/PanelContext";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import { useBlocksByTopic, useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import { deepParse } from "webviz-core/src/util/binaryObjects";
import { fromSec, subtractTimes, toSec } from "webviz-core/src/util/time";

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
  min-width: 0;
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

const SMain = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
`;

const SControls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 6px 8px;
  border-bottom: 1px solid #333;
  background: #161616;
`;

const SChip = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: #2a2a2a;
  border: 1px solid #444;
  border-radius: 10px;
  padding: 1px 8px;
`;

const SListWrap = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  position: relative;
`;

const SList = styled.div`
  flex: 1 1 auto;
  overflow: auto;
  font-family: monospace;
  background: #111;
`;

const SRuler = styled.div`
  width: 10px;
  flex: 0 0 10px;
  position: relative;
  background: #1a1a1a;
  border-left: 1px solid #333;
`;

const SRow = styled.div`
  padding: 2px 8px;
  cursor: pointer;
  white-space: pre-wrap;
  word-break: break-word;
  border-left: ${(props: { marked: boolean }) => (props.marked ? "3px solid #4fc3f7" : "3px solid transparent")};
  background: ${(props: { marked: boolean, hovered: boolean, level: string }) => {
    if (props.marked) {
      return "#1d4e89";
    }
    if (props.hovered) {
      return "#2a2a2a";
    }
    if (props.level === "ERROR" || props.level === "FATAL") {
      return "rgba(120, 20, 20, 0.35)";
    }
    if (props.level === "WARN") {
      return "rgba(120, 90, 10, 0.28)";
    }
    return "transparent";
  }};
  color: ${(props: { level: string }) => {
    if (props.level === "ERROR" || props.level === "FATAL") {
      return "#ff8a80";
    }
    if (props.level === "WARN") {
      return "#ffe082";
    }
    if (props.level === "DEBUG") {
      return "#9e9e9e";
    }
    return "#e0e0e0";
  }};
`;

const STimeLine = styled.div`
  height: 0;
  border-top: 2px solid #4fc3f7;
  margin: 2px 0;
`;

const SFollow = styled.button`
  position: absolute;
  right: 22px;
  bottom: 12px;
  z-index: 2;
`;

const SLabel = styled.label`
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 8px;
`;

const SCheck = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
`;

function collectTopicMessages(blocks, streamed, topic: string) {
  const collected = [];
  let usedBlocks = false;
  for (const block of blocks) {
    const messages = block[topic];
    if (!messages) {
      continue;
    }
    usedBlocks = true;
    for (const item of messages) {
      collected.push({ receiveTime: item.receiveTime, message: deepParse(item.message) });
    }
  }
  if (!usedBlocks) {
    return (streamed[topic] || []).map((item) => ({ receiveTime: item.receiveTime, message: item.message }));
  }
  return collected;
}

function blocksAreComplete(blocks, topic: string): boolean {
  if (!blocks.length) {
    return false;
  }
  return blocks.every((block) => Object.prototype.hasOwnProperty.call(block, topic));
}

type Props = {|
  config: LogConfig,
  saveConfig: ($Shape<LogConfig>) => void,
|};

function LogPanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergeLogConfig(rawConfig);
  const panelId = usePanelContext().id;
  const { topics: availableTopics } = useDataSourceInfo();
  const logTopics = React.useMemo(() => availableTopics.filter((topic) => isLogDatatype(topic.datatype)), [
    availableTopics,
  ]);
  const topic = pickDefaultTopic(logTopics, config.topic);
  const selectedTopic = logTopics.find((item) => item.name === topic);
  const datatype = selectedTopic ? selectedTopic.datatype : "";

  const subscribeTopics = React.useMemo(() => (topic ? [topic] : []), [topic]);
  const blocks = useBlocksByTopic(subscribeTopics);
  const streamed = useMessagesByTopic({
    topics: subscribeTopics,
    historySize: Infinity,
    preloadingFallback: true,
  });
  const recorded = blocks.length > 0;

  const { currentTime, startTime, isPlaying, seekPlayback } = useMessagePipeline(
    React.useCallback(
      ({ seekPlayback: seek, playerState: { activeData } }) => ({
        currentTime: activeData?.currentTime,
        startTime: activeData?.startTime,
        isPlaying: !!activeData?.isPlaying,
        seekPlayback: seek,
      }),
      []
    )
  );

  const timeDisplayMethod = useSelector(
    (state) => state.persistedState.panels.playbackConfig.timeDisplayMethod || "ROS"
  );
  const hoverValue = useHoverValue({ componentId: panelId, isTimestampScale: true });
  const setHoverValue = useSetHoverValue();
  const clearHoverValue = useClearHoverValue();
  const hoverTime = React.useMemo(() => {
    if (!hoverValue || hoverValue.type !== "PLAYBACK_SECONDS" || !startTime) {
      return null;
    }
    return TimeUtil.add(startTime, fromSec(hoverValue.value));
  }, [hoverValue, startTime]);

  const parsedLogs = React.useMemo(() => {
    const raw = collectTopicMessages(blocks, streamed, topic);
    const parsed = [];
    raw.forEach((item, index) => {
      const entry = parseLogMessage(item.message, datatype, item.receiveTime, index);
      if (entry) {
        parsed.push(entry);
      }
    });
    parsed.sort((a, b) => TimeUtil.compare(a.receiveTime, b.receiveTime));
    return parsed;
  }, [blocks, streamed, topic, datatype]);

  const [filtering, setFiltering] = React.useState(false);
  const searchKey = config.searchTerms.join("\n");
  React.useEffect(() => {
    if (!recorded) {
      setFiltering(false);
      return undefined;
    }
    setFiltering(true);
    const handle = setTimeout(() => setFiltering(false), 500);
    return () => clearTimeout(handle);
  }, [searchKey, recorded, topic]);

  const namespaces = React.useMemo(() => namespacesFromLogs(parsedLogs), [parsedLogs]);
  const filteredLogs = React.useMemo(() => filterLogs(parsedLogs, { ...config, topic }), [parsedLogs, config, topic]);
  const [following, setFollowing] = React.useState(true);
  const [searchDraft, setSearchDraft] = React.useState("");
  const visibleLogs = React.useMemo(() => {
    if (!recorded || !isPlaying || !following || !currentTime) {
      return filteredLogs;
    }
    return filteredLogs.filter(
      (entry) => TimeUtil.isLessThan(entry.receiveTime, currentTime) || TimeUtil.areSame(entry.receiveTime, currentTime)
    );
  }, [filteredLogs, recorded, isPlaying, following, currentTime]);

  const lineIndex = currentTimeLineIndex(visibleLogs, currentTime);
  const hoverIndex = nearestLogIndex(visibleLogs, hoverTime);

  const listRef = React.useRef<?HTMLDivElement>(null);
  const lineRef = React.useRef<?HTMLDivElement>(null);
  const followingRef = React.useRef(true);
  const programmaticScrollRef = React.useRef(false);
  const lastTimeRef = React.useRef<?Time>(currentTime);
  const lastPlayingRef = React.useRef(isPlaying);

  const setFollow = React.useCallback((next: boolean) => {
    followingRef.current = next;
    setFollowing(next);
  }, []);

  const scrollToFollow = React.useCallback(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    programmaticScrollRef.current = true;
    if (!recorded) {
      list.scrollTop = list.scrollHeight;
    } else if (lineRef.current) {
      const line = lineRef.current;
      if (isPlaying) {
        list.scrollTop = Math.max(0, line.offsetTop - list.clientHeight + 24);
      } else {
        list.scrollTop = Math.max(0, line.offsetTop - list.clientHeight / 2);
      }
    }
    requestAnimationFrame(() => {
      programmaticScrollRef.current = false;
    });
  }, [recorded, isPlaying]);

  React.useEffect(() => {
    const previousTime = lastTimeRef.current;
    const previousPlaying = lastPlayingRef.current;
    lastTimeRef.current = currentTime;
    lastPlayingRef.current = isPlaying;
    if (isPlaying && !previousPlaying) {
      setFollow(true);
    } else if (currentTime && previousTime && !TimeUtil.areSame(currentTime, previousTime) && !isPlaying) {
      setFollow(true);
    }
  }, [currentTime, isPlaying, setFollow]);

  React.useEffect(() => {
    if (following) {
      scrollToFollow();
    }
  }, [following, visibleLogs, currentTime, isPlaying, scrollToFollow]);

  const onListScroll = () => {
    if (programmaticScrollRef.current) {
      return;
    }
    setFollow(false);
  };

  const seekTo = (time: Time) => {
    if (seekPlayback) {
      seekPlayback(time);
    }
    setFollow(true);
  };

  const previewTime = (time: Time) => {
    if (!startTime) {
      return;
    }
    setHoverValue({
      componentId: panelId,
      type: "PLAYBACK_SECONDS",
      value: toSec(subtractTimes(time, startTime)),
    });
  };

  const addSearchTerm = () => {
    const term = searchDraft.trim();
    if (!term || config.searchTerms.includes(term)) {
      setSearchDraft("");
      return;
    }
    saveConfig({ searchTerms: [...config.searchTerms, term] });
    setSearchDraft("");
  };

  const updateVisibility = (key: string, value: boolean) => {
    saveConfig({ visibility: { ...config.visibility, [key]: value } });
  };

  const toggleNamespace = (name: string, enabled: boolean) => {
    const hidden = new Set(config.hiddenNamespaces);
    if (enabled) {
      hidden.delete(name);
    } else {
      hidden.add(name);
    }
    saveConfig({ hiddenNamespaces: Array.from(hidden) });
  };

  const showDateToggle = timeDisplayMethod !== "ROS";
  const showTimezoneToggle = timeDisplayMethod !== "ROS";
  const atBottom = () => {
    const list = listRef.current;
    if (!list) {
      return true;
    }
    return list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  };
  const [showScrollBottom, setShowScrollBottom] = React.useState(false);

  return (
    <SPanel data-test="log-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="log-settings">
          <SLabel>
            Topic
            <select data-test="log-topic" value={topic} onChange={(event) => saveConfig({ topic: event.target.value })}>
              {logTopics.length === 0 && <option value="">No log topics</option>}
              {logTopics.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          </SLabel>
          <SLabel>
            Log level
            <select
              data-test="log-level"
              value={config.minLogLevel}
              onChange={(event) => saveConfig({ minLogLevel: ((event.target.value: any): CanonicalLevel) })}>
              {MIN_LEVEL_OPTIONS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </SLabel>
          <SLabel>
            Font size
            <input
              data-test="log-font-size"
              type="number"
              min="8"
              max="32"
              value={config.fontSize}
              onChange={(event) => saveConfig({ fontSize: Number(event.target.value) || 12 })}
            />
          </SLabel>
          <div>
            <strong>Namespaces</strong>
            {namespaces.length === 0 && <div>No namespaces yet</div>}
            {namespaces.map((name) => (
              <SCheck key={name}>
                <input
                  data-test={`log-namespace-${name}`}
                  type="checkbox"
                  checked={!config.hiddenNamespaces.includes(name)}
                  onChange={(event) => toggleNamespace(name, event.target.checked)}
                />
                {name}
              </SCheck>
            ))}
          </div>
          <div style={{ marginTop: 10 }}>
            <strong>Visibility</strong>
            <SCheck>
              <input
                data-test="log-visibility-level"
                type="checkbox"
                checked={config.visibility.level}
                onChange={(event) => updateVisibility("level", event.target.checked)}
              />
              Level
            </SCheck>
            {showDateToggle && (
              <SCheck>
                <input
                  data-test="log-visibility-date"
                  type="checkbox"
                  checked={config.visibility.date}
                  onChange={(event) => updateVisibility("date", event.target.checked)}
                />
                Date
              </SCheck>
            )}
            <SCheck>
              <input
                data-test="log-visibility-time"
                type="checkbox"
                checked={config.visibility.time}
                onChange={(event) => updateVisibility("time", event.target.checked)}
              />
              Time
            </SCheck>
            {showTimezoneToggle && (
              <SCheck>
                <input
                  data-test="log-visibility-timezone"
                  type="checkbox"
                  checked={config.visibility.timezone}
                  onChange={(event) => updateVisibility("timezone", event.target.checked)}
                />
                Timezone
              </SCheck>
            )}
            <SCheck>
              <input
                data-test="log-visibility-name"
                type="checkbox"
                checked={config.visibility.name}
                onChange={(event) => updateVisibility("name", event.target.checked)}
              />
              Name
            </SCheck>
            <SCheck>
              <input
                data-test="log-visibility-source"
                type="checkbox"
                checked={config.visibility.sourceLocation}
                onChange={(event) => updateVisibility("sourceLocation", event.target.checked)}
              />
              Source location
            </SCheck>
          </div>
        </SSettings>
        <SMain>
          <SControls>
            {config.searchTerms.map((term) => (
              <SChip key={term} data-test={`log-search-chip-${term}`}>
                {term}
                <button
                  data-test={`log-search-remove-${term}`}
                  onClick={() => saveConfig({ searchTerms: config.searchTerms.filter((item) => item !== term) })}>
                  ×
                </button>
              </SChip>
            ))}
            <input
              data-test="log-search"
              placeholder="Filter message text, Enter to add"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  addSearchTerm();
                }
              }}
            />
            <span data-test="log-message-count">{visibleLogs.length} messages</span>
          </SControls>
          {filtering && (
            <div data-test="log-filtering" style={{ padding: "4px 8px", background: "#333" }}>
              Filtering messages…
            </div>
          )}
          {recorded && !blocksAreComplete(blocks, topic) && !parsedLogs.length && (
            <EmptyState>Loading log messages…</EmptyState>
          )}
          {!topic && <EmptyState>Waiting for Log messages</EmptyState>}
          <SListWrap>
            <SList
              data-test="log-list"
              ref={listRef}
              style={{ fontSize: config.fontSize }}
              onScroll={() => {
                onListScroll();
                setShowScrollBottom(!recorded && !atBottom());
              }}>
              {visibleLogs.map((entry, index) => (
                <React.Fragment key={entry.id}>
                  {index === lineIndex && (
                    <STimeLine data-test="log-current-time-line" ref={lineRef} title="Current time" />
                  )}
                  <SRow
                    data-test="log-row"
                    data-receive-time={`${entry.receiveTime.sec}.${String(entry.receiveTime.nsec).padStart(9, "0")}`}
                    data-level={entry.level}
                    data-name={entry.name}
                    data-marked={index === hoverIndex ? "true" : "false"}
                    marked={index === hoverIndex}
                    hovered={false}
                    level={entry.level}
                    onClick={() => seekTo(entry.receiveTime)}
                    onMouseEnter={() => previewTime(entry.receiveTime)}
                    onMouseLeave={() => clearHoverValue(panelId)}>
                    {formatLogLine(entry, config.visibility, timeDisplayMethod)}
                  </SRow>
                </React.Fragment>
              ))}
              {lineIndex === visibleLogs.length && (
                <STimeLine data-test="log-current-time-line" ref={lineRef} title="Current time" />
              )}
            </SList>
            {recorded && (
              <SRuler data-test="log-overview-ruler">
                {visibleLogs.map((entry, index) => {
                  if (!isWarningOrAbove(entry.level) || visibleLogs.length === 0) {
                    return null;
                  }
                  const top = `${(index / Math.max(visibleLogs.length, 1)) * 100}%`;
                  return (
                    <div
                      key={`mark-${entry.id}`}
                      data-test={isErrorOrAbove(entry.level) ? "log-ruler-error" : "log-ruler-warn"}
                      title={entry.message}
                      onClick={() => {
                        const list = listRef.current;
                        const row =
                          list &&
                          list.querySelector(
                            `[data-receive-time="${entry.receiveTime.sec}.${String(entry.receiveTime.nsec).padStart(
                              9,
                              "0"
                            )}"]`
                          );
                        if (list && row) {
                          setFollow(false);
                          list.scrollTop = Math.max(0, row.offsetTop - list.clientHeight / 3);
                        }
                      }}
                      style={{
                        position: "absolute",
                        left: 1,
                        right: 1,
                        top,
                        height: 3,
                        cursor: "pointer",
                        background: isErrorOrAbove(entry.level) ? "#f44336" : "#ffeb3b",
                      }}
                    />
                  );
                })}
              </SRuler>
            )}
            {recorded && !following && (
              <SFollow data-test="log-follow" onClick={() => setFollow(true)}>
                Follow playback
              </SFollow>
            )}
            {!recorded && showScrollBottom && (
              <SFollow
                data-test="log-scroll-bottom"
                onClick={() => {
                  setFollow(true);
                  scrollToFollow();
                }}>
                Scroll to bottom
              </SFollow>
            )}
          </SListWrap>
        </SMain>
      </SRoot>
    </SPanel>
  );
}

LogPanel.panelType = "Log";
LogPanel.defaultConfig = DEFAULT_LOG_CONFIG;

export default hot(Panel<LogConfig>(LogPanel));

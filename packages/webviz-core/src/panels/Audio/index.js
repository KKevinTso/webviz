// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { type SyntheticMouseEvent } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import { timeStretch } from "./audioDecode";
import {
  DEFAULT_AUDIO_CONFIG,
  isCruiseAudioDatatype,
  isFoxgloveAudioDatatype,
  mergeAudioConfig,
  pickDefaultTopic,
  type AudioConfig,
} from "./audioMessages";
import { buildTimeline, sliceWindow, waveformBounds, type TimelineAudio } from "./audioTimeline";
import CruiseAudioPanel from "./CruiseAudioPanel";
import helpContent from "./index.help.md";
import Dimensions from "webviz-core/src/components/Dimensions";
import EmptyState from "webviz-core/src/components/EmptyState";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import { useBlocksByTopic, useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import { deepParse } from "webviz-core/src/util/binaryObjects";
import { subtractTimes, toSec } from "webviz-core/src/util/time";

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
  background: #111;
`;

const SStatus = styled.div`
  padding: 8px 12px;
  border-bottom: 1px solid #333;
  font-size: 12px;
  color: #ddd;
`;

const SCanvasWrap = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
`;

const SWarning = styled.div`
  padding: 6px 12px;
  color: #f0c14b;
  font-size: 12px;
`;

type Props = {|
  config: AudioConfig,
  saveConfig: ($Shape<AudioConfig>) => void,
|};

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
    return (streamed[topic] || []).map((item) => ({
      receiveTime: item.receiveTime,
      message: deepParse(item.message),
    }));
  }
  return collected;
}

function drawWaveform(canvas: HTMLCanvasElement, timeline: TimelineAudio, color: string, playheadRatio: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, width, height);
  const bounds = waveformBounds(timeline.samples, Math.max(1, width));
  const mid = height / 2;
  ctx.fillStyle = color;
  for (let x = 0; x < bounds.length; x++) {
    const bound = bounds[x];
    const y1 = mid - bound.max * (mid - 4);
    const y2 = mid - bound.min * (mid - 4);
    ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
  }
  const playX = Math.round(playheadRatio * width);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(playX, 0, 2, height);
}

function FoxgloveAudio({ config: rawConfig, saveConfig }: Props) {
  const config = mergeAudioConfig(rawConfig);
  const { topics, datatypes } = useDataSourceInfo();
  const audioTopics = React.useMemo(
    () =>
      topics.filter(
        (topic) => isFoxgloveAudioDatatype(topic.datatype) || isCruiseAudioDatatype(topic.datatype, datatypes)
      ),
    [topics, datatypes]
  );
  const foxgloveTopics = React.useMemo(() => topics.filter((topic) => isFoxgloveAudioDatatype(topic.datatype)), [
    topics,
  ]);
  const topic = pickDefaultTopic(
    foxgloveTopics.length ? foxgloveTopics : audioTopics,
    config.topic || config.topicToRender
  );
  const selected = topics.find((item) => item.name === topic);
  const datatype = selected ? selected.datatype : "";

  const subscribeTopics = React.useMemo(() => (topic ? [topic] : []), [topic]);
  const blocks = useBlocksByTopic(subscribeTopics);
  const streamed = useMessagesByTopic({
    topics: subscribeTopics,
    historySize: Infinity,
    preloadingFallback: true,
  });
  const recorded = blocks.length > 0;

  const { currentTime, startTime, endTime, isPlaying, speed, seekPlayback } = useMessagePipeline(
    React.useCallback(
      ({ seekPlayback: seek, playerState: { activeData } }) => ({
        currentTime: activeData?.currentTime,
        startTime: activeData?.startTime,
        endTime: activeData?.endTime,
        isPlaying: !!activeData?.isPlaying,
        speed: activeData?.speed || 1,
        seekPlayback: seek,
      }),
      []
    )
  );

  const messages = React.useMemo(() => collectTopicMessages(blocks, streamed, topic), [blocks, streamed, topic]);
  const [timeline, setTimeline] = React.useState<?TimelineAudio>(null);
  const [decodeError, setDecodeError] = React.useState<?string>(null);

  React.useEffect(() => {
    let cancelled = false;
    if (!topic || !isFoxgloveAudioDatatype(datatype)) {
      setTimeline(null);
      return undefined;
    }
    buildTimeline(messages, datatype, recorded ? startTime : null, recorded ? endTime : null)
      .then((next) => {
        if (!cancelled) {
          setTimeline(next);
          setDecodeError(null);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setDecodeError(error.message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [messages, datatype, topic, recorded, startTime, endTime]);

  const canvasRef = React.useRef<?HTMLCanvasElement>(null);
  const audioContextRef = React.useRef<?AudioContext>(null);
  const sourceRef = React.useRef<?AudioBufferSourceNode>(null);
  const gainRef = React.useRef<?GainNode>(null);

  const stopPlayback = React.useCallback(() => {
    if (sourceRef.current) {
      try {
        sourceRef.current.stop();
      } catch (_error) {
        // Source may already have ended.
      }
      sourceRef.current = null;
    }
  }, []);

  React.useEffect(() => () => stopPlayback(), [stopPlayback]);

  const currentOffsetSec =
    timeline && currentTime ? Math.max(0, toSec(subtractTimes(currentTime, timeline.startTime))) : 0;
  const visibleTimeline = React.useMemo(() => {
    if (!timeline) {
      return null;
    }
    if (recorded) {
      return timeline;
    }
    return {
      ...timeline,
      samples: sliceWindow(
        timeline.samples,
        timeline.sampleRate,
        currentOffsetSec || timeline.durationSec,
        config.windowSize
      ),
    };
  }, [timeline, recorded, currentOffsetSec, config.windowSize]);

  const playheadRatio = React.useMemo(() => {
    if (!visibleTimeline || visibleTimeline.durationSec <= 0) {
      return 0;
    }
    if (!recorded) {
      return 1;
    }
    return Math.min(1, Math.max(0, currentOffsetSec / visibleTimeline.durationSec));
  }, [visibleTimeline, recorded, currentOffsetSec]);

  const tooSlow = speed < 0.01;
  const playingAudio = !!(isPlaying && visibleTimeline && visibleTimeline.samples.length && !config.mute && !tooSlow);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && visibleTimeline) {
      drawWaveform(canvas, visibleTimeline, config.color, playheadRatio);
    }
  }, [visibleTimeline, config.color, playheadRatio]);

  React.useEffect(() => {
    stopPlayback();
    if (!playingAudio || !timeline || !currentTime) {
      return undefined;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      return undefined;
    }
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContextClass();
    }
    const audioContext = audioContextRef.current;
    if (!gainRef.current) {
      gainRef.current = audioContext.createGain();
      gainRef.current.connect(audioContext.destination);
    }
    gainRef.current.gain.setValueAtTime(config.mute ? 0 : config.volume, audioContext.currentTime);
    const startSample = Math.max(0, Math.floor(currentOffsetSec * timeline.sampleRate));
    let samples = timeline.samples.subarray(startSample);
    if (!recorded) {
      samples = visibleTimeline ? visibleTimeline.samples : samples;
    }
    if (config.preservePitch && speed !== 1) {
      samples = timeStretch(samples, speed);
    }
    if (!samples.length) {
      return undefined;
    }
    const buffer = audioContext.createBuffer(1, samples.length, timeline.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = config.preservePitch ? 1 : speed;
    source.connect(gainRef.current);
    const start = () => {
      source.start();
      sourceRef.current = source;
    };
    if (audioContext.state === "suspended") {
      audioContext.resume().then(start);
    } else {
      start();
    }
    return () => stopPlayback();
  }, [
    playingAudio,
    timeline,
    currentTime,
    currentOffsetSec,
    config.mute,
    config.volume,
    config.preservePitch,
    speed,
    recorded,
    visibleTimeline,
    stopPlayback,
  ]);

  const onCanvasClick = (event: SyntheticMouseEvent<HTMLCanvasElement>) => {
    if (!timeline || !seekPlayback || !recorded) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const seconds = ratio * timeline.durationSec;
    const whole = Math.floor(seconds);
    let nsec = timeline.startTime.nsec + Math.round((seconds - whole) * 1e9);
    let sec = timeline.startTime.sec + whole;
    if (nsec >= 1e9) {
      nsec -= 1e9;
      sec += 1;
    }
    seekPlayback({ sec, nsec });
  };

  const status = !topic
    ? "No RawAudio or CompressedAudio topic"
    : !timeline
    ? `Waiting for ${topic}`
    : `${topic} · ${timeline.format || "unknown"} · ${timeline.sampleRate} Hz · ${timeline.numberOfChannels} ch · ${
        playingAudio ? "Playing" : isPlaying ? "Silent" : "Paused"
      }${config.mute ? " · Muted" : ""} · ${config.preservePitch ? "Preserve pitch" : "Resample"}`;

  return (
    <SPanel data-test="audio-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="audio-settings">
          <SLabel>
            Topic
            <select
              data-test="audio-topic"
              value={topic}
              onChange={(event) => saveConfig({ topic: event.target.value, topicToRender: event.target.value })}>
              {foxgloveTopics.length === 0 && <option value="">No audio topics</option>}
              {foxgloveTopics.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          </SLabel>
          <SLabel>
            Color
            <input
              data-test="audio-color"
              type="color"
              value={config.color}
              onChange={(event) => saveConfig({ color: event.target.value })}
            />
          </SLabel>
          <SLabel>
            Volume
            <input
              data-test="audio-volume"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={config.volume}
              onChange={(event) => saveConfig({ volume: Number(event.target.value) })}
            />
            <span data-test="audio-volume-value">{config.volume.toFixed(2)}</span>
          </SLabel>
          <SCheck>
            <input
              data-test="audio-mute"
              type="checkbox"
              checked={config.mute}
              onChange={(event) => saveConfig({ mute: event.target.checked })}
            />
            Mute
          </SCheck>
          <SCheck>
            <input
              data-test="audio-preserve-pitch"
              type="checkbox"
              checked={config.preservePitch}
              onChange={(event) => saveConfig({ preservePitch: event.target.checked })}
            />
            Preserve pitch
          </SCheck>
          <SLabel>
            Window size
            <input
              data-test="audio-window-size"
              type="number"
              min="0.5"
              step="0.5"
              value={config.windowSize}
              disabled={recorded}
              onChange={(event) =>
                saveConfig({ windowSize: Number(event.target.value) || DEFAULT_AUDIO_CONFIG.windowSize })
              }
            />
            <span>Live sources only</span>
          </SLabel>
        </SSettings>
        <SMain>
          <SStatus data-test="audio-status">{status}</SStatus>
          {tooSlow && <SWarning data-test="audio-speed-warning">No audio plays at speeds below 0.01x</SWarning>}
          {(decodeError || (timeline && timeline.warnings[0])) && (
            <SWarning data-test="audio-warning">{decodeError || (timeline && timeline.warnings[0])}</SWarning>
          )}
          {!topic && <EmptyState>No audio messages</EmptyState>}
          {topic && (
            <SCanvasWrap>
              <Dimensions>
                {({ width, height }) => (
                  <canvas
                    data-test="audio-waveform"
                    ref={canvasRef}
                    width={Math.max(1, width)}
                    height={Math.max(1, height)}
                    onClick={onCanvasClick}
                    style={{ width: "100%", height: "100%", display: "block" }}
                  />
                )}
              </Dimensions>
            </SCanvasWrap>
          )}
        </SMain>
      </SRoot>
    </SPanel>
  );
}

function Audio(props: Props) {
  const config = mergeAudioConfig(props.config);
  const { topics, datatypes } = useDataSourceInfo();
  const configured = config.topic || config.topicToRender;
  const selected = configured ? topics.find((topic) => topic.name === configured) : null;
  const hasFoxglove = topics.some((topic) => isFoxgloveAudioDatatype(topic.datatype));
  const cruiseOnly =
    !hasFoxglove &&
    ((selected && isCruiseAudioDatatype(selected.datatype, datatypes)) ||
      topics.some((topic) => isCruiseAudioDatatype(topic.datatype, datatypes)));
  if (cruiseOnly) {
    return <CruiseAudioPanel {...props} />;
  }
  return <FoxgloveAudio {...props} />;
}

Audio.panelType = "Audio";
Audio.defaultConfig = DEFAULT_AUDIO_CONFIG;

export default hot(Panel<AudioConfig>(Audio));

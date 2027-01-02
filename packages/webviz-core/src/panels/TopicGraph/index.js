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
  DEFAULT_TOPIC_GRAPH_CONFIG,
  TOPIC_GROUP_LABELS,
  TOPIC_GROUPS,
  comparisonAvailable,
  mergeTopicGraphConfig,
  type TopicGraphConfig,
  type TopicGroup,
} from "./topicGraphConfig";
import { buildTopicGraphModel, fitTransform, layoutTopicGraph, type LaidOutItem } from "./topicGraphModel";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import useDataSourceInfo from "webviz-core/src/PanelAPI/useDataSourceInfo";
import { PlayerCapabilities } from "webviz-core/src/players/types";

type Props = {|
  config: TopicGraphConfig,
  saveConfig: ($Shape<TopicGraphConfig>) => void,
|};

const SPanel = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
`;

const SBody = styled.div`
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  background: #f4f5f7;
  overflow: hidden;
`;

const SStatus = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  color: #333;
  font-size: 13px;
  text-align: center;
  line-height: 1.5;
`;

const SControls = styled.div`
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  z-index: 2;
`;

const SControl = styled.button`
  width: 36px;
  height: 32px;
  border: 1px solid #cfd4dc;
  background: #fff;
  color: #334;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
`;

const SPopover = styled.div`
  position: absolute;
  top: 10px;
  right: 54px;
  width: 260px;
  background: #fff;
  border: 1px solid #d5dbe3;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  padding: 10px 12px 12px;
  z-index: 3;
`;

const SPopoverTitle = styled.div`
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 8px;
  color: #222;
`;

const SRadio = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #222;
  margin: 6px 0;
  cursor: pointer;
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
`;

const SSvg = styled.svg`
  width: 100%;
  height: 100%;
  display: block;
`;

function itemStyle(kind: string) {
  if (kind === "node") {
    return { fill: "#f3e8ff", stroke: "#7c3aed", dash: undefined, text: "#5b21b6" };
  }
  if (kind === "service") {
    return { fill: "#eff6ff", stroke: "#2563eb", dash: "4 3", text: "#1d4ed8" };
  }
  return { fill: "#f3f4f6", stroke: "#9ca3af", dash: undefined, text: "#374151" };
}

function edgePath(from: LaidOutItem, to: LaidOutItem, orientation: string): string {
  if (orientation === "horizontal") {
    const x1 = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const x2 = to.x;
    const y2 = to.y + to.height / 2;
    const mid = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
  }
  const x1 = from.x + from.width / 2;
  const y1 = from.y + from.height;
  const x2 = to.x + to.width / 2;
  const y2 = to.y;
  const mid = (y1 + y2) / 2;
  return `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
}

function TopicGraphPanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergeTopicGraphConfig(rawConfig);
  const { topics, capabilities } = useDataSourceInfo();
  const { connectionGraph, connectionGraphReady } = useMessagePipeline(
    useCallback(
      (messagePipeline) => ({
        connectionGraph: messagePipeline.playerState.activeData?.connectionGraph,
        connectionGraphReady: !!messagePipeline.playerState.activeData?.connectionGraphReady,
      }),
      []
    )
  );
  const comparison = comparisonAvailable(topics);
  const supportsGraph = capabilities.includes(PlayerCapabilities.connectionGraph);
  const model = useMemo(
    () =>
      buildTopicGraphModel(connectionGraph, {
        topicGroup: config.topicGroup,
        showServices: config.showServices,
        dataSource: config.dataSource,
        comparison,
      }),
    [connectionGraph, config.topicGroup, config.showServices, config.dataSource, comparison]
  );
  const [offsets, setOffsets] = useState<{ [string]: { x: number, y: number } }>({});
  const laidOut = useMemo(() => layoutTopicGraph(model, config.orientation, offsets), [
    model,
    config.orientation,
    offsets,
  ]);
  const itemById = useMemo(() => {
    const map = {};
    laidOut.forEach((item) => {
      map[item.id] = item;
    });
    return map;
  }, [laidOut]);

  const viewportRef = useRef<?HTMLDivElement>(null);
  const svgRef = useRef<?SVGSVGElement>(null);
  const [viewport, setViewport] = useState({ width: 640, height: 400 });
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const [topicMenuOpen, setTopicMenuOpen] = useState(false);
  const dragRef = useRef<?{|
    kind: "item" | "pan",
    id?: string,
    startX: number,
    startY: number,
    originX: number,
    originY: number,
  |}>(null);
  const [panning, setPanning] = useState(false);
  const graphKey = laidOut.map((item) => item.id).join("|") + config.orientation + String(config.showServices);

  const saveMerged = useCallback((patch: $Shape<TopicGraphConfig> | { [string]: mixed }) => {
    saveConfig(mergeTopicGraphConfig({ ...config, ...patch }));
  }, [config, saveConfig]);

  const zoomFit = useCallback(() => {
    setTransform(fitTransform(laidOut, viewport));
  }, [laidOut, viewport]);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      const { width, height } = entry.contentRect;
      setViewport({ width: Math.max(1, width), height: Math.max(1, height) });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    zoomFit();
  }, [graphKey, viewport.width, viewport.height]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const node = svgRef.current;
    if (!node) {
      return undefined;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const cursorX = event.clientX - rect.left;
      const cursorY = event.clientY - rect.top;
      const current = transformRef.current;
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextScale = Math.min(3.5, Math.max(0.15, current.scale * factor));
      const graphX = (cursorX - current.x) / current.scale;
      const graphY = (cursorY - current.y) / current.scale;
      setTransform({
        scale: nextScale,
        x: cursorX - graphX * nextScale,
        y: cursorY - graphY * nextScale,
      });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [supportsGraph, connectionGraphReady]);

  const onPointerMove = useCallback((event: MouseEvent) => {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (drag.kind === "pan") {
      setTransform((current) => ({ ...current, x: drag.originX + dx, y: drag.originY + dy }));
      return;
    }
    if (!drag.id) {
      return;
    }
    const scale = transformRef.current.scale || 1;
    setOffsets((current) => ({
      ...current,
      [drag.id]: { x: drag.originX + dx / scale, y: drag.originY + dy / scale },
    }));
  }, []);

  const onPointerUp = useCallback(() => {
    dragRef.current = null;
    setPanning(false);
    window.removeEventListener("mousemove", onPointerMove);
    window.removeEventListener("mouseup", onPointerUp);
  }, [onPointerMove]);

  const startDrag = useCallback((event: SyntheticMouseEvent<any>, kind: "item" | "pan", item?: LaidOutItem) => {
    event.preventDefault();
    event.stopPropagation();
    const currentOffset = item ? offsets[item.id] || { x: 0, y: 0 } : { x: 0, y: 0 };
    dragRef.current = {
      kind,
      id: item && item.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: kind === "pan" ? transformRef.current.x : currentOffset.x,
      originY: kind === "pan" ? transformRef.current.y : currentOffset.y,
    };
    setPanning(kind === "pan");
    window.addEventListener("mousemove", onPointerMove);
    window.addEventListener("mouseup", onPointerUp);
  }, [offsets, onPointerMove, onPointerUp]);

  let status = "";
  if (!supportsGraph) {
    status =
      "A live connection is required. Recorded files do not provide a node, topic, and service connection graph.";
  } else if (!connectionGraphReady) {
    status = "Waiting for the live connection graph.";
  } else if (laidOut.length === 0) {
    status = "The live connection graph is empty.";
  }

  const topicGroupLabel = `Showing ${TOPIC_GROUP_LABELS[config.topicGroup].toLowerCase()}`;
  const servicesLabel = config.showServices ? "Showing services" : "Hiding services";

  return (
    <SPanel data-test="topic-graph-panel">
      <PanelToolbar helpContent={helpContent}>
        {comparison ? (
          <SSourceWrap>
            Data source
            <SSource
              data-test="topic-graph-data-source"
              value={config.dataSource}
              onChange={(event) => saveMerged({ dataSource: event.target.value === "B" ? "B" : "A" })}>
              <option value="A">Slot A</option>
              <option value="B">Slot B</option>
            </SSource>
          </SSourceWrap>
        ) : null}
      </PanelToolbar>
      <SBody ref={viewportRef} data-test="topic-graph-body">
        <SControls>
          <SControl type="button" data-test="topic-graph-zoom-fit" title="Zoom fit" onClick={zoomFit}>
            ⛶
          </SControl>
          <SControl
            type="button"
            data-test="topic-graph-orientation"
            title="Orientation"
            onClick={() => saveMerged({ orientation: config.orientation === "vertical" ? "horizontal" : "vertical" })}>
            {config.orientation === "vertical" ? "↕" : "↔"}
          </SControl>
          <SControl
            type="button"
            data-test="topic-graph-topic-groups"
            title={topicGroupLabel}
            style={{ background: topicMenuOpen ? "#e8eefc" : "#fff" }}
            onClick={() => setTopicMenuOpen((open) => !open)}>
            ⧉
          </SControl>
          <SControl
            type="button"
            data-test="topic-graph-services"
            title={servicesLabel}
            style={{ background: config.showServices ? "#fff" : "#e8eefc" }}
            onClick={() => saveMerged({ showServices: !config.showServices })}>
            {config.showServices ? "S" : "–"}
          </SControl>
        </SControls>
        {topicMenuOpen ? (
          <SPopover data-test="topic-graph-topic-menu">
            <SPopoverTitle>Topics</SPopoverTitle>
            {TOPIC_GROUPS.map((group) => (
              <SRadio key={group}>
                <input
                  type="radio"
                  name="topic-graph-topic-group"
                  data-test={`topic-graph-group-${group}`}
                  checked={config.topicGroup === group}
                  onChange={() => {
                    saveMerged({ topicGroup: ((group: any): TopicGroup) });
                    setTopicMenuOpen(false);
                  }}
                />
                {TOPIC_GROUP_LABELS[group]}
              </SRadio>
            ))}
          </SPopover>
        ) : null}
        {status ? (
          <SStatus data-test="topic-graph-status">{status}</SStatus>
        ) : (
          <SSvg
            ref={svgRef}
            data-test="topic-graph-svg"
            data-scale={String(transform.scale)}
            data-orientation={config.orientation}
            style={{ cursor: panning ? "grabbing" : "default" }}
            onMouseDown={(event) => startDrag(event, "pan")}>
            <defs>
              <marker id="topic-graph-arrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#6b7280" />
              </marker>
            </defs>
            <g transform={`translate(${transform.x} ${transform.y}) scale(${transform.scale})`}>
              {model.edges.map((edge) => {
                const from = itemById[edge.from];
                const to = itemById[edge.to];
                if (!from || !to) {
                  return null;
                }
                return (
                  <path
                    key={edge.id}
                    data-test="topic-graph-edge"
                    data-from={edge.from}
                    data-to={edge.to}
                    d={edgePath(from, to, config.orientation)}
                    fill="none"
                    stroke="#6b7280"
                    strokeWidth="1.4"
                    markerEnd="url(#topic-graph-arrow)"
                  />
                );
              })}
              {laidOut.map((item) => {
                const style = itemStyle(item.kind);
                return (
                  <g
                    key={item.id}
                    data-test={`topic-graph-item-${item.kind}`}
                    data-id={item.id}
                    data-label={item.label}
                    data-x={String(item.x)}
                    data-y={String(item.y)}
                    transform={`translate(${item.x} ${item.y})`}
                    onMouseDown={(event) => startDrag(event, "item", item)}
                    style={{ cursor: "move" }}>
                    <rect
                      width={item.width}
                      height={item.height}
                      rx="8"
                      ry="8"
                      fill={style.fill}
                      stroke={style.stroke}
                      strokeWidth="1.5"
                      strokeDasharray={style.dash}
                    />
                    <text
                      x={item.width / 2}
                      y={item.height / 2 + 4}
                      textAnchor="middle"
                      fill={style.text}
                      fontFamily="monospace"
                      fontSize="11">
                      {item.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </SSvg>
        )}
        <div data-test="topic-graph-topic-group-label" style={{ display: "none" }}>
          {topicGroupLabel}
        </div>
        <div data-test="topic-graph-services-label" style={{ display: "none" }}>
          {servicesLabel}
        </div>
      </SBody>
    </SPanel>
  );
}

TopicGraphPanel.panelType = "TopicGraph";
TopicGraphPanel.defaultConfig = DEFAULT_TOPIC_GRAPH_CONFIG;

export default hot(Panel<TopicGraphConfig>(TopicGraphPanel));

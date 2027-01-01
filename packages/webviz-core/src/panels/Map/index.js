// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { last } from "lodash";
import * as React from "react";
import { hot } from "react-hot-loader/root";
import { TimeUtil, type Time } from "rosbag";
import styled from "styled-components";
import uuid from "uuid";

import helpContent from "./index.help.md";
import { createLeafletLayer, specForLayer, type OverlayLayerType } from "./mapLayers";
import {
  automaticColorForTopic,
  DEFAULT_MAP_CONFIG,
  extractFixesFromMessage,
  extractGeoJsonFromMessage,
  filterFixesByTimeRange,
  filterGeoJsonByTimeRange,
  headingArrowOffset,
  isGeoJsonDatatype,
  isMapDatatype,
  leafletStyleFromProperties,
  mergeTopicConfig,
  orderedTopics,
  resolvePointStyle,
  tooltipHtml,
  tooltipRowsForGeoJson,
  topicHasHeading,
  topicHasVelocity,
  velocityPixels,
  type MapConfig,
  type MapFix,
  type MapGeoFeature,
  type MapLayerConfig,
  type MapTopicConfig,
  type PointStyle,
} from "./mapMessages";
import Dimensions from "webviz-core/src/components/Dimensions";
import EmptyState from "webviz-core/src/components/EmptyState";
import { useClearHoverValue, useHoverValue, useSetHoverValue } from "webviz-core/src/components/HoverBar/context";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import { usePanelContext } from "webviz-core/src/components/PanelContext";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import { useBlocksByTopic, useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import { deepParse } from "webviz-core/src/util/binaryObjects";
import { fromSec, subtractTimes, toSec } from "webviz-core/src/util/time";

const SRoot = styled.div`
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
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

const SMapWrap = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  position: relative;
  background: #111;
  height: 100%;
`;

const SSection = styled.div`
  margin-bottom: 10px;
`;

const SLabel = styled.label`
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 6px;
`;

const SRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
`;

const STopicCard = styled.div`
  border: 1px solid #333;
  border-radius: 4px;
  padding: 6px;
  margin-bottom: 6px;
  background: #161616;
`;

function markerSvg(style: PointStyle, color: string, size: number, heading: ?number, highlight: boolean): string {
  const stroke = highlight ? "#ffffff" : color;
  const half = size / 2;
  const rotate = style === "arrowhead" && heading != null ? (heading * 180) / Math.PI : 0;
  let shape = `<circle cx="${half}" cy="${half}" r="${Math.max(
    2,
    half - 1
  )}" fill="${color}" stroke="${stroke}" stroke-width="${highlight ? 2 : 1}" />`;
  if (style === "square") {
    shape = `<rect x="1" y="1" width="${size - 2}" height="${size -
      2}" fill="${color}" stroke="${stroke}" stroke-width="${highlight ? 2 : 1}" />`;
  } else if (style === "diamond") {
    shape = `<polygon points="${half},1 ${size - 1},${half} ${half},${size -
      1} 1,${half}" fill="${color}" stroke="${stroke}" />`;
  } else if (style === "plus") {
    shape = `<path d="M${half} 1 V${size - 1} M1 ${half} H${size - 1}" stroke="${color}" stroke-width="2" />`;
  } else if (style === "cross") {
    shape = `<path d="M2 2 L${size - 2} ${size - 2} M${size - 2} 2 L2 ${size -
      2}" stroke="${color}" stroke-width="2" />`;
  } else if (style === "pin") {
    shape = `<path d="M${half} ${size - 1} C${half} ${size - 1} 2 ${half} 2 ${half - 1} A${half - 2} ${half -
      2} 0 1 1 ${size - 2} ${half - 1} C${size - 2} ${half} ${half} ${size - 1} ${half} ${size -
      1} Z" fill="${color}" stroke="${stroke}" />`;
  } else if (style === "arrowhead") {
    shape = `<polygon points="${half},1 ${size - 1},${size - 1} ${half},${size - 4} 1,${size -
      1}" fill="${color}" stroke="${stroke}" />`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform: rotate(${rotate}deg); overflow: visible;">${shape}</svg>`;
}

function collectMessages(blocks, streamed, topics: string[]) {
  const byTopic: { [topic: string]: Array<{ receiveTime: Time, message: any }> } = {};
  topics.forEach((topic) => {
    byTopic[topic] = [];
  });
  let usedBlocks = false;
  for (const block of blocks) {
    for (const topic of topics) {
      const messages = block[topic];
      if (!messages) {
        continue;
      }
      usedBlocks = true;
      for (const item of messages) {
        byTopic[topic].push({ receiveTime: item.receiveTime, message: deepParse(item.message) });
      }
    }
  }
  if (!usedBlocks) {
    for (const topic of topics) {
      const messages = streamed[topic] || [];
      byTopic[topic] = messages.map((item) => ({ receiveTime: item.receiveTime, message: item.message }));
    }
  }
  return byTopic;
}

type Props = {|
  config: MapConfig,
  saveConfig: ($Shape<MapConfig>) => void,
|};

function MapPanel({ config, saveConfig }: Props) {
  const panelId = usePanelContext().id;
  const { topics: availableTopics } = useDataSourceInfo();
  const mapTopics = React.useMemo(
    () => availableTopics.filter((topic) => isMapDatatype(topic.datatype)).map((topic) => topic.name),
    [availableTopics]
  );
  const datatypeByTopic = React.useMemo(() => {
    const result = {};
    availableTopics.forEach((topic) => {
      result[topic.name] = topic.datatype;
    });
    return result;
  }, [availableTopics]);

  const topicOrder = orderedTopics(mapTopics, config.topicOrder || []);
  const blocks = useBlocksByTopic(mapTopics);
  const streamed = useMessagesByTopic({
    topics: mapTopics,
    historySize: Infinity,
    preloadingFallback: true,
  });
  const messagesByTopic = React.useMemo(() => collectMessages(blocks, streamed, mapTopics), [
    blocks,
    streamed,
    mapTopics,
  ]);

  const { currentTime, startTime, seekPlayback } = useMessagePipeline(
    React.useCallback(
      ({ seekPlayback: seek, playerState: { activeData } }) => ({
        currentTime: activeData?.currentTime,
        startTime: activeData?.startTime,
        seekPlayback: seek,
      }),
      []
    )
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

  const fixesByTopic = React.useMemo(() => {
    const result: { [topic: string]: MapFix[] } = {};
    topicOrder.forEach((topic) => {
      const datatype = datatypeByTopic[topic] || "";
      if (isGeoJsonDatatype(datatype)) {
        result[topic] = [];
        return;
      }
      const fixes = [];
      (messagesByTopic[topic] || []).forEach((item) => {
        fixes.push(...extractFixesFromMessage(item.message, datatype, topic, item.receiveTime));
      });
      result[topic] = fixes;
    });
    return result;
  }, [topicOrder, datatypeByTopic, messagesByTopic]);

  const geoByTopic = React.useMemo(() => {
    const result: { [topic: string]: MapGeoFeature[] } = {};
    topicOrder.forEach((topic) => {
      const datatype = datatypeByTopic[topic] || "";
      if (!isGeoJsonDatatype(datatype)) {
        result[topic] = [];
        return;
      }
      result[topic] = (messagesByTopic[topic] || [])
        .map((item) => extractGeoJsonFromMessage(item.message, topic, item.receiveTime))
        .filter(Boolean);
    });
    return result;
  }, [topicOrder, datatypeByTopic, messagesByTopic]);

  const followFrames = React.useMemo(() => {
    if (!config.followTopic) {
      return [];
    }
    const frames = new Set();
    (fixesByTopic[config.followTopic] || []).forEach((fix) => {
      if (fix.frameId) {
        frames.add(fix.frameId);
      }
    });
    return Array.from(frames);
  }, [config.followTopic, fixesByTopic]);

  const mapNodeRef = React.useRef<?HTMLDivElement>(null);
  const mapRef = React.useRef<any>(null);
  const leafletRef = React.useRef<any>(null);
  const overlayRef = React.useRef<any>(null);
  const fittedRef = React.useRef(false);
  const mapViewRef = React.useRef<?{| lat: number, lng: number, zoom: number |}>(null);
  const [mapReady, setMapReady] = React.useState(false);
  const [tileError, setTileError] = React.useState("");

  const [canvasReady, setCanvasReady] = React.useState(false);
  const setMapNode = React.useCallback((node: ?HTMLDivElement) => {
    mapNodeRef.current = node;
    setCanvasReady(!!node);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    async function setup() {
      const L = await import("leaflet");
      await import("leaflet/dist/leaflet.css");
      if (cancelled || !mapNodeRef.current || mapRef.current) {
        return;
      }
      leafletRef.current = L;
      const map = L.map(mapNodeRef.current, {
        zoomControl: true,
        attributionControl: true,
        worldCopyJump: true,
      });
      const lat = config.centerLat != null ? config.centerLat : 37.7749;
      const lng = config.centerLng != null ? config.centerLng : -122.4194;
      const zoom = config.zoom != null ? config.zoom : 15;
      map.setView([lat, lng], zoom);
      overlayRef.current = L.layerGroup().addTo(map);
      map.on("moveend", () => {
        const center = map.getCenter();
        const nextZoom = map.getZoom();
        const prev = mapViewRef.current;
        if (
          prev &&
          Math.abs(prev.lat - center.lat) < 1e-7 &&
          Math.abs(prev.lng - center.lng) < 1e-7 &&
          prev.zoom === nextZoom
        ) {
          return;
        }
        mapViewRef.current = { lat: center.lat, lng: center.lng, zoom: nextZoom };
        saveConfig({ centerLat: center.lat, centerLng: center.lng, zoom: nextZoom });
      });
      mapRef.current = map;
      setMapReady(true);
      setTimeout(() => map.invalidateSize(), 0);
    }
    if (canvasReady) {
      setup();
    }
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        setMapReady(false);
      }
    };
    // Map instance is created when the canvas node mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasReady]);

  React.useEffect(() => {
    if (!mapReady || !mapRef.current || !leafletRef.current) {
      return;
    }
    const L = leafletRef.current;
    const map = mapRef.current;
    const layers = [];
    const baseSpec = specForLayer(config.baseLayer, config.customTileUrl, config.maxTileLevel);
    if (baseSpec) {
      const base = createLeafletLayer(L, baseSpec, 1);
      base.on("tileerror", () => setTileError("Base map tiles failed to load"));
      base.addTo(map);
      layers.push(base);
    }
    (config.layers || []).forEach((layer) => {
      if (!layer.visible) {
        return;
      }
      const spec = specForLayer(layer.type, layer.customTileUrl, layer.maxTileLevel);
      if (!spec) {
        return;
      }
      const overlay = createLeafletLayer(L, spec, layer.opacity);
      overlay.addTo(map);
      layers.push(overlay);
    });
    return () => {
      layers.forEach((layer) => map.removeLayer(layer));
    };
  }, [mapReady, config.baseLayer, config.customTileUrl, config.maxTileLevel, config.layers]);

  React.useEffect(() => {
    if (!mapReady || !mapRef.current || !leafletRef.current || !overlayRef.current) {
      return;
    }
    const L = leafletRef.current;
    const map = mapRef.current;
    const group = overlayRef.current;
    group.clearLayers();
    const bounds = [];
    let pointCount = 0;

    topicOrder.forEach((topic, topicIndex) => {
      const topicConfig = mergeTopicConfig(config.topics?.[topic]);
      if (!topicConfig.visible) {
        return;
      }
      const color = topicConfig.coloring === "custom" ? topicConfig.color : automaticColorForTopic(topic, topicIndex);
      const allFixes = fixesByTopic[topic] || [];
      const hasHeading = topicHasHeading(allFixes);
      const hasVelocity = topicHasVelocity(allFixes);
      const style = resolvePointStyle(topicConfig.pointStyle, hasHeading);
      const visibleFixes = filterFixesByTimeRange(allFixes, topicConfig.timeRange, currentTime, topicConfig.seconds);
      const latest = last(visibleFixes);
      visibleFixes.forEach((fix) => {
        const highlight = hoverTime != null && Math.abs(toSec(subtractTimes(fix.receiveTime, hoverTime))) < 0.05;
        const markerColor = fix.color || color;
        const size = topicConfig.pointSize || 12;
        const receiveSec = `${fix.receiveTime.sec}.${String(fix.receiveTime.nsec).padStart(9, "0")}`;
        const icon = L.divIcon({
          className: "map-fix-icon",
          html: `<div class="map-fix-point" data-receive-time="${receiveSec}" data-topic="${topic}">${markerSvg(
            style,
            markerColor,
            size,
            fix.heading,
            highlight
          )}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
        const marker = L.marker([fix.latitude, fix.longitude], { icon, keyboard: false });
        const rows = [
          { key: "Topic", value: topic },
          { key: "Latitude", value: String(fix.latitude) },
          { key: "Longitude", value: String(fix.longitude) },
          ...fix.metadata,
        ];
        marker.bindTooltip(tooltipHtml(rows), { direction: "top" });
        marker.on("click", () => {
          if (seekPlayback) {
            seekPlayback(fix.receiveTime);
          }
        });
        marker.on("mouseover", () => {
          if (startTime) {
            setHoverValue({
              componentId: panelId,
              type: "PLAYBACK_SECONDS",
              value: toSec(subtractTimes(fix.receiveTime, startTime)),
            });
          }
        });
        marker.on("mouseout", () => clearHoverValue(panelId));
        marker.addTo(group);
        bounds.push([fix.latitude, fix.longitude]);
        pointCount += 1;

        const isLatest =
          latest && TimeUtil.areSame(latest.receiveTime, fix.receiveTime) && latest.frameId === fix.frameId;
        if (isLatest && style !== "pin") {
          if (topicConfig.showHeading && hasHeading && fix.heading != null && style !== "arrowhead") {
            const offset = headingArrowOffset(fix.heading, Math.max(16, size + 8));
            const end = map.layerPointToLatLng(
              map.latLngToLayerPoint([fix.latitude, fix.longitude]).add(L.point(offset.x, offset.y))
            );
            L.polyline([[fix.latitude, fix.longitude], end], { color: markerColor, weight: 2 }).addTo(group);
          }
          if (topicConfig.showVelocity && hasVelocity && fix.velocity) {
            const offset = velocityPixels(fix.velocity);
            const end = map.layerPointToLatLng(
              map.latLngToLayerPoint([fix.latitude, fix.longitude]).add(L.point(offset.x, offset.y))
            );
            L.polyline([[fix.latitude, fix.longitude], end], {
              color: markerColor,
              weight: 3,
              dashArray: "4 3",
            }).addTo(group);
          }
        }
      });

      const geoFeatures = filterGeoJsonByTimeRange(
        geoByTopic[topic] || [],
        topicConfig.timeRange,
        currentTime,
        topicConfig.seconds
      );
      geoFeatures.forEach((feature) => {
        const layer = L.geoJSON(feature.geojson, {
          style: (feat) => leafletStyleFromProperties(feat && feat.properties, color),
          pointToLayer: (feat, latlng) =>
            L.circleMarker(latlng, {
              radius: (topicConfig.pointSize || 12) / 2,
              ...leafletStyleFromProperties(feat && feat.properties, color),
            }),
          onEachFeature: (feat, featLayer) => {
            const rows = tooltipRowsForGeoJson(feat && feat.properties);
            if (rows.length) {
              featLayer.bindTooltip(tooltipHtml(rows));
            }
            featLayer.on("click", () => {
              if (seekPlayback) {
                seekPlayback(feature.receiveTime);
              }
            });
          },
        });
        layer.addTo(group);
        try {
          const geoBounds = layer.getBounds();
          if (geoBounds.isValid()) {
            bounds.push(geoBounds.getSouthWest());
            bounds.push(geoBounds.getNorthEast());
          }
        } catch (_error) {
          // Ignore empty GeoJSON bounds.
        }
      });
    });

    if (mapNodeRef.current) {
      mapNodeRef.current.setAttribute("data-point-count", String(pointCount));
    }

    if (config.followTopic) {
      const followFixes = filterFixesByTimeRange(
        (fixesByTopic[config.followTopic] || []).filter(
          (fix) => !config.followFrame || !followFrames.length || fix.frameId === config.followFrame
        ),
        "latest",
        currentTime,
        30
      );
      const followFix = last(followFixes);
      if (followFix) {
        const center = map.getCenter();
        if (Math.abs(center.lat - followFix.latitude) > 1e-7 || Math.abs(center.lng - followFix.longitude) > 1e-7) {
          map.panTo([followFix.latitude, followFix.longitude], { animate: false });
        }
      }
    } else if (!fittedRef.current && bounds.length && config.centerLat == null) {
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
      fittedRef.current = true;
    }
  }, [
    mapReady,
    topicOrder,
    config.topics,
    config.followTopic,
    config.followFrame,
    config.centerLat,
    fixesByTopic,
    geoByTopic,
    currentTime,
    hoverTime,
    seekPlayback,
    startTime,
    panelId,
    setHoverValue,
    clearHoverValue,
    followFrames,
  ]);

  const updateTopic = React.useCallback((topic: string, patch: $Shape<MapTopicConfig>) => {
    const next = { ...(config.topics || {}) };
    next[topic] = { ...mergeTopicConfig(next[topic]), ...patch };
    saveConfig({ topics: next, topicOrder });
  }, [config.topics, saveConfig, topicOrder]);

  const moveTopic = React.useCallback((topic: string, delta: number) => {
    const order = topicOrder.slice();
    const index = order.indexOf(topic);
    const nextIndex = index + delta;
    if (index < 0 || nextIndex < 0 || nextIndex >= order.length) {
      return;
    }
    const swap = order[nextIndex];
    order[nextIndex] = topic;
    order[index] = swap;
    saveConfig({ topicOrder: order });
  }, [saveConfig, topicOrder]);

  const updateLayer = React.useCallback((id: string, patch: $Shape<MapLayerConfig>) => {
    saveConfig({
      layers: (config.layers || []).map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)),
    });
  }, [config.layers, saveConfig]);

  const moveLayer = React.useCallback((id: string, delta: number) => {
    const layers = (config.layers || []).slice();
    const index = layers.findIndex((layer) => layer.id === id);
    const nextIndex = index + delta;
    if (index < 0 || nextIndex < 0 || nextIndex >= layers.length) {
      return;
    }
    const swap = layers[nextIndex];
    layers[nextIndex] = layers[index];
    layers[index] = swap;
    saveConfig({ layers });
  }, [config.layers, saveConfig]);

  return (
    <div data-test="map-panel" style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%" }}>
      <PanelToolbar helpContent={helpContent} floating />
      <SRoot>
        <SSettings data-test="map-settings">
          <SSection>
            <strong>General</strong>
            <SLabel>
              Base layer
              <select
                data-test="map-base-layer"
                value={config.baseLayer}
                onChange={(event) => saveConfig({ baseLayer: event.target.value })}>
                <option value="street">Street</option>
                <option value="satellite">Satellite</option>
                <option value="shadedRelief">Shaded relief</option>
                <option value="custom">Custom</option>
              </select>
            </SLabel>
            {config.baseLayer === "custom" && (
              <>
                <SLabel>
                  Custom map tile URL
                  <input
                    data-test="map-custom-url"
                    value={config.customTileUrl}
                    onChange={(event) => saveConfig({ customTileUrl: event.target.value })}
                  />
                </SLabel>
                <SLabel>
                  Max tile level
                  <input
                    data-test="map-max-tile-level"
                    type="number"
                    value={config.maxTileLevel}
                    onChange={(event) => saveConfig({ maxTileLevel: Number(event.target.value) })}
                  />
                </SLabel>
              </>
            )}
            <SLabel>
              Follow topic
              <select
                data-test="map-follow-topic"
                value={config.followTopic}
                onChange={(event) => saveConfig({ followTopic: event.target.value, followFrame: "" })}>
                <option value="">None</option>
                {mapTopics.map((topic) => (
                  <option key={topic} value={topic}>
                    {topic}
                  </option>
                ))}
              </select>
            </SLabel>
            {followFrames.length > 1 && (
              <SLabel>
                Follow frame
                <select
                  data-test="map-follow-frame"
                  value={config.followFrame}
                  onChange={(event) => saveConfig({ followFrame: event.target.value })}>
                  <option value="">Any</option>
                  {followFrames.map((frame) => (
                    <option key={frame} value={frame}>
                      {frame}
                    </option>
                  ))}
                </select>
              </SLabel>
            )}
          </SSection>
          <SSection>
            <SRow>
              <strong>Layers</strong>
              <button
                data-test="map-add-layer"
                onClick={() =>
                  saveConfig({
                    layers: (config.layers || []).concat([
                      {
                        id: uuid.v4(),
                        type: "seaMarks",
                        visible: true,
                        opacity: 1,
                        customTileUrl: "",
                        maxTileLevel: 18,
                      },
                    ]),
                  })
                }>
                Add
              </button>
            </SRow>
            {(config.layers || []).map((layer) => (
              <STopicCard key={layer.id}>
                <SRow>
                  <input
                    type="checkbox"
                    checked={layer.visible}
                    onChange={(event) => updateLayer(layer.id, { visible: event.target.checked })}
                  />
                  <select
                    value={layer.type}
                    onChange={(event) =>
                      updateLayer(layer.id, { type: ((event.target.value: any): OverlayLayerType) })
                    }>
                    <option value="street">Street</option>
                    <option value="satellite">Satellite</option>
                    <option value="shadedRelief">Shaded relief</option>
                    <option value="seaMarks">Sea marks</option>
                    <option value="isobaths">Isobaths</option>
                    <option value="custom">Custom</option>
                  </select>
                  <button onClick={() => moveLayer(layer.id, -1)}>Up</button>
                  <button onClick={() => moveLayer(layer.id, 1)}>Down</button>
                  <button
                    onClick={() =>
                      saveConfig({ layers: (config.layers || []).filter((item) => item.id !== layer.id) })
                    }>
                    Delete
                  </button>
                </SRow>
                {layer.type === "custom" && (
                  <SLabel>
                    Custom map tile URL
                    <input
                      value={layer.customTileUrl}
                      onChange={(event) => updateLayer(layer.id, { customTileUrl: event.target.value })}
                    />
                  </SLabel>
                )}
                <SLabel>
                  Opacity
                  <input
                    type="number"
                    min="0"
                    max="1"
                    step="0.1"
                    value={layer.opacity}
                    onChange={(event) => updateLayer(layer.id, { opacity: Number(event.target.value) })}
                  />
                </SLabel>
              </STopicCard>
            ))}
          </SSection>
          <SSection>
            <strong>Topics</strong>
            {topicOrder.length === 0 && <div>No location or GeoJSON topics</div>}
            {topicOrder.map((topic) => {
              const topicConfig = mergeTopicConfig(config.topics?.[topic]);
              const hasHeading = topicHasHeading(fixesByTopic[topic] || []);
              const hasVelocity = topicHasVelocity(fixesByTopic[topic] || []);
              return (
                <STopicCard key={topic} data-test={`map-topic-${topic}`}>
                  <SRow>
                    <input
                      type="checkbox"
                      checked={topicConfig.visible}
                      onChange={(event) => updateTopic(topic, { visible: event.target.checked })}
                    />
                    <span>{topic}</span>
                    <button onClick={() => moveTopic(topic, -1)}>Up</button>
                    <button onClick={() => moveTopic(topic, 1)}>Down</button>
                  </SRow>
                  <SLabel>
                    Point style
                    <select
                      data-test={`map-point-style-${topic}`}
                      value={topicConfig.pointStyle}
                      onChange={(event) => updateTopic(topic, { pointStyle: ((event.target.value: any): PointStyle) })}>
                      <option value="auto">Automatic</option>
                      <option value="dot">Dot</option>
                      <option value="arrowhead">Arrowhead</option>
                      <option value="diamond">Diamond</option>
                      <option value="square">Square</option>
                      <option value="plus">Plus</option>
                      <option value="cross">Cross</option>
                      <option value="pin">Pin</option>
                    </select>
                  </SLabel>
                  {hasHeading && (
                    <SRow>
                      <input
                        type="checkbox"
                        checked={topicConfig.showHeading}
                        onChange={(event) => updateTopic(topic, { showHeading: event.target.checked })}
                      />
                      Show heading
                    </SRow>
                  )}
                  {hasVelocity && (
                    <SRow>
                      <input
                        type="checkbox"
                        checked={topicConfig.showVelocity}
                        onChange={(event) => updateTopic(topic, { showVelocity: event.target.checked })}
                      />
                      Show velocity
                    </SRow>
                  )}
                  <SLabel>
                    Point size
                    <input
                      type="number"
                      min="4"
                      max="48"
                      value={topicConfig.pointSize}
                      onChange={(event) => updateTopic(topic, { pointSize: Number(event.target.value) })}
                    />
                  </SLabel>
                  <SLabel>
                    Coloring
                    <select
                      value={topicConfig.coloring}
                      onChange={(event) => updateTopic(topic, { coloring: event.target.value })}>
                      <option value="automatic">Automatic</option>
                      <option value="custom">Custom</option>
                    </select>
                  </SLabel>
                  {topicConfig.coloring === "custom" && (
                    <SLabel>
                      Color
                      <input
                        type="color"
                        value={topicConfig.color}
                        onChange={(event) => updateTopic(topic, { color: event.target.value })}
                      />
                    </SLabel>
                  )}
                  <SLabel>
                    Time range
                    <select
                      data-test={`map-time-range-${topic}`}
                      value={topicConfig.timeRange}
                      onChange={(event) => updateTopic(topic, { timeRange: event.target.value })}>
                      <option value="latest">Latest</option>
                      <option value="allPrevious">All previous</option>
                      <option value="lastN">Last N seconds</option>
                      <option value="all">All</option>
                    </select>
                  </SLabel>
                  {topicConfig.timeRange === "lastN" && (
                    <SLabel>
                      Seconds
                      <input
                        data-test={`map-seconds-${topic}`}
                        type="number"
                        min="1"
                        value={topicConfig.seconds}
                        onChange={(event) => updateTopic(topic, { seconds: Number(event.target.value) })}
                      />
                    </SLabel>
                  )}
                </STopicCard>
              );
            })}
          </SSection>
          {tileError && <div data-test="map-tile-error">{tileError}</div>}
        </SSettings>
        <SMapWrap>
          {mapTopics.length === 0 && (
            <div style={{ position: "absolute", inset: 0, zIndex: 500, pointerEvents: "none" }}>
              <EmptyState>Waiting for NavSatFix, LocationFix, or GeoJSON messages</EmptyState>
            </div>
          )}
          <Dimensions>
            {({ width, height }) => <MapCanvas width={width} height={height} mapRef={mapRef} setMapNode={setMapNode} />}
          </Dimensions>
        </SMapWrap>
      </SRoot>
    </div>
  );
}

function MapCanvas({
  width,
  height,
  mapRef,
  setMapNode,
}: {|
  width: number,
  height: number,
  mapRef: { current: any },
  setMapNode: (?HTMLDivElement) => void,
|}) {
  React.useEffect(() => {
    if (mapRef.current) {
      mapRef.current.invalidateSize();
    }
  }, [width, height, mapRef]);
  return (
    <div
      ref={setMapNode}
      data-test="map-canvas"
      style={{ width: width || "100%", height: height || "100%", minHeight: 240 }}
    />
  );
}

MapPanel.panelType = "Map";
MapPanel.defaultConfig = DEFAULT_MAP_CONFIG;

export default hot(Panel<MapConfig>(MapPanel));

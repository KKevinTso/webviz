// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";

import { isSceneBuilderDatatype } from "webviz-core/src/panels/ThreeDimensionalViz/foxglove3d/datatypes";
import type { Topic } from "webviz-core/src/players/types";

type Props = {|
  open: boolean,
  topics: Topic[],
  frameIds: string[],
  locationTopics: Topic[],
  config: any,
  cameraState: any,
  canPublish: boolean,
  syncStatus: string,
  transformReadout?: string,
  onChange: (any) => void,
  onCameraChange: (any) => void,
|};

function groupTopics(topics: Topic[], groupBy: string): Array<{| key: string, topics: Topic[] |}> {
  if (groupBy === "schema") {
    const groups = {};
    topics.forEach((topic) => {
      const key = topic.datatype || "unknown";
      groups[key] = groups[key] || [];
      groups[key].push(topic);
    });
    return Object.keys(groups)
      .sort()
      .map((key) => ({ key, topics: groups[key] }));
  }
  if (groupBy === "prefix") {
    const groups = {};
    topics.forEach((topic) => {
      const parts = topic.name.split("/").filter(Boolean);
      const key = parts.length > 1 ? `/${parts[0]}` : topic.name;
      groups[key] = groups[key] || [];
      groups[key].push(topic);
    });
    return Object.keys(groups)
      .sort()
      .map((key) => ({ key, topics: groups[key] }));
  }
  return [{ key: "", topics }];
}

const sectionStyle = { marginBottom: 10 };
const labelStyle = { display: "block", margin: "4px 0" };

function radiansToDegrees(value) {
  return Math.round((((Number(value) || 0) * 180) / Math.PI) * 100) / 100;
}

function degreesToRadians(value) {
  return ((Number(value) || 0) * Math.PI) / 180;
}

export default function SceneSettings({
  open,
  topics,
  frameIds,
  locationTopics,
  config,
  cameraState,
  canPublish,
  syncStatus,
  transformReadout,
  onChange,
  onCameraChange,
}: Props) {
  const [topicGroupBy, setTopicGroupBy] = React.useState("none");
  const [collapsedGroups, setCollapsedGroups] = React.useState<{ [string]: boolean }>({});
  if (!open) {
    return null;
  }
  const hiddenTopics = config.hiddenTopics || {};
  const topicSync = config.topicSync || {};
  const checkedKeys = config.checkedKeys || [];
  const topicVisible = (topic: Topic) => {
    if (hiddenTopics[topic.name]) {
      return false;
    }
    if (isSceneBuilderDatatype(topic.datatype)) {
      return checkedKeys.includes(`t:${topic.name}`);
    }
    return true;
  };
  return (
    <div
      data-test="3d-scene-settings"
      style={{
        maxHeight: 360,
        overflow: "auto",
        padding: "8px 10px",
        background: "#141414",
        color: "#ddd",
        fontSize: 12,
        borderBottom: "1px solid #333",
      }}>
      <div style={sectionStyle} data-test="3d-settings-frame">
        <strong>Frame</strong>
        <label style={labelStyle}>
          Fixed frame{" "}
          <select
            data-test="3d-fixed-frame"
            value={config.fixedFrame || ""}
            onChange={(event) => onChange({ fixedFrame: event.target.value || null })}>
            <option value="">(auto)</option>
            {frameIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          <input
            data-test="3d-sync-timestamps"
            type="checkbox"
            checked={!!config.syncTimestamps}
            onChange={(event) => onChange({ syncTimestamps: event.target.checked })}
          />{" "}
          Sync timestamps
        </label>
        {locationTopics.length > 0 && (
          <>
            <label style={labelStyle}>
              Location topic{" "}
              <select
                data-test="3d-location-topic"
                value={config.locationTopic || ""}
                onChange={(event) => onChange({ locationTopic: event.target.value })}>
                <option value="">Auto</option>
                {locationTopics.map((topic) => (
                  <option key={topic.name} value={topic.name}>
                    {topic.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={labelStyle}>
              ENU frame{" "}
              <select
                data-test="3d-enu-frame"
                value={config.enuFrame || ""}
                onChange={(event) => onChange({ enuFrame: event.target.value })}>
                <option value="">(none)</option>
                {frameIds.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <div data-test="3d-sync-status">{syncStatus}</div>
      </div>
      <div style={sectionStyle} data-test="3d-settings-scene">
        <strong>Scene</strong>
        <label style={labelStyle}>
          <input
            data-test="3d-render-stats"
            type="checkbox"
            checked={!!config.showRenderStats}
            onChange={(event) => onChange({ showRenderStats: event.target.checked })}
          />{" "}
          Show render stats
        </label>
        <label style={labelStyle}>
          Background{" "}
          <input
            data-test="3d-background"
            type="color"
            value={config.backgroundColor || "#000000"}
            onChange={(event) => onChange({ backgroundColor: event.target.value })}
          />
        </label>
        <label style={labelStyle}>
          Label scale{" "}
          <input
            data-test="3d-label-scale"
            type="number"
            step="0.1"
            value={config.labelScale == null ? 1 : config.labelScale}
            onChange={(event) => onChange({ labelScale: Number(event.target.value) || 1 })}
          />
        </label>
        <label style={labelStyle}>
          <input
            data-test="3d-ignore-collada-up"
            type="checkbox"
            checked={!!config.ignoreColladaUpAxis}
            onChange={(event) => onChange({ ignoreColladaUpAxis: event.target.checked })}
          />{" "}
          Ignore COLLADA &lt;up_axis&gt;
        </label>
        <label style={labelStyle}>
          Mesh up axis{" "}
          <select
            data-test="3d-mesh-up-axis"
            value={config.meshUpAxis || "z"}
            onChange={(event) => onChange({ meshUpAxis: event.target.value })}>
            <option value="z">Z-up</option>
            <option value="y">Y-up</option>
          </select>
        </label>
      </div>
      <div style={sectionStyle} data-test="3d-settings-view">
        <strong>View</strong>
        <label style={labelStyle}>
          <input
            data-test="3d-sync-camera"
            type="checkbox"
            checked={!!config.autoSyncCameraState}
            onChange={(event) => onChange({ autoSyncCameraState: event.target.checked })}
          />{" "}
          Sync camera
        </label>
        <label style={labelStyle}>
          Distance{" "}
          <input
            data-test="3d-view-distance"
            type="number"
            value={cameraState.distance == null ? 20 : cameraState.distance}
            onChange={(event) => onCameraChange({ distance: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          <input
            data-test="3d-view-3d"
            type="checkbox"
            checked={cameraState.perspective !== false}
            onChange={(event) => onCameraChange({ perspective: event.target.checked })}
          />{" "}
          3D view
        </label>
        <label style={labelStyle}>
          Target{" "}
          <input
            data-test="3d-view-target"
            value={(cameraState.targetOffset || [0, 0, 0]).join(",")}
            onChange={(event) => {
              const parts = event.target.value.split(",").map(Number);
              onCameraChange({ targetOffset: [parts[0] || 0, parts[1] || 0, parts[2] || 0] });
            }}
          />
        </label>
        <label style={labelStyle}>
          Theta{" "}
          <input
            data-test="3d-view-theta"
            type="number"
            value={radiansToDegrees(cameraState.thetaOffset == null ? 0 : cameraState.thetaOffset)}
            onChange={(event) => onCameraChange({ thetaOffset: degreesToRadians(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Phi{" "}
          <input
            data-test="3d-view-phi"
            type="number"
            value={radiansToDegrees(cameraState.phi == null ? 0 : cameraState.phi)}
            onChange={(event) => onCameraChange({ phi: degreesToRadians(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Y-axis FOV{" "}
          <input
            data-test="3d-view-fov"
            type="number"
            value={cameraState.fovy == null ? 45 : Math.round((cameraState.fovy * 180) / Math.PI)}
            onChange={(event) => onCameraChange({ fovy: (Number(event.target.value) * Math.PI) / 180 })}
          />
        </label>
        <label style={labelStyle}>
          Near{" "}
          <input
            data-test="3d-view-near"
            type="number"
            value={cameraState.near == null ? 0.01 : cameraState.near}
            onChange={(event) => onCameraChange({ near: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Far{" "}
          <input
            data-test="3d-view-far"
            type="number"
            value={cameraState.far == null ? 5000 : cameraState.far}
            onChange={(event) => onCameraChange({ far: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          <input
            data-test="3d-log-depth"
            type="checkbox"
            checked={!!config.logDepth}
            onChange={(event) => onChange({ logDepth: event.target.checked })}
          />{" "}
          Log depth
        </label>
      </div>
      <div style={sectionStyle} data-test="3d-settings-transforms">
        <strong>Transforms</strong>
        <label style={labelStyle}>
          Values relative to{" "}
          <select
            data-test="3d-tf-relative"
            value={config.transformRelativeTo || "parent"}
            onChange={(event) => onChange({ transformRelativeTo: event.target.value })}>
            <option value="parent">Parent</option>
            <option value="fixed">Fixed frame</option>
            <option value="display">Display frame</option>
          </select>
        </label>
        <label style={labelStyle}>
          <input
            data-test="3d-tf-editable"
            type="checkbox"
            checked={!!config.editableTransformOffsets}
            onChange={(event) => onChange({ editableTransformOffsets: event.target.checked })}
          />{" "}
          Editable offsets
        </label>
        <label style={labelStyle}>
          <input
            data-test="3d-tf-labels"
            type="checkbox"
            checked={config.showTransformLabels !== false}
            onChange={(event) => onChange({ showTransformLabels: event.target.checked })}
          />{" "}
          Labels
        </label>
        <label style={labelStyle}>
          Axis scale{" "}
          <input
            data-test="3d-tf-axis-scale"
            type="number"
            step="0.1"
            value={config.transformAxisScale == null ? 1 : config.transformAxisScale}
            onChange={(event) => onChange({ transformAxisScale: Number(event.target.value) || 1 })}
          />
        </label>
        <label style={labelStyle}>
          Line width{" "}
          <input
            data-test="3d-tf-line-width"
            type="number"
            step="0.1"
            value={config.transformLineWidth == null ? 1 : config.transformLineWidth}
            onChange={(event) => onChange({ transformLineWidth: Number(event.target.value) || 1 })}
          />
        </label>
        <label style={labelStyle}>
          Line color{" "}
          <input
            data-test="3d-tf-line-color"
            type="color"
            value={config.transformLineColor || "#ffff00"}
            onChange={(event) => onChange({ transformLineColor: event.target.value })}
          />
        </label>
        {transformReadout ? <div data-test="3d-tf-readout">{transformReadout}</div> : null}
        {config.editableTransformOffsets
          ? frameIds.map((frameId) => {
              const offset = (config.transformOffsets && config.transformOffsets[frameId]) || {
                position: { x: 0, y: 0, z: 0 },
              };
              return (
                <label key={frameId} style={labelStyle}>
                  {frameId} offset x{" "}
                  <input
                    data-test={`3d-tf-offset-${frameId}`}
                    type="number"
                    step="0.1"
                    value={offset.position && offset.position.x != null ? offset.position.x : 0}
                    onChange={(event) => {
                      const next = { ...(config.transformOffsets || {}) };
                      next[frameId] = {
                        position: {
                          x: Number(event.target.value) || 0,
                          y: (offset.position && offset.position.y) || 0,
                          z: (offset.position && offset.position.z) || 0,
                        },
                      };
                      onChange({ transformOffsets: next });
                    }}
                  />
                </label>
              );
            })
          : null}
      </div>
      <div style={sectionStyle} data-test="3d-settings-topics">
        <strong>Topics</strong>
        <label style={labelStyle}>
          Group by{" "}
          <select
            data-test="3d-topic-group"
            value={topicGroupBy}
            onChange={(event) => {
              setTopicGroupBy(event.target.value);
              setCollapsedGroups({});
            }}>
            <option value="none">None</option>
            <option value="prefix">Topic prefix</option>
            <option value="schema">Schema</option>
          </select>
        </label>
        {groupTopics(topics, topicGroupBy).map((group) => (
          <div key={group.key || "all"} data-test={group.key ? `3d-topic-group-${group.key}` : "3d-topic-group-all"}>
            {group.key ? (
              <button
                type="button"
                data-test={`3d-topic-group-label-${group.key}`}
                onClick={() => setCollapsedGroups((current) => ({ ...current, [group.key]: !current[group.key] }))}
                style={{ background: "transparent", color: "inherit", border: 0, padding: 0, cursor: "pointer" }}>
                {collapsedGroups[group.key] ? "▸" : "▾"} {group.key} ({group.topics.length})
              </button>
            ) : null}
            {(group.key && collapsedGroups[group.key] ? [] : group.topics).map((topic) => (
              <div key={topic.name} style={labelStyle}>
                <label>
                  <input
                    data-test={`3d-topic-visible-${topic.name}`}
                    type="checkbox"
                    checked={topicVisible(topic)}
                    onChange={(event) => {
                      const visible = event.target.checked;
                      const nextHidden = { ...hiddenTopics, [topic.name]: !visible };
                      if (!isSceneBuilderDatatype(topic.datatype)) {
                        onChange({ hiddenTopics: nextHidden });
                        return;
                      }
                      const key = `t:${topic.name}`;
                      const nextKeys = visible
                        ? [...new Set([...checkedKeys, "name:Topics", key])]
                        : checkedKeys.filter((item) => item !== key);
                      onChange({ hiddenTopics: nextHidden, checkedKeys: nextKeys });
                    }}
                  />{" "}
                  {topic.name}
                </label>{" "}
                {config.syncTimestamps && (
                  <label>
                    <input
                      data-test={`3d-topic-sync-${topic.name}`}
                      type="checkbox"
                      checked={!!topicSync[topic.name]}
                      onChange={(event) =>
                        onChange({ topicSync: { ...topicSync, [topic.name]: event.target.checked } })
                      }
                    />{" "}
                    Sync
                  </label>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div style={sectionStyle} data-test="3d-settings-publish">
        <strong>Publish</strong>
        <div data-test="3d-publish-capability">
          {canPublish ? "Click-to-publish is available" : "Recordings cannot publish click coordinates."}
        </div>
        <label style={labelStyle}>
          Tool{" "}
          <select
            data-test="3d-publish-tool"
            value={config.publishTool || "point"}
            onChange={(event) => onChange({ publishTool: event.target.value })}>
            <option value="estimate">2D pose estimate</option>
            <option value="pose">2D pose</option>
            <option value="point">2D point</option>
          </select>
        </label>
        <label style={labelStyle}>
          Topic{" "}
          <input
            data-test="3d-publish-topic"
            value={config.publishTopic || "/clicked_point"}
            onChange={(event) => onChange({ publishTopic: event.target.value })}
          />
        </label>
        <label style={labelStyle}>
          X deviation{" "}
          <input
            data-test="3d-publish-x-dev"
            type="number"
            value={config.publishXDeviation == null ? 0.5 : config.publishXDeviation}
            onChange={(event) => onChange({ publishXDeviation: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Y deviation{" "}
          <input
            data-test="3d-publish-y-dev"
            type="number"
            value={config.publishYDeviation == null ? 0.5 : config.publishYDeviation}
            onChange={(event) => onChange({ publishYDeviation: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Theta deviation{" "}
          <input
            data-test="3d-publish-theta-dev"
            type="number"
            value={config.publishThetaDeviation == null ? 0.26 : config.publishThetaDeviation}
            onChange={(event) => onChange({ publishThetaDeviation: Number(event.target.value) })}
          />
        </label>
      </div>
      <div style={sectionStyle} data-test="3d-settings-image">
        <strong>Image</strong>
        <label style={labelStyle}>
          Render mode{" "}
          <select
            data-test="3d-image-render-mode"
            value={config.imageRenderMode || "default"}
            onChange={(event) => onChange({ imageRenderMode: event.target.value })}>
            <option value="default">Default</option>
            <option value="plane">Plane projection</option>
            <option value="depth">Depth map</option>
          </select>
        </label>
        <label style={labelStyle}>
          Distance{" "}
          <input
            data-test="3d-image-distance"
            type="number"
            value={config.imageDistance == null ? 2 : config.imageDistance}
            onChange={(event) => onChange({ imageDistance: Number(event.target.value) || 2 })}
          />
        </label>
        <label style={labelStyle}>
          Projection frame{" "}
          <select
            data-test="3d-projection-frame"
            value={config.projectionFrame || ""}
            onChange={(event) => onChange({ projectionFrame: event.target.value })}>
            <option value="">(none)</option>
            {frameIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div data-test="3d-maps-unavailable">
        Photorealistic 3D maps, custom map tiles, and plan-limited map layers are unavailable in this local build.
      </div>
    </div>
  );
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React from "react";

import {
  nextOverlayId,
  type ImageCustomLayer,
  type ImageOverlayConfig,
  type ImagePanelConfig,
  type TransformFrameConfig,
} from "./imageConfig";
import { isImageAnnotationDatatype, isImageDatatype } from "./imageDatatypes";
import { is3dOverlayDatatype } from "./project3d";
import { isTransformTopic } from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";
import type { Topic } from "webviz-core/src/players/types";

type Props = {|
  config: ImagePanelConfig,
  topics: Topic[],
  cameraInfoTopics: Topic[],
  imageEncoding: ?string,
  singleChannel: boolean,
  canPublish: boolean,
  locationTopics: Topic[],
  transformFrames: string[],
  saveConfig: ($Shape<ImagePanelConfig>) => void,
|};

const sectionStyle = { borderTop: "1px solid #333", padding: "8px 0" };
const labelStyle = { display: "flex", flexDirection: "column", gap: 4, marginBottom: 8, fontSize: 12 };

function Section({ title, children }: { title: string, children: any }) {
  return (
    <div style={sectionStyle} data-test={`image-settings-${title.toLowerCase().replace(/\s+/g, "-")}`}>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}

function Checkbox({
  label,
  checked,
  dataTest,
  onChange,
}: {
  label: string,
  checked: boolean,
  dataTest: string,
  onChange: (boolean) => void,
}) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, fontSize: 12 }}>
      <input
        data-test={dataTest}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

export default function ImageSettings({
  config,
  topics,
  cameraInfoTopics,
  imageEncoding,
  singleChannel,
  canPublish,
  locationTopics,
  transformFrames,
  saveConfig,
}: Props) {
  const frameConfig = (frame: string): TransformFrameConfig =>
    config.transformFrames[frame] || {
      visible: true,
      translation: { x: 0, y: 0, z: 0 },
      rotationRpy: { roll: 0, pitch: 0, yaw: 0 },
    };
  const saveFrame = (frame: string, patch: $Shape<TransformFrameConfig>) => {
    saveConfig({
      transformFrames: {
        ...config.transformFrames,
        [frame]: { ...frameConfig(frame), ...patch },
      },
    });
  };
  const imageTopics = topics.filter((topic) => isImageDatatype(topic.datatype));
  const topics3d = topics.filter((topic) => is3dOverlayDatatype(topic.datatype));
  const transformTopics = topics.filter((topic) => isTransformTopic(topic));

  const updateOverlay = (id: string, patch: $Shape<ImageOverlayConfig>) => {
    saveConfig({
      overlays: config.overlays.map((overlay) => (overlay.id === id ? { ...overlay, ...patch } : overlay)),
    });
  };

  const moveOverlay = (index: number, delta: number) => {
    const next = config.overlays.slice();
    const target = index + delta;
    if (target < 0 || target >= next.length) {
      return;
    }
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    saveConfig({ overlays: next });
  };

  return (
    <div
      data-test="image-settings-panel"
      style={{
        width: 280,
        flex: "0 0 280px",
        overflow: "auto",
        background: "#161616",
        color: "#ddd",
        padding: 8,
        borderLeft: "1px solid #333",
      }}>
      <Section title="General">
        <label style={labelStyle}>
          Topic
          <select
            data-test="image-setting-topic"
            value={config.cameraTopic}
            onChange={(event) => saveConfig({ cameraTopic: event.target.value })}>
            <option value="">Select image topic</option>
            {imageTopics.map((topic) => (
              <option key={topic.name} value={topic.name}>
                {topic.name}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Calibration
          <select
            data-test="image-setting-calibration"
            value={config.cameraInfoTopic}
            onChange={(event) => saveConfig({ cameraInfoTopic: event.target.value })}>
            <option value="">Auto</option>
            {cameraInfoTopics.map((topic) => (
              <option key={topic.name} value={topic.name}>
                {topic.name}
              </option>
            ))}
          </select>
        </label>
        {config.synchronize && (
          <Checkbox
            label="Sync calibration timestamps"
            checked={config.syncCalibration}
            dataTest="image-setting-sync-calibration"
            onChange={(syncCalibration) => saveConfig({ syncCalibration })}
          />
        )}
        <Checkbox
          label="Rectify"
          checked={config.rectify}
          dataTest="image-setting-rectify"
          onChange={(rectify) => saveConfig({ rectify })}
        />
        <Checkbox
          label="Sync timestamps"
          checked={config.synchronize}
          dataTest="image-setting-sync"
          onChange={(synchronize) => saveConfig({ synchronize })}
        />
        <Checkbox
          label="Flip horizontal"
          checked={config.flipHorizontal}
          dataTest="image-setting-flip-h"
          onChange={(flipHorizontal) => saveConfig({ flipHorizontal })}
        />
        <Checkbox
          label="Flip vertical"
          checked={config.flipVertical}
          dataTest="image-setting-flip-v"
          onChange={(flipVertical) => saveConfig({ flipVertical })}
        />
        <label style={labelStyle}>
          Rotation
          <select
            data-test="image-setting-rotation"
            value={String(config.rotation)}
            onChange={(event) => saveConfig({ rotation: Number(event.target.value) })}>
            <option value="0">0°</option>
            <option value="90">90°</option>
            <option value="180">180°</option>
            <option value="270">270°</option>
          </select>
        </label>
        {singleChannel && (
          <>
            <label style={labelStyle}>
              Color mode
              <select
                data-test="image-setting-color-mode"
                value={config.colorMode}
                onChange={(event) => saveConfig({ colorMode: event.target.value })}>
                <option value="none">None</option>
                <option value="colormap">Color map</option>
                <option value="gradient">Gradient</option>
              </select>
            </label>
            {config.colorMode === "colormap" && (
              <label style={labelStyle}>
                Color map
                <select
                  data-test="image-setting-color-map"
                  value={config.colorMap}
                  onChange={(event) => saveConfig({ colorMap: event.target.value })}>
                  <option value="turbo">Turbo</option>
                  <option value="rainbow">Rainbow</option>
                </select>
              </label>
            )}
            {config.colorMode === "gradient" && (
              <>
                <label style={labelStyle}>
                  Gradient start
                  <input
                    data-test="image-setting-gradient-start"
                    type="color"
                    value={config.gradientStart}
                    onChange={(event) => saveConfig({ gradientStart: event.target.value })}
                  />
                </label>
                <label style={labelStyle}>
                  Gradient end
                  <input
                    data-test="image-setting-gradient-end"
                    type="color"
                    value={config.gradientEnd}
                    onChange={(event) => saveConfig({ gradientEnd: event.target.value })}
                  />
                </label>
              </>
            )}
            <label style={labelStyle}>
              Value min
              <input
                data-test="image-setting-value-min"
                type="number"
                value={config.valueMin == null ? 0 : config.valueMin}
                onChange={(event) => saveConfig({ valueMin: Number(event.target.value) })}
              />
            </label>
            <label style={labelStyle}>
              Value max
              <input
                data-test="image-setting-value-max"
                type="number"
                value={config.valueMax == null ? "" : config.valueMax}
                placeholder={imageEncoding || ""}
                onChange={(event) =>
                  saveConfig({ valueMax: event.target.value === "" ? null : Number(event.target.value) })
                }
              />
            </label>
          </>
        )}
      </Section>

      <Section title="Image overlays">
        <button
          data-test="image-overlay-add"
          onClick={() =>
            saveConfig({
              overlays: config.overlays.concat({
                id: nextOverlayId(),
                topic: imageTopics[0] ? imageTopics[0].name : "",
                visible: true,
                opacity: 0.6,
                blendMode: "alpha",
                pixelAlpha: "none",
                schema: "",
                flipHorizontal: false,
                flipVertical: false,
                rotation: 0,
              }),
            })
          }>
          Add overlay
        </button>
        {config.overlays.map((overlay, index) => (
          <div
            key={overlay.id}
            data-test={`image-overlay-${index}`}
            style={{ border: "1px solid #333", padding: 6, marginTop: 8 }}>
            <label style={labelStyle}>
              Topic
              <select
                data-test={`image-overlay-topic-${index}`}
                value={overlay.topic}
                onChange={(event) => updateOverlay(overlay.id, { topic: event.target.value })}>
                {imageTopics.map((topic) => (
                  <option key={topic.name} value={topic.name}>
                    {topic.name}
                  </option>
                ))}
              </select>
            </label>
            <Checkbox
              label="Visible"
              checked={overlay.visible}
              dataTest={`image-overlay-visible-${index}`}
              onChange={(visible) => updateOverlay(overlay.id, { visible })}
            />
            <label style={labelStyle}>
              Opacity
              <input
                data-test={`image-overlay-opacity-${index}`}
                type="number"
                min="0"
                max="1"
                step="0.05"
                value={overlay.opacity}
                onChange={(event) => updateOverlay(overlay.id, { opacity: Number(event.target.value) })}
              />
            </label>
            <label style={labelStyle}>
              Blend mode
              <select
                data-test={`image-overlay-blend-${index}`}
                value={overlay.blendMode}
                onChange={(event) => updateOverlay(overlay.id, { blendMode: event.target.value })}>
                <option value="alpha">Alpha</option>
                <option value="add">Add</option>
              </select>
            </label>
            <label style={labelStyle}>
              Pixel alpha
              <select
                data-test={`image-overlay-pixel-alpha-${index}`}
                value={overlay.pixelAlpha}
                onChange={(event) => updateOverlay(overlay.id, { pixelAlpha: event.target.value })}>
                <option value="none">None</option>
                <option value="white-transparent">White is transparent</option>
              </select>
            </label>
            <label style={labelStyle}>
              Schema
              <input
                data-test={`image-overlay-schema-${index}`}
                value={overlay.schema}
                placeholder="Image schema"
                onChange={(event) => updateOverlay(overlay.id, { schema: event.target.value })}
              />
            </label>
            <Checkbox
              label="Flip horizontal"
              checked={overlay.flipHorizontal}
              dataTest={`image-overlay-flip-h-${index}`}
              onChange={(flipHorizontal) => updateOverlay(overlay.id, { flipHorizontal })}
            />
            <Checkbox
              label="Flip vertical"
              checked={overlay.flipVertical}
              dataTest={`image-overlay-flip-v-${index}`}
              onChange={(flipVertical) => updateOverlay(overlay.id, { flipVertical })}
            />
            <label style={labelStyle}>
              Rotation
              <select
                data-test={`image-overlay-rotation-${index}`}
                value={String(overlay.rotation)}
                onChange={(event) => updateOverlay(overlay.id, { rotation: Number(event.target.value) })}>
                <option value="0">0°</option>
                <option value="90">90°</option>
                <option value="180">180°</option>
                <option value="270">270°</option>
              </select>
            </label>
            <div style={{ display: "flex", gap: 6 }}>
              <button data-test={`image-overlay-up-${index}`} onClick={() => moveOverlay(index, -1)}>
                Up
              </button>
              <button data-test={`image-overlay-down-${index}`} onClick={() => moveOverlay(index, 1)}>
                Down
              </button>
              <button
                data-test={`image-overlay-remove-${index}`}
                onClick={() => saveConfig({ overlays: config.overlays.filter((item) => item.id !== overlay.id) })}>
                Remove
              </button>
            </div>
          </div>
        ))}
      </Section>

      <Section title="Scene">
        <Checkbox
          label="Render stats"
          checked={config.renderStats}
          dataTest="image-setting-render-stats"
          onChange={(renderStats) => saveConfig({ renderStats })}
        />
        <label style={labelStyle}>
          Background
          <input
            data-test="image-setting-background"
            type="color"
            value={config.backgroundColor}
            onChange={(event) => saveConfig({ backgroundColor: event.target.value })}
          />
        </label>
        <label style={labelStyle}>
          Label scale
          <input
            data-test="image-setting-label-scale"
            type="number"
            step="0.1"
            value={config.labelScale}
            onChange={(event) => saveConfig({ labelScale: Number(event.target.value) })}
          />
        </label>
        <Checkbox
          label="Ignore COLLADA <up_axis>"
          checked={config.ignoreColladaUpAxis}
          dataTest="image-setting-ignore-collada"
          onChange={(ignoreColladaUpAxis) => saveConfig({ ignoreColladaUpAxis })}
        />
        <div style={{ fontSize: 11, color: "#aaa", marginBottom: 6 }}>
          STL and OBJ use Mesh up-axis. COLLADA uses the file up-axis unless Ignore COLLADA up-axis is on. glTF is Y-up.
        </div>
        <label style={labelStyle}>
          Mesh up-axis
          <select
            data-test="image-setting-mesh-up"
            value={config.meshUpAxis}
            onChange={(event) => saveConfig({ meshUpAxis: event.target.value })}>
            <option value="y">Y-up</option>
            <option value="z">Z-up</option>
          </select>
        </label>
      </Section>

      <Section title="View">
        <label style={labelStyle}>
          Near
          <input
            data-test="image-setting-near"
            type="number"
            step="0.01"
            value={config.near}
            onChange={(event) => saveConfig({ near: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Far
          <input
            data-test="image-setting-far"
            type="number"
            value={config.far}
            onChange={(event) => saveConfig({ far: Number(event.target.value) })}
          />
        </label>
        <Checkbox
          label="Log depth"
          checked={config.logDepth}
          dataTest="image-setting-log-depth"
          onChange={(logDepth) => saveConfig({ logDepth })}
        />
        <div style={{ fontSize: 11, color: "#aaa", marginBottom: 6 }}>
          Near and far clip projected 3D points. Log depth has no effect on this 2D canvas renderer.
        </div>
      </Section>

      <Section title="Location">
        <label style={labelStyle}>
          Location topic
          <select
            data-test="image-setting-location-topic"
            value={config.locationTopic}
            onChange={(event) => saveConfig({ locationTopic: event.target.value })}>
            <option value="">Auto</option>
            {locationTopics.map((topic) => (
              <option key={topic.name} value={topic.name}>
                {topic.name}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          ENU frame
          <input
            data-test="image-setting-enu-frame"
            value={config.enuFrame}
            onChange={(event) => saveConfig({ enuFrame: event.target.value })}
          />
        </label>
        <div style={{ fontSize: 11, color: "#aaa", marginBottom: 6 }}>
          Location topic and ENU frame are stored for map alignment. 3D map layers are not available in this local
          build.
        </div>
      </Section>

      <Section title="Image annotations">
        {config.enabledMarkerTopics.length === 0 && <div style={{ fontSize: 12 }}>No annotation topics enabled.</div>}
        {topics
          .filter((topic) => isImageAnnotationDatatype(topic.datatype))
          .map((topic) => (
            <Checkbox
              key={topic.name}
              label={topic.name}
              checked={config.enabledMarkerTopics.includes(topic.name)}
              dataTest={`image-annotation-${topic.name}`}
              onChange={() => {
                const enabled = config.enabledMarkerTopics.includes(topic.name)
                  ? config.enabledMarkerTopics.filter((name) => name !== topic.name)
                  : config.enabledMarkerTopics.concat(topic.name);
                saveConfig({ enabledMarkerTopics: enabled });
              }}
            />
          ))}
      </Section>

      <Section title="Transforms">
        <Checkbox
          label="Show transforms"
          checked={config.showTransforms}
          dataTest="image-setting-show-transforms"
          onChange={(showTransforms) => saveConfig({ showTransforms })}
        />
        {transformTopics.map((topic) => (
          <Checkbox
            key={topic.name}
            label={topic.name}
            checked={config.enabledTransformTopics.length === 0 || config.enabledTransformTopics.includes(topic.name)}
            dataTest={`image-transform-${topic.name}`}
            onChange={() => {
              const current =
                config.enabledTransformTopics.length === 0
                  ? transformTopics.map((item) => item.name)
                  : config.enabledTransformTopics;
              const enabled = current.includes(topic.name)
                ? current.filter((name) => name !== topic.name)
                : current.concat(topic.name);
              saveConfig({ enabledTransformTopics: enabled });
            }}
          />
        ))}
        <Checkbox
          label="Labels"
          checked={config.showTransformLabels}
          dataTest="image-setting-transform-labels"
          onChange={(showTransformLabels) => saveConfig({ showTransformLabels })}
        />
        <label style={labelStyle}>
          Axis scale
          <input
            data-test="image-setting-transform-axis-scale"
            type="number"
            step="0.05"
            value={config.transformAxisScale}
            onChange={(event) => saveConfig({ transformAxisScale: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Line width
          <input
            data-test="image-setting-transform-line-width"
            type="number"
            step="1"
            value={config.transformLineWidth}
            onChange={(event) => saveConfig({ transformLineWidth: Number(event.target.value) })}
          />
        </label>
        <label style={labelStyle}>
          Line color
          <input
            data-test="image-setting-transform-line-color"
            type="color"
            value={config.transformLineColor}
            onChange={(event) => saveConfig({ transformLineColor: event.target.value })}
          />
        </label>
        {transformFrames.map((frame) => {
          const settings = frameConfig(frame);
          return (
            <div key={frame} style={{ border: "1px solid #333", padding: 6, marginTop: 8 }}>
              <Checkbox
                label={frame}
                checked={settings.visible}
                dataTest={`image-transform-frame-${frame}`}
                onChange={(visible) => saveFrame(frame, { visible })}
              />
              <label style={labelStyle}>
                Translation offset
                <input
                  data-test={`image-transform-offset-x-${frame}`}
                  type="number"
                  step="0.05"
                  value={settings.translation.x}
                  onChange={(event) =>
                    saveFrame(frame, { translation: { ...settings.translation, x: Number(event.target.value) } })
                  }
                />
                <input
                  data-test={`image-transform-offset-y-${frame}`}
                  type="number"
                  step="0.05"
                  value={settings.translation.y}
                  onChange={(event) =>
                    saveFrame(frame, { translation: { ...settings.translation, y: Number(event.target.value) } })
                  }
                />
                <input
                  data-test={`image-transform-offset-z-${frame}`}
                  type="number"
                  step="0.05"
                  value={settings.translation.z}
                  onChange={(event) =>
                    saveFrame(frame, { translation: { ...settings.translation, z: Number(event.target.value) } })
                  }
                />
              </label>
              <label style={labelStyle}>
                Rotation offset
                <input
                  data-test={`image-transform-rpy-roll-${frame}`}
                  type="number"
                  step="0.05"
                  value={settings.rotationRpy.roll}
                  onChange={(event) =>
                    saveFrame(frame, { rotationRpy: { ...settings.rotationRpy, roll: Number(event.target.value) } })
                  }
                />
                <input
                  data-test={`image-transform-rpy-pitch-${frame}`}
                  type="number"
                  step="0.05"
                  value={settings.rotationRpy.pitch}
                  onChange={(event) =>
                    saveFrame(frame, { rotationRpy: { ...settings.rotationRpy, pitch: Number(event.target.value) } })
                  }
                />
                <input
                  data-test={`image-transform-rpy-yaw-${frame}`}
                  type="number"
                  step="0.05"
                  value={settings.rotationRpy.yaw}
                  onChange={(event) =>
                    saveFrame(frame, { rotationRpy: { ...settings.rotationRpy, yaw: Number(event.target.value) } })
                  }
                />
              </label>
            </div>
          );
        })}
      </Section>

      <Section title="Topics">
        {topics3d.map((topic) => (
          <div key={topic.name}>
            <Checkbox
              label={`${topic.name} (${topic.datatype})`}
              checked={config.enabled3dTopics.includes(topic.name)}
              dataTest={`image-3d-topic-${topic.name}`}
              onChange={() => {
                const enabled = config.enabled3dTopics.includes(topic.name)
                  ? config.enabled3dTopics.filter((name) => name !== topic.name)
                  : config.enabled3dTopics.concat(topic.name);
                saveConfig({ enabled3dTopics: enabled });
              }}
            />
            {config.synchronize && config.enabled3dTopics.includes(topic.name) && (
              <Checkbox
                label={`Sync ${topic.name}`}
                checked={!!config.topicSync[topic.name]}
                dataTest={`image-3d-sync-${topic.name}`}
                onChange={(checked) => saveConfig({ topicSync: { ...config.topicSync, [topic.name]: checked } })}
              />
            )}
          </div>
        ))}
      </Section>

      <Section title="Custom layers">
        <div style={{ fontSize: 12, marginBottom: 6 }}>
          3D map layers need a paid plan and are not available in this local build.
        </div>
        <button
          data-test="image-layer-add-grid"
          onClick={() =>
            saveConfig({
              customLayers: config.customLayers.concat({
                id: nextOverlayId(),
                type: "grid",
                visible: true,
                label: "Grid",
                frameId: "",
                size: 4,
                divisions: 8,
                color: "#66ccff",
                xml: "",
                url: "",
                topic: "",
              }),
            })
          }>
          Add grid
        </button>
        <button
          data-test="image-layer-add-urdf"
          onClick={() =>
            saveConfig({
              customLayers: config.customLayers.concat({
                id: nextOverlayId(),
                type: "urdf",
                visible: true,
                label: "URDF",
                frameId: "base_link",
                size: 1,
                divisions: 1,
                color: "#ffaa33",
                xml: "",
                url: "",
                topic: "/robot_description",
              }),
            })
          }>
          Add URDF
        </button>
        {config.customLayers.map((layer: ImageCustomLayer, index) => (
          <div key={layer.id} style={{ border: "1px solid #333", padding: 6, marginTop: 8 }}>
            <Checkbox
              label={`${layer.label} (${layer.type})`}
              checked={layer.visible}
              dataTest={`image-layer-visible-${index}`}
              onChange={(visible) =>
                saveConfig({
                  customLayers: config.customLayers.map((item) => (item.id === layer.id ? { ...item, visible } : item)),
                })
              }
            />
            <label style={labelStyle}>
              Frame
              <input
                data-test={`image-layer-frame-${index}`}
                value={layer.frameId}
                onChange={(event) =>
                  saveConfig({
                    customLayers: config.customLayers.map((item) =>
                      item.id === layer.id ? { ...item, frameId: event.target.value } : item
                    ),
                  })
                }
              />
            </label>
            {layer.type === "urdf" && (
              <label style={labelStyle}>
                URDF XML or topic
                <textarea
                  data-test={`image-layer-urdf-${index}`}
                  value={layer.xml}
                  onChange={(event) =>
                    saveConfig({
                      customLayers: config.customLayers.map((item) =>
                        item.id === layer.id ? { ...item, xml: event.target.value } : item
                      ),
                    })
                  }
                />
              </label>
            )}
            <button
              data-test={`image-layer-remove-${index}`}
              onClick={() => saveConfig({ customLayers: config.customLayers.filter((item) => item.id !== layer.id) })}>
              Remove
            </button>
          </div>
        ))}
      </Section>

      <Section title="Publish">
        <div style={{ fontSize: 12, marginBottom: 6 }} data-test="image-publish-status">
          {canPublish
            ? "Publishing is available on this data source."
            : "Recordings cannot publish cursor coordinates."}
        </div>
        <Checkbox
          label="Enable publish"
          checked={config.publishEnabled}
          dataTest="image-setting-publish-enabled"
          onChange={(publishEnabled) => saveConfig({ publishEnabled })}
        />
        <label style={labelStyle}>
          Click topic
          <input
            data-test="image-setting-click-topic"
            value={config.clickTopic}
            onChange={(event) => saveConfig({ clickTopic: event.target.value })}
          />
        </label>
        <label style={labelStyle}>
          Hover topic
          <input
            data-test="image-setting-hover-topic"
            value={config.hoverTopic}
            onChange={(event) => saveConfig({ hoverTopic: event.target.value })}
          />
        </label>
      </Section>
    </div>
  );
}

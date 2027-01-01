// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";

import { browserAssetError } from "webviz-core/src/panels/ThreeDimensionalViz/packageUrl";
import type { Topic } from "webviz-core/src/players/types";

export type CustomLayerConfig = {|
  id: string,
  type: "mesh" | "urdf",
  source: "url" | "file" | "topic",
  url?: string,
  topic?: string,
  xml?: string,
  frameId?: string,
  label?: string,
|};

type Props = {|
  layers: CustomLayerConfig[],
  topics: Topic[],
  displayFrame: ?string,
  errors: string[],
  status: string,
  onChange: (CustomLayerConfig[]) => void,
|};

function nextId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsText(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export default function CustomLayers({ layers, topics, displayFrame, errors, status, onChange }: Props) {
  const [meshUrl, setMeshUrl] = React.useState("/fixtures/simple-cube.glb");
  const [urdfTopic, setUrdfTopic] = React.useState("/robot_description");
  const [localError, setLocalError] = React.useState("");
  const meshFileRef = React.useRef<?HTMLInputElement>(null);
  const urdfFileRef = React.useRef<?HTMLInputElement>(null);
  const stringTopics = topics.filter(
    (topic) => topic.datatype === "std_msgs/String" || topic.datatype === "std_msgs/msg/String"
  );

  const addLayer = (layer: CustomLayerConfig) => {
    setLocalError("");
    onChange(layers.concat(layer));
  };

  return (
    <div
      data-test="3d-custom-layers"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        padding: "4px 8px",
        background: "#161616",
        color: "#ddd",
        fontSize: 12,
      }}>
      <label>
        Mesh URL{" "}
        <input
          data-test="3d-mesh-url"
          value={meshUrl}
          onChange={(event) => setMeshUrl(event.target.value)}
          style={{ width: 220 }}
        />
      </label>
      <button
        data-test="3d-add-mesh-url"
        onClick={() => {
          const url = meshUrl.trim();
          const assetError = browserAssetError(url);
          if (assetError) {
            setLocalError(assetError);
          }
          addLayer({
            id: nextId("mesh"),
            type: "mesh",
            source: "url",
            url,
            frameId: displayFrame || undefined,
            label: url,
          });
        }}>
        Add mesh
      </button>
      <button data-test="3d-load-mesh-file" onClick={() => meshFileRef.current && meshFileRef.current.click()}>
        Load glTF
      </button>
      <input
        ref={meshFileRef}
        data-test="3d-mesh-file"
        type="file"
        accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
        style={{ display: "none" }}
        onChange={async (event) => {
          const file = event.target.files && event.target.files[0];
          event.target.value = "";
          if (!file) {
            return;
          }
          const dataUrl = await readFileAsDataUrl(file);
          addLayer({
            id: nextId("mesh"),
            type: "mesh",
            source: "file",
            url: dataUrl,
            frameId: displayFrame || undefined,
            label: file.name,
          });
        }}
      />
      <button data-test="3d-load-urdf-file" onClick={() => urdfFileRef.current && urdfFileRef.current.click()}>
        Load URDF
      </button>
      <input
        ref={urdfFileRef}
        data-test="3d-urdf-file"
        type="file"
        accept=".urdf,.xml,text/xml"
        style={{ display: "none" }}
        onChange={async (event) => {
          const file = event.target.files && event.target.files[0];
          event.target.value = "";
          if (!file) {
            return;
          }
          const xml = await readFileAsText(file);
          addLayer({
            id: nextId("urdf"),
            type: "urdf",
            source: "file",
            xml,
            label: file.name,
          });
        }}
      />
      <label>
        URDF topic{" "}
        <input
          data-test="3d-urdf-topic"
          list="3d-urdf-topic-options"
          value={urdfTopic}
          onChange={(event) => setUrdfTopic(event.target.value)}
          style={{ width: 180 }}
        />
        <datalist id="3d-urdf-topic-options">
          {stringTopics.map((topic) => (
            <option key={topic.name} value={topic.name} />
          ))}
        </datalist>
      </label>
      <button
        data-test="3d-add-urdf-topic"
        onClick={() => {
          const topic = urdfTopic.trim();
          if (!topic) {
            setLocalError("Enter a robot description topic");
            return;
          }
          addLayer({
            id: nextId("urdf"),
            type: "urdf",
            source: "topic",
            topic,
            label: topic,
          });
        }}>
        Add URDF topic
      </button>
      <button
        data-test="3d-check-package-url"
        onClick={() => {
          const url = meshUrl.trim().startsWith("package://") ? meshUrl.trim() : "package://demo_robot/meshes/wheel.glb";
          setMeshUrl(url);
          const assetError = browserAssetError(url);
          setLocalError(assetError || "");
          addLayer({
            id: nextId("mesh"),
            type: "mesh",
            source: "url",
            url,
            frameId: displayFrame || undefined,
            label: url,
          });
        }}>
        Check package://
      </button>
      {layers.length > 0 && (
        <button data-test="3d-clear-layers" onClick={() => onChange([])}>
          Clear layers
        </button>
      )}
      <span data-test="3d-custom-layer-status">{status || "No custom layers"}</span>
      <span data-test="3d-custom-layer-error" style={{ color: "#f88" }}>
        {[localError, ...errors].filter(Boolean).join(" | ")}
      </span>
    </div>
  );
}

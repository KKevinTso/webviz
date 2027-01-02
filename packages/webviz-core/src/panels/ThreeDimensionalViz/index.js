// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import hoistNonReactStatics from "hoist-non-react-statics";
import { omit, debounce, isEqual } from "lodash";
import React, { useCallback, useMemo, useState, useRef } from "react";
import { hot } from "react-hot-loader/root";
import { type CameraState } from "regl-worldview";

import { FrameCompatibilityDEPRECATED } from "./FrameCompatibility";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelContext from "webviz-core/src/components/PanelContext";
import Publisher from "webviz-core/src/components/Publisher";
import { getGlobalHooks } from "webviz-core/src/loadWebviz";
import useDataSourceInfo from "webviz-core/src/PanelAPI/useDataSourceInfo";
import CustomLayers, { type CustomLayerConfig } from "webviz-core/src/panels/ThreeDimensionalViz/CustomLayers";
import {
  followModeToLegacy,
  resolveFollowMode,
  type FollowMode,
} from "webviz-core/src/panels/ThreeDimensionalViz/followMode";
import {
  LOCATION_DATATYPES,
  JOINT_STATE_DATATYPES,
  isSceneBuilderDatatype,
} from "webviz-core/src/panels/ThreeDimensionalViz/foxglove3d/datatypes";
import { parseMessage } from "webviz-core/src/panels/ThreeDimensionalViz/foxglove3d/parseMessage";
import useFoxglove3dScene from "webviz-core/src/panels/ThreeDimensionalViz/foxglove3d/useFoxglove3dScene";
import Layout from "webviz-core/src/panels/ThreeDimensionalViz/Layout";
import type { ColorOverrideBySourceIdxByVariable } from "webviz-core/src/panels/ThreeDimensionalViz/Layout";
import type { TopicSettingsCollection } from "webviz-core/src/panels/ThreeDimensionalViz/SceneBuilder";
import SceneSettings from "webviz-core/src/panels/ThreeDimensionalViz/SceneSettings";
import {
  useTransformedCameraState,
  getNewCameraStateOnFollowChange,
} from "webviz-core/src/panels/ThreeDimensionalViz/threeDimensionalVizUtils";
import { type TopicDisplayMode } from "webviz-core/src/panels/ThreeDimensionalViz/TopicTree/TopicViewModeSelector";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import {
  isTransformDatatype,
  resolveSceneRoot,
} from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";
import useTransformsNear from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/useTransformsNear";
import getTransformStatus from "webviz-core/src/panels/ThreeDimensionalViz/transformStatus";
import {
  emptyCustomLayerScene,
  mergeCustomLayerScenes,
  meshLayerToScene,
  parseAndBuildUrdfScene,
} from "webviz-core/src/panels/ThreeDimensionalViz/urdf/urdfToScene";
import useLatestTopicMessages from "webviz-core/src/panels/ThreeDimensionalViz/useLatestTopicMessages";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import type { Frame, Topic } from "webviz-core/src/players/types";
import type { SaveConfig } from "webviz-core/src/types/panels";
import { useChangeDetector } from "webviz-core/src/util/hooks";

// The amount of time to wait before dispatching the saveConfig action to save the cameraState into the layout
export const CAMERA_STATE_UPDATE_DEBOUNCE_DELAY_MS = 250;

export type ThreeDimensionalVizConfig = {
  enableShortDisplayNames?: boolean,
  autoTextBackgroundColor?: boolean,
  cameraState: $Shape<CameraState>,
  followTf?: string | false,
  displayFrame?: string | null,
  followOrientation?: boolean,
  followMode?: FollowMode,
  customLayers?: CustomLayerConfig[],
  modifiedNamespaceTopics?: string[],
  pinTopics: boolean,
  diffModeEnabled: boolean,
  topicDisplayMode?: TopicDisplayMode,
  flattenMarkers?: boolean,
  selectedPolygonEditFormat?: "json" | "yaml",
  showCrosshair?: boolean,

  expandedKeys: string[],
  checkedKeys: string[],
  settingsByKey: TopicSettingsCollection,
  autoSyncCameraState?: boolean,
  colorOverrideBySourceIdxByVariable?: ColorOverrideBySourceIdxByVariable,
  disableAutoOpenClickedObject?: boolean,
  // The message path syntax path to the static URDF transforms.
  // Currently set in the config but not editable in any UI.
  staticTransformPath?: string,
  sphericalRangeScale?: number,
  searchText?: string,
  meshUpAxis?: "y" | "z",
  ignoreColladaUpAxis?: boolean,
  syncTimestamps?: boolean,
  topicSync?: { [string]: boolean },
  hiddenTopics?: { [string]: boolean },
  showRenderStats?: boolean,
  backgroundColor?: string,
  labelScale?: number,
  logDepth?: boolean,
  locationTopic?: string,
  enuFrame?: string,
  fixedFrame?: string | null,
  transformRelativeTo?: string,
  editableTransformOffsets?: boolean,
  showTransformLabels?: boolean,
  transformAxisScale?: number,
  transformLineWidth?: number,
  transformLineColor?: string,
  transformOffsets?: { [string]: any },
  imageRenderMode?: string,
  projectionFrame?: string,
  imageDistance?: number,
  topicGroupBy?: string,
  publishTool?: string,
  publishTopic?: string,
  publishXDeviation?: number,
  publishYDeviation?: number,
  publishThetaDeviation?: number,
  publishMode?: boolean,
};
export type Save3DConfig = SaveConfig<ThreeDimensionalVizConfig>;

export type Props = {
  cleared?: boolean,
  config: ThreeDimensionalVizConfig,
  frame: Frame,
  saveConfig: Save3DConfig,
  setSubscriptions: (subscriptions: string[]) => void,
  topics: Topic[],
  transforms?: Transforms, // Provided in one story
};

const DEFAULT_TIME = { sec: 0, nsec: 0 };

const BaseRenderer = (props: Props, ref) => {
  const {
    cleared,
    config,
    frame,
    saveConfig,
    setSubscriptions,
    topics,
    config: { autoSyncCameraState, followOrientation, followTf, displayFrame, followMode, customLayers },
  } = props;
  const { updatePanelConfig } = React.useContext(PanelContext) || {};

  const { capabilities } = useDataSourceInfo();
  const canPublish = capabilities.includes(PlayerCapabilities.advertise);
  const publishRef = React.useRef(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { currentTime, isPlaying } = useMessagePipeline(
    useCallback(
      ({ playerState: { activeData } }) => ({
        currentTime: (activeData && activeData.currentTime) || DEFAULT_TIME,
        isPlaying: !!(activeData && activeData.isPlaying),
      }),
      []
    )
  );

  // We use useState to store the cameraState instead of using config directly in order to
  // speed up the pan/rotate performance of the 3D panel. This allows us to update the cameraState
  // immediately instead of setting the new cameraState by dispatching a saveConfig.
  // eslint-disable-next-line prefer-const
  let [configCameraState, setConfigCameraState] = useState(config.cameraState);
  if (useChangeDetector([config.cameraState], false) && !isEqual(config.cameraState, configCameraState)) {
    // Sometimes camera state updates come by the slow path. Use the config value if that happens,
    // because _other_ config values might be updated at the same time, and we don't want to render
    // inconsistent local state.
    configCameraState = config.cameraState;
    setConfigCameraState(config.cameraState);
  }

  const transformElements = useTransformsNear(currentTime, config.staticTransformPath);
  const layers = useMemo(() => customLayers || [], [customLayers]);
  const urdfTopics = useMemo(
    () =>
      layers
        .filter((layer) => layer.type === "urdf" && layer.source === "topic" && layer.topic)
        .map((layer) => layer.topic),
    [layers]
  );
  const jointStateTopics = useMemo(() => {
    const fromLayers = layers
      .filter((layer) => layer.type === "urdf" && layer.controlMode === "joint_states")
      .map((layer) => layer.jointStatesTopic || "/joint_states");
    const available = topics.filter((topic) => JOINT_STATE_DATATYPES.has(topic.datatype)).map((topic) => topic.name);
    return [...new Set([...fromLayers, ...available])];
  }, [layers, topics]);
  const urdfTopicMessages = useLatestTopicMessages([...urdfTopics, ...jointStateTopics], currentTime);
  const calculatedTransforms = useMemo(
    () =>
      new Transforms(transformElements, config.editableTransformOffsets ? config.transformOffsets || {} : undefined),
    [config.editableTransformOffsets, config.transformOffsets, transformElements]
  );
  const transforms = props.transforms ?? calculatedTransforms;
  const displayFrameOptions = transforms
    .values()
    .map(({ id }) => id)
    .filter(Boolean)
    .sort();
  const selectedDisplayFrame =
    (displayFrame && displayFrameOptions.includes(displayFrame) && displayFrame) ||
    (followTf && displayFrameOptions.includes(followTf) && followTf) ||
    null;
  const resolvedFollowMode = resolveFollowMode({ followMode, followTf, followOrientation });
  const followLegacy = followModeToLegacy(resolvedFollowMode);
  const selectedFollowFrame =
    (followTf && displayFrameOptions.includes(followTf) && followTf) ||
    (displayFrameOptions.includes("base_link") && "base_link") ||
    selectedDisplayFrame ||
    displayFrameOptions[0] ||
    null;
  const followFrame = resolvedFollowMode === "off" ? null : selectedFollowFrame;
  const { transformedCameraState, targetPose } = useTransformedCameraState({
    configCameraState,
    followTf: followFrame,
    followOrientation: followLegacy.followOrientation,
    followMode: resolvedFollowMode,
    transforms,
  });
  const rootTf =
    config.fixedFrame && displayFrameOptions.includes(config.fixedFrame)
      ? config.fixedFrame
      : resolveSceneRoot(
          transforms,
          selectedDisplayFrame || followFrame,
          getGlobalHooks().perPanelHooks().ThreeDimensionalViz.rootTransformFrame
        );
  const extraMeshUrls = useMemo(() => {
    const urls = [];
    layers.forEach((layer) => {
      if (layer.type === "mesh" && layer.url) {
        urls.push(layer.url);
      }
      if (layer.type === "urdf") {
        let xml = layer.xml || "";
        if (layer.source === "topic" && layer.topic) {
          const messages = urdfTopicMessages[layer.topic];
          const parsed = messages && messages[0] ? parseMessage(messages[0].message) : null;
          xml = (parsed && (parsed.data || parsed.xml || parsed)) || "";
        }
        if (typeof xml === "string" && xml) {
          try {
            const parseUrdfModel = require("webviz-core/src/panels/ThreeDimensionalViz/urdf/parseUrdfModel").default;
            const { resolvedAssetUrl } = require("webviz-core/src/panels/ThreeDimensionalViz/packageUrl");
            const model = parseUrdfModel(xml);
            model.links.forEach((link) => {
              [...link.visuals, ...(link.collisions || [])].forEach((item) => {
                if (item.geometry && item.geometry.type === "mesh" && item.geometry.filename) {
                  urls.push(resolvedAssetUrl(item.geometry.filename, layer.sourceUrl || layer.url));
                }
              });
            });
          } catch (_error) {
            // Invalid URDF is reported when the scene is built.
          }
        }
      }
    });
    return urls;
  }, [layers, urdfTopicMessages]);
  const hiddenTopics = useMemo(() => {
    const hidden = { ...(config.hiddenTopics || {}) };
    const checked = new Set(config.checkedKeys || ["name:Topics"]);
    for (const topic of topics || []) {
      if (isSceneBuilderDatatype(topic.datatype) && !checked.has(`t:${topic.name}`)) {
        hidden[topic.name] = true;
      }
    }
    return hidden;
  }, [config.checkedKeys, config.hiddenTopics, topics]);
  const foxgloveScene = useFoxglove3dScene({
    topics,
    currentTime,
    transforms,
    rootTf,
    hiddenTopics,
    meshUpAxis: config.meshUpAxis === "y" ? "y" : "z",
    ignoreColladaUpAxis: !!config.ignoreColladaUpAxis,
    syncTimestamps: !!config.syncTimestamps,
    topicSync: config.topicSync || {},
    extraMeshUrls,
    labelScale: config.labelScale == null ? 1 : config.labelScale,
    imageRenderMode: config.imageRenderMode || "default",
    projectionFrame: config.projectionFrame || "",
    imageDistance: config.imageDistance == null ? 2 : config.imageDistance,
  });
  const customLayerScene = useMemo(() => {
    if (!rootTf) {
      return emptyCustomLayerScene();
    }
    const scenes = layers.map((layer) => {
      if (layer.type === "mesh" && layer.url) {
        return meshLayerToScene({
          url: layer.url,
          transforms,
          rootTf,
          frameId: layer.frameId || selectedDisplayFrame || rootTf,
          meshes: foxgloveScene.meshes,
          meshErrors: foxgloveScene.meshErrors,
          meshUpAxis: config.meshUpAxis === "y" ? "y" : "z",
          ignoreColladaUpAxis: !!config.ignoreColladaUpAxis,
        });
      }
      if (layer.type === "urdf") {
        let xml = layer.xml || "";
        if (layer.source === "topic" && layer.topic) {
          const messages = urdfTopicMessages[layer.topic];
          const message = messages && messages[0] && messages[0].message;
          const parsed = message ? parseMessage(message) : null;
          xml = (parsed && (parsed.data || parsed.xml || parsed)) || "";
          if (typeof xml !== "string") {
            xml = "";
          }
        }
        if (!xml) {
          return {
            ...emptyCustomLayerScene(),
            errors: [
              layer.source === "topic" ? `No robot description on ${layer.topic || "topic"}` : "URDF file is empty",
            ],
            status: "URDF waiting for data",
          };
        }
        const jointPositions = {};
        if (layer.controlMode === "joint_states") {
          const topic = layer.jointStatesTopic || "/joint_states";
          const messages = urdfTopicMessages[topic];
          const parsed = messages && messages[0] ? parseMessage(messages[0].message) : null;
          if (parsed && Array.isArray(parsed.name) && Array.isArray(parsed.position)) {
            parsed.name.forEach((name, index) => {
              jointPositions[name] = Number(parsed.position[index]) || 0;
            });
          }
        }
        return parseAndBuildUrdfScene(xml, transforms, rootTf, {
          jointPositions,
          displayMode: layer.displayMode || "auto",
          meshes: foxgloveScene.meshes,
          meshErrors: foxgloveScene.meshErrors,
          meshUpAxis: config.meshUpAxis === "y" ? "y" : "z",
          ignoreColladaUpAxis: !!config.ignoreColladaUpAxis,
          sourceUrl: layer.sourceUrl || layer.url,
        });
      }
      return emptyCustomLayerScene();
    });
    const merged = mergeCustomLayerScenes(scenes);
    return {
      ...merged,
      markers: merged.markers.concat(foxgloveScene.markers),
      errors: merged.errors.concat(foxgloveScene.errors),
      status: [merged.status, foxgloveScene.status].filter(Boolean).join(" · "),
    };
  }, [
    config.ignoreColladaUpAxis,
    config.meshUpAxis,
    foxgloveScene.errors,
    foxgloveScene.markers,
    foxgloveScene.meshes,
    foxgloveScene.meshErrors,
    foxgloveScene.status,
    layers,
    rootTf,
    selectedDisplayFrame,
    transforms,
    urdfTopicMessages,
  ]);
  const sceneTransforms = useMemo(() => {
    if (!customLayerScene.transforms.length) {
      return transforms;
    }
    const known = new Set(transforms.values().map(({ id }) => id));
    const extra = customLayerScene.transforms.filter((item) => !known.has(item.childFrame));
    return extra.length
      ? new Transforms(
          transforms.rawTransforms.concat(extra),
          config.editableTransformOffsets ? config.transformOffsets || {} : undefined
        )
      : transforms;
  }, [config.editableTransformOffsets, config.transformOffsets, customLayerScene.transforms, transforms]);
  const statusTopics = useMemo(
    () => topics.filter((topic) => !isTransformDatatype(topic.datatype)).map((topic) => topic.name),
    [topics]
  );
  const statusMessages = useLatestTopicMessages(statusTopics, currentTime);
  const transformReadout = (sceneTransforms.values() || [])
    .filter((item) => item.id)
    .slice(0, 8)
    .map((item) => {
      const relative =
        config.transformRelativeTo === "fixed"
          ? rootTf
          : config.transformRelativeTo === "display"
          ? selectedDisplayFrame || rootTf
          : (item.parent && item.parent.id) || rootTf;
      const pose = sceneTransforms.apply(
        { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
        { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
        item.id,
        relative || item.id
      );
      if (!pose) {
        return `${item.id}: unavailable`;
      }
      return `${item.id}: ${pose.position.x.toFixed(2)}, ${pose.position.y.toFixed(2)}, ${pose.position.z.toFixed(2)}`;
    })
    .join(" · ");
  const transformStatus = getTransformStatus({
    frame: Object.keys(statusMessages).length ? statusMessages : frame,
    topics,
    transforms,
    rootTf,
  });

  const onSetSubscriptions = useCallback((subscriptions: string[]) => {
    setSubscriptions([
      ...getGlobalHooks().perPanelHooks().ThreeDimensionalViz.additionalSubscriptions,
      ...subscriptions,
      ...urdfTopics,
      ...jointStateTopics,
      ...foxgloveScene.subscribeTopics,
    ]);
  }, [foxgloveScene.subscribeTopics, jointStateTopics, setSubscriptions, urdfTopics]);

  // use callbackInputsRef to make sure the input changes don't trigger `onFollowChange` or `onAlignXYAxis` to change
  const callbackInputsRef = useRef({
    transformedCameraState,
    configCameraState,
    targetPose,
    configFollowOrientation: config.followOrientation,
    configFollowTf: config.followTf,
  });
  callbackInputsRef.current = {
    transformedCameraState,
    configCameraState,
    targetPose,
    configFollowOrientation: config.followOrientation,
    configFollowTf: config.followTf,
  };
  const onFollowChange = useCallback((newFollowTf?: string | false, newFollowOrientation?: boolean) => {
    const {
      configCameraState: prevCameraState,
      configFollowOrientation: prevFollowOrientation,
      configFollowTf: prevFollowTf,
      targetPose: prevTargetPose,
    } = callbackInputsRef.current;
    const newCameraState = getNewCameraStateOnFollowChange({
      prevCameraState,
      prevTargetPose,
      prevFollowTf,
      prevFollowOrientation,
      newFollowTf,
      newFollowOrientation,
    });
    saveConfig({
      followTf: newFollowTf,
      followOrientation: newFollowOrientation,
      followMode: !newFollowTf ? "off" : newFollowOrientation ? "pose" : "position",
      cameraState: newCameraState,
    });
  }, [saveConfig]);

  const onAlignXYAxis = useCallback(
    () =>
      saveConfig({
        followOrientation: false,
        cameraState: {
          ...omit(callbackInputsRef.current.transformedCameraState, ["target", "targetOrientation"]),
          thetaOffset: 0,
        },
      }),
    [saveConfig]
  );

  const saveCameraState = useCallback((newCameraStateObj) => saveConfig({ cameraState: newCameraStateObj }), [
    saveConfig,
  ]);
  const saveCameraStateDebounced = useMemo(() => debounce(saveCameraState, CAMERA_STATE_UPDATE_DEBOUNCE_DELAY_MS), [
    saveCameraState,
  ]);

  const onCameraStateChange = useCallback((newCameraState) => {
    const newCurrentCameraState = omit(newCameraState, ["target", "targetOrientation"]);
    setConfigCameraState(newCurrentCameraState);

    // If autoSyncCameraState is enabled, we can't wait for the debounce and need to call updatePanelConfig right away
    if (autoSyncCameraState) {
      updatePanelConfig("3D Panel", (oldConfig) => ({ ...oldConfig, cameraState: newCurrentCameraState }));
    } else {
      saveCameraStateDebounced(newCurrentCameraState);
    }
  }, [autoSyncCameraState, saveCameraStateDebounced, updatePanelConfig]);

  // useImperativeHandle so consumer component (e.g.Follow stories) can call onFollowChange directly.
  React.useImperativeHandle(ref, (): any => ({ onFollowChange }));

  return (
    <div
      style={{ display: "flex", flexDirection: "column", height: "100%", background: config.backgroundColor || "#000" }}
      data-test="3d-panel">
      {canPublish && config.publishMode && config.publishTopic ? (
        <Publisher
          ref={publishRef}
          name="3D Panel"
          topic={config.publishTopic}
          datatype={
            config.publishTool === "point"
              ? "geometry_msgs/PointStamped"
              : config.publishTool === "estimate"
              ? "geometry_msgs/PoseWithCovarianceStamped"
              : "geometry_msgs/PoseStamped"
          }
        />
      ) : null}
      <div
        data-test="3d-transform-toolbar"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          padding: "4px 8px",
          background: "#1b1b1b",
          color: "#ddd",
          fontSize: 12,
        }}>
        <label>
          Display frame{" "}
          <select
            data-test="display-frame-select"
            value={selectedDisplayFrame || ""}
            onChange={(event) => {
              const nextFrame = event.target.value || null;
              saveConfig({ displayFrame: nextFrame });
            }}>
            <option value="">(auto)</option>
            {displayFrameOptions.map((frameId) => (
              <option key={frameId} value={frameId}>
                {frameId}
              </option>
            ))}
          </select>
        </label>
        <span data-test="display-frame-value">{selectedDisplayFrame || "(auto)"}</span>
        <span data-test="3d-transform-status">{transformStatus}</span>
        <label>
          Follow mode{" "}
          <select
            data-test="3d-follow-mode"
            value={resolvedFollowMode}
            onChange={(event) => {
              const nextMode = ((event.target.value: any): FollowMode);
              const nextFollowTf = nextMode === "off" ? false : selectedFollowFrame;
              onFollowChange(nextFollowTf, nextMode === "pose" || nextMode === "heading");
              saveConfig({ followMode: nextMode });
            }}>
            <option value="off">Off</option>
            <option value="position">Position</option>
            <option value="heading">Heading</option>
            <option value="pose">Pose</option>
          </select>
        </label>
        <label>
          Follow frame{" "}
          <select
            data-test="3d-follow-frame"
            value={selectedFollowFrame || ""}
            onChange={(event) => {
              const nextFrame = event.target.value || null;
              saveConfig({ followTf: nextFrame || false });
              if (resolvedFollowMode !== "off" && nextFrame) {
                onFollowChange(nextFrame, resolvedFollowMode === "pose" || resolvedFollowMode === "heading");
              }
            }}>
            {displayFrameOptions.map((frameId) => (
              <option key={frameId} value={frameId}>
                {frameId}
              </option>
            ))}
          </select>
        </label>
        <span data-test="3d-follow-mode-value">{resolvedFollowMode}</span>
        <span data-test="3d-follow-frame-value">{selectedFollowFrame || "(none)"}</span>
        <button data-test="3d-settings-toggle" onClick={() => setSettingsOpen((open) => !open)}>
          Settings
        </button>
        <button
          data-test="3d-publish-toggle"
          onClick={() => saveConfig({ publishMode: !config.publishMode })}
          style={{ color: config.publishMode ? "#6cf" : undefined }}>
          Publish
        </button>
        <span data-test="3d-publish-status">
          {canPublish ? "publish ready" : "Recordings cannot publish click coordinates."}
        </span>
        {foxgloveScene.syncStatus ? <span data-test="3d-sync-status-bar">{foxgloveScene.syncStatus}</span> : null}
      </div>
      <SceneSettings
        open={settingsOpen}
        topics={topics.filter((topic) => topic.name)}
        frameIds={displayFrameOptions}
        locationTopics={topics.filter((topic) => LOCATION_DATATYPES.has(topic.datatype))}
        config={config}
        cameraState={configCameraState}
        canPublish={canPublish}
        syncStatus={foxgloveScene.syncStatus}
        transformReadout={transformReadout}
        onChange={(next) => saveConfig(next)}
        onCameraChange={(next) => saveConfig({ cameraState: { ...configCameraState, ...next } })}
      />
      <CustomLayers
        layers={layers}
        topics={topics}
        displayFrame={selectedDisplayFrame || rootTf}
        errors={customLayerScene.errors}
        status={customLayerScene.status}
        onChange={(nextLayers) => saveConfig({ customLayers: nextLayers })}
      />
      <div style={{ flex: 1, minHeight: 0 }}>
        <Layout
          cameraState={transformedCameraState}
          config={config}
          cleared={cleared}
          currentTime={currentTime}
          followOrientation={followLegacy.followOrientation}
          followTf={followFrame}
          displayFrame={selectedDisplayFrame}
          frame={frame}
          isPlaying={isPlaying}
          onAlignXYAxis={onAlignXYAxis}
          onCameraStateChange={onCameraStateChange}
          onFollowChange={onFollowChange}
          saveConfig={saveConfig}
          topics={topics}
          targetPose={targetPose}
          transforms={sceneTransforms}
          customLayerScene={customLayerScene}
          setSubscriptions={onSetSubscriptions}
          publishMode={!!config.publishMode && canPublish}
          onPublishClick={(point) => {
            if (!publishRef.current || !point) {
              return;
            }
            const stamp = currentTime || { sec: 0, nsec: 0 };
            const frameId = selectedDisplayFrame || rootTf || "";
            if (config.publishTool === "point") {
              publishRef.current.publish({
                header: { stamp, frame_id: frameId },
                point: { x: point.x, y: point.y, z: point.z },
              });
            } else if (config.publishTool === "estimate") {
              const x = config.publishXDeviation == null ? 0.5 : config.publishXDeviation;
              const y = config.publishYDeviation == null ? 0.5 : config.publishYDeviation;
              const theta = config.publishThetaDeviation == null ? 0.26 : config.publishThetaDeviation;
              publishRef.current.publish({
                header: { stamp, frame_id: frameId },
                pose: {
                  pose: {
                    position: { x: point.x, y: point.y, z: point.z },
                    orientation: { x: 0, y: 0, z: 0, w: 1 },
                  },
                  covariance: [
                    x * x,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    y * y,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    theta * theta,
                  ],
                },
              });
            } else {
              publishRef.current.publish({
                header: { stamp, frame_id: frameId },
                pose: {
                  position: { x: point.x, y: point.y, z: point.z },
                  orientation: { x: 0, y: 0, z: 0, w: 1 },
                },
              });
            }
          }}
        />
      </div>
    </div>
  );
};

BaseRenderer.displayName = "ThreeDimensionalViz";
BaseRenderer.panelType = "3D Panel";
BaseRenderer.defaultConfig = getGlobalHooks().perPanelHooks().ThreeDimensionalViz.defaultConfig;
BaseRenderer.shortcuts = [
  {
    description: "Toggle between 2D and 3D mode",
    keys: ["3"],
  },
  {
    description: "Move the camera forward / left / backward / right",
    keys: ["w", "a", "s", "d"],
  },
  {
    description: "Zoom in and out",
    keys: ["z", "x"],
  },
  {
    description: "Open topic tree",
    keys: ["t"],
  },
  {
    description: "Hold ctrl key and click on the canvas to start drawing polygons",
    keys: ["ctrl"],
  },
  {
    description: "Move the camera position parallel to the ground",
    keys: ["left", "drag"],
  },
  {
    description: "Pan and rotate the camera",
    keys: ["right", "drag"],
  },
];

export const Renderer = hoistNonReactStatics(React.forwardRef<Props, typeof BaseRenderer>(BaseRenderer), BaseRenderer);

export default hot(Panel<ThreeDimensionalVizConfig>(FrameCompatibilityDEPRECATED(Renderer, [])));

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
import { getGlobalHooks } from "webviz-core/src/loadWebviz";
import CustomLayers, { type CustomLayerConfig } from "webviz-core/src/panels/ThreeDimensionalViz/CustomLayers";
import {
  followModeToLegacy,
  resolveFollowMode,
  type FollowMode,
} from "webviz-core/src/panels/ThreeDimensionalViz/followMode";
import Layout from "webviz-core/src/panels/ThreeDimensionalViz/Layout";
import type { ColorOverrideBySourceIdxByVariable } from "webviz-core/src/panels/ThreeDimensionalViz/Layout";
import type { TopicSettingsCollection } from "webviz-core/src/panels/ThreeDimensionalViz/SceneBuilder";
import {
  useTransformedCameraState,
  getNewCameraStateOnFollowChange,
} from "webviz-core/src/panels/ThreeDimensionalViz/threeDimensionalVizUtils";
import {
  emptyCustomLayerScene,
  mergeCustomLayerScenes,
  meshLayerToScene,
  parseAndBuildUrdfScene,
} from "webviz-core/src/panels/ThreeDimensionalViz/urdf/urdfToScene";
import { type TopicDisplayMode } from "webviz-core/src/panels/ThreeDimensionalViz/TopicTree/TopicViewModeSelector";
import Transforms from "webviz-core/src/panels/ThreeDimensionalViz/Transforms";
import {
  isTransformDatatype,
  resolveSceneRoot,
} from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";
import { deepParse } from "webviz-core/src/util/binaryObjects";
import useTransformsNear from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/useTransformsNear";
import getTransformStatus from "webviz-core/src/panels/ThreeDimensionalViz/transformStatus";
import useLatestTopicMessages from "webviz-core/src/panels/ThreeDimensionalViz/useLatestTopicMessages";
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
    () => layers.filter((layer) => layer.type === "urdf" && layer.source === "topic" && layer.topic).map((layer) => layer.topic),
    [layers]
  );
  const urdfTopicMessages = useLatestTopicMessages(urdfTopics, currentTime);
  const calculatedTransforms = useMemo(() => new Transforms(transformElements), [transformElements]);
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
  const rootTf = resolveSceneRoot(
    transforms,
    selectedDisplayFrame || followFrame,
    getGlobalHooks().perPanelHooks().ThreeDimensionalViz.rootTransformFrame
  );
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
        });
      }
      if (layer.type === "urdf") {
        let xml = layer.xml || "";
        if (layer.source === "topic" && layer.topic) {
          const messages = urdfTopicMessages[layer.topic];
          const message = messages && messages[0] && messages[0].message;
          const parsed = message ? deepParse(message) : null;
          xml = (parsed && (parsed.data || parsed.xml || parsed)) || "";
          if (typeof xml !== "string") {
            xml = "";
          }
        }
        if (!xml) {
          return {
            ...emptyCustomLayerScene(),
            errors: [
              layer.source === "topic"
                ? `No robot description on ${layer.topic || "topic"}`
                : "URDF file is empty",
            ],
            status: "URDF waiting for data",
          };
        }
        return parseAndBuildUrdfScene(xml, transforms, rootTf);
      }
      return emptyCustomLayerScene();
    });
    return mergeCustomLayerScenes(scenes);
  }, [layers, rootTf, selectedDisplayFrame, transforms, urdfTopicMessages]);
  const sceneTransforms = useMemo(() => {
    if (!customLayerScene.transforms.length) {
      return transforms;
    }
    const known = new Set(transforms.values().map(({ id }) => id));
    const extra = customLayerScene.transforms.filter((item) => !known.has(item.childFrame));
    return extra.length ? new Transforms(transforms.rawTransforms.concat(extra)) : transforms;
  }, [customLayerScene.transforms, transforms]);
  const statusTopics = useMemo(
    () => topics.filter((topic) => !isTransformDatatype(topic.datatype)).map((topic) => topic.name),
    [topics]
  );
  const statusMessages = useLatestTopicMessages(statusTopics, currentTime);
  const transformStatus = getTransformStatus({
    frame: Object.keys(statusMessages).length ? statusMessages : frame,
    topics,
    transforms,
    rootTf,
  });

  const onSetSubscriptions = useCallback(
    (subscriptions: string[]) => {
      setSubscriptions([
        ...getGlobalHooks().perPanelHooks().ThreeDimensionalViz.additionalSubscriptions,
        ...subscriptions,
        ...urdfTopics,
      ]);
    },
    [setSubscriptions, urdfTopics]
  );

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
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }} data-test="3d-panel">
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
      </div>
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

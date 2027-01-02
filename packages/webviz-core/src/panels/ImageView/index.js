// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import CheckboxBlankOutlineIcon from "@mdi/svg/svg/checkbox-blank-outline.svg";
import CheckboxMarkedIcon from "@mdi/svg/svg/checkbox-marked.svg";
import CloseIcon from "@mdi/svg/svg/close.svg";
import MenuDownIcon from "@mdi/svg/svg/menu-down.svg";
import WavesIcon from "@mdi/svg/svg/waves.svg";
import cx from "classnames";
import { uniq, keyBy, partition } from "lodash";
import React, { useMemo, useCallback, useEffect, type Node } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import { ImageTransformTree } from "./cameraProjection";
import { parseColorCorrectionMatrix, RAW_IMAGE_COLOR_CORRECTION_METADATA } from "./colorCorrection";
import ImageCanvas from "./ImageCanvas";
import imageCanvasStyles from "./ImageCanvas.module.scss";
import {
  comparisonAvailable,
  cursorPublishDatatype,
  cursorPublishMessage,
  isSingleChannelEncoding,
  mergeImageConfig,
  topicForDataSource,
  type ImagePanelConfig,
} from "./imageConfig";
import { isCameraInfoDatatype, isImageDatatype } from "./imageDatatypes";
import ImageSettings from "./ImageSettings";
import { getImageSynchronizingReducers, stampFromPipelineMessage } from "./imageSync";
import helpContent from "./index.help.md";
import style from "./index.module.scss";
import { loadMeshUrl, type LoadedMesh } from "./meshLoad";
import { normalizeCameraInfo, normalizeImageMessage } from "./normalizeImage";
import { build3dDrawCommands, collectMeshUrls } from "./project3d";
import { getCameraInfoTopic, getCameraNamespace, getRelatedMarkerTopics, getMarkerOptions, groupTopics } from "./util";
import Autocomplete from "webviz-core/src/components/Autocomplete";
import ChildToggle from "webviz-core/src/components/ChildToggle";
import Dropdown from "webviz-core/src/components/Dropdown";
import dropDownStyles from "webviz-core/src/components/Dropdown/index.module.scss";
import EmptyState from "webviz-core/src/components/EmptyState";
import { useExperimentalFeature } from "webviz-core/src/components/ExperimentalFeatures";
import Flex from "webviz-core/src/components/Flex";
import Icon from "webviz-core/src/components/Icon";
import { Item, SubMenu } from "webviz-core/src/components/Menu";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import Publisher from "webviz-core/src/components/Publisher";
import filterMap from "webviz-core/src/filterMap";
import { getGlobalHooks } from "webviz-core/src/loadWebviz";
import * as PanelAPI from "webviz-core/src/PanelAPI";
import IconTextMenu from "webviz-core/src/panels/ImageView/IconTextMenu";
import { isTransformTopic } from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";
import { PlayerCapabilities } from "webviz-core/src/players/types";
import type { Message, TypedMessage } from "webviz-core/src/players/types";
import inScreenshotTests from "webviz-core/src/stories/inScreenshotTests";
import colors from "webviz-core/src/styles/colors.module.scss";
import type { CameraInfo } from "webviz-core/src/types/Messages";
import type { SaveConfig } from "webviz-core/src/types/panels";
import { deepParse, isBobject } from "webviz-core/src/util/binaryObjects";
import { WEBVIZ_ICON_MSGS$WEBVIZ_2D_ICON_ARRAY } from "webviz-core/src/util/globalConstants";
import { useShallowMemo, useDeepMemo } from "webviz-core/src/util/hooks";
import naturalSort from "webviz-core/src/util/naturalSort";
import { quaternionFromRpy } from "webviz-core/src/util/quaternionFromEuler";
import { getTopicsByTopicName } from "webviz-core/src/util/selectors";
import { colors as sharedColors } from "webviz-core/src/util/sharedStyleConstants";
import { formatTimeRaw } from "webviz-core/src/util/time";
import toggle from "webviz-core/src/util/toggle";

type DefaultConfig = {|
  cameraTopic: string,
  enabledMarkerTopics: string[],
  customMarkerTopicOptions?: string[],
  scale: number,
  synchronize: boolean,
  rectify?: boolean,
  cameraInfoTopic?: string,
  // Use template string to create icon text from the metadata fields of the icon msg.
  iconTextTemplate?: string,
|};

type ImageViewPanelHooks = {
  defaultConfig: DefaultConfig,
  imageMarkerDatatypes: string[],
};
const DEFAULT_PANEL_HOOKS = { imageMarkerDatatypes: [] };

// const IMAGE_ICON_MARKER_DATATYPES = [WEBVIZ_ICON_MSGS$WEBVIZ_2D_ICON_ARRAY];
export type Config = {|
  ...ImagePanelConfig,
  panelHooks?: ImageViewPanelHooks,
  saveStoryConfig?: () => void,
|};

export type SaveImagePanelConfig = SaveConfig<Config>;

type Props = {
  config: Config,
  saveConfig: SaveImagePanelConfig,
};

const TopicTimestampSpan = styled.span`
  padding: 0px 15px 0px 0px;
  font-size: 10px;
  font-style: italic;
`;

const SEmptyStateWrapper = styled.div`
  width: 100%;
  height: 100%;
  position: absolute;
  z-index: 200;
  background: ${sharedColors.DARK};
  display: flex;
  align-items: center;
  justify-content: center;
`;

const TopicTimestamp = ({ text, style: styleObj }: { text: string, style?: { [string]: string } }) =>
  text === "" ? null : <TopicTimestampSpan style={styleObj}>{text}</TopicTimestampSpan>;

const BottomBar = ({ children, containsOpen }: { children?: Node, containsOpen: boolean }) => (
  <div
    className={cx(imageCanvasStyles["bottom-bar"], {
      [imageCanvasStyles.containsOpen]: inScreenshotTests ? true : containsOpen,
    })}>
    {children}
  </div>
);

const ToggleComponent = ({
  text,
  disabled = false,
  dataTest,
}: {
  text: string,
  disabled?: boolean,
  dataTest?: string,
}) => {
  return (
    <button style={{ maxWidth: "100%", padding: "4px 8px" }} className={cx({ disabled })} data-test={dataTest}>
      <span className={dropDownStyles.title}>{text}</span>
      <Icon style={{ marginLeft: 4 }}>
        <MenuDownIcon style={{ width: 14, height: 14, opacity: 0.5 }} />
      </Icon>
    </button>
  );
};

// Group image topics by the first component of their name

function renderEmptyState(
  cameraTopic: string,
  markerTopics: string[],
  shouldSynchronize: boolean,
  messagesByTopic: { [topic: string]: Message[] }
) {
  return (
    <SEmptyStateWrapper>
      <EmptyState>
        Waiting for images {markerTopics.length > 0 && "and markers"} on:
        <br />
        <br />
        <ul>
          <li>
            <code>{cameraTopic}</code>
          </li>
          {markerTopics.sort().map((m) => (
            <li key={m}>
              <code>{m}</code>
            </li>
          ))}
        </ul>
        {shouldSynchronize && (
          <>
            <p>Synchronization is enabled, so all messages with matching timestamps must match exactly.</p>
            <ul>
              {Object.keys(messagesByTopic).map((topic) => (
                <li key={topic}>
                  <code>{topic}</code>:{" "}
                  {messagesByTopic[topic] && messagesByTopic[topic].length
                    ? messagesByTopic[topic]
                        .map(({ message }) => {
                          const stamp = stampFromPipelineMessage(message);
                          return stamp ? formatTimeRaw(stamp) : "[ unknown ]";
                        })
                        .join(", ")
                    : "no messages"}
                </li>
              ))}
            </ul>
          </>
        )}
      </EmptyState>
    </SEmptyStateWrapper>
  );
}

const AddTopic = ({ onSelectTopic, topics }: { onSelectTopic: (string) => void, topics: string[] }) => {
  return (
    <div style={{ padding: "8px 12px", height: "31px" }}>
      <Autocomplete
        placeholder="Add topic"
        items={topics}
        onSelect={onSelectTopic}
        getItemValue={(s) => s}
        getItemText={(s) => s}
      />
    </div>
  );
};

const NO_CUSTOM_OPTIONS = [];

function ImageView(props: Props) {
  const { saveConfig } = props;
  const config = mergeImageConfig(props.config);
  const {
    scale,
    synchronize,
    enabledMarkerTopics,
    transformMarkers,
    rectify,
    cameraInfoTopic: configuredCameraInfoTopic,
    customMarkerTopicOptions = NO_CUSTOM_OPTIONS,
    iconTextTemplate,
  } = config;
  const panelHooks = props.config.panelHooks;
  const { topics, fileMetadata, capabilities } = PanelAPI.useDataSourceInfo();
  const comparison = comparisonAvailable(topics);
  const cameraTopic = topicForDataSource(config.cameraTopic, config.dataSource, comparison);
  const canPublish = capabilities.includes(PlayerCapabilities.advertise);
  const publishDatatype = cursorPublishDatatype(topics);
  const currentTime = useMessagePipeline(
    useCallback((messagePipeline) => messagePipeline.playerState.activeData?.currentTime, [])
  );
  const clickPublisher = React.useRef(null);
  const hoverPublisher = React.useRef(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [loadedMeshes, setLoadedMeshes] = React.useState<{ [string]: LoadedMesh }>({});
  // For looking up datatype by topic name.
  const topicsKeyByTopicName = useMemo(() => keyBy(topics, "name"), [topics]);
  const isDemoMode = useExperimentalFeature("demoMode");
  const cameraTopicFullObject = useMemo(() => getTopicsByTopicName(topics)[cameraTopic], [cameraTopic, topics]);

  useEffect(() => {
    if (cameraTopic) {
      return;
    }
    const firstImageTopic = (topics ?? []).find(({ datatype }) => isImageDatatype(datatype));
    if (firstImageTopic) {
      saveConfig({ cameraTopic: firstImageTopic.name });
    }
  }, [cameraTopic, topics, saveConfig]);

  // Namespaces represent marker topics based on the camera topic prefix (e.g. "/camera_front_medium")
  const { allCameraNamespaces, imageTopicsByNamespace } = useMemo(() => {
    const imageTopics = (topics ?? []).filter(({ datatype }) => isImageDatatype(datatype));
    const topicsByNamespace = groupTopics(imageTopics);
    return { imageTopicsByNamespace: topicsByNamespace, allCameraNamespaces: [...topicsByNamespace.keys()] };
  }, [topics]);

  const { imageMarkerDatatypes } = panelHooks || getGlobalHooks().perPanelHooks().ImageView || DEFAULT_PANEL_HOOKS;

  const combinedImageMarkerDataTypes = useMemo(() => [...imageMarkerDatatypes, WEBVIZ_ICON_MSGS$WEBVIZ_2D_ICON_ARRAY], [
    imageMarkerDatatypes,
  ]);
  const defaultAvailableMarkerTopics = useMemo(
    () => getMarkerOptions(cameraTopic, topics, allCameraNamespaces, combinedImageMarkerDataTypes),
    [cameraTopic, topics, allCameraNamespaces, combinedImageMarkerDataTypes]
  );
  const availableAndEnabledMarkerTopics = useShallowMemo(
    uniq([...defaultAvailableMarkerTopics, ...customMarkerTopicOptions, ...enabledMarkerTopics]).sort()
  );

  useEffect(() => {
    if (!cameraTopic || enabledMarkerTopics.length > 0 || defaultAvailableMarkerTopics.length === 0) {
      return;
    }
    saveConfig({ enabledMarkerTopics: defaultAvailableMarkerTopics });
  }, [cameraTopic, defaultAvailableMarkerTopics, enabledMarkerTopics.length, saveConfig]);
  const onToggleMarkerName = useCallback((markerTopic: string) => {
    saveConfig({ enabledMarkerTopics: toggle(enabledMarkerTopics, markerTopic) });
  }, [saveConfig, enabledMarkerTopics]);

  const onChangeCameraTopic = useCallback((newCameraTopic: string) => {
    const newAvailableMarkerTopics = getMarkerOptions(
      newCameraTopic,
      topics,
      allCameraNamespaces,
      combinedImageMarkerDataTypes
    );

    const newEnabledMarkerTopics = getRelatedMarkerTopics(enabledMarkerTopics, newAvailableMarkerTopics);
    saveConfig({
      cameraTopic: newCameraTopic,
      transformMarkers: getGlobalHooks()
        .perPanelHooks()
        .ImageView.canTransformMarkersByTopic(newCameraTopic),

      enabledMarkerTopics: newEnabledMarkerTopics,
    });
  }, [topics, allCameraNamespaces, combinedImageMarkerDataTypes, enabledMarkerTopics, saveConfig]);

  const onChangeScale = useCallback((newScale: number) => {
    saveConfig({ scale: newScale });
  }, [saveConfig]);

  const onToggleSynchronize = useCallback(() => {
    saveConfig({ synchronize: !synchronize });
  }, [saveConfig, synchronize]);

  const onToggleRectify = useCallback(() => {
    saveConfig({ rectify: !rectify });
  }, [saveConfig, rectify]);

  const cameraInfoTopics = useMemo(() => topics.filter(({ datatype }) => isCameraInfoDatatype(datatype)), [topics]);

  const imageTopicDropdown = useMemo(() => {
    const cameraNamespace = getCameraNamespace(cameraTopic);

    if (!imageTopicsByNamespace || imageTopicsByNamespace.size === 0) {
      return (
        <Dropdown
          toggleComponent={
            <ToggleComponent dataTest={"topics-dropdown"} text={cameraTopic || "no image topics yet"} disabled />
          }
        />
      );
    }

    const items = [...imageTopicsByNamespace.keys()].sort().map((group) => {
      const imageTopics = imageTopicsByNamespace.get(group);
      if (!imageTopics) {
        return null;
      } // satisfy flow
      imageTopics.sort(naturalSort("name"));

      // place rectified topic above other imageTopics
      return (
        <SubMenu
          direction="right"
          key={group}
          text={group}
          checked={group === cameraNamespace}
          dataTest={group.substr(1)}>
          {imageTopics.map((topic) => {
            return (
              <Item
                key={topic.name}
                value={topic.name}
                checked={topic.name === cameraTopic}
                onClick={() => onChangeCameraTopic(topic.name)}>
                {topic.name}
              </Item>
            );
          })}
        </SubMenu>
      );
    });
    return (
      <Dropdown toggleComponent={<ToggleComponent dataTest={"topics-dropdown"} text={cameraTopic} />}>{items}</Dropdown>
    );
  }, [cameraTopic, imageTopicsByNamespace, onChangeCameraTopic]);

  const resolveTopic = useCallback(
    (topicName: string) => topicForDataSource(topicName, config.dataSource, comparison),
    [comparison, config.dataSource]
  );
  const cameraInfoTopic = resolveTopic(
    configuredCameraInfoTopic || getCameraInfoTopic(config.cameraTopic, topics) || ""
  );
  const rawCameraInfo: ?CameraInfo = PanelAPI.useMessageReducer({
    topics: cameraInfoTopic ? [cameraInfoTopic] : [],
    restore: useCallback((value) => value, []),
    addMessage: useCallback((value, { message }: TypedMessage<CameraInfo>) => message, []),
  });
  const cameraInfo: ?CameraInfo = useMemo(() => (rawCameraInfo ? normalizeCameraInfo(rawCameraInfo) : null), [
    rawCameraInfo,
  ]);
  const colorCorrectionMatrix = useMemo(
    () => parseColorCorrectionMatrix(fileMetadata?.[RAW_IMAGE_COLOR_CORRECTION_METADATA], cameraTopic),
    [fileMetadata, cameraTopic]
  );

  const resolvedMarkerTopics = enabledMarkerTopics.map(resolveTopic);
  const overlayTopics = config.overlays
    .filter((overlay) => overlay.visible && overlay.topic)
    .map((overlay) => resolveTopic(overlay.topic));
  const synced3dTopics = config.enabled3dTopics.filter((topic) => config.topicSync[topic]).map(resolveTopic);
  const extraSyncTopics = [
    ...overlayTopics,
    ...(synchronize && config.syncCalibration && cameraInfoTopic ? [cameraInfoTopic] : []),
    ...synced3dTopics,
  ];
  const shouldSynchronize = synchronize && (resolvedMarkerTopics.length > 0 || extraSyncTopics.length > 0);
  const imageAndMarkerTopics = useDeepMemo([
    { topic: cameraTopic, imageScale: scale },
    ...resolvedMarkerTopics,
    ...extraSyncTopics,
  ]);

  const { messagesByTopic: pendingSynchronizedMessages, synchronizedMessages } = PanelAPI.useMessageReducer({
    topics: imageAndMarkerTopics,
    ...useMemo(
      () =>
        getImageSynchronizingReducers(
          imageAndMarkerTopics.map((request) => (typeof request === "string" ? request : request.topic))
        ),
      [imageAndMarkerTopics]
    ),
  });
  const unsynchronizedMessages = PanelAPI.useMessageReducer({
    topics: imageAndMarkerTopics,
    restore: useCallback((previousValue) => previousValue ?? {}, []),
    addBobjects: useCallback((oldState, newBobjects) => {
      const newState = { ...oldState };
      newBobjects.forEach((bobject) => {
        newState[bobject.topic] = bobject;
      });
      return newState;
    }, []),
  });
  const bobjectFrame = shouldSynchronize ? synchronizedMessages : unsynchronizedMessages;
  // TODO(steel): Move the parsing into the worker.
  const parsedFrame = useMemo(() => {
    if (bobjectFrame == null) {
      return bobjectFrame;
    }
    const ret = {};
    Object.keys(bobjectFrame).forEach((topic) => {
      const { message, receiveTime } = bobjectFrame[topic];
      ret[topic] = { message: deepParse(message), topic, receiveTime };
    });
    return ret;
  }, [bobjectFrame]);

  const { iconMarkersToRender, nonIconMarkersToRender } = useMemo(() => {
    const combinedMarkers: Message[] = filterMap(resolvedMarkerTopics, (topic) => parsedFrame?.[topic]);
    const [iconMarkers, nonIconMarkers] = partition(combinedMarkers, ({ topic }) => {
      return (
        topicsKeyByTopicName[topic] && topicsKeyByTopicName[topic].datatype === WEBVIZ_ICON_MSGS$WEBVIZ_2D_ICON_ARRAY
      );
    });
    return { iconMarkersToRender: iconMarkers, nonIconMarkersToRender: nonIconMarkers };
  }, [resolvedMarkerTopics, parsedFrame, topicsKeyByTopicName]);

  const extraTopics = useDeepMemo(
    uniq([
      ...overlayTopics,
      ...config.enabled3dTopics.map(resolveTopic),
      ...(config.enabledTransformTopics.length
        ? config.enabledTransformTopics.map(resolveTopic)
        : topics.filter((topic) => isTransformTopic(topic)).map((topic) => topic.name)),
      ...config.customLayers
        .map((layer) => layer.topic)
        .filter(Boolean)
        .map(resolveTopic),
    ])
  );
  const extraMessages = PanelAPI.useMessagesByTopic({ topics: extraTopics, historySize: 1 });
  const parsedExtra = useMemo(() => {
    const ret = {};
    Object.keys(extraMessages).forEach((topic) => {
      const latest = extraMessages[topic] && extraMessages[topic][extraMessages[topic].length - 1];
      if (latest) {
        ret[topic] = {
          ...latest,
          message: isBobject(latest.message) ? deepParse(latest.message) : latest.message,
        };
      }
    });
    return ret;
  }, [extraMessages]);

  const drawCommands = useMemo(() => {
    if (!rectify || !cameraInfo) {
      return [];
    }
    const imageFrame =
      (parsedFrame &&
        parsedFrame[cameraTopic] &&
        normalizeImageMessage(parsedFrame[cameraTopic].message).header.frame_id) ||
      cameraInfo.header?.frame_id ||
      "";
    const tree = new ImageTransformTree();
    const frameSettings = {};
    Object.keys(config.transformFrames || {}).forEach((frame) => {
      const settings = config.transformFrames[frame];
      frameSettings[frame] = {
        visible: settings.visible,
        translation: settings.translation,
        rotation: quaternionFromRpy(settings.rotationRpy || { roll: 0, pitch: 0, yaw: 0 }),
      };
    });
    tree.setFrameSettings(frameSettings);
    extraTopics.forEach((topic) => {
      const item = parsedExtra[topic] || parsedFrame?.[topic];
      if (item && topicsKeyByTopicName[topic] && isTransformTopic(topicsKeyByTopicName[topic])) {
        tree.addMessages([
          { message: item.message, datatype: topicsKeyByTopicName[topic].datatype, receiveTime: item.receiveTime },
        ]);
      }
    });
    const messages3d = config.enabled3dTopics
      .map(resolveTopic)
      .map((topic) => {
        const item = parsedExtra[topic] || parsedFrame?.[topic];
        const datatype = topicsKeyByTopicName[topic] && topicsKeyByTopicName[topic].datatype;
        return item && datatype ? { topic, datatype, message: item.message } : null;
      })
      .filter(Boolean);
    const customLayers = config.customLayers.map((layer) => {
      if (layer.type === "urdf" && !layer.xml && layer.topic) {
        const item = parsedExtra[resolveTopic(layer.topic)];
        return { ...layer, xml: item && item.message ? String(item.message.data || "") : "" };
      }
      return layer;
    });
    return build3dDrawCommands({
      messages: messages3d,
      transforms: tree,
      cameraInfo,
      cameraFrame: imageFrame,
      rectify: true,
      near: config.near,
      far: config.far,
      labelScale: config.labelScale,
      showTransforms: config.showTransforms,
      transformLabelScale: config.transformLabelScale,
      customLayers,
      meshUpAxis: config.meshUpAxis,
      ignoreColladaUpAxis: config.ignoreColladaUpAxis,
      meshes: loadedMeshes,
      transformFrames: config.transformFrames,
      transformAxisScale: config.transformAxisScale,
      transformLineWidth: config.transformLineWidth,
      transformLineColor: config.transformLineColor,
      showTransformLabels: config.showTransformLabels,
    });
  }, [
    rectify,
    cameraInfo,
    parsedFrame,
    cameraTopic,
    extraTopics,
    config.enabled3dTopics,
    config.customLayers,
    config.near,
    config.far,
    config.labelScale,
    config.showTransforms,
    config.transformLabelScale,
    config.meshUpAxis,
    config.ignoreColladaUpAxis,
    config.transformFrames,
    config.transformAxisScale,
    config.transformLineWidth,
    config.transformLineColor,
    config.showTransformLabels,
    loadedMeshes,
    resolveTopic,
    parsedExtra,
    topicsKeyByTopicName,
  ]);

  const meshUrls = useMemo(() => {
    const messages3d = config.enabled3dTopics
      .map(resolveTopic)
      .map((topic) => {
        const item = parsedExtra[topic] || parsedFrame?.[topic];
        const datatype = topicsKeyByTopicName[topic] && topicsKeyByTopicName[topic].datatype;
        return item && datatype ? { datatype, message: item.message } : null;
      })
      .filter(Boolean);
    const customLayers = config.customLayers.map((layer) => {
      if (layer.type === "urdf" && !layer.xml && layer.topic) {
        const item = parsedExtra[resolveTopic(layer.topic)];
        return { ...layer, xml: item && item.message ? String(item.message.data || "") : "" };
      }
      return layer;
    });
    return collectMeshUrls(messages3d, customLayers);
  }, [config.enabled3dTopics, config.customLayers, parsedExtra, parsedFrame, resolveTopic, topicsKeyByTopicName]);

  useEffect(() => {
    let cancelled = false;
    meshUrls.forEach((url) => {
      if (loadedMeshes[url]) {
        return;
      }
      loadMeshUrl(url)
        .then((mesh) => {
          if (!cancelled) {
            setLoadedMeshes((previous) => ({ ...previous, [url]: mesh }));
          }
        })
        .catch(() => {
          // A missing mesh stays unprojected; the marker is not replaced with a label.
        });
    });
    return () => {
      cancelled = true;
    };
  }, [meshUrls, loadedMeshes]);

  const visibleTransformFrames = useMemo(() => {
    const frames = new Set<string>();
    extraTopics.forEach((topic) => {
      const item = parsedExtra[topic];
      if (!item || !topicsKeyByTopicName[topic] || !isTransformTopic(topicsKeyByTopicName[topic])) {
        return;
      }
      const transforms = item.message && item.message.transforms ? item.message.transforms : [];
      transforms.forEach((transform) => {
        if (transform.child_frame_id) {
          frames.add(String(transform.child_frame_id).replace(/^\//, ""));
        }
        if (transform.header && transform.header.frame_id) {
          frames.add(String(transform.header.frame_id).replace(/^\//, ""));
        }
      });
    });
    return [...frames].sort();
  }, [extraTopics, parsedExtra, topicsKeyByTopicName]);

  const overlayRenderItems = useMemo(() => {
    return config.overlays
      .filter((overlay) => overlay.visible && overlay.topic)
      .map((overlay) => {
        const topic = resolveTopic(overlay.topic);
        const item = parsedFrame?.[topic] || parsedExtra[topic];
        const datatype = (topicsKeyByTopicName[topic] && topicsKeyByTopicName[topic].datatype) || overlay.schema;
        return item
          ? { topic, datatype, message: item.message, settings: overlay }
          : { topic, datatype, message: null, settings: overlay };
      });
  }, [config.overlays, resolveTopic, parsedFrame, parsedExtra, topicsKeyByTopicName]);

  // Timestamps are displayed for informational purposes in the markers menu
  const renderedMarkerTimestamps = useMemo(() => {
    const stamps = {};
    for (const { topic, message } of nonIconMarkersToRender) {
      // In some cases, a user may have subscribed to a topic that does not include a header stamp.
      const stamp = stampFromPipelineMessage(message);
      stamps[topic] = stamp ? formatTimeRaw(stamp) : "[ not available ]";
    }
    return stamps;
  }, [nonIconMarkersToRender]);

  const rawMarkerData = {
    markers: nonIconMarkersToRender,
    scale,
    transformMarkers,
    cameraInfo: nonIconMarkersToRender.length > 0 ? cameraInfo : null,
  };

  const addTopicsMenu = useMemo(
    () => (
      <AddTopic
        topics={topics.map(({ name }) => name).filter((topic) => !availableAndEnabledMarkerTopics.includes(topic))}
        onSelectTopic={(topic) =>
          saveConfig({
            enabledMarkerTopics: [...enabledMarkerTopics, topic],
            customMarkerTopicOptions: [...customMarkerTopicOptions, topic],
          })
        }
      />
    ),
    [topics, availableAndEnabledMarkerTopics, saveConfig, enabledMarkerTopics, customMarkerTopicOptions]
  );

  const markerDropdown = useMemo(() => {
    const missingRequiredCameraInfo = scale !== 1 && !cameraInfo;
    return (
      <Dropdown
        dataTest={"markers-dropdown"}
        closeOnChange={false}
        onChange={onToggleMarkerName}
        value={enabledMarkerTopics}
        text={availableAndEnabledMarkerTopics.length > 0 ? "markers" : "no markers"}
        tooltip={
          missingRequiredCameraInfo
            ? "camera_info is required when image resolution is set to less than 100%.\nResolution can be changed in the panel settings."
            : undefined
        }
        disabled={availableAndEnabledMarkerTopics.length === 0 || missingRequiredCameraInfo}>
        {availableAndEnabledMarkerTopics.map((topic) => (
          <Item
            icon={enabledMarkerTopics.includes(topic) ? <CheckboxMarkedIcon /> : <CheckboxBlankOutlineIcon />}
            key={topic}
            value={topic}
            className={style.dropdownItem}>
            <span style={{ display: "inline-block", marginRight: "15px" }}>{topic}</span>
            <TopicTimestamp text={renderedMarkerTimestamps[topic] || ""} />
            {customMarkerTopicOptions.includes(topic) && (
              <Icon
                style={{ position: "absolute", right: "10px" }}
                onClick={() =>
                  saveConfig({
                    enabledMarkerTopics: enabledMarkerTopics.filter((topicOption) => topicOption !== topic),
                    customMarkerTopicOptions: customMarkerTopicOptions.filter((topicOption) => topicOption !== topic),
                  })
                }>
                <CloseIcon />
              </Icon>
            )}
          </Item>
        ))}
        {addTopicsMenu}
      </Dropdown>
    );
  }, [
    addTopicsMenu,
    availableAndEnabledMarkerTopics,
    cameraInfo,
    customMarkerTopicOptions,
    enabledMarkerTopics,
    onToggleMarkerName,
    renderedMarkerTimestamps,
    saveConfig,
    scale,
  ]);

  const onIconTextChange = useCallback((newVal: string) => {
    saveConfig({ iconTextTemplate: newVal });
  }, [saveConfig]);

  const menuContent = useMemo(
    () => (
      <>
        <Item icon={synchronize ? <CheckboxMarkedIcon /> : <CheckboxBlankOutlineIcon />} onClick={onToggleSynchronize}>
          <span>Synchronize images and markers</span>
        </Item>
        <Item
          icon={rectify ? <CheckboxMarkedIcon /> : <CheckboxBlankOutlineIcon />}
          onClick={onToggleRectify}
          dataTest="image-rectify-toggle">
          <span>Rectify</span>
        </Item>
        <SubMenu direction="right" text={`Calibration: ${cameraInfoTopic || "none"}`}>
          <Item checked={!configuredCameraInfoTopic} onClick={() => saveConfig({ cameraInfoTopic: "" })}>
            Auto
          </Item>
          {cameraInfoTopics.map((topic) => (
            <Item
              key={topic.name}
              checked={configuredCameraInfoTopic === topic.name}
              onClick={() => saveConfig({ cameraInfoTopic: topic.name })}>
              {topic.name}
            </Item>
          ))}
        </SubMenu>
        <IconTextMenu value={iconTextTemplate || ""} onChange={onIconTextChange} />

        <hr />
        <SubMenu direction="right" text={`Image resolution: ${(scale * 100).toFixed()}%`}>
          {[0.2, 0.5, 1].map((value) => {
            return (
              <Item key={value} value={value} checked={scale === value} onClick={() => onChangeScale(value)}>
                {(value * 100).toFixed()}%
              </Item>
            );
          })}
        </SubMenu>
      </>
    ),
    [
      synchronize,
      onToggleSynchronize,
      rectify,
      onToggleRectify,
      cameraInfoTopic,
      configuredCameraInfoTopic,
      cameraInfoTopics,
      saveConfig,
      iconTextTemplate,
      onIconTextChange,
      scale,
      onChangeScale,
    ]
  );

  const imageMessage = parsedFrame?.[cameraTopic];
  const lastImageMessageRef = React.useRef(imageMessage);
  const lastImageTopicRef = React.useRef(cameraTopic);
  if (lastImageTopicRef.current !== cameraTopic) {
    // A message from the previous topic must not be decoded with the new topic datatype.
    lastImageMessageRef.current = undefined;
    lastImageTopicRef.current = cameraTopic;
  }
  if (imageMessage) {
    lastImageMessageRef.current = imageMessage;
  }
  // Keep the last image message, if it exists, to render on the ImageCanvas.
  // Improve perf by hiding the ImageCanvas while seeking, instead of unmounting and remounting it.
  const imageMessageToRender =
    imageMessage || (lastImageMessageRef.current?.topic === cameraTopic ? lastImageMessageRef.current : undefined);

  const { pauseFrame } = useMessagePipeline(
    useCallback((messagePipeline) => ({ pauseFrame: messagePipeline.pauseFrame }), [])
  );
  const onStartRenderImage = useCallback(() => {
    const resumeFrame = pauseFrame("ImageView");
    const onFinishRenderImage = () => {
      resumeFrame();
    };
    return onFinishRenderImage;
  }, [pauseFrame]);

  const toolbar = useMemo(() => {
    return (
      <PanelToolbar floating helpContent={helpContent} menuContent={menuContent}>
        <div className={style.controls}>
          {comparison ? (
            <select
              data-test="image-data-source"
              value={config.dataSource}
              onChange={(event) => saveConfig({ dataSource: event.target.value === "B" ? "B" : "A" })}>
              <option value="A">Slot A</option>
              <option value="B">Slot B</option>
            </select>
          ) : null}
          {imageTopicDropdown}
          {markerDropdown}
          <button data-test="image-settings-toggle" onClick={() => setSettingsOpen((open) => !open)}>
            Settings
          </button>
        </div>
      </PanelToolbar>
    );
  }, [comparison, config.dataSource, imageTopicDropdown, markerDropdown, menuContent, saveConfig]);

  const renderBottomBar = () => {
    return (
      <ChildToggle.ContainsOpen>
        {(containsOpen) => {
          const canTransformMarkers = getGlobalHooks()
            .perPanelHooks()
            .ImageView.canTransformMarkersByTopic(cameraTopic);

          const topicTimestamp = (
            <TopicTimestamp
              style={{ padding: "8px 8px 0px 0px" }}
              text={imageMessage ? formatTimeRaw(normalizeImageMessage(imageMessage.message).header.stamp) : ""}
            />
          );

          if (!canTransformMarkers) {
            return <BottomBar containsOpen={containsOpen}>{topicTimestamp}</BottomBar>;
          }

          return (
            <BottomBar containsOpen={containsOpen}>
              {topicTimestamp}
              <Icon
                onClick={() => saveConfig({ transformMarkers: !transformMarkers })}
                tooltip={
                  transformMarkers
                    ? "Markers are being transformed based on the camera model. Click to turn it off."
                    : `Markers can be transformed based on the camera model. Click to turn it on.`
                }
                fade
                medium>
                <WavesIcon style={{ color: transformMarkers ? colors.orange : colors.textBright }} />
              </Icon>
            </BottomBar>
          );
        }}
      </ChildToggle.ContainsOpen>
    );
  };

  const renderOptions = useMemo(
    () => ({
      rectify: !!rectify && !!cameraInfo,
      colorCorrectionMatrix,
      decoderKey: cameraTopic,
      colorMode: config.colorMode,
      colorMap: config.colorMap,
      gradientStart: config.gradientStart,
      gradientEnd: config.gradientEnd,
      valueMin: config.valueMin,
      valueMax: config.valueMax,
      flipHorizontal: config.flipHorizontal,
      flipVertical: config.flipVertical,
      rotation: config.rotation,
      overlays: overlayRenderItems,
      drawCommands,
      backgroundColor: config.backgroundColor,
      renderStats: config.renderStats,
    }),
    [
      rectify,
      cameraInfo,
      colorCorrectionMatrix,
      cameraTopic,
      config.colorMode,
      config.colorMap,
      config.gradientStart,
      config.gradientEnd,
      config.valueMin,
      config.valueMax,
      config.flipHorizontal,
      config.flipVertical,
      config.rotation,
      overlayRenderItems,
      drawCommands,
      config.backgroundColor,
      config.renderStats,
    ]
  );

  const showEmptyState = !imageMessage || (shouldSynchronize && !parsedFrame);
  const currentEncoding =
    imageMessageToRender && imageMessageToRender.message
      ? normalizeImageMessage(imageMessageToRender.message).encoding
      : "";
  const locationTopics = topics.filter(
    (topic) =>
      topic.datatype === "sensor_msgs/NavSatFix" ||
      topic.datatype === "sensor_msgs/msg/NavSatFix" ||
      topic.datatype === "foxglove.LocationFix" ||
      topic.datatype === "foxglove_msgs/LocationFix"
  );

  const publishPixel = useCallback((kind: "click" | "hover", x: number, y: number) => {
    if (!canPublish || !config.publishEnabled) {
      return;
    }
    const publisher = kind === "click" ? clickPublisher.current : hoverPublisher.current;
    if (!publisher) {
      return;
    }
    publisher.publish(
      cursorPublishMessage(publishDatatype, x, y, cameraInfo?.header?.frame_id || "", currentTime || null)
    );
  }, [canPublish, config.publishEnabled, cameraInfo, publishDatatype, currentTime]);

  return (
    <Flex col clip>
      {canPublish && config.publishEnabled && config.clickTopic ? (
        <Publisher ref={clickPublisher} name="Image" topic={config.clickTopic} datatype={publishDatatype} />
      ) : null}
      {canPublish && config.publishEnabled && config.hoverTopic ? (
        <Publisher ref={hoverPublisher} name="Image" topic={config.hoverTopic} datatype={publishDatatype} />
      ) : null}
      {toolbar}
      <Flex row clip style={{ flex: "1 1 auto", minHeight: 0 }}>
        <Flex col clip style={{ flex: "1 1 auto", minWidth: 0, position: "relative" }}>
          {showEmptyState &&
            renderEmptyState(cameraTopic, enabledMarkerTopics, shouldSynchronize, pendingSynchronizedMessages)}
          {imageMessageToRender && (
            <ImageCanvas
              topic={cameraTopicFullObject}
              image={imageMessageToRender}
              rawMarkerData={{
                ...rawMarkerData,
                cameraInfo: cameraInfo || rawMarkerData.cameraInfo,
              }}
              iconMarkers={iconMarkersToRender}
              inspectableMessages={nonIconMarkersToRender}
              config={config}
              saveConfig={saveConfig}
              onStartRenderImage={onStartRenderImage}
              onPublishPixel={publishPixel}
              renderOptions={renderOptions}
            />
          )}
          {!showEmptyState && !isDemoMode && renderBottomBar()}
        </Flex>
        {settingsOpen ? (
          <ImageSettings
            config={config}
            topics={topics}
            cameraInfoTopics={cameraInfoTopics}
            imageEncoding={currentEncoding}
            singleChannel={isSingleChannelEncoding(currentEncoding)}
            canPublish={canPublish}
            locationTopics={locationTopics}
            transformFrames={visibleTransformFrames}
            saveConfig={saveConfig}
          />
        ) : null}
      </Flex>
    </Flex>
  );
}

ImageView.panelType = "ImageViewPanel";
ImageView.defaultConfig = getGlobalHooks().perPanelHooks().ImageView.defaultConfig;
ImageView.shortcuts = [
  { description: "Zoom in", keys: ["="] },
  { description: "Zoom out", keys: ["-"] },
  { description: "Reset zoom and pan", keys: ["1"] },
  { description: "Show or hide the object inspector", keys: ["i"] },
  { description: "Zoom to percentage (10% - 100%)", keys: ["⌘", "1|2|...|9|0"] },
];
export default hot(Panel<Config>(ImageView));

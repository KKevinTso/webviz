/* eslint-disable header/header */

//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import memoize from "lodash/memoize";

import { getGlobalHooks } from "./loadWebviz";

/*
We've split this code out seperately from the rest of the hooks so that we can lazy load these components by
lazily importing this file at runtime.
*/

export function panelsByCategory() {
  const Audio = require("webviz-core/src/panels/Audio").default;
  const DiagnosticStatusPanel = require("webviz-core/src/panels/diagnostics/DiagnosticStatusPanel").default;
  const DiagnosticSummary = require("webviz-core/src/panels/diagnostics/DiagnosticSummary").default;
  const GlobalVariables = require("webviz-core/src/panels/GlobalVariables").default;
  const GlobalVariableSlider = require("webviz-core/src/panels/GlobalVariableSlider").default;
  const GlobalVariableDropdown = require("webviz-core/src/panels/GlobalVariableDropdown").default;
  const Gauge = require("webviz-core/src/panels/Gauge").default;
  const ImageViewPanel = require("webviz-core/src/panels/ImageView").default;
  const Indicator = require("webviz-core/src/panels/Indicator").default;
  const Internals = require("webviz-core/src/panels/Internals").default;
  const LogPanel = require("webviz-core/src/panels/Log").default;
  const MapPanel = require("webviz-core/src/panels/Map").default;
  const Markdown = require("webviz-core/src/panels/Markdown").default;
  const NodePlayground = require("webviz-core/src/panels/NodePlayground").default;
  const Note = require("webviz-core/src/panels/Note").default;
  const NumberOfRenders = require("webviz-core/src/panels/NumberOfRenders").default;
  const Parameters = require("webviz-core/src/panels/Parameters").default;
  const PlaybackPerformance = require("webviz-core/src/panels/PlaybackPerformance").default;
  const Plot = require("webviz-core/src/panels/Plot").default;
  const Publish = require("webviz-core/src/panels/Publish").default;
  const ServiceCall = require("webviz-core/src/panels/ServiceCall").default;
  const RawMessages = require("webviz-core/src/panels/RawMessages").default;
  const Rosout = require("webviz-core/src/panels/Rosout").default;
  const SourceInfo = require("webviz-core/src/panels/SourceInfo").default;
  const StateTransitions = require("webviz-core/src/panels/StateTransitions").default;
  const SubscribeToList = require("webviz-core/src/panels/SubscribeToList").default;
  const Tab = require("webviz-core/src/panels/Tab").default;
  const TransformTree = require("webviz-core/src/panels/TransformTree").default;
  const TwoDimensionalPlot = require("webviz-core/src/panels/TwoDimensionalPlot").default;
  const ThreeDimensionalViz = require("webviz-core/src/panels/ThreeDimensionalViz").default;
  const { ndash } = require("webviz-core/src/util/entities");
  const Table = require("webviz-core/src/panels/Table").default;
  const Teleop = require("webviz-core/src/panels/Teleop").default;
  const TopicGraph = require("webviz-core/src/panels/TopicGraph").default;

  // Public local panel names. Existing WebViz panels are wired under those
  // names. Panels that are not implemented yet stay in the catalog as
  // unavailable instead of as empty stub panels.
  const panels = [
    { title: "3D", component: ThreeDimensionalViz },
    { title: "Image", component: ImageViewPanel },
    { title: "Plot", component: Plot },
    { title: "State Transitions", component: StateTransitions },
    { title: "Raw Messages", component: RawMessages },
    { title: "Map", component: MapPanel },
    { title: "Log", component: LogPanel },
    { title: "Audio", component: Audio },
    { title: "Data Source Info", component: SourceInfo },
    { title: "Diagnostics", component: DiagnosticSummary },
    { title: "Gauge", component: Gauge },
    { title: "Indicator", component: Indicator },
    { title: "Markdown", component: Markdown },
    { title: "Parameters", component: Parameters },
    { title: "Publish", component: Publish },
    { title: "Service Call", component: ServiceCall },
    { title: "Table", component: Table },
    { title: "Teleop", component: Teleop },
    { title: "Transform Tree", component: TransformTree },
    { title: "Topic Graph", component: TopicGraph },
    { title: "Tab", component: Tab },
    { title: "Variable Slider", component: GlobalVariableSlider },
  ];

  const webviz = [
    { title: "2D Plot", component: TwoDimensionalPlot },
    { title: `Diagnostics ${ndash} Detail`, component: DiagnosticStatusPanel },
    { title: "Global Variables", component: GlobalVariables },
    { title: "Global Variable Dropdown", component: GlobalVariableDropdown },
    { title: "User Scripts", component: NodePlayground },
    { title: "Notes", component: Note },
    { title: "Webviz Internals", component: Internals },
    { title: "rosout", component: Rosout },
  ];

  const debugging = [
    { title: "Number of Renders", component: NumberOfRenders },
    { title: "Playback Performance", component: PlaybackPerformance },
    { title: "Subscribe to List", component: SubscribeToList },
  ];

  return { panels, webviz, debugging };
}

export function perPanelHooks() {
  const BlurIcon = require("@mdi/svg/svg/blur.svg").default;
  const GridIcon = require("@mdi/svg/svg/grid.svg").default;
  const ChartIcon = require("@mdi/svg/svg/chart-line-variant.svg").default;
  const HexagonIcon = require("@mdi/svg/svg/hexagon.svg").default;
  const HexagonMultipleIcon = require("@mdi/svg/svg/hexagon-multiple.svg").default;
  const PentagonOutlineIcon = require("@mdi/svg/svg/pentagon-outline.svg").default;
  const RadarIcon = require("@mdi/svg/svg/radar.svg").default;
  const RobotIcon = require("@mdi/svg/svg/robot.svg").default;
  const {
    GEOMETRY_MSGS$POLYGON_STAMPED,
    NAV_MSGS$OCCUPANCY_GRID,
    NAV_MSGS$PATH,
    SENSOR_MSGS$POINT_CLOUD_2,
    GEOMETRY_MSGS$POSE_STAMPED,
    SENSOR_MSGS$LASER_SCAN,
    TF2_MSGS$TF_MESSAGE,
    VISUALIZATION_MSGS$MARKER,
    VISUALIZATION_MSGS$MARKER_ARRAY,
    VISUALIZATION_MSGS$WEBVIZ_MARKER,
    VISUALIZATION_MSGS$WEBVIZ_MARKER_ARRAY,
    WEBVIZ_ICON_MSGS$WEBVIZ_3D_ICON_ARRAY,
    $DIAGNOSTICS,
    RADAR_POINT_CLOUD,
    WRAPPED_POINT_CLOUD,
  } = require("webviz-core/src/util/globalConstants");

  const sceneBuilderHooks = require("webviz-core/src/panels/ThreeDimensionalViz/SceneBuilder/defaultHooks").default;
  const supportsOffscreenCanvas = require("webviz-core/src/util/supportsOffscreenCanvas").default;
  const initLayoutNonWorker = require("webviz-core/src/panels/ThreeDimensionalViz/Layout/LayoutWorker").default;
  const useStaticTransformsData = require("webviz-core/src/panels/ThreeDimensionalViz/Transforms/useStaticTransformsData")
    .default;

  const SUPPORTED_MARKER_DATATYPES = {
    // generally supported datatypes
    VISUALIZATION_MSGS$MARKER,
    VISUALIZATION_MSGS$MARKER_ARRAY,
    VISUALIZATION_MSGS$WEBVIZ_MARKER,
    VISUALIZATION_MSGS$WEBVIZ_MARKER_ARRAY,
    WEBVIZ_ICON_MSGS$WEBVIZ_3D_ICON_ARRAY,
    GEOMETRY_MSGS$POSE_STAMPED,
    SENSOR_MSGS$POINT_CLOUD_2,
    SENSOR_MSGS$LASER_SCAN,
    NAV_MSGS$PATH,
    NAV_MSGS$OCCUPANCY_GRID,
    GEOMETRY_MSGS$POLYGON_STAMPED,
    TF2_MSGS$TF_MESSAGE,
  };
  const { EXTRA_SUPPORTED_DATATYPES } = require("webviz-core/src/panels/ThreeDimensionalViz/foxglove3d/datatypes");
  EXTRA_SUPPORTED_DATATYPES.forEach((datatype) => {
    SUPPORTED_MARKER_DATATYPES[datatype] = datatype;
  });

  return {
    Audio: { defaultTopic: null },
    DiagnosticSummary: {
      defaultConfig: {
        pinnedIds: [],
        hardwareIdFilter: "",
        topicToRender: $DIAGNOSTICS,
        sortByLevel: true,
        minLevel: "",
        secondsUntilStale: 5,
      },
    },
    ImageView: {
      defaultConfig: {
        cameraTopic: "",
        enabledMarkerTopics: [],
        customMarkerTopicOptions: [],
        scale: 1,
        transformMarkers: false,
        synchronize: false,
        syncCalibration: false,
        rectify: false,
        cameraInfoTopic: "",
        flipHorizontal: false,
        flipVertical: false,
        rotation: 0,
        colorMode: "none",
        colorMap: "turbo",
        gradientStart: "#000000",
        gradientEnd: "#ffffff",
        valueMin: null,
        valueMax: null,
        overlays: [],
        enabled3dTopics: [],
        topicSync: {},
        enabledTransformTopics: [],
        showTransforms: false,
        transformLabelScale: 1,
        customLayers: [],
        renderStats: false,
        backgroundColor: "#000000",
        labelScale: 1,
        ignoreColladaUpAxis: false,
        meshUpAxis: "z",
        near: 0.01,
        far: 1000,
        logDepth: false,
        locationTopic: "",
        enuFrame: "",
        clickTopic: "/foxglove/cursor/click",
        hoverTopic: "/foxglove/cursor/hover",
        publishEnabled: true,
        dataSource: "A",
        showInspector: false,
        mode: "fit",
        zoomPercentage: 100,
        offset: [0, 0],
      },
      imageMarkerDatatypes: [
        "visualization_msgs/ImageMarker",
        "visualization_msgs/msg/ImageMarker",
        "webviz_msgs/ImageMarkerArray",
        "foxglove.ImageAnnotations",
        "foxglove_msgs/ImageAnnotations",
        "foxglove_msgs/msg/ImageAnnotations",
      ],
      canTransformMarkersByTopic: (topic) => !topic.includes("rect"),
    },
    GlobalVariableSlider: {
      getVariableSpecificOutput: () => null,
    },
    StateTransitions: { defaultConfig: { paths: [] }, customStateTransitionColors: {} },
    ThreeDimensionalViz: {
      defaultConfig: {
        checkedKeys: ["name:Topics"],
        expandedKeys: ["name:Topics"],
        followTf: null,
        displayFrame: null,
        followMode: "off",
        customLayers: [],
        cameraState: {},
        modifiedNamespaceTopics: [],
        pinTopics: false,
        settingsByKey: {},
        autoSyncCameraState: false,
        autoTextBackgroundColor: true,
        meshUpAxis: "z",
        ignoreColladaUpAxis: false,
        syncTimestamps: false,
        topicSync: {},
        hiddenTopics: {},
        showRenderStats: false,
        backgroundColor: "#000000",
        labelScale: 1,
        logDepth: false,
        locationTopic: "",
        enuFrame: "",
        publishTool: "point",
        publishTopic: "/clicked_point",
        publishMode: false,
      },
      topicSettingsEditors: {},
      SUPPORTED_MARKER_DATATYPES,
      BLACKLIST_TOPICS: [],
      additionalSubscriptions: [],
      iconsByDatatype: {
        // Named datatypes
        [VISUALIZATION_MSGS$MARKER]: HexagonIcon,
        [VISUALIZATION_MSGS$MARKER_ARRAY]: HexagonMultipleIcon,
        [NAV_MSGS$OCCUPANCY_GRID]: GridIcon,
        [NAV_MSGS$PATH]: ChartIcon,
        [SENSOR_MSGS$LASER_SCAN]: RadarIcon,
        [GEOMETRY_MSGS$POLYGON_STAMPED]: PentagonOutlineIcon,
        [SENSOR_MSGS$POINT_CLOUD_2]: BlurIcon,
        [GEOMETRY_MSGS$POSE_STAMPED]: RobotIcon,
        [VISUALIZATION_MSGS$WEBVIZ_MARKER]: HexagonIcon,
        [VISUALIZATION_MSGS$WEBVIZ_MARKER_ARRAY]: HexagonMultipleIcon,
        // Structural datatypes
        [RADAR_POINT_CLOUD]: BlurIcon,
        [WRAPPED_POINT_CLOUD]: BlurIcon,
      },
      // TODO(Audrey): remove icons config after topic group release
      icons: {},
      AdditionalToolbarItems: () => null,
      // TODO(useWorkerIn3DPanel): Remove sceneBuilderHooks when flag is deleted.
      sceneBuilderHooks,
      useWorldContextValue: require("webviz-core/src/panels/ThreeDimensionalViz/SceneBuilder/useWorldContextValue")
        .default,
      getLayoutWorker: () => {
        if (supportsOffscreenCanvas()) {
          const WorkerType = require("webviz-core/src/panels/ThreeDimensionalViz/Layout/Layout.worker");
          return new WorkerType();
        }
        return initLayoutNonWorker(sceneBuilderHooks);
      },
      // Duplicated in sceneBuilderHooks
      skipTransformFrame: null,
      useDynamicTransformsData: () => null,
      useStaticTransformsData,

      ungroupedNodesCategory: "Topics",
      rootTransformFrame: "map",
      defaultFollowTransformFrame: null,
    },
    RawMessages: { docLinkFunction: (filename) => `https://www.google.com/search?q=${filename}` },
  };
}

// Helper function to bypass lazy fetch when running tests
export function testSetup() {
  const hooks = getGlobalHooks();
  hooks.panelsByCategory = memoize(() => {
    return panelsByCategory();
  });
  hooks.perPanelHooks = memoize(() => {
    return perPanelHooks();
  });
  hooks.areHooksImported = () => true;
}

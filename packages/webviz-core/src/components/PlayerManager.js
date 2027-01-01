// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";
import { connect } from "react-redux";

import { loadLayout as loadLayoutAction, setGlobalVariables } from "webviz-core/src/actions/panels";
import {
  setUserNodeDiagnostics,
  addUserNodeLogs,
  setUserNodeRosLib,
  type SetUserNodeDiagnostics,
  type AddUserNodeLogs,
  type SetUserNodeRosLib,
} from "webviz-core/src/actions/userNodes";
import DocumentDropListener from "webviz-core/src/components/DocumentDropListener";
import DropOverlay from "webviz-core/src/components/DropOverlay";
import { getExperimentalFeature } from "webviz-core/src/components/ExperimentalFeatures";
import { HoverValueProvider } from "webviz-core/src/components/HoverBar/context";
import { MessagePipelineProvider } from "webviz-core/src/components/MessagePipeline";
import { CoreDataProviders } from "webviz-core/src/dataProviders/constants";
import { getRemoteBagGuid } from "webviz-core/src/dataProviders/getRemoteBagGuid";
import { rootGetDataProvider } from "webviz-core/src/dataProviders/rootGetDataProvider";
import {
  getLocalFileDescriptor,
  getRemoteFileDescriptor,
} from "webviz-core/src/dataProviders/standardDataProviderDescriptors";
import type { DataProviderDescriptor } from "webviz-core/src/dataProviders/types";
import ExtensionPlayer from "webviz-core/src/extensions/ExtensionPlayer";
import { getDataLoaders, installFoxeFile } from "webviz-core/src/extensions/registry";
import { type GlobalVariables } from "webviz-core/src/hooks/useGlobalVariables";
import useUserNodes from "webviz-core/src/hooks/useUserNodes";
import AutomatedRunPlayer from "webviz-core/src/players/automatedRun/AutomatedRunPlayer";
import PerformanceMeasuringClient from "webviz-core/src/players/automatedRun/performanceMeasuringClient";
import videoRecordingClient from "webviz-core/src/players/automatedRun/videoRecordingClient";
import FoxgloveWebsocketPlayer from "webviz-core/src/players/FoxgloveWebsocketPlayer";
import OrderedStampPlayer from "webviz-core/src/players/OrderedStampPlayer";
import RandomAccessPlayer from "webviz-core/src/players/RandomAccessPlayer";
import RosbridgePlayer from "webviz-core/src/players/RosbridgePlayer";
import type { Player } from "webviz-core/src/players/types";
import UserNodePlayer from "webviz-core/src/players/UserNodePlayer";
import type { UserNodes } from "webviz-core/src/types/panels";
import { corsError } from "webviz-core/src/util/corsError";
import demoLayoutJson from "webviz-core/src/util/demoLayout.json";
import { getGlobalVariablesFromUrl } from "webviz-core/src/util/getGlobalVariablesFromUrl";
import {
  DEMO_QUERY_KEY,
  LAYOUT_URL_QUERY_KEY,
  DEFAULT_FOXGLOVE_WEBSOCKET_URL,
  FOXGLOVE_WEBSOCKET_URL_QUERY_KEY,
  REMOTE_BAG_URL_2_QUERY_KEY,
  REMOTE_BAG_URL_QUERY_KEY,
  ROSBRIDGE_WEBSOCKET_URL_QUERY_KEY,
  $WEBVIZ_SOURCE_2,
  COMPARE_OFFSET_QUERY_KEY,
} from "webviz-core/src/util/globalConstants";
import { useGetCurrentValue, useChangeDetector } from "webviz-core/src/util/hooks";
import { inVideoRecordingMode, inPlaybackPerformanceMeasuringMode } from "webviz-core/src/util/inAutomatedRunMode";
import sendNotification from "webviz-core/src/util/sendNotification";
import { getSeekToTime, type TimestampMethod } from "webviz-core/src/util/time";

function buildPlayerFromDescriptor(childDescriptor: DataProviderDescriptor, initialMessageOrder): Player {
  const unlimitedCache = getExperimentalFeature("unlimitedMemoryCache");
  const rootDescriptor = {
    name: CoreDataProviders.ParseMessagesDataProvider,
    args: {},
    children: [
      {
        name: CoreDataProviders.MemoryCacheDataProvider,
        args: { unlimitedCache },
        children: [
          {
            name: CoreDataProviders.RewriteBinaryDataProvider,
            args: {},
            children: [childDescriptor],
          },
        ],
      },
    ],
  };

  if (inVideoRecordingMode()) {
    return new AutomatedRunPlayer(rootGetDataProvider(rootDescriptor), videoRecordingClient);
  }
  if (inPlaybackPerformanceMeasuringMode()) {
    return new AutomatedRunPlayer(rootGetDataProvider(rootDescriptor), new PerformanceMeasuringClient());
  }
  return new RandomAccessPlayer(rootDescriptor, {
    metricsCollector: undefined,
    seekToTime: getSeekToTime(),
    notifyPlayerManager: async () => {},
    initialMessageOrder,
  });
}

type PlayerDefinition = {| player: Player, inputDescription: React.Node |};

function comparisonSourceDescriptor(
  descriptor: DataProviderDescriptor,
  prefix: string,
  offsetSec: number
): DataProviderDescriptor {
  const shifted = {
    name: CoreDataProviders.TimeShiftDataProvider,
    args: { offsetSec },
    children: [descriptor],
  };
  if (!prefix) {
    return shifted;
  }
  return {
    name: CoreDataProviders.RenameDataProvider,
    args: { topicMapping: { [prefix]: { excludeTopics: [] } } },
    children: [shifted],
  };
}

function readCompareOffsetSec(): number {
  const raw = new URLSearchParams(window.location.search).get(COMPARE_OFFSET_QUERY_KEY);
  if (raw == null || raw === "") {
    return 0;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

async function buildPlayerFromFiles(
  files: File[],
  initialMessageOrder: TimestampMethod,
  compareOffsetSec: number
): Promise<?PlayerDefinition> {
  if (files.length === 0) {
    return undefined;
  } else if (files.length === 1) {
    return {
      player: buildPlayerFromDescriptor(await getLocalFileDescriptor(files[0]), initialMessageOrder),
      inputDescription: (
        <>
          Using local file <code>{files[0].name}</code>.
        </>
      ),
    };
  } else if (files.length === 2) {
    const [firstDescriptor, secondDescriptor] = await Promise.all([
      getLocalFileDescriptor(files[0]),
      getLocalFileDescriptor(files[1]),
    ]);
    return {
      player: buildPlayerFromDescriptor(
        {
          name: CoreDataProviders.CombinedDataProvider,
          args: {},
          children: [
            comparisonSourceDescriptor(firstDescriptor, "", 0),
            comparisonSourceDescriptor(secondDescriptor, $WEBVIZ_SOURCE_2, compareOffsetSec),
          ],
        },
        initialMessageOrder
      ),
      inputDescription: (
        <>
          Comparing local files on one timeline.
          <div>
            Slot A: <code>{files[0].name}</code>
          </div>
          <div>
            Slot B: <code>{files[1].name}</code>, topics prefixed with <code>{$WEBVIZ_SOURCE_2}</code>
          </div>
          <div>
            Both sources start at time zero. Slot B start offset: <code>{compareOffsetSec}</code> seconds.
          </div>
        </>
      ),
    };
  }
  throw new Error(`Unsupported number of files: ${files.length}`);
}

async function buildPlayerFromBagURLs(
  urls: string[],
  initialMessageOrder: TimestampMethod
): Promise<?PlayerDefinition> {
  const guids: (?string)[] = await Promise.all(urls.map(getRemoteBagGuid));

  if (urls.length === 0) {
    return undefined;
  } else if (urls.length === 1) {
    return {
      player: buildPlayerFromDescriptor(await getRemoteFileDescriptor(urls[0], guids[0]), initialMessageOrder),
      inputDescription: (
        <>
          Streaming file from <code>{urls[0]}</code>.
        </>
      ),
    };
  } else if (urls.length === 2) {
    const [firstDescriptor, secondDescriptor] = await Promise.all([
      getRemoteFileDescriptor(urls[0], guids[0]),
      getRemoteFileDescriptor(urls[1], guids[1]),
    ]);
    return {
      player: buildPlayerFromDescriptor(
        {
          name: CoreDataProviders.CombinedDataProvider,
          args: {},
          children: [
            firstDescriptor,
            {
              name: CoreDataProviders.RenameDataProvider,
              args: { topicMapping: { [$WEBVIZ_SOURCE_2]: { excludeTopics: [] } } },
              children: [secondDescriptor],
            },
          ],
        },
        initialMessageOrder
      ),
      inputDescription: (
        <>
          Streaming files from <code>{urls[0]}</code> and <code>{urls[1]}</code>.
        </>
      ),
    };
  }
  throw new Error(`Unsupported number of urls: ${urls.length}`);
}

type OwnProps = { children: ({ inputDescription: React.Node }) => React.Node };

type Props = OwnProps & {
  loadLayout: typeof loadLayoutAction,
  messageOrder: TimestampMethod,
  userNodes: UserNodes,
  globalVariables: GlobalVariables,
  setUserNodeDiagnostics: SetUserNodeDiagnostics,
  addUserNodeLogs: AddUserNodeLogs,
  setUserNodeRosLib: SetUserNodeRosLib,
  setGlobalVariables: typeof setGlobalVariables,
};

function PlayerManager({
  loadLayout,
  children,
  messageOrder,
  userNodes,
  globalVariables,
  setUserNodeDiagnostics: setDiagnostics,
  addUserNodeLogs: setLogs,
  setUserNodeRosLib: setRosLib,
  setGlobalVariables: setVariables,
}: Props) {
  const usedFiles = React.useRef<File[]>([]);
  const compareOffsetSec = React.useRef<number>(readCompareOffsetSec());
  const globalVariablesRef = React.useRef<GlobalVariables>(globalVariables);
  const [player, setPlayerInternal] = React.useState<?Player>();
  const [inputDescription, setInputDescription] = React.useState<React.Node>("No input selected.");

  // We don't want to recreate the player when the message order changes, but we do want to
  // initialize it with the right order, so make a variable for its initial value we can use in the
  // dependency array below to defeat the linter.
  const getMessageOrder = useGetCurrentValue(messageOrder);
  const setPlayer = React.useCallback((playerDefinition: ?PlayerDefinition) => {
    if (!playerDefinition) {
      setPlayerInternal(undefined);
      setInputDescription("No input selected.");
      return;
    }
    setInputDescription(playerDefinition.inputDescription);
    const userNodePlayer = new UserNodePlayer(playerDefinition.player, {
      setUserNodeDiagnostics: setDiagnostics,
      addUserNodeLogs: setLogs,
      setUserNodeRosLib: setRosLib,
    });
    const headerStampPlayer = new OrderedStampPlayer(userNodePlayer, getMessageOrder());
    headerStampPlayer.setGlobalVariables(globalVariablesRef.current);
    setPlayerInternal(new ExtensionPlayer(headerStampPlayer));
  }, [setDiagnostics, setLogs, setRosLib, getMessageOrder]);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    const globalVariablesFromUrl = getGlobalVariablesFromUrl(params);
    if (globalVariablesFromUrl) {
      setVariables(globalVariablesFromUrl);
    }

    // For testing, you can use ?layout-url=https://open-source-webviz-ui.s3.amazonaws.com/demoLayout.json
    const layoutUrl = params.get(LAYOUT_URL_QUERY_KEY);
    if (layoutUrl) {
      fetch(layoutUrl)
        .then((response) => (response ? response.json() : undefined))
        .then((json) => {
          if (json) {
            loadLayout({ ...json, skipSettingLocalStorage: false });
          }
        })
        .catch((error) => {
          sendNotification(
            "Layout failed to load",
            `Fetching remote file failed. ${corsError(layoutUrl)} ${error}`,
            "user",
            "error"
          );
        });
    } else if (params.has(DEMO_QUERY_KEY)) {
      loadLayout({ ...demoLayoutJson, isFromUrl: false, skipSettingLocalStorage: true });
    }

    const remoteDemoBagUrl = "https://open-source-webviz-ui.s3.amazonaws.com/demo.bag";
    if (params.has(DEMO_QUERY_KEY)) {
      buildPlayerFromBagURLs([remoteDemoBagUrl], getMessageOrder()).then((playerDefinition: ?PlayerDefinition) => {
        setPlayer(playerDefinition);
        // When we're showing a demo, then automatically start playback (we don't normally
        // do that).
        if (playerDefinition) {
          setTimeout(() => {
            playerDefinition.player.startPlayback();
          }, 1000);
        }
      });
    }
    if (params.has(REMOTE_BAG_URL_QUERY_KEY)) {
      const urls = [params.get(REMOTE_BAG_URL_QUERY_KEY), params.get(REMOTE_BAG_URL_2_QUERY_KEY)].filter(Boolean);
      buildPlayerFromBagURLs(urls, getMessageOrder()).then((playerDefinition: ?PlayerDefinition) => {
        setPlayer(playerDefinition);
      });
    } else if (params.has(FOXGLOVE_WEBSOCKET_URL_QUERY_KEY)) {
      const websocketUrl = params.get(FOXGLOVE_WEBSOCKET_URL_QUERY_KEY) || DEFAULT_FOXGLOVE_WEBSOCKET_URL;
      setPlayer({
        player: new FoxgloveWebsocketPlayer(websocketUrl),
        inputDescription: (
          <>
            Using Foxglove WebSocket at <code>{websocketUrl}</code>.
          </>
        ),
      });
    } else {
      const websocketUrl = params.get(ROSBRIDGE_WEBSOCKET_URL_QUERY_KEY) || "ws://localhost:9090";
      setPlayer({
        player: new RosbridgePlayer(websocketUrl),
        inputDescription: (
          <>
            Using WebSocket at <code>{websocketUrl}</code>.
          </>
        ),
      });
    }
  }, [getMessageOrder, loadLayout, setPlayer, setVariables]);

  if (useChangeDetector([messageOrder], false) && player) {
    player.setMessageOrder(messageOrder);
  }
  useUserNodes({ nodePlayer: player, userNodes });

  return (
    <>
      <DocumentDropListener
        filesSelected={async ({ files, shiftPressed }: { files: FileList | File[], shiftPressed: boolean }) => {
          const selectedFiles = Array.from(files);
          const foxeFiles = selectedFiles.filter((file) => file.name.toLowerCase().endsWith(".foxe"));
          if (foxeFiles.length > 0) {
            for (const file of foxeFiles) {
              try {
                await installFoxeFile(file);
                sendNotification("Installed local extension", file.name, "user", "info");
              } catch (error) {
                sendNotification("Cannot install extension", error.stack || String(error), "user", "error");
              }
            }
            return;
          }
          const dataLoaders = getDataLoaders();
          const loaderFile = selectedFiles.find((file) =>
            dataLoaders.some((loader) =>
              file.name.toLowerCase().endsWith(String(loader.supportedFileType || "").toLowerCase())
            )
          );
          if (loaderFile) {
            sendNotification(
              "Custom data loader is not available",
              `A local extension registered a data loader for ${
                loaderFile.name
              }, but this host does not yet run the public WASM data loader ABI. Convert the file to MCAP or ROS bag.`,
              "user",
              "error"
            );
            return;
          }
          if (shiftPressed && usedFiles.current.length === 1) {
            usedFiles.current = [usedFiles.current[0], files[0]];
          } else if (files.length === 2) {
            usedFiles.current = [...files];
          } else {
            usedFiles.current = [files[0]];
          }
          try {
            setPlayer(await buildPlayerFromFiles(usedFiles.current, getMessageOrder(), compareOffsetSec.current));
          } catch (error) {
            sendNotification("Cannot open local file", error.stack || String(error), "user", "error");
          }
        }}>
        <DropOverlay>
          <div style={{ fontSize: "4em", marginBottom: "1em" }}>Drop a bag or MCAP file to load it!</div>
          <div style={{ fontSize: "2em" }}>
            Drop two local files to compare them on one timeline.
            <br />
            Slot B topics are prefixed with {$WEBVIZ_SOURCE_2}.
            <br />
            (hold SHIFT while dropping a second file to add it)
          </div>
        </DropOverlay>
      </DocumentDropListener>
      <HoverValueProvider>
        <MessagePipelineProvider player={player} globalVariables={globalVariables}>
          {children({ inputDescription })}
        </MessagePipelineProvider>
      </HoverValueProvider>
    </>
  );
}

export default connect<Props, OwnProps, _, _, _, _>(
  (state) => ({
    messageOrder: state.persistedState.panels.playbackConfig.messageOrder,
    userNodes: state.persistedState.panels.userNodes,
    globalVariables: state.persistedState.panels.globalVariables,
  }),
  {
    loadLayout: loadLayoutAction,
    setUserNodeDiagnostics,
    addUserNodeLogs,
    setUserNodeRosLib,
    setGlobalVariables,
  }
)(PlayerManager);

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";
import { useDispatch, useSelector } from "react-redux";

import { setGlobalVariables } from "webviz-core/src/actions/panels";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import { parsedMessageObject, schemaNameForTopic, toMessageEvent } from "webviz-core/src/extensions/messageEvents";
import { convertMessageWithSchema, getConvertibleSchemas } from "webviz-core/src/extensions/registry";
import type { RegisteredPanel } from "webviz-core/src/extensions/registry";
import * as PanelAPI from "webviz-core/src/PanelAPI";
import type { Message } from "webviz-core/src/players/types";

type HostProps = {|
  config: any,
  saveConfig: (any) => void,
  initPanel: (context: any) => void | (() => void),
  panelTitle: string,
|};

function normalizeSubscriptions(subscriptions: any): Array<{ topic: string, convertTo?: string }> {
  if (!subscriptions) {
    return [];
  }
  return subscriptions.map((item) => (typeof item === "string" ? { topic: item } : item)).filter((item) => item.topic);
}

function ExtensionPanelHost({ config, saveConfig, initPanel, panelTitle }: HostProps) {
  const panelElementRef = React.useRef<?HTMLDivElement>(null);
  const initPanelRef = React.useRef(initPanel);
  initPanelRef.current = initPanel;
  const cleanupRef = React.useRef<?() => void>(null);
  const onRenderRef = React.useRef<?(any, () => void) => void>(null);
  const watchedRef = React.useRef<Set<string>>(new Set());
  const subscriptionsRef = React.useRef<Array<{ topic: string, convertTo?: string }>>([]);
  const lastSeekTimeRef = React.useRef<?number>(null);
  const doneRef = React.useRef<?() => void>(null);
  const [, forceRender] = React.useReducer((value) => value + 1, 0);
  const dispatch = useDispatch();
  const globalVariables = useSelector((state) => state.persistedState.panels.globalVariables);

  const topics = PanelAPI.useDataSourceInfo().topics;
  const [subscribedTopics, setSubscribedTopics] = React.useState<string[]>([]);
  const messagesByTopic = PanelAPI.useMessagesByTopic({
    topics: subscribedTopics,
    historySize: 20,
    format: "bobjects",
  });

  const playerState = useMessagePipeline(React.useCallback((context) => context.playerState, []));
  const seekPlayback = useMessagePipeline(React.useCallback((context) => context.seekPlayback, []));
  const pauseFrame = useMessagePipeline(React.useCallback((context) => context.pauseFrame, []));
  const activeData = playerState.activeData;
  const currentTime = activeData?.currentTime;
  const startTime = activeData?.startTime;
  const endTime = activeData?.endTime;
  const lastSeekTime = activeData?.lastSeekTime;

  const saveConfigRef = React.useRef(saveConfig);
  saveConfigRef.current = saveConfig;
  const configRef = React.useRef(config);
  configRef.current = config;

  React.useEffect(() => {
    const panelElement = panelElementRef.current;
    if (!panelElement) {
      return undefined;
    }
    const context: any = {
      panelElement,
      initialState: configRef.current,
      dataSourceProfile: "ros1",
      layout: {
        addPanel() {
          // Sibling layout edits are available from the built-in panel chrome.
        },
      },
      watch(field: string) {
        watchedRef.current.add(field);
      },
      subscribe(subscriptions: any) {
        subscriptionsRef.current = normalizeSubscriptions(subscriptions);
        setSubscribedTopics(subscriptionsRef.current.map((item) => item.topic));
      },
      unsubscribeAll() {
        subscriptionsRef.current = [];
        setSubscribedTopics([]);
      },
      saveState(state: any) {
        saveConfigRef.current({ ...(configRef.current || {}), ...(state || {}) });
      },
      setVariable(name: string, value: any) {
        dispatch(setGlobalVariables({ [name]: value }));
      },
      setParameter() {},
      setSharedPanelState() {},
      setPreviewTime() {},
      seekPlayback(time: any) {
        if (typeof time === "number") {
          const sec = Math.floor(time);
          seekPlayback({ sec, nsec: Math.round((time - sec) * 1e9) });
          return;
        }
        if (time && typeof time.sec === "number") {
          seekPlayback(time);
        }
      },
      subscribeAppSettings() {},
      updatePanelSettingsEditor() {},
      setDefaultPanelTitle() {},
      subscribeMessageRange() {
        return () => {};
      },
    };
    Object.defineProperty(context, "onRender", {
      configurable: true,
      get() {
        return onRenderRef.current;
      },
      set(fn) {
        onRenderRef.current = fn;
      },
    });

    try {
      const cleanup = initPanelRef.current(context);
      cleanupRef.current = typeof cleanup === "function" ? cleanup : null;
    } catch (error) {
      panelElement.textContent = `Extension panel failed to start: ${error.message || String(error)}`;
    }
    forceRender();
    return () => {
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
      onRenderRef.current = null;
    };
  }, [dispatch, seekPlayback]);

  React.useLayoutEffect(() => {
    const onRender = onRenderRef.current;
    if (!onRender) {
      return;
    }
    const watched = watchedRef.current;
    const didSeek = lastSeekTimeRef.current != null && lastSeekTime !== lastSeekTimeRef.current;
    lastSeekTimeRef.current = lastSeekTime;

    const currentFrame: Message[] = [];
    for (const subscription of subscriptionsRef.current) {
      const topicMessages = messagesByTopic[subscription.topic] || [];
      const latest = topicMessages[topicMessages.length - 1];
      if (!latest) {
        continue;
      }
      const schemaName = schemaNameForTopic(topics, subscription.topic);
      const event = toMessageEvent(latest, schemaName);
      if (subscription.convertTo) {
        const converted = convertMessageWithSchema(
          schemaName,
          subscription.convertTo,
          parsedMessageObject(latest.message),
          event
        );
        if (converted === undefined) {
          continue;
        }
        currentFrame.push({
          ...event,
          schemaName: subscription.convertTo,
          message: converted,
          originalMessageEvent: event,
        });
      } else {
        currentFrame.push(event);
      }
    }

    const renderState: any = {};
    if (watched.has("currentFrame") || watched.size === 0) {
      renderState.currentFrame = currentFrame;
    }
    if (watched.has("topics") || watched.size === 0) {
      renderState.topics = topics.map((topic) => ({
        name: topic.name,
        datatype: topic.datatype,
        schemaName: topic.datatype,
        convertibleTo: getConvertibleSchemas(topic.datatype),
      }));
    }
    if (watched.has("currentTime") || watched.size === 0) {
      renderState.currentTime = currentTime;
    }
    if (watched.has("variables") || watched.size === 0) {
      renderState.variables = globalVariables;
    }
    renderState.didSeek = didSeek;
    renderState.startTime = startTime;
    renderState.endTime = endTime;
    renderState.colorScheme = "dark";

    const resume = pauseFrame(`extension-panel-${panelTitle}`);
    let finished = false;
    const done = () => {
      if (!finished) {
        finished = true;
        resume();
      }
    };
    doneRef.current = done;
    try {
      onRender(renderState, done);
    } catch (error) {
      if (panelElementRef.current) {
        panelElementRef.current.textContent = `Extension panel render failed: ${error.message || String(error)}`;
      }
      done();
    }
    const timeout = setTimeout(done, 250);
    return () => {
      clearTimeout(timeout);
      done();
    };
  }, [currentTime, endTime, globalVariables, lastSeekTime, messagesByTopic, panelTitle, pauseFrame, startTime, topics]);

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <PanelToolbar floating />
      <div
        ref={panelElementRef}
        data-test="extension-panel-root"
        style={{ flex: 1, overflow: "auto", padding: 12, color: "#ddd", fontFamily: "monospace" }}
      />
    </div>
  );
}

export function createExtensionPanelComponent(panel: RegisteredPanel): any {
  function ExtensionPanel(props: any) {
    return <ExtensionPanelHost {...props} initPanel={panel.initPanel} panelTitle={panel.name} />;
  }
  ExtensionPanel.panelType = panel.panelType;
  ExtensionPanel.defaultConfig = {};
  return Panel(ExtensionPanel);
}

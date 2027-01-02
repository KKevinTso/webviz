// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import cx from "classnames";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";

import styles from "./index.module.scss";
import { setLeftSidebarOpen, setLeftSidebarTab } from "webviz-core/src/actions/mosaic";
import { savePanelConfigs } from "webviz-core/src/actions/panels";
import { getGlobalHooks } from "webviz-core/src/loadWebviz";
import { useDataSourceInfo } from "webviz-core/src/PanelAPI";
import PanelList, { getPanelsByType } from "webviz-core/src/panels/PanelList";
import type { State } from "webviz-core/src/reducers";
import { getPanelTypeFromId } from "webviz-core/src/util/layout";

type TabId = "settings" | "topics";

function currentPanelConfig(panelId: string, savedProps: { [string]: any }): any {
  const panelType = getPanelTypeFromId(panelId);
  const PanelComponent = PanelList.getComponentForType(panelType);
  const defaultConfig = (PanelComponent && PanelComponent.defaultConfig) || {};
  return { ...defaultConfig, ...(savedProps[panelId] || {}) };
}

function StudioSidebar() {
  const [hooksImported, setHooksImported] = useState(getGlobalHooks().areHooksImported());
  const [topicFilter, setTopicFilter] = useState("");
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState<?string>(null);
  const [draftDirty, setDraftDirty] = useState(false);

  const dispatch = useDispatch();
  const selectedPanelIds = useSelector((state: State) => state.mosaic.selectedPanelIds);
  const leftSidebarOpen = useSelector((state: State) => state.mosaic.leftSidebarOpen !== false);
  const tab: TabId = useSelector((state: State) => state.mosaic.leftSidebarTab || "settings");
  const savedProps = useSelector((state: State) => state.persistedState.panels.savedProps);
  const { topics } = useDataSourceInfo();

  useEffect(() => {
    if (hooksImported) {
      return;
    }
    getGlobalHooks()
      .importHooksAsync()
      .then(() => setHooksImported(true))
      .catch((reason) => {
        console.error(`Import failed ${reason}`);
      });
  }, [hooksImported]);

  const selectedPanelId = selectedPanelIds.length ? selectedPanelIds[0] : null;
  const selectedConfig = useMemo(() => {
    if (!hooksImported || !selectedPanelId) {
      return null;
    }
    return currentPanelConfig(selectedPanelId, savedProps);
  }, [hooksImported, savedProps, selectedPanelId]);

  useEffect(() => {
    if (!selectedPanelId || selectedConfig == null) {
      setDraft("");
      setDraftError(null);
      setDraftDirty(false);
      return;
    }
    if (!draftDirty) {
      setDraft(JSON.stringify(selectedConfig, null, 2));
      setDraftError(null);
    }
  }, [draftDirty, selectedConfig, selectedPanelId]);

  const panelsByType = hooksImported ? getPanelsByType() : {};
  const selectedTitle =
    selectedPanelId && panelsByType[getPanelTypeFromId(selectedPanelId)]
      ? panelsByType[getPanelTypeFromId(selectedPanelId)].title
      : selectedPanelId
      ? getPanelTypeFromId(selectedPanelId)
      : null;

  const filteredTopics = useMemo(() => {
    const query = topicFilter.trim().toLowerCase();
    if (!query) {
      return topics;
    }
    return topics.filter(
      (topic) => topic.name.toLowerCase().includes(query) || (topic.datatype || "").toLowerCase().includes(query)
    );
  }, [topicFilter, topics]);

  const onApplySettings = useCallback(() => {
    if (!selectedPanelId) {
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(draft);
    } catch (err) {
      setDraftError(err.message);
      return;
    }
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
      setDraftError("Panel settings must be a JSON object");
      return;
    }
    const panelType = getPanelTypeFromId(selectedPanelId);
    const PanelComponent = PanelList.getComponentForType(panelType);
    dispatch(
      savePanelConfigs({
        configs: [
          {
            id: selectedPanelId,
            config: parsed,
            defaultConfig: (PanelComponent && PanelComponent.defaultConfig) || {},
            override: true,
          },
        ],
      })
    );
    setDraftError(null);
    setDraftDirty(false);
  }, [dispatch, draft, selectedPanelId]);

  if (!leftSidebarOpen) {
    return null;
  }

  return (
    <aside className={styles.sidebar} data-test="studio-sidebar">
      <div className={styles.tabs}>
        <button
          type="button"
          className={cx(styles.tab, { [styles.tabActive]: tab === "settings" })}
          data-test="studio-sidebar-settings-tab"
          onClick={() => dispatch(setLeftSidebarTab("settings"))}>
          Panel settings
        </button>
        <button
          type="button"
          className={cx(styles.tab, { [styles.tabActive]: tab === "topics" })}
          data-test="studio-sidebar-topics-tab"
          onClick={() => dispatch(setLeftSidebarTab("topics"))}>
          Topics
        </button>
        <button
          type="button"
          className={styles.close}
          data-test="studio-sidebar-close"
          onClick={() => dispatch(setLeftSidebarOpen(false))}>
          Close
        </button>
      </div>
      <div className={styles.body}>
        {tab === "settings" ? (
          <div data-test="studio-sidebar-settings">
            {!selectedPanelId ? (
              <div className={styles.empty}>Select a panel to edit its settings.</div>
            ) : (
              <>
                <div className={styles.meta} data-test="studio-settings-panel">
                  {selectedTitle} · {selectedPanelId}
                </div>
                <textarea
                  className={styles.editor}
                  data-test="studio-settings-json"
                  value={draft}
                  spellCheck={false}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setDraftDirty(true);
                    setDraftError(null);
                  }}
                />
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.button}
                    data-test="studio-settings-apply"
                    onClick={onApplySettings}>
                    Apply
                  </button>
                </div>
                {draftError ? (
                  <div className={styles.error} data-test="studio-settings-error">
                    {draftError}
                  </div>
                ) : (
                  <div className={styles.meta}>Changes are saved into the layout.</div>
                )}
              </>
            )}
          </div>
        ) : (
          <div data-test="studio-sidebar-topics">
            <input
              className={styles.topicFilter}
              data-test="studio-topics-filter"
              placeholder="Filter topics"
              value={topicFilter}
              onChange={(event) => setTopicFilter(event.target.value)}
            />
            {filteredTopics.length === 0 ? (
              <div className={styles.empty}>No topics from the current data source.</div>
            ) : (
              filteredTopics.map((topic) => (
                <div
                  className={styles.topicRow}
                  key={topic.name}
                  data-test={`studio-topic ${topic.name}`}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/plain", topic.name);
                    event.dataTransfer.setData("application/x-webviz-foxql-topic", topic.name);
                    event.dataTransfer.effectAllowed = "copy";
                  }}>
                  <div className={styles.topicName}>{topic.name}</div>
                  <div className={styles.topicType}>{topic.datatype}</div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

export default StudioSidebar;

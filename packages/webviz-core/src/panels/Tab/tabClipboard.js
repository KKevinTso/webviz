// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { cloneDeep } from "lodash";
import { getLeaves } from "react-mosaic-component";

import type { TabConfig, TabPanelConfig } from "webviz-core/src/types/layouts";
import type { MosaicNode, SavedProps, UserNodes } from "webviz-core/src/types/panels";
import {
  DEFAULT_TAB_PANEL_CONFIG,
  getAllPanelIds,
  getPanelIdForType,
  getPanelTypeFromId,
  isTabPanel,
  validateTabPanelConfig,
} from "webviz-core/src/util/layout";

export const TAB_CLIPBOARD_KIND = "webviz.tab";
export const TAB_CLIPBOARD_VERSION = 1;
const TAB_CLIPBOARD_STORAGE_KEY = "webvizCopiedTab";
const NODE_PLAYGROUND_TYPE = "NodePlayground";

export type TabClipboardPayload = {|
  kind: typeof TAB_CLIPBOARD_KIND,
  version: typeof TAB_CLIPBOARD_VERSION,
  title: string,
  layout: ?MosaicNode,
  savedProps: SavedProps,
  userNodes: UserNodes,
|};

export type ClonedTab = {|
  tab: TabConfig,
  savedProps: SavedProps,
  userNodes: UserNodes,
|};

function remapMosaic(layout: ?MosaicNode, idMap: { [string]: string }): ?MosaicNode {
  if (layout == null) {
    return null;
  }
  if (typeof layout === "string") {
    return idMap[layout] || getPanelIdForType(getPanelTypeFromId(layout));
  }
  return {
    ...layout,
    first: remapMosaic(layout.first, idMap),
    second: remapMosaic(layout.second, idMap),
  };
}

function panelIdsForTabLayout(layout: ?MosaicNode, savedProps: SavedProps): string[] {
  if (layout == null) {
    return [];
  }
  return getAllPanelIds(layout, savedProps);
}

export function serializeTab({
  tab,
  savedProps,
  userNodes,
}: {
  tab: TabConfig,
  savedProps: SavedProps,
  userNodes: UserNodes,
}): TabClipboardPayload {
  const panelIds = panelIdsForTabLayout(tab.layout, savedProps);
  const copiedProps = {};
  const copiedNodes = {};
  panelIds.forEach((panelId) => {
    if (savedProps[panelId]) {
      copiedProps[panelId] = cloneDeep(savedProps[panelId]);
    }
    if (getPanelTypeFromId(panelId) === NODE_PLAYGROUND_TYPE) {
      const nodeId = savedProps[panelId] && savedProps[panelId].selectedNodeId;
      if (nodeId && userNodes[nodeId]) {
        copiedNodes[nodeId] = cloneDeep(userNodes[nodeId]);
      }
    }
  });
  return {
    kind: TAB_CLIPBOARD_KIND,
    version: TAB_CLIPBOARD_VERSION,
    title: tab.title,
    layout: cloneDeep(tab.layout),
    savedProps: copiedProps,
    userNodes: copiedNodes,
  };
}

export function parseTabClipboard(text: ?string): ?TabClipboardPayload {
  if (!text) {
    return null;
  }
  try {
    const parsed = JSON.parse(text);
    if (
      parsed &&
      parsed.kind === TAB_CLIPBOARD_KIND &&
      parsed.version === TAB_CLIPBOARD_VERSION &&
      typeof parsed.title === "string" &&
      parsed.savedProps &&
      typeof parsed.savedProps === "object" &&
      parsed.userNodes &&
      typeof parsed.userNodes === "object"
    ) {
      return parsed;
    }
  } catch (_err) {
    return null;
  }
  return null;
}

export function cloneTabPayload(payload: TabClipboardPayload): ClonedTab {
  const sourceSavedProps = payload.savedProps || {};
  const sourceLayout = payload.layout;
  const panelIds = panelIdsForTabLayout(sourceLayout, sourceSavedProps);
  const idMap = {};
  panelIds.forEach((panelId) => {
    idMap[panelId] = getPanelIdForType(getPanelTypeFromId(panelId));
  });

  const nodeIdMap = {};
  const clonedNodes = {};
  Object.keys(payload.userNodes || {}).forEach((nodeId) => {
    const nextNodeId = getPanelIdForType("UserNode");
    nodeIdMap[nodeId] = nextNodeId;
    clonedNodes[nextNodeId] = cloneDeep(payload.userNodes[nodeId]);
  });

  const clonedProps = {};
  panelIds.forEach((panelId) => {
    const nextId = idMap[panelId];
    const sourceConfig = sourceSavedProps[panelId] ? cloneDeep(sourceSavedProps[panelId]) : undefined;
    if (!sourceConfig) {
      return;
    }
    if (isTabPanel(panelId) && Array.isArray(sourceConfig.tabs)) {
      sourceConfig.tabs = sourceConfig.tabs.map((nestedTab) => ({
        ...nestedTab,
        layout: remapMosaic(nestedTab.layout, idMap),
      }));
    }
    if (getPanelTypeFromId(panelId) === NODE_PLAYGROUND_TYPE && sourceConfig.selectedNodeId) {
      sourceConfig.selectedNodeId = nodeIdMap[sourceConfig.selectedNodeId] || sourceConfig.selectedNodeId;
    }
    clonedProps[nextId] = sourceConfig;
  });

  return {
    tab: {
      title: payload.title,
      layout: remapMosaic(sourceLayout, idMap),
    },
    savedProps: clonedProps,
    userNodes: clonedNodes,
  };
}

let memoryClipboard: ?TabClipboardPayload = null;

export function rememberCopiedTab(payload: TabClipboardPayload) {
  memoryClipboard = payload;
  try {
    window.sessionStorage.setItem(TAB_CLIPBOARD_STORAGE_KEY, JSON.stringify(payload));
  } catch (_err) {
    // Session storage can be unavailable; the in-memory copy still works.
  }
}

export function readRememberedTab(): ?TabClipboardPayload {
  if (memoryClipboard) {
    return memoryClipboard;
  }
  try {
    return parseTabClipboard(window.sessionStorage.getItem(TAB_CLIPBOARD_STORAGE_KEY));
  } catch (_err) {
    return null;
  }
}

export async function writeTabToSystemClipboard(payload: TabClipboardPayload): Promise<void> {
  rememberCopiedTab(payload);
  const text = JSON.stringify(payload);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (_err) {
      // Fall through to the textarea copy path used by some browsers.
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    document.execCommand("copy");
  } catch (_err) {
    // The remembered copy still lets Paste tab work in this session.
  }
  document.body.removeChild(textarea);
}

export async function readTabFromSystemClipboard(): Promise<?TabClipboardPayload> {
  if (navigator.clipboard && navigator.clipboard.readText) {
    try {
      const parsed = parseTabClipboard(await navigator.clipboard.readText());
      if (parsed) {
        return parsed;
      }
    } catch (_err) {
      // Clipboard permission may be denied; use the remembered copy.
    }
  }
  return readRememberedTab();
}

export function tabHasLayout(tab: ?TabConfig): boolean {
  if (!tab || tab.layout == null) {
    return false;
  }
  if (typeof tab.layout === "string") {
    return true;
  }
  return getLeaves(tab.layout).length > 0;
}

function validTabPanelConfig(panelId: string, savedProps: SavedProps): TabPanelConfig {
  const config = savedProps[panelId];
  return validateTabPanelConfig(config) ? config : DEFAULT_TAB_PANEL_CONFIG;
}

export function serializeTabFromPanel({
  panelId,
  tabIndex,
  savedProps,
  userNodes,
}: {
  panelId: string,
  tabIndex: number,
  savedProps: SavedProps,
  userNodes: UserNodes,
}): ?TabClipboardPayload {
  const tab = validTabPanelConfig(panelId, savedProps).tabs[tabIndex];
  if (!tab) {
    return null;
  }
  return serializeTab({ tab, savedProps, userNodes });
}

export function insertClonedTab({
  panelId,
  insertIndex,
  payload,
  savedProps,
  userNodes,
}: {
  panelId: string,
  insertIndex: number,
  payload: TabClipboardPayload,
  savedProps: SavedProps,
  userNodes: UserNodes,
}): {| savedProps: SavedProps, userNodes: UserNodes |} {
  const cloned = cloneTabPayload(payload);
  const tabConfig = validTabPanelConfig(panelId, savedProps);
  const nextIndex = Math.max(0, Math.min(insertIndex, tabConfig.tabs.length));
  const tabs = tabConfig.tabs.slice();
  tabs.splice(nextIndex, 0, cloned.tab);
  return {
    savedProps: {
      ...savedProps,
      ...cloned.savedProps,
      [panelId]: { tabs, activeTabIdx: nextIndex },
    },
    userNodes: { ...userNodes, ...cloned.userNodes },
  };
}

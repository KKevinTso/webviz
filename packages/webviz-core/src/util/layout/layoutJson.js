// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { downloadTextFile } from "webviz-core/src/util";

// Local layout JSON stores panel arrangement, panel configs (including topic
// selections), layout variables, playback settings, and user nodes. Public
// mosaic-style layout files use `configById` for panel configs and may use
// `variables` for layout variables. WebViz continues to persist `savedProps`
// and `globalVariables` internally.
// Historical Node Playground scripts stay in `userNodes`. Their `/webviz_node/`
// outputs remain valid after the user-script layout migration.
export type LayoutJson = {|
  layout: any,
  savedProps: { [panelId: string]: any },
  configById: { [panelId: string]: any },
  globalVariables: { [name: string]: any },
  userNodes: { [nodeId: string]: any },
  linkedGlobalVariables: any[],
  playbackConfig: { [key: string]: any },
  version?: number,
|};

function isPlainObject(value: any): boolean {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function serializeLayoutForExport(panels: any): LayoutJson {
  const savedProps = panels.savedProps || {};
  const exported: LayoutJson = {
    layout: panels.layout,
    savedProps,
    configById: savedProps,
    globalVariables: panels.globalVariables || {},
    userNodes: panels.userNodes || {},
    linkedGlobalVariables: panels.linkedGlobalVariables || [],
    playbackConfig: panels.playbackConfig || {},
  };
  if (panels.version != null) {
    exported.version = panels.version;
  }
  return exported;
}

export function normalizeImportedLayout(raw: any): any {
  if (!isPlainObject(raw)) {
    throw new Error("Layout JSON must be an object");
  }

  // Accept a persisted WebViz blob if someone exported localStorage by hand.
  const source = isPlainObject(raw.panels) && raw.panels.layout !== undefined ? raw.panels : raw;
  if (!isPlainObject(source)) {
    throw new Error("Layout JSON must be an object");
  }

  const next = { ...source };
  if (!isPlainObject(next.savedProps) && isPlainObject(source.configById)) {
    next.savedProps = source.configById;
  }
  if (!isPlainObject(next.globalVariables) && isPlainObject(source.variables)) {
    next.globalVariables = source.variables;
  }
  return next;
}

export function parseLayoutJsonText(text: string): any {
  const trimmed = (text || "").trim();
  if (!trimmed) {
    throw new Error("Layout JSON is empty");
  }
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    parsed = JSON.parse(atob(trimmed));
  }
  return normalizeImportedLayout(parsed);
}

export function downloadLayoutJson(panels: any, fileName: string = "layout.json") {
  downloadTextFile(JSON.stringify(serializeLayoutForExport(panels), null, 2), fileName);
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Failed to read layout file"));
    reader.readAsText(file);
  });
}

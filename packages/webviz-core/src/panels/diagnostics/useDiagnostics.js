// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { sortedIndexBy } from "lodash";
import * as React from "react";
import { TimeUtil, type Time } from "rosbag";

import {
  type DiagnosticStatusArrayMsg,
  type DiagnosticsById,
  type DiagnosticId,
  computeDiagnosticInfo,
  getDiagnosticId,
  normalizeDiagnosticStatus,
  stampFromDiagnosticMessage,
  trimHardwareId,
} from "./util";
import * as PanelAPI from "webviz-core/src/PanelAPI";
import type { Message } from "webviz-core/src/players/types";
import { deepParse, isBobject } from "webviz-core/src/util/binaryObjects";

export type DiagnosticAutocompleteEntry = {|
  name: ?string, // Null for "combined hardware_id" entries for showing diagnostics with any name.
  hardware_id: string,
  id: DiagnosticId,
  displayName: string,
  sortKey: string,
|};

export type DiagnosticsBuffer = {|
  diagnosticsByNameByTrimmedHardwareId: Map<string, DiagnosticsById>,
  sortedAutocompleteEntries: DiagnosticAutocompleteEntry[],
|};

function parseDiagnosticMessage(message: any): any {
  return isBobject(message) ? deepParse(message) : message;
}

// Returns whether the buffer has been modified
function maybeAddMessageToBuffer(buffer: DiagnosticsBuffer, message: Message): boolean {
  const payload: DiagnosticStatusArrayMsg | any = parseDiagnosticMessage(message.message);
  const statusArray = payload && payload.status;
  if (!statusArray || statusArray.length === 0) {
    return false;
  }

  const stamp = stampFromDiagnosticMessage(payload, message.receiveTime);

  for (const rawStatus of statusArray) {
    const status = normalizeDiagnosticStatus(rawStatus);
    const info = computeDiagnosticInfo(status, stamp, message.receiveTime);
    let newHardwareId = false;
    let newDiagnostic = false;
    const trimmedHardwareId = trimHardwareId(status.hardware_id);
    const hardwareDiagnosticsByName = buffer.diagnosticsByNameByTrimmedHardwareId.get(trimmedHardwareId);
    if (hardwareDiagnosticsByName == null) {
      newHardwareId = true;
      newDiagnostic = true;
      buffer.diagnosticsByNameByTrimmedHardwareId.set(trimmedHardwareId, new Map([[status.name, info]]));
    } else {
      const previousNumberOfDiagnostics = hardwareDiagnosticsByName.size;
      hardwareDiagnosticsByName.set(status.name, info);
      newDiagnostic = hardwareDiagnosticsByName.size > previousNumberOfDiagnostics;
    }

    // add to sortedAutocompleteEntries if we haven't seen this id before
    if (newDiagnostic) {
      const newEntry = {
        hardware_id: status.hardware_id,
        name: status.name,
        id: info.id,
        displayName: info.displayName,
        sortKey: info.displayName.replace(/^\//, "").toLowerCase(),
      };
      const index = sortedIndexBy(buffer.sortedAutocompleteEntries, newEntry, "displayName");
      buffer.sortedAutocompleteEntries.splice(index, 0, newEntry);

      if (newHardwareId) {
        const newHardwareEntry = {
          hardware_id: info.status.hardware_id,
          id: getDiagnosticId(status.hardware_id),
          name: undefined,
          displayName: info.status.hardware_id,
          sortKey: info.status.hardware_id.replace(/^\//, "").toLowerCase(),
        };
        const hardwareIdx = sortedIndexBy(buffer.sortedAutocompleteEntries, newHardwareEntry, "displayName");
        buffer.sortedAutocompleteEntries.splice(hardwareIdx, 0, newHardwareEntry);
      }
    }
  }
  return true;
}

// Exported for tests
export function addMessages(buffer: DiagnosticsBuffer, messages: $ReadOnlyArray<Message>): DiagnosticsBuffer {
  // maybeAddMessageToBuffer mutates the buffer instead of doing an immutable update for performance
  // reasons. There are large numbers of diagnostics messages, and often many diagnostics panels in
  // a layout.
  let modified = false;
  for (const message of messages) {
    modified = maybeAddMessageToBuffer(buffer, message) || modified;
  }
  // We shallow-copy the buffer when it changes to help users know when to rerender.
  return modified ? { ...buffer } : buffer;
}

// Exported for tests
export function defaultDiagnosticsBuffer(): DiagnosticsBuffer {
  return {
    diagnosticsByNameByTrimmedHardwareId: new Map(),
    sortedAutocompleteEntries: [],
  };
}

function messageAtOrBefore(receiveTime: Time, currentTime: Time): boolean {
  return TimeUtil.isLessThan(receiveTime, currentTime) || TimeUtil.areSame(receiveTime, currentTime);
}

// Rebuild the seen-node buffer from every diagnostic message at or before currentTime.
// Seek backfill only includes the latest DiagnosticArray, which can omit a node that
// stopped publishing earlier. The public panel keeps those seen nodes and marks them stale.
export function diagnosticsBufferUpToTime(messages: $ReadOnlyArray<Message>, currentTime: ?Time): DiagnosticsBuffer {
  const eligible = currentTime
    ? messages.filter((message) => messageAtOrBefore(message.receiveTime, currentTime))
    : messages.slice();
  const sorted = eligible.slice().sort((a, b) => TimeUtil.compare(a.receiveTime, b.receiveTime));
  return addMessages(defaultDiagnosticsBuffer(), sorted);
}

function blocksAreComplete(blocks, topic: string): boolean {
  if (!blocks.length) {
    return false;
  }
  return blocks.every((block) => Object.prototype.hasOwnProperty.call(block, topic));
}

export default function useDiagnostics(topic: string, currentTime: ?Time): DiagnosticsBuffer {
  const streamed = PanelAPI.useMessageReducer<DiagnosticsBuffer>({
    topics: [topic],
    restore: defaultDiagnosticsBuffer,
    addMessages,
  });
  const topics = React.useMemo(() => (topic ? [topic] : []), [topic]);
  const blocks = PanelAPI.useBlocksByTopic(topics);

  return React.useMemo(() => {
    if (!topic || !blocksAreComplete(blocks, topic) || !currentTime) {
      return streamed;
    }
    const messages = [];
    for (const block of blocks) {
      for (const item of block[topic] || []) {
        messages.push({
          topic,
          receiveTime: item.receiveTime,
          message: parseDiagnosticMessage(item.message),
        });
      }
    }
    return diagnosticsBufferUpToTime(messages, currentTime);
  }, [blocks, currentTime, streamed, topic]);
}

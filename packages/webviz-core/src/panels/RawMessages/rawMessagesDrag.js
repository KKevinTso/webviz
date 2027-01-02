// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export const RAW_MESSAGES_FIELD_DRAG_TYPE = "application/x-webviz-raw-messages-field";

function isBareIdentifier(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(name);
}

export function appendFieldPath(basePath: string, keyPath: $ReadOnlyArray<string | number>): string {
  const parts = keyPath.slice().reverse();
  let path = basePath || "";
  for (const part of parts) {
    if (typeof part === "number" || (typeof part === "string" && /^[0-9]+$/.test(part) && path.endsWith("]"))) {
      path += `[${part}]`;
    } else if (typeof part === "number" || (typeof part === "string" && /^[0-9]+$/.test(String(part)))) {
      path += `[${part}]`;
    } else if (typeof part === "string") {
      if (isBareIdentifier(part)) {
        path += `.${part}`;
      } else {
        path += `.\`${part.replace(/`/g, "``")}\``;
      }
    }
  }
  return path;
}

export function readDroppedFieldPath(dataTransfer: ?DataTransfer): string {
  if (!dataTransfer) {
    return "";
  }
  return dataTransfer.getData(RAW_MESSAGES_FIELD_DRAG_TYPE) || dataTransfer.getData("text/plain") || "";
}

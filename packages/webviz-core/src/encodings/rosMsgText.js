// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

const MSG_SEPARATOR = "================================================================================";

export function decodeUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(bytes);
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8");
}

export function normalizeRos2MsgDefinition(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("MSG:") || trimmed === MSG_SEPARATOR) {
        return line;
      }
      // Convert ROS 2 bounded types such as string<=10 and uint8[<=4] into ROS 1 equivalents.
      return line
        .replace(/\bstring<=\d+/, "string")
        .replace(/\bwstring<=\d+/, "string")
        .replace(/\bwstring\b/, "string")
        .replace(/\[<=(\d+)\]/, "[]");
    })
    .join("\n");
}

export function concatMsgDefinitions(rootFields: string, nested: Array<{ name: string, fields: string }>): string {
  const parts = [rootFields.trimEnd()];
  for (const entry of nested) {
    parts.push(`${MSG_SEPARATOR}\nMSG: ${entry.name}\n${entry.fields.trimEnd()}`);
  }
  return `${parts.join("\n")}\n`;
}

export { MSG_SEPARATOR };

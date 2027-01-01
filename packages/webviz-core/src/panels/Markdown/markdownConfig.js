// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type MarkdownMode = "static" | "message";

export type MarkdownConfig = {|
  markdown: string,
  renderMode: MarkdownMode,
  messagePath: string,
  fontSize: number,
|};

export const DEFAULT_MARKDOWN_FONT_SIZE = 14;

export const DEFAULT_MARKDOWN_SOURCE = `# Markdown

Edit this source to change the rendered display.

- GitHub flavored Markdown
- Static notes, or Markdown from messages
`;

export const DEFAULT_MARKDOWN_CONFIG: MarkdownConfig = {
  markdown: DEFAULT_MARKDOWN_SOURCE,
  renderMode: "static",
  messagePath: "",
  fontSize: DEFAULT_MARKDOWN_FONT_SIZE,
};

function normalizeMode(value: mixed): MarkdownMode {
  return value === "message" ? "message" : "static";
}

function normalizeFontSize(value: mixed): number {
  const size = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(size) || size <= 0) {
    return DEFAULT_MARKDOWN_FONT_SIZE;
  }
  return size;
}

export function mergeMarkdownConfig(raw: mixed): MarkdownConfig {
  const input = raw && typeof raw === "object" ? raw : {};
  const markdown = typeof input.markdown === "string" ? input.markdown : DEFAULT_MARKDOWN_CONFIG.markdown;
  const messagePath = typeof input.messagePath === "string" ? input.messagePath : "";
  return {
    markdown,
    renderMode: normalizeMode(input.renderMode),
    messagePath,
    fontSize: normalizeFontSize(input.fontSize),
  };
}

export function markdownFromValue(value: mixed): ?string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value == null) {
    return "";
  }
  try {
    return `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
  } catch (_error) {
    return String(value);
  }
}

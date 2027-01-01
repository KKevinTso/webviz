// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { useMemo, useState } from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import helpContent from "./index.help.md";
import { DEFAULT_MARKDOWN_CONFIG, markdownFromValue, mergeMarkdownConfig, type MarkdownConfig } from "./markdownConfig";
import { markdownToHtml } from "./markdownGfm";
import EmptyState from "webviz-core/src/components/EmptyState";
import { evaluateFoxql, foxqlHasTimeSeries } from "webviz-core/src/components/MessagePathSyntax/evaluateFoxql";
import MessagePathInput from "webviz-core/src/components/MessagePathSyntax/MessagePathInput";
import { collectFoxqlTopics, parseFoxql } from "webviz-core/src/components/MessagePathSyntax/parseFoxql";
import parseRosPath from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import { useLatestMessageDataItem } from "webviz-core/src/components/MessagePathSyntax/useLatestMessageDataItem";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import useGlobalVariables from "webviz-core/src/hooks/useGlobalVariables";
import { deepParse, isBobject } from "webviz-core/src/util/binaryObjects";

type Props = {|
  config: MarkdownConfig,
  saveConfig: ($Shape<MarkdownConfig>) => void,
|};

const SPanel = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
`;

const SRoot = styled.div`
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
`;

const SSettings = styled.div`
  width: 260px;
  flex: 0 0 260px;
  overflow: auto;
  background: #1b1b1b;
  border-right: 1px solid #333;
  padding: 8px;
  font-size: 12px;
  color: #ddd;
`;

const SLabel = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;

  input,
  select {
    background: #111;
    color: #eee;
    border: 1px solid #444;
    padding: 4px 6px;
  }
`;

const SMain = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #141414;
`;

const SToolbar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-bottom: 1px solid #333;
  font-size: 12px;
  color: #ddd;
`;

const SButton = styled.button`
  background: #333;
  color: #eee;
  border: 1px solid #555;
  padding: 2px 8px;
  cursor: pointer;
`;

const SSplit = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

const SEditor = styled.textarea`
  flex: 0 0 38%;
  min-height: 96px;
  resize: none;
  border: none;
  border-bottom: 1px solid #333;
  background: #101010;
  color: #eee;
  padding: 10px 12px;
  font-family: Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
`;

const SPreview = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 12px 16px 20px;
  color: #eee;
  line-height: 1.55;

  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    margin: 0.6em 0 0.35em;
    font-weight: 600;
    line-height: 1.25;
  }

  h1 {
    font-size: 1.8em;
  }

  h2 {
    font-size: 1.4em;
  }

  p,
  ul,
  ol,
  blockquote,
  table,
  pre {
    margin: 0 0 0.8em;
  }

  ul,
  ol {
    padding-left: 1.4em;
  }

  blockquote {
    border-left: 3px solid #666;
    padding-left: 10px;
    color: #ccc;
  }

  table {
    border-collapse: collapse;
    width: 100%;
  }

  th,
  td {
    border: 1px solid #444;
    padding: 4px 8px;
    text-align: left;
  }

  th {
    background: #222;
  }

  code {
    font-family: Menlo, Consolas, monospace;
    background: #222;
    padding: 0 4px;
    border-radius: 3px;
  }

  pre {
    background: #111;
    padding: 8px 10px;
    overflow: auto;
  }

  pre code {
    padding: 0;
    background: transparent;
  }

  a {
    color: #8ab4f8;
  }

  img {
    max-width: 100%;
  }

  .contains-task-list {
    list-style: none;
    padding-left: 0.2em;
  }

  .task-list-item input {
    margin-right: 6px;
  }

  .md-footnotes {
    font-size: 0.9em;
    color: #ccc;
  }
`;

const MARKDOWN_PATH_TYPES = [
  "string",
  "json",
  "bool",
  "float32",
  "float64",
  "int8",
  "uint8",
  "int16",
  "uint16",
  "int32",
  "uint32",
  "int64",
  "uint64",
  "array",
  "message",
];

function firstResultValue(items: ?$ReadOnlyArray<{| value: mixed |}>): mixed {
  if (!items || items.length === 0) {
    return undefined;
  }
  const raw = items[0].value;
  return isBobject(raw) ? deepParse(raw) : raw;
}

function MarkdownPanel({ config: rawConfig, saveConfig }: Props) {
  const config = mergeMarkdownConfig(rawConfig);
  const { globalVariables } = useGlobalVariables();
  const [editing, setEditing] = useState(true);
  const path = config.messagePath.trim();
  const parsedFoxql = useMemo(() => (path ? parseFoxql(path) : null), [path]);
  const parsedRos = useMemo(() => (path ? parseRosPath(path) : null), [path]);
  const foxqlTopics = parsedFoxql ? collectFoxqlTopics(parsedFoxql.ast) : [];
  const standalone = Boolean(parsedFoxql && foxqlTopics.length === 0);
  const latestMessage = useLatestMessageDataItem(
    config.renderMode === "message" && path && !standalone ? path : "",
    "bobjects"
  );

  const evaluation = useMemo(() => {
    if (config.renderMode !== "message") {
      return { markdown: config.markdown, error: null };
    }
    if (!path) {
      return { markdown: "", error: "Enter a FoxQL expression" };
    }
    if (!parsedRos && !parsedFoxql) {
      return { markdown: "", error: "Invalid FoxQL expression" };
    }
    if (parsedFoxql && foxqlHasTimeSeries(parsedFoxql.ast)) {
      return { markdown: "", error: "Time-series functions are not supported in the Markdown panel" };
    }
    if (standalone && parsedFoxql) {
      const items = evaluateFoxql(parsedFoxql.ast, {}, globalVariables);
      const value = firstResultValue(items);
      const markdown = markdownFromValue(value);
      if (markdown == null) {
        return { markdown: "", error: "Expression did not produce Markdown text" };
      }
      return { markdown, error: null };
    }
    if (!latestMessage) {
      return { markdown: "", error: `Waiting for ${path}` };
    }
    const queriedData = latestMessage.queriedData;
    if (!queriedData || queriedData.length === 0) {
      return { markdown: "", error: "Expression did not produce Markdown text" };
    }
    const markdown = queriedData
      .map((item) => markdownFromValue(isBobject(item.value) ? deepParse(item.value) : item.value))
      .filter((item) => item != null)
      .join("\n\n");
    return { markdown, error: null };
  }, [config.markdown, config.renderMode, globalVariables, latestMessage, parsedFoxql, parsedRos, path, standalone]);

  const html = useMemo(() => markdownToHtml(evaluation.markdown || ""), [evaluation.markdown]);
  const showEditor = config.renderMode === "static" && editing;

  return (
    <SPanel data-test="markdown-panel">
      <PanelToolbar helpContent={helpContent} />
      <SRoot>
        <SSettings data-test="markdown-settings">
          <SLabel>
            Mode
            <select
              data-test="markdown-mode"
              value={config.renderMode}
              onChange={(event) => saveConfig({ renderMode: event.target.value })}>
              <option value="static">Static Markdown</option>
              <option value="message">Markdown from messages</option>
            </select>
          </SLabel>
          <SLabel>
            Expression
            <div data-test="markdown-expression">
              <MessagePathInput
                path={config.messagePath}
                onChange={(nextPath) => saveConfig({ messagePath: nextPath })}
                validTypes={MARKDOWN_PATH_TYPES}
                placeholder="FoxQL expression"
                hideTimestampWarning
              />
            </div>
          </SLabel>
          <SLabel>
            Font Size
            <input
              data-test="markdown-font-size"
              type="number"
              min="1"
              step="1"
              value={config.fontSize}
              onChange={(event) =>
                saveConfig({ fontSize: Number(event.target.value) || DEFAULT_MARKDOWN_CONFIG.fontSize })
              }
            />
          </SLabel>
        </SSettings>
        <SMain>
          <SToolbar>
            <span data-test="markdown-status">
              {evaluation.error
                ? evaluation.error
                : config.renderMode === "message"
                ? `Markdown from ${path}`
                : "Static Markdown"}
            </span>
            {config.renderMode === "static" ? (
              <SButton type="button" data-test="markdown-toggle-edit" onClick={() => setEditing((value) => !value)}>
                {editing ? "Hide editor" : "Edit"}
              </SButton>
            ) : null}
          </SToolbar>
          <SSplit>
            {showEditor ? (
              <SEditor
                data-test="markdown-editor"
                value={config.markdown}
                placeholder="Enter Markdown"
                onChange={(event) => saveConfig({ markdown: event.target.value })}
              />
            ) : null}
            {evaluation.error && config.renderMode === "message" && !path ? (
              <EmptyState>Enter a FoxQL expression</EmptyState>
            ) : (
              <SPreview
                data-test="markdown-preview"
                data-font-size={String(config.fontSize)}
                data-mode={config.renderMode}
                style={{ fontSize: config.fontSize }}
                dangerouslySetInnerHTML={{ __html: evaluation.error ? `<p>${evaluation.error}</p>` : html }}
              />
            )}
          </SSplit>
        </SMain>
      </SRoot>
    </SPanel>
  );
}

MarkdownPanel.panelType = "Markdown";
MarkdownPanel.defaultConfig = DEFAULT_MARKDOWN_CONFIG;

export default hot(Panel<MarkdownConfig>(MarkdownPanel));

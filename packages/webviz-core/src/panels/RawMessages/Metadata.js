// @flow
//
//  Copyright (c) 2019-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.
import ClipboardOutlineIcon from "@mdi/svg/svg/clipboard-outline.svg";
import SkipNextIcon from "@mdi/svg/svg/skip-next.svg";
import SkipPreviousIcon from "@mdi/svg/svg/skip-previous.svg";
import { cloneDeepWith } from "lodash";
import React, { useCallback } from "react";
import styled from "styled-components";

import { getMessageDocumentationLink } from "./utils";
import Icon from "webviz-core/src/components/Icon";
import type { Message } from "webviz-core/src/players/types";
import { deepParse, isBobject } from "webviz-core/src/util/binaryObjects";
import clipboard from "webviz-core/src/util/clipboard";
import { formatTimeRaw } from "webviz-core/src/util/time";

const SMetadata = styled.div`
  margin-top: 4px;
  font-size: 11px;
  line-height: 1.3;
  color: #aaa;
`;
type Props = {
  data: any,
  diffData: any,
  diff: any,
  datatype: ?string,
  message: Message,
  diffMessage: ?Message,
  steppingEnabled?: boolean,
  simultaneousLabel?: ?string,
  onStepPrevious?: () => void,
  onStepNext?: () => void,
  canStepPrevious?: boolean,
  canStepNext?: boolean,
};

function CopyMessageButton({ text, onClick }) {
  return (
    <a onClick={onClick} href="#" style={{ textDecoration: "none" }} data-test="raw-messages-copy-msg">
      <Icon tooltip="Copy entire message to clipboard" style={{ position: "relative", top: -1 }}>
        <ClipboardOutlineIcon style={{ verticalAlign: "middle" }} />
      </Icon>{" "}
      {text}
    </a>
  );
}

const maybeParseValue = (data) => {
  // Data may be
  //  - A bobject,
  //  - A primitive,
  //  - An array of bobjects or primitives when the message-path algorithm returns an array.
  if (Array.isArray(data)) {
    return data.map((x) => (isBobject(x) ? deepParse(x) : x));
  }
  return isBobject(data) ? deepParse(data) : data;
};

export default function Metadata({
  data,
  diffData,
  diff,
  datatype,
  message,
  diffMessage,
  steppingEnabled,
  simultaneousLabel,
  onStepPrevious,
  onStepNext,
  canStepPrevious,
  canStepNext,
}: Props) {
  const onClickCopy = useCallback(
    (maybeBobject) => (e: SyntheticMouseEvent<HTMLSpanElement>) => {
      e.stopPropagation();
      e.preventDefault();
      const dataToCopy = maybeParseValue(maybeBobject);
      const dataWithoutLargeArrays = cloneDeepWith(dataToCopy, (value) => {
        if (typeof value === "object" && value.buffer) {
          return "<buffer>";
        }
      });
      clipboard.copy(JSON.stringify(dataWithoutLargeArrays, null, 2) || "");
    },
    []
  );
  return (
    <SMetadata data-test="raw-messages-metadata">
      {!diffMessage &&
        (datatype && (
          <a
            data-test="raw-messages-schema-link"
            style={{ color: "inherit" }}
            target="_blank"
            rel="noopener noreferrer"
            href={getMessageDocumentationLink(datatype)}>
            {datatype}
          </a>
        ))}
      {steppingEnabled ? (
        <span data-test="raw-messages-stepping" style={{ marginLeft: 6, marginRight: 6 }}>
          <Icon
            tooltip="Previous message"
            dataTest="raw-messages-step-previous"
            onClick={canStepPrevious ? onStepPrevious : undefined}
            fade={!canStepPrevious}
            style={{ verticalAlign: "middle" }}>
            <SkipPreviousIcon />
          </Icon>
          <Icon
            tooltip="Next message"
            dataTest="raw-messages-step-next"
            onClick={canStepNext ? onStepNext : undefined}
            fade={!canStepNext}
            style={{ verticalAlign: "middle" }}>
            <SkipNextIcon />
          </Icon>
          {simultaneousLabel ? (
            <span data-test="raw-messages-simultaneous-count" style={{ marginLeft: 4 }}>
              {simultaneousLabel}
            </span>
          ) : null}
        </span>
      ) : null}
      {message.receiveTime && `${diffMessage ? " base" : ""} @ ${formatTimeRaw(message.receiveTime)} ROS `}
      <CopyMessageButton onClick={onClickCopy(data)} text="Copy msg" />

      {diffMessage && diffMessage.receiveTime && (
        <>
          <div>
            {`diff @ ${formatTimeRaw(diffMessage.receiveTime)} ROS `}
            <CopyMessageButton onClick={onClickCopy(diffData)} text="Copy msg" />
          </div>
          <CopyMessageButton onClick={onClickCopy(diff)} text="Copy diff of msgs" />
        </>
      )}
    </SMetadata>
  );
}

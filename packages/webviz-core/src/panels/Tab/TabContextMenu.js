// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React, { useEffect } from "react";
import styled from "styled-components";

import { colors } from "webviz-core/src/util/sharedStyleConstants";

const SMenu = styled.div`
  position: fixed;
  z-index: 10000;
  min-width: 140px;
  background: ${colors.DARK4};
  border: 1px solid ${colors.DARK6};
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
  padding: 4px 0;
`;

const SItem = styled.button`
  display: block;
  width: 100%;
  background: transparent;
  border: 0;
  color: ${colors.TEXTL1};
  text-align: left;
  padding: 6px 12px;
  cursor: pointer;
  font-size: 12px;

  &:hover {
    background: ${colors.DARK5};
  }

  &:disabled {
    opacity: 0.4;
    cursor: default;
  }
`;

export type TabContextMenuState = {|
  x: number,
  y: number,
  tabIndex: ?number,
|};

type Props = {|
  menu: TabContextMenuState,
  canPaste: boolean,
  onDuplicate: () => void,
  onCopy: () => void,
  onPaste: () => void,
  onClose: () => void,
|};

export function TabContextMenu({ menu, canPaste, onDuplicate, onCopy, onPaste, onClose }: Props) {
  useEffect(() => {
    const close = () => onClose();
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
    };
  }, [onClose]);

  return (
    <SMenu
      data-test="tab-context-menu"
      style={{ left: menu.x, top: menu.y }}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}>
      {menu.tabIndex != null && (
        <>
          <SItem
            type="button"
            data-test="tab-duplicate"
            onClick={() => {
              onDuplicate();
              onClose();
            }}>
            Duplicate tab
          </SItem>
          <SItem
            type="button"
            data-test="tab-copy"
            onClick={() => {
              onCopy();
              onClose();
            }}>
            Copy tab
          </SItem>
        </>
      )}
      <SItem
        type="button"
        data-test="tab-paste"
        disabled={!canPaste}
        onClick={() => {
          if (canPaste) {
            onPaste();
          }
          onClose();
        }}>
        Paste tab
      </SItem>
    </SMenu>
  );
}

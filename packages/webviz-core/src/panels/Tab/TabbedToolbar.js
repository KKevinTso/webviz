// @flow
//
//  Copyright (c) 2019-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import PlusIcon from "@mdi/svg/svg/plus.svg";
import React, { useCallback, useContext, useEffect, useState } from "react";
import { type DropTargetMonitor, useDrop } from "react-dnd";
import { useDispatch, useSelector } from "react-redux";
import styled from "styled-components";

import { duplicateTab, moveTab, pasteTab, type MoveTabPayload } from "webviz-core/src/actions/panels";
import Icon from "webviz-core/src/components/Icon";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import { DraggableToolbarTab } from "webviz-core/src/panels/Tab/DraggableToolbarTab";
import helpContent from "webviz-core/src/panels/Tab/index.help.md";
import {
  readRememberedTab,
  readTabFromSystemClipboard,
  serializeTabFromPanel,
  writeTabToSystemClipboard,
} from "webviz-core/src/panels/Tab/tabClipboard";
import { TabContextMenu, type TabContextMenuState } from "webviz-core/src/panels/Tab/TabContextMenu";
import { isTabCopyModifierHeld } from "webviz-core/src/panels/Tab/tabCopyModifier";
import {
  type DraggingTabItem,
  TAB_DRAG_TYPE,
  type TabActions,
  TabDndContext,
} from "webviz-core/src/panels/Tab/TabDndContext";
import type { State } from "webviz-core/src/reducers";
import type { TabConfig } from "webviz-core/src/types/layouts";
import { colors } from "webviz-core/src/util/sharedStyleConstants";

const STabbedToolbar = styled.div`
  flex: 0 0;
  display: flex;
  position: relative;
  flex-direction: column;

  &:after {
    border: 2px solid ${({ highlight }) => (highlight ? colors.DARK5 : "transparent")};
    content: "";
    height: 100%;
    left: 0;
    pointer-events: none;
    position: absolute;
    top: 0;
    width: 100%;
    z-index: 1;
  }
`;
const STabs = styled.div`
  flex: 1 1;
  display: flex;
  align-items: flex-end;
  overflow-x: auto;
  overflow-y: hidden;
`;

type Props = {|
  panelId: string,
  actions: TabActions,
  tabs: TabConfig[],
  activeTabIdx: number,
  setDraggingTabState: ({ isOver: boolean, item: ?DraggingTabItem }) => void,
|};

export function TabbedToolbar(props: Props) {
  const { panelId, actions, tabs, activeTabIdx, setDraggingTabState } = props;

  const dispatch = useDispatch();
  const savedProps = useSelector((state: State) => state.persistedState.panels.savedProps);
  const userNodes = useSelector((state: State) => state.persistedState.panels.userNodes);
  const { preventTabDrop } = useContext(TabDndContext);
  const [menu, setMenu] = useState<?TabContextMenuState>(null);
  const [canPaste, setCanPaste] = useState<boolean>(!!readRememberedTab());

  const [{ isOver, item }, dropRef] = useDrop({
    accept: TAB_DRAG_TYPE,
    collect: (monitor) => ({
      item: monitor.getItem(),
      isOver: monitor.isOver(),
    }),
    canDrop: () => !preventTabDrop,
    drop: (sourceItem: DraggingTabItem, monitor: DropTargetMonitor) => {
      // Drop was already handled by DraggableToolTab, ignore here
      if (monitor.didDrop()) {
        return;
      }
      const source = {
        panelId: sourceItem.panelId,
        tabIndex: sourceItem.tabIndex,
      };
      const target = { panelId };
      const copy = !!(sourceItem.copy || isTabCopyModifierHeld());
      dispatch(moveTab(({ source, target, copy }: MoveTabPayload)));
    },
  });
  useEffect(() => {
    setDraggingTabState({ item, isOver });
  }, [item, isOver, setDraggingTabState]);

  const openMenu = useCallback((event, tabIndex) => {
    setMenu({ x: event.clientX, y: event.clientY, tabIndex });
    readTabFromSystemClipboard().then((payload) => setCanPaste(!!payload));
  }, []);

  const onBarContextMenu = useCallback((event) => {
    event.preventDefault();
    openMenu(event, null);
  }, [openMenu]);

  const onDuplicate = useCallback(() => {
    if (menu && menu.tabIndex != null) {
      dispatch(duplicateTab({ panelId, tabIndex: menu.tabIndex }));
    }
  }, [dispatch, menu, panelId]);

  const onCopy = useCallback(() => {
    if (!menu || menu.tabIndex == null) {
      return;
    }
    const payload = serializeTabFromPanel({
      panelId,
      tabIndex: menu.tabIndex,
      savedProps,
      userNodes,
    });
    if (payload) {
      writeTabToSystemClipboard(payload);
      setCanPaste(true);
    }
  }, [menu, panelId, savedProps, userNodes]);

  const onPaste = useCallback(() => {
    readTabFromSystemClipboard().then((clipboard) => {
      if (!clipboard) {
        return;
      }
      dispatch(
        pasteTab({
          panelId,
          tabIndex: menu && menu.tabIndex != null ? menu.tabIndex : undefined,
          clipboard,
        })
      );
    });
  }, [dispatch, menu, panelId]);

  return (
    <STabbedToolbar highlight={isOver}>
      <PanelToolbar helpContent={helpContent} showHiddenControlsOnHover>
        <STabs ref={dropRef} data-test="toolbar-droppable" onContextMenu={onBarContextMenu}>
          <Icon
            small
            fade
            dataTest="add-tab"
            tooltip="Add tab"
            style={{
              flexShrink: 0,
              margin: "0 8px",
              transition: "opacity 0.2s",
            }}
            onClick={actions.addTab}>
            <PlusIcon onMouseDown={(e) => e.preventDefault()} />
          </Icon>
          {tabs.map((tab, i) => (
            <DraggableToolbarTab
              isActive={activeTabIdx === i}
              key={`${tab.title}-${i}`}
              panelId={panelId}
              setDraggingTabState={setDraggingTabState}
              actions={actions}
              tabCount={tabs.length}
              tabIndex={i}
              tabTitle={tab.title}
              onTabContextMenu={openMenu}
            />
          ))}
        </STabs>
      </PanelToolbar>
      {menu && (
        <TabContextMenu
          menu={menu}
          canPaste={canPaste}
          onDuplicate={onDuplicate}
          onCopy={onCopy}
          onPaste={onPaste}
          onClose={() => setMenu(null)}
        />
      )}
    </STabbedToolbar>
  );
}

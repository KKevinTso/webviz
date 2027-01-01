// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.
import CodeJsonIcon from "@mdi/svg/svg/code-json.svg";
import DownloadIcon from "@mdi/svg/svg/download.svg";
import UploadIcon from "@mdi/svg/svg/upload.svg";
import React, { useCallback, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";

import { loadLayout } from "webviz-core/src/actions/panels";
import LayoutIcon from "webviz-core/src/assets/layout.svg";
import ChildToggle from "webviz-core/src/components/ChildToggle";
import Flex from "webviz-core/src/components/Flex";
import { WrappedIcon } from "webviz-core/src/components/Icon";
import { openLayoutModal } from "webviz-core/src/components/LayoutModal";
import Menu, { Item } from "webviz-core/src/components/Menu";
import type { State } from "webviz-core/src/reducers";
import { ClearBagCacheMenuItem } from "webviz-core/src/util/indexeddb/clearIndexedDb";
import { downloadLayoutJson, parseLayoutJsonText, readFileAsText } from "webviz-core/src/util/layout/layoutJson";
import sendNotification from "webviz-core/src/util/sendNotification";

export default function LayoutMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const fileInputRef = useRef<?HTMLInputElement>(null);
  const dispatch = useDispatch();
  const panels = useSelector((state: State) => state.persistedState.panels);

  const onExportLayout = useCallback(() => {
    setIsOpen(false);
    downloadLayoutJson(panels);
  }, [panels]);

  const onImportFileClick = useCallback(() => {
    setIsOpen(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  }, []);

  const onImportFileSelected = useCallback(async (event: SyntheticInputEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files && event.currentTarget.files[0];
    if (!file) {
      return;
    }
    try {
      const text = await readFileAsText(file);
      dispatch(loadLayout(parseLayoutJsonText(text)));
    } catch (err) {
      sendNotification("Failed to import layout", err, "user", "error");
    }
  }, [dispatch]);

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: "none" }}
        onChange={onImportFileSelected}
        data-test="layout-import-file-input"
      />
      <ChildToggle position="below" onToggle={() => setIsOpen(!isOpen)} isOpen={isOpen}>
        <Flex>
          <span data-test="layout-menu">
            <WrappedIcon medium fade active={isOpen} tooltip="Layouts">
              <LayoutIcon />
            </WrappedIcon>
          </span>
        </Flex>
        <Menu>
          <Item
            icon={<CodeJsonIcon />}
            dataTest="layout-import-export"
            onClick={() => {
              setIsOpen(false);
              openLayoutModal();
            }}>
            Import/export layout
          </Item>
          <Item icon={<UploadIcon />} dataTest="layout-import-file" onClick={onImportFileClick}>
            Import from file...
          </Item>
          <Item icon={<DownloadIcon />} dataTest="layout-export" onClick={onExportLayout}>
            Export layout...
          </Item>
          <ClearBagCacheMenuItem />
        </Menu>
      </ChildToggle>
    </>
  );
}

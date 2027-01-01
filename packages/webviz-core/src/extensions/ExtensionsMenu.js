// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import PuzzleIcon from "@mdi/svg/svg/puzzle.svg";
import * as React from "react";

import Button from "webviz-core/src/components/Button";
import Flex from "webviz-core/src/components/Flex";
import Modal, { Title } from "webviz-core/src/components/Modal";
import { RenderToBodyPortal } from "webviz-core/src/components/renderToBody";
import {
  ensureExtensionsLoaded,
  getInstalledExtensions,
  installFoxeFile,
  subscribeExtensionRegistry,
  uninstallExtension,
} from "webviz-core/src/extensions/registry";
import sendNotification from "webviz-core/src/util/sendNotification";

type Props = {|
  isOpen: boolean,
  onRequestClose: () => void,
|};

export default function ExtensionsMenu({ isOpen, onRequestClose }: Props) {
  const [extensions, setExtensions] = React.useState(getInstalledExtensions());
  const fileInputRef = React.useRef<?HTMLInputElement>(null);

  React.useEffect(() => {
    ensureExtensionsLoaded().then(() => setExtensions(getInstalledExtensions().slice()));
    return subscribeExtensionRegistry(() => {
      setExtensions(getInstalledExtensions().slice());
    });
  }, []);

  const onInstallFiles = React.useCallback(async (files: ?FileList) => {
    if (!files || files.length === 0) {
      return;
    }
    for (const file of files) {
      try {
        await installFoxeFile(file);
      } catch (error) {
        sendNotification("Cannot install extension", error.stack || String(error), "user", "error");
      }
    }
  }, []);

  if (!isOpen) {
    return null;
  }

  return (
    <RenderToBodyPortal>
      <Modal onRequestClose={onRequestClose}>
        <Title>Extensions</Title>
        <Flex col style={{ padding: 16, minWidth: 420, maxWidth: 560 }}>
          <p style={{ marginTop: 0, opacity: 0.8 }}>
            Install a local .foxe package. Organization marketplaces and the desktop-only public registry are not
            available here.
          </p>
          <div style={{ marginBottom: 12 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".foxe,application/zip"
              style={{ display: "none" }}
              data-test="extensions-file-input"
              onChange={(event) => {
                onInstallFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <Button dataTest="extensions-install" onClick={() => fileInputRef.current && fileInputRef.current.click()}>
              Install local extension
            </Button>
          </div>
          {extensions.length === 0 ? (
            <div data-test="extensions-empty">No local extensions installed.</div>
          ) : (
            extensions.map((extension) => (
              <Flex
                key={extension.id}
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 0",
                  borderTop: "1px solid rgba(255,255,255,0.1)",
                }}
                data-test={`extension-row ${extension.name}`}>
                <div>
                  <div>
                    {extension.name} {extension.version}
                  </div>
                  <div style={{ opacity: 0.7, fontSize: 12 }}>
                    {extension.publisher}
                    {extension.panels.length ? ` · panels: ${extension.panels.join(", ")}` : ""}
                    {extension.error ? ` · ${extension.error}` : ""}
                  </div>
                </div>
                <Button
                  dataTest={`extensions-uninstall ${extension.name}`}
                  onClick={() => uninstallExtension(extension.id)}>
                  Uninstall
                </Button>
              </Flex>
            ))
          )}
        </Flex>
      </Modal>
    </RenderToBodyPortal>
  );
}

export function ExtensionsMenuIcon() {
  return <PuzzleIcon />;
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import React from "react";
import ReactDOM from "react-dom";

export type ExtensionActivate = (extensionContext: any) => void | Promise<void>;

function foxgloveExtensionRuntime() {
  // Public @foxglove/extension is a types-only package. Bundles may still
  // require the module name because the packager marks it as external.
  return {};
}

function makeRequire() {
  return (specifier: string) => {
    if (specifier === "@foxglove/extension" || specifier === "@foxglove/extension/experimental") {
      return foxgloveExtensionRuntime();
    }
    if (specifier === "react") {
      return React;
    }
    if (specifier === "react-dom") {
      return ReactDOM;
    }
    throw new Error(`Extension require("${specifier}") is not available in this host`);
  };
}

function activateFromExports(exported: any): ?ExtensionActivate {
  if (!exported) {
    return null;
  }
  if (typeof exported.activate === "function") {
    return exported.activate.bind(exported);
  }
  if (exported.default && typeof exported.default.activate === "function") {
    return exported.default.activate.bind(exported.default);
  }
  if (typeof exported.default === "function") {
    return exported.default;
  }
  return null;
}

export function loadActivateFunction(sourceCode: string): ExtensionActivate {
  const module = { exports: {} };
  const requireFn = makeRequire();
  // Public create-foxglove-extension emits a CommonJS bundle that assigns
  // module.exports. Evaluating it here is the local install path for .foxe.
  // eslint-disable-next-line no-new-func
  const runner = new Function("module", "exports", "require", `${sourceCode}\n//# sourceURL=foxglove-extension.js`);
  runner(module, module.exports, requireFn);
  const activate = activateFromExports(module.exports);
  if (!activate) {
    throw new Error("Extension entrypoint must export an activate function");
  }
  return activate;
}

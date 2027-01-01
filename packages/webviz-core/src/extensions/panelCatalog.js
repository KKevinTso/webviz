// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { getRegisteredPanels } from "webviz-core/src/extensions/registry";

let cachedComponents: { [panelType: string]: any } = {};
let cachedGeneration = -1;

export function resetExtensionPanelCache() {
  cachedComponents = {};
  cachedGeneration = -1;
}

export function getExtensionPanelListItems(): Array<{ title: string, component: any }> {
  // Lazy require avoids a cycle: ExtensionPanel -> PanelList -> panelCatalog.
  const { createExtensionPanelComponent } = require("webviz-core/src/extensions/ExtensionPanel");
  const { getExtensionRegistryGeneration } = require("webviz-core/src/extensions/registry");
  const generation = getExtensionRegistryGeneration();
  if (generation !== cachedGeneration) {
    cachedComponents = {};
    cachedGeneration = generation;
  }
  return getRegisteredPanels().map((panel) => {
    if (!cachedComponents[panel.panelType]) {
      cachedComponents[panel.panelType] = createExtensionPanelComponent(panel);
    }
    return { title: panel.name, component: cachedComponents[panel.panelType] };
  });
}

export function getExtensionPanelComponent(panelType: string): any {
  const items = getExtensionPanelListItems();
  const match = items.find((item) => item.component.panelType === panelType);
  return match ? match.component : undefined;
}

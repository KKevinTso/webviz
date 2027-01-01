// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.
import { cloneDeep } from "lodash";

// User scripts now follow the public form: TypeScript, `inputs`, `output`, and a
// default `script` function that publishes a new topic. Historical Node
// Playground layouts stored the same `userNodes` map and published under
// `/webviz_node/`. This migration leaves `userNodes` unchanged so those layouts
// keep loading. `/webviz_node/` outputs remain valid for a compatibility window.
// New scripts may publish other topic names, including `/user_script/`.
function keepLegacyWebvizNodeScriptOutputs(originalPanelsState: any): any {
  if (!originalPanelsState.userNodes) {
    return originalPanelsState;
  }
  const panelsState = cloneDeep(originalPanelsState);
  panelsState.userNodes = panelsState.userNodes || {};
  return panelsState;
}

export default keepLegacyWebvizNodeScriptOutputs;

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

let copyModifierHeld = false;

function updateFromEvent(event: KeyboardEvent | MouseEvent) {
  copyModifierHeld = !!(event.altKey || event.metaKey);
}

if (typeof window !== "undefined") {
  window.addEventListener("keydown", updateFromEvent, true);
  window.addEventListener("keyup", updateFromEvent, true);
  window.addEventListener("mousedown", updateFromEvent, true);
  window.addEventListener("dragstart", updateFromEvent, true);
}

export function isTabCopyModifierHeld(): boolean {
  return copyModifierHeld;
}

export function setTabCopyModifierHeld(held: boolean) {
  copyModifierHeld = held;
}

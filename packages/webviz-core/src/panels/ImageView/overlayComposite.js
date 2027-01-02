// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export function compositeOverlay(
  base: ImageData,
  overlay: ImageData,
  options: {| opacity?: number, blendMode?: string |}
): ImageData {
  const output = new ImageData(base.width, base.height);
  const opacity = options.opacity == null ? 1 : Math.max(0, Math.min(1, options.opacity));
  const add = options.blendMode === "add";
  for (let i = 0; i < output.data.length; i += 4) {
    const overlayAlpha = (overlay.data[i + 3] / 255) * opacity;
    if (add) {
      output.data[i] = Math.min(255, base.data[i] + overlay.data[i] * overlayAlpha);
      output.data[i + 1] = Math.min(255, base.data[i + 1] + overlay.data[i + 1] * overlayAlpha);
      output.data[i + 2] = Math.min(255, base.data[i + 2] + overlay.data[i + 2] * overlayAlpha);
      output.data[i + 3] = base.data[i + 3];
    } else {
      const inv = 1 - overlayAlpha;
      output.data[i] = overlay.data[i] * overlayAlpha + base.data[i] * inv;
      output.data[i + 1] = overlay.data[i + 1] * overlayAlpha + base.data[i + 1] * inv;
      output.data[i + 2] = overlay.data[i + 2] * overlayAlpha + base.data[i + 2] * inv;
      output.data[i + 3] = Math.min(255, base.data[i + 3] + overlay.data[i + 3] * opacity);
    }
  }
  return output;
}

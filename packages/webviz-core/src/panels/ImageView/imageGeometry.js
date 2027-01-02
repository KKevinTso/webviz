// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type Orientation = {|
  flipHorizontal?: boolean,
  flipVertical?: boolean,
  rotation?: number,
|};

export function orientedSize(width: number, height: number, rotation: number = 0): {| width: number, height: number |} {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

export function applyOrientationToImageData(imageData: ImageData, orientation: Orientation): ImageData {
  const rotation = orientation.rotation || 0;
  const flipH = !!orientation.flipHorizontal;
  const flipV = !!orientation.flipVertical;
  if (!rotation && !flipH && !flipV) {
    return imageData;
  }
  const srcW = imageData.width;
  const srcH = imageData.height;
  const rotated = orientedSize(srcW, srcH, rotation);
  const output = new ImageData(rotated.width, rotated.height);
  const src = imageData.data;
  const dst = output.data;
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      let rx = x;
      let ry = y;
      if (rotation === 90) {
        rx = srcH - 1 - y;
        ry = x;
      } else if (rotation === 180) {
        rx = srcW - 1 - x;
        ry = srcH - 1 - y;
      } else if (rotation === 270) {
        rx = y;
        ry = srcW - 1 - x;
      }
      if (flipH) {
        rx = rotated.width - 1 - rx;
      }
      if (flipV) {
        ry = rotated.height - 1 - ry;
      }
      const srcIndex = (y * srcW + x) * 4;
      const dstIndex = (ry * rotated.width + rx) * 4;
      dst[dstIndex] = src[srcIndex];
      dst[dstIndex + 1] = src[srcIndex + 1];
      dst[dstIndex + 2] = src[srcIndex + 2];
      dst[dstIndex + 3] = src[srcIndex + 3];
    }
  }
  return output;
}

export function mapDisplayPointToSource(
  x: number,
  y: number,
  sourceWidth: number,
  sourceHeight: number,
  orientation: Orientation
): {| x: number, y: number |} {
  const rotation = orientation.rotation || 0;
  const flipH = !!orientation.flipHorizontal;
  const flipV = !!orientation.flipVertical;
  const rotated = orientedSize(sourceWidth, sourceHeight, rotation);
  let rx = x;
  let ry = y;
  if (flipH) {
    rx = rotated.width - 1 - rx;
  }
  if (flipV) {
    ry = rotated.height - 1 - ry;
  }
  if (rotation === 90) {
    return { x: ry, y: sourceHeight - 1 - rx };
  }
  if (rotation === 180) {
    return { x: sourceWidth - 1 - rx, y: sourceHeight - 1 - ry };
  }
  if (rotation === 270) {
    return { x: sourceWidth - 1 - ry, y: rx };
  }
  return { x: rx, y: ry };
}

export function overlayMatchError({
  overlayFrame,
  baseFrame,
  overlayWidth,
  overlayHeight,
  baseWidth,
  baseHeight,
  rotation,
}: {
  overlayFrame: string,
  baseFrame: string,
  overlayWidth: number,
  overlayHeight: number,
  baseWidth: number,
  baseHeight: number,
  rotation: number,
}): ?string {
  if (overlayFrame && baseFrame && overlayFrame !== baseFrame) {
    return `Overlay frame_id "${overlayFrame}" does not match base image frame_id "${baseFrame}"`;
  }
  const oriented = orientedSize(overlayWidth, overlayHeight, rotation || 0);
  if (oriented.width !== baseWidth || oriented.height !== baseHeight) {
    return `Overlay size ${oriented.width}x${oriented.height} does not match base image ${baseWidth}x${baseHeight}`;
  }
  return null;
}

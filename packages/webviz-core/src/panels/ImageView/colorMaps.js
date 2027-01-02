// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Public Google Turbo polynomial approximation.
function turboChannel(x: number, coeffs: number[]): number {
  let value = 0;
  let power = 1;
  for (let i = 0; i < coeffs.length; i++) {
    value += coeffs[i] * power;
    power *= x;
  }
  return Math.max(0, Math.min(255, Math.round(value * 255)));
}

export function turboColor(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  return [
    turboChannel(x, [0.13572138, 4.6153926, -42.66032258, 132.13108234, -152.94239396, 59.28637943]),
    turboChannel(x, [0.09140261, 2.19418839, 4.84296658, -14.18503333, 4.27729857, 2.82956604]),
    turboChannel(x, [0.1066733, 12.64194608, -60.58204836, 110.36276771, -89.90310912, 27.34824973]),
  ];
}

export function rainbowColor(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  const hue = (1 - x) * 240;
  const sector = Math.floor(hue / 60);
  const frac = hue / 60 - sector;
  const q = 1 - frac;
  let r = 0;
  let g = 0;
  let b = 0;
  switch (sector) {
    case 0:
      r = 1;
      g = frac;
      break;
    case 1:
      r = q;
      g = 1;
      break;
    case 2:
      g = 1;
      b = frac;
      break;
    case 3:
      g = q;
      b = 1;
      break;
    default:
      r = frac;
      b = 1;
      break;
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function parseHexColor(color: string): [number, number, number] {
  const hex = String(color || "")
    .replace("#", "")
    .trim();
  if (hex.length === 3) {
    return [parseInt(hex[0] + hex[0], 16), parseInt(hex[1] + hex[1], 16), parseInt(hex[2] + hex[2], 16)];
  }
  if (hex.length >= 6) {
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  return [0, 0, 0];
}

export function gradientColor(t: number, start: string, end: string): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  const a = parseHexColor(start);
  const b = parseHexColor(end);
  return [
    Math.round(a[0] + (b[0] - a[0]) * x),
    Math.round(a[1] + (b[1] - a[1]) * x),
    Math.round(a[2] + (b[2] - a[2]) * x),
  ];
}

export function scaleValue(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return NaN;
  }
  if (max === min) {
    return value <= min ? 0 : 1;
  }
  return (value - min) / (max - min);
}

export function colorizeNormalized(
  t: number,
  mode: string,
  colorMap: string,
  gradientStart: string,
  gradientEnd: string
): [number, number, number] {
  if (!Number.isFinite(t)) {
    return [0, 0, 0];
  }
  const clamped = Math.max(0, Math.min(1, t));
  if (mode === "colormap") {
    return colorMap === "rainbow" ? rainbowColor(clamped) : turboColor(clamped);
  }
  if (mode === "gradient") {
    return gradientColor(clamped, gradientStart, gradientEnd);
  }
  const gray = Math.round(clamped * 255);
  return [gray, gray, gray];
}

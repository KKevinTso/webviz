// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type GaugeStyle = "dial" | "bar";
export type GaugeColorMode = "colormap" | "gradient";
export type GaugeColorMap = "red-yellow-green" | "rainbow" | "turbo";

export type GaugeConfig = {|
  path: string,
  style: GaugeStyle,
  min: number,
  max: number,
  showTicks: boolean,
  tickInterval: number,
  colorMode: GaugeColorMode,
  colorMap: GaugeColorMap,
  gradient: [string, string],
  reverse: boolean,
  reverseDirection: boolean,
  origin: ?number,
  mirrorColorAtOrigin: boolean,
|};

export const DEFAULT_GAUGE_CONFIG: GaugeConfig = {
  path: "",
  style: "dial",
  min: 0,
  max: 100,
  showTicks: false,
  tickInterval: 0.1,
  colorMode: "colormap",
  colorMap: "red-yellow-green",
  gradient: ["#0000ff", "#ff0000"],
  reverse: false,
  reverseDirection: false,
  origin: null,
  mirrorColorAtOrigin: false,
};

const COLOR_MODES = new Set(["colormap", "gradient"]);
const COLOR_MAPS = new Set(["red-yellow-green", "rainbow", "turbo"]);
const STYLES = new Set(["dial", "bar"]);

function finiteNumber(value: mixed, fallback: number): number {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function hexToRgb(color: string): [number, number, number] {
  const raw = String(color || "").trim();
  const short = /^#([0-9a-fA-F]{3})$/.exec(raw);
  if (short) {
    const [r, g, b] = short[1].split("");
    return [parseInt(r + r, 16), parseInt(g + g, 16), parseInt(b + b, 16)];
  }
  const full = /^#([0-9a-fA-F]{6})$/.exec(raw);
  if (full) {
    return [parseInt(full[1].slice(0, 2), 16), parseInt(full[1].slice(2, 4), 16), parseInt(full[1].slice(4, 6), 16)];
  }
  return [0, 0, 255];
}

function rgbToCss(rgb: [number, number, number]): string {
  return `rgb(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])})`;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > 1) {
    return 1;
  }
  return value;
}

export function mergeGaugeConfig(raw: mixed): GaugeConfig {
  const config = raw && typeof raw === "object" ? raw : {};
  const gradientIn = Array.isArray(config.gradient) ? config.gradient : DEFAULT_GAUGE_CONFIG.gradient;
  const originValue = config.origin;
  const origin =
    originValue == null || originValue === ""
      ? null
      : Number.isFinite(Number(originValue))
      ? Number(originValue)
      : null;
  return {
    path: typeof config.path === "string" ? config.path : DEFAULT_GAUGE_CONFIG.path,
    style: STYLES.has(config.style) ? config.style : DEFAULT_GAUGE_CONFIG.style,
    min: finiteNumber(config.min, DEFAULT_GAUGE_CONFIG.min),
    max: finiteNumber(config.max, DEFAULT_GAUGE_CONFIG.max),
    showTicks: Boolean(config.showTicks),
    tickInterval:
      finiteNumber(config.tickInterval, DEFAULT_GAUGE_CONFIG.tickInterval) > 0
        ? finiteNumber(config.tickInterval, DEFAULT_GAUGE_CONFIG.tickInterval)
        : DEFAULT_GAUGE_CONFIG.tickInterval,
    colorMode: COLOR_MODES.has(config.colorMode) ? config.colorMode : DEFAULT_GAUGE_CONFIG.colorMode,
    colorMap: COLOR_MAPS.has(config.colorMap) ? config.colorMap : DEFAULT_GAUGE_CONFIG.colorMap,
    gradient: [
      typeof gradientIn[0] === "string" ? gradientIn[0] : DEFAULT_GAUGE_CONFIG.gradient[0],
      typeof gradientIn[1] === "string" ? gradientIn[1] : DEFAULT_GAUGE_CONFIG.gradient[1],
    ],
    reverse: Boolean(config.reverse),
    reverseDirection: Boolean(config.reverseDirection),
    origin,
    mirrorColorAtOrigin: Boolean(config.mirrorColorAtOrigin),
  };
}

export function coerceGaugeNumber(value: mixed): ?number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (value != null && typeof value !== "string" && typeof value !== "boolean" && typeof value !== "object") {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }
    if (trimmed === "NaN") {
      return undefined;
    }
    const numeric = Number(trimmed);
    return Number.isFinite(numeric) ? numeric : undefined;
  }
  return undefined;
}

export function formatGaugeValue(value: number): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  return String(value);
}

export function orderedRange(min: number, max: number): {| lo: number, hi: number |} {
  return min <= max ? { lo: min, hi: max } : { lo: max, hi: min };
}

export function resolvedOrigin(config: GaugeConfig): number {
  const { lo, hi } = orderedRange(config.min, config.max);
  if (config.origin == null) {
    return lo;
  }
  if (config.origin < lo) {
    return lo;
  }
  if (config.origin > hi) {
    return hi;
  }
  return config.origin;
}

export function originIsSet(config: GaugeConfig): boolean {
  return config.origin != null && Number.isFinite(config.origin);
}

export function valueFraction(value: number, min: number, max: number): number {
  const { lo, hi } = orderedRange(min, max);
  if (hi === lo) {
    return 0;
  }
  return clamp01((value - lo) / (hi - lo));
}

export function visualFraction(value: number, config: GaugeConfig): number {
  const fraction = valueFraction(value, config.min, config.max);
  return config.reverseDirection ? 1 - fraction : fraction;
}

export function fillFractions(value: number, config: GaugeConfig): {| from: number, to: number |} {
  const origin = resolvedOrigin(config);
  const from = visualFraction(origin, config);
  const to = visualFraction(value, config);
  return from <= to ? { from, to } : { from: to, to: from };
}

export function colorFraction(value: number, config: GaugeConfig): number {
  const { lo, hi } = orderedRange(config.min, config.max);
  let t;
  if (originIsSet(config) && config.mirrorColorAtOrigin) {
    const origin = resolvedOrigin(config);
    const span = Math.max(origin - lo, hi - origin, 0);
    t = span === 0 ? 0 : clamp01(Math.abs(value - origin) / span);
  } else {
    t = valueFraction(value, config.min, config.max);
  }
  return config.reverse ? 1 - t : t;
}

function sampleStops(stops: Array<[number, [number, number, number]]>, t: number): [number, number, number] {
  const clamped = clamp01(t);
  for (let i = 1; i < stops.length; i++) {
    if (clamped <= stops[i][0] || i === stops.length - 1) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      const local = t1 === t0 ? 0 : (clamped - t0) / (t1 - t0);
      return [lerp(c0[0], c1[0], local), lerp(c0[1], c1[1], local), lerp(c0[2], c1[2], local)];
    }
  }
  return stops[stops.length - 1][1];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = v - c;
  let rgb: [number, number, number] = [0, 0, 0];
  if (hue < 60) {
    rgb = [c, x, 0];
  } else if (hue < 120) {
    rgb = [x, c, 0];
  } else if (hue < 180) {
    rgb = [0, c, x];
  } else if (hue < 240) {
    rgb = [0, x, c];
  } else if (hue < 300) {
    rgb = [x, 0, c];
  } else {
    rgb = [c, 0, x];
  }
  return [(rgb[0] + m) * 255, (rgb[1] + m) * 255, (rgb[2] + m) * 255];
}

// Google's published Turbo polynomial approximation.
function turboRgb(t: number): [number, number, number] {
  const x = clamp01(t);
  const r =
    0.13572138 + x * (4.6153926 + x * (-42.66032258 + x * (132.13108234 + x * (-152.94239396 + x * 59.28637943))));
  const g = 0.09140261 + x * (2.19418839 + x * (4.84296658 + x * (-14.18503333 + x * (4.27729857 + x * 2.82956604))));
  const b =
    0.1066733 + x * (12.64194608 + x * (-60.58204836 + x * (110.36276771 + x * (-89.90310912 + x * 27.34824973))));
  return [clamp01(r) * 255, clamp01(g) * 255, clamp01(b) * 255];
}

export function sampleGaugeColor(t: number, config: GaugeConfig): string {
  if (config.colorMode === "gradient") {
    const start = hexToRgb(config.gradient[0]);
    const end = hexToRgb(config.gradient[1]);
    return rgbToCss([lerp(start[0], end[0], t), lerp(start[1], end[1], t), lerp(start[2], end[2], t)]);
  }
  if (config.colorMap === "rainbow") {
    return rgbToCss(hsvToRgb((1 - clamp01(t)) * 270, 1, 1));
  }
  if (config.colorMap === "turbo") {
    return rgbToCss(turboRgb(t));
  }
  return rgbToCss(sampleStops([[0, [220, 40, 40]], [0.5, [230, 200, 40]], [1, [40, 180, 70]]], t));
}

export function gaugeColorForValue(value: number, config: GaugeConfig): string {
  return sampleGaugeColor(colorFraction(value, config), config);
}

export function gaugeTicks(config: GaugeConfig): number[] {
  const { lo, hi } = orderedRange(config.min, config.max);
  const interval = config.tickInterval > 0 ? config.tickInterval : DEFAULT_GAUGE_CONFIG.tickInterval;
  const origin = resolvedOrigin(config);
  const ticks = [];
  const startIndex = Math.ceil((lo - origin) / interval - 1e-9);
  const endIndex = Math.floor((hi - origin) / interval + 1e-9);
  for (let index = startIndex; index <= endIndex; index++) {
    const value = origin + index * interval;
    if (value >= lo - 1e-9 && value <= hi + 1e-9) {
      ticks.push(Number(value.toFixed(10)));
    }
  }
  if (ticks.length === 0) {
    ticks.push(lo, hi);
  }
  return ticks;
}

export function thinTicks(ticks: number[], pixelSpan: number, minPixelGap: number): number[] {
  if (ticks.length <= 1) {
    return ticks;
  }
  const maxMarks = Math.max(2, Math.floor(Math.max(pixelSpan, minPixelGap) / minPixelGap));
  if (ticks.length <= maxMarks) {
    return ticks;
  }
  const stride = Math.ceil((ticks.length - 1) / (maxMarks - 1));
  const thinned = [];
  for (let index = 0; index < ticks.length; index += stride) {
    thinned.push(ticks[index]);
  }
  const last = ticks[ticks.length - 1];
  if (thinned[thinned.length - 1] !== last) {
    thinned.push(last);
  }
  return thinned;
}

export function formatTickLabel(value: number): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 10000 || abs < 0.001)) {
    return value.toExponential(2);
  }
  const rounded = Number(value.toFixed(4));
  return String(rounded);
}

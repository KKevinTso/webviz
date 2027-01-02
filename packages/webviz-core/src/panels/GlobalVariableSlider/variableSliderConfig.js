// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type VariableSliderProps = {|
  min: number,
  max: number,
  step: number,
|};

export type VariableSliderConfig = {|
  sliderProps: VariableSliderProps,
  globalVariableName: string,
|};

export const DEFAULT_VARIABLE_SLIDER_CONFIG: VariableSliderConfig = {
  sliderProps: { min: 0, max: 10, step: 1 },
  globalVariableName: "globalVariable",
};

function finiteNumber(value: mixed, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

function decimalPlaces(value: number): number {
  const text = String(value);
  if (text.includes("e-")) {
    const exponent = Number(text.split("e-")[1]);
    return Number.isFinite(exponent) ? exponent : 0;
  }
  const index = text.indexOf(".");
  return index === -1 ? 0 : text.length - index - 1;
}

function roundTo(value: number, places: number): number {
  const factor = 10 ** Math.min(Math.max(places, 0), 12);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function normalizeVariableName(name: mixed): string {
  if (typeof name !== "string") {
    return "";
  }
  return name.trim().replace(/^\$+/, "");
}

export function mergeVariableSliderConfig(raw: mixed): VariableSliderConfig {
  const source = raw && typeof raw === "object" ? raw : {};
  const rawSlider = source.sliderProps && typeof source.sliderProps === "object" ? source.sliderProps : {};
  const defaults = DEFAULT_VARIABLE_SLIDER_CONFIG.sliderProps;
  let min = finiteNumber(rawSlider.min != null ? rawSlider.min : source.min, defaults.min);
  let max = finiteNumber(rawSlider.max != null ? rawSlider.max : source.max, defaults.max);
  let step = finiteNumber(rawSlider.step != null ? rawSlider.step : source.step, defaults.step);
  if (!(step > 0)) {
    step = defaults.step;
  }
  if (max < min) {
    const swapped = min;
    min = max;
    max = swapped;
  } else if (!(max > min)) {
    max = min + step;
  }
  const hasName = Object.prototype.hasOwnProperty.call(source, "globalVariableName");
  const globalVariableName = hasName
    ? normalizeVariableName(source.globalVariableName)
    : DEFAULT_VARIABLE_SLIDER_CONFIG.globalVariableName;
  return {
    sliderProps: { min, max, step },
    globalVariableName,
  };
}

export function numericVariableValue(raw: mixed, fallback: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

export function snapSliderValue(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  if (!(step > 0)) {
    return clamped;
  }
  const steps = Math.round((clamped - min) / step);
  const snapped = min + steps * step;
  const places = Math.max(decimalPlaces(min), decimalPlaces(step), decimalPlaces(max));
  return Math.min(max, Math.max(min, roundTo(snapped, places)));
}

export function formatSliderValue(value: number): string {
  if (!Number.isFinite(value)) {
    return "";
  }
  return String(value);
}

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  coerceGaugeNumber,
  colorFraction,
  fillFractions,
  gaugeTicks,
  mergeGaugeConfig,
  sampleGaugeColor,
  thinTicks,
  visualFraction,
} from "./gaugeMath";

describe("gaugeMath", () => {
  it("uses documented defaults, including tick interval 0.1 and dial style", () => {
    expect(mergeGaugeConfig({})).toEqual({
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
    });
  });

  it("coerces numeric strings and rejects non-numeric strings", () => {
    expect(coerceGaugeNumber(8.5)).toBe(8.5);
    expect(coerceGaugeNumber(" 12.25 ")).toBe(12.25);
    expect(coerceGaugeNumber("ready")).toBeUndefined();
    expect(coerceGaugeNumber(true)).toBeUndefined();
  });

  it("keeps the first and last tick when thinning labels", () => {
    const ticks = gaugeTicks(mergeGaugeConfig({ min: 0, max: 12, tickInterval: 0.1 }));
    const labels = thinTicks(ticks, 200, 34);
    expect(labels[0]).toBe(0);
    expect(labels[labels.length - 1]).toBe(12);
    expect(labels.length).toBeLessThan(ticks.length);
  });

  it("anchors ticks on the origin and spaces them in value units", () => {
    const config = mergeGaugeConfig({ min: 0, max: 1, tickInterval: 0.25, origin: 0.5 });
    expect(gaugeTicks(config)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it("fills outward from the origin and reverses direction", () => {
    const config = mergeGaugeConfig({ min: 0, max: 10, origin: 4 });
    expect(fillFractions(7, config)).toEqual({ from: 0.4, to: 0.7 });
    expect(fillFractions(1, config)).toEqual({ from: 0.1, to: 0.4 });
    const reversed = mergeGaugeConfig({ min: 0, max: 10, origin: 4, reverseDirection: true });
    expect(visualFraction(0, reversed)).toBe(1);
    expect(visualFraction(10, reversed)).toBe(0);
    expect(fillFractions(7, reversed).from).toBeCloseTo(0.3);
    expect(fillFractions(7, reversed).to).toBeCloseTo(0.6);
  });

  it("mirrors the color ramp at the origin and can reverse colors", () => {
    const mirrored = mergeGaugeConfig({ min: 0, max: 10, origin: 5, mirrorColorAtOrigin: true });
    expect(colorFraction(5, mirrored)).toBe(0);
    expect(colorFraction(0, mirrored)).toBe(1);
    expect(colorFraction(10, mirrored)).toBe(1);
    const reversed = mergeGaugeConfig({ min: 0, max: 10, reverse: true });
    expect(colorFraction(0, reversed)).toBe(1);
    expect(colorFraction(10, reversed)).toBe(0);
  });

  it("samples colormap and custom gradient endpoints", () => {
    const colormap = mergeGaugeConfig({ colorMode: "colormap", colorMap: "red-yellow-green" });
    expect(sampleGaugeColor(0, colormap)).toBe("rgb(220, 40, 40)");
    expect(sampleGaugeColor(1, colormap)).toBe("rgb(40, 180, 70)");
    const gradient = mergeGaugeConfig({ colorMode: "gradient", gradient: ["#000000", "#ffffff"] });
    expect(sampleGaugeColor(0, gradient)).toBe("rgb(0, 0, 0)");
    expect(sampleGaugeColor(1, gradient)).toBe("rgb(255, 255, 255)");
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { drawGauge } from "./gaugeDraw";
import { mergeGaugeConfig } from "./gaugeMath";

function drawnLabels(canvas: HTMLCanvasElement, draw: () => void): string[] {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("missing canvas context");
  }
  const proto = Object.getPrototypeOf(ctx);
  const spy = jest.spyOn(proto, "fillText");
  draw();
  const labels = spy.mock.calls.map((call) => String(call[0]));
  spy.mockRestore();
  return labels;
}

describe("gaugeDraw", () => {
  it("draws labeled Dial ticks when Show ticks is on", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 280;
    const config = mergeGaugeConfig({
      style: "dial",
      min: 0,
      max: 12,
      showTicks: true,
      tickInterval: 2,
    });
    const labels = drawnLabels(canvas, () => drawGauge(canvas, 8.569377899169922, config));
    expect(labels).toEqual(expect.arrayContaining(["0", "2", "4", "6", "8", "10", "12", "8.569377899169922"]));
  });

  it("does not draw Dial tick labels when Show ticks is off", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 280;
    const labels = drawnLabels(canvas, () =>
      drawGauge(
        canvas,
        8.569377899169922,
        mergeGaugeConfig({ style: "dial", min: 0, max: 12, showTicks: false, tickInterval: 2 })
      )
    );
    expect(labels).toContain("8.569377899169922");
    expect(labels).not.toContain("0");
    expect(labels).not.toContain("12");
  });
});

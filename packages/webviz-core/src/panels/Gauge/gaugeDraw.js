// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  fillFractions,
  formatGaugeValue,
  formatTickLabel,
  gaugeColorForValue,
  gaugeTicks,
  thinTicks,
  visualFraction,
  type GaugeConfig,
} from "./gaugeMath";

function dialAngle(fraction: number): number {
  return Math.PI * (1 - fraction);
}

function pointOnDial(cx: number, cy: number, radius: number, fraction: number): {| x: number, y: number |} {
  const angle = dialAngle(fraction);
  return { x: cx + Math.cos(angle) * radius, y: cy - Math.sin(angle) * radius };
}

function drawColoredArc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  width: number,
  from: number,
  to: number,
  config: GaugeConfig,
  value: ?number
) {
  const steps = Math.max(24, Math.round(Math.abs(to - from) * 90));
  ctx.lineCap = "butt";
  ctx.lineWidth = width;
  for (let i = 0; i < steps; i++) {
    const t0 = from + ((to - from) * i) / steps;
    const t1 = from + ((to - from) * (i + 1)) / steps;
    const sampleValue =
      value == null
        ? config.min
        : config.min + (config.max - config.min) * (config.reverseDirection ? 1 - (t0 + t1) / 2 : (t0 + t1) / 2);
    const start = pointOnDial(cx, cy, radius, t0);
    const end = pointOnDial(cx, cy, radius, t1);
    ctx.strokeStyle = value == null ? "#3a3a3a" : gaugeColorForValue(sampleValue, config);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }
}

function visibleTicks(config: GaugeConfig, pixelSpan: number): number[] {
  return thinTicks(gaugeTicks(config), pixelSpan, 8);
}

function labeledTicks(ticks: number[], pixelSpan: number): Set<number> {
  const longest = ticks.reduce((max, tick) => Math.max(max, formatTickLabel(tick).length), 1);
  const gap = Math.max(40, longest * 8 + 12);
  return new Set(thinTicks(ticks, pixelSpan, gap));
}

function drawDialTicks(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  trackWidth: number,
  config: GaugeConfig
) {
  const arcOuter = radius + trackWidth / 2;
  const ticks = visibleTicks(config, Math.PI * arcOuter);
  const labels = labeledTicks(ticks, Math.PI * (arcOuter + 18));
  ctx.strokeStyle = "#d0d0d0";
  ctx.fillStyle = "#ececec";
  ctx.lineWidth = 1.5;
  ctx.font = "12px sans-serif";
  ctx.textBaseline = "middle";
  ticks.forEach((tick) => {
    const fraction = visualFraction(tick, config);
    const labeled = labels.has(tick);
    const inner = pointOnDial(cx, cy, arcOuter + 3, fraction);
    const outer = pointOnDial(cx, cy, arcOuter + (labeled ? 14 : 8), fraction);
    ctx.beginPath();
    ctx.moveTo(inner.x, inner.y);
    ctx.lineTo(outer.x, outer.y);
    ctx.stroke();
    if (labeled) {
      const label = pointOnDial(cx, cy, arcOuter + 30, fraction);
      const text = formatTickLabel(tick);
      if (fraction < 0.08) {
        ctx.textAlign = "left";
      } else if (fraction > 0.92) {
        ctx.textAlign = "right";
      } else {
        ctx.textAlign = "center";
      }
      ctx.fillText(text, label.x, label.y);
    }
  });
}

function drawDial(ctx: CanvasRenderingContext2D, width: number, height: number, value: ?number, config: GaugeConfig) {
  const pad = config.showTicks ? 52 : 16;
  const radius = Math.max(24, Math.min((width - pad * 2) / 2, height - pad - 32));
  const cx = width / 2;
  const cy = Math.min(height - 32, pad + radius);
  const trackWidth = Math.max(10, radius * 0.16);

  drawColoredArc(ctx, cx, cy, radius, trackWidth, 0, 1, config, null);

  if (value != null) {
    const fill = fillFractions(value, config);
    if (fill.to > fill.from) {
      drawColoredArc(ctx, cx, cy, radius, trackWidth, fill.from, fill.to, config, value);
    }
    const needleFraction = visualFraction(value, config);
    const angle = dialAngle(needleFraction);
    ctx.strokeStyle = "#f4f4f4";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * (radius - 4), cy - Math.sin(angle) * (radius - 4));
    ctx.stroke();
    ctx.fillStyle = "#f4f4f4";
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (config.showTicks) {
    drawDialTicks(ctx, cx, cy, radius, trackWidth, config);
  }

  ctx.fillStyle = "#f0f0f0";
  ctx.font = "20px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(value == null ? "—" : formatGaugeValue(value), cx, cy - radius * 0.38);
}

function drawBarTicks(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, config: GaugeConfig) {
  const ticks = visibleTicks(config, width);
  const labels = labeledTicks(ticks, width);
  ctx.strokeStyle = "#d0d0d0";
  ctx.fillStyle = "#ececec";
  ctx.lineWidth = 1.5;
  ctx.font = "12px sans-serif";
  ctx.textBaseline = "top";
  ticks.forEach((tick) => {
    const fraction = visualFraction(tick, config);
    const tickX = x + fraction * width;
    ctx.beginPath();
    ctx.moveTo(tickX, y);
    ctx.lineTo(tickX, y + (labels.has(tick) ? 10 : 6));
    ctx.stroke();
    if (labels.has(tick)) {
      if (fraction < 0.04) {
        ctx.textAlign = "left";
      } else if (fraction > 0.96) {
        ctx.textAlign = "right";
      } else {
        ctx.textAlign = "center";
      }
      ctx.fillText(formatTickLabel(tick), tickX, y + 12);
    }
  });
}

function drawBar(ctx: CanvasRenderingContext2D, width: number, height: number, value: ?number, config: GaugeConfig) {
  const padX = 24;
  const barHeight = Math.max(18, Math.min(36, height * 0.22));
  const barWidth = Math.max(40, width - padX * 2);
  const x = padX;
  const y = Math.max(36, height * 0.38);
  ctx.fillStyle = "#2a2a2a";
  ctx.fillRect(x, y, barWidth, barHeight);

  const steps = Math.max(32, Math.round(barWidth));
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const sampleValue =
      config.min + (config.max - config.min) * (config.reverseDirection ? 1 - (t0 + t1) / 2 : (t0 + t1) / 2);
    ctx.fillStyle = gaugeColorForValue(sampleValue, config);
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x + t0 * barWidth, y, Math.max(1, (t1 - t0) * barWidth), barHeight);
    ctx.globalAlpha = 1;
  }

  if (value != null) {
    const fill = fillFractions(value, config);
    const fillX = x + fill.from * barWidth;
    const fillW = Math.max(1, (fill.to - fill.from) * barWidth);
    ctx.save();
    ctx.beginPath();
    ctx.rect(fillX, y, fillW, barHeight);
    ctx.clip();
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const mid = (t0 + t1) / 2;
      const sampleValue = config.min + (config.max - config.min) * (config.reverseDirection ? 1 - mid : mid);
      ctx.fillStyle = gaugeColorForValue(sampleValue, config);
      ctx.fillRect(x + t0 * barWidth, y, Math.max(1, (t1 - t0) * barWidth), barHeight);
    }
    ctx.restore();

    const needleX = x + visualFraction(value, config) * barWidth;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(needleX - 1, y - 4, 2, barHeight + 8);
  }

  ctx.strokeStyle = "#555";
  ctx.strokeRect(x, y, barWidth, barHeight);

  if (config.showTicks) {
    drawBarTicks(ctx, x, y + barHeight + 2, barWidth, config);
  }

  ctx.fillStyle = "#f0f0f0";
  ctx.font = "20px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(value == null ? "—" : formatGaugeValue(value), width / 2, Math.max(20, y - 18));
}

export function drawGauge(canvas: HTMLCanvasElement, value: ?number, config: GaugeConfig): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#141414";
  ctx.fillRect(0, 0, width, height);
  if (config.style === "bar") {
    drawBar(ctx, width, height, value, config);
    return;
  }
  drawDial(ctx, width, height, value, config);
}

// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Time } from "rosbag";
import stringHash from "string-hash";

import {
  type TimeBasedChartTooltipData,
  type DataPoint,
  type TooltipItem,
} from "webviz-core/src/components/TimeBasedChart/utils";
import { getGlobalHooks } from "webviz-core/src/loadWebviz";
import type { PlotDataByPath } from "webviz-core/src/panels/Plot/PlotChart";
import { positiveModulo } from "webviz-core/src/util";
import { darkColor, lineColors } from "webviz-core/src/util/plotColors";
import type { TimestampMethod } from "webviz-core/src/util/time";
import { subtractTimes, toSec } from "webviz-core/src/util/time";
import { grey } from "webviz-core/src/util/toolsColorScheme";

type StateTransitionPath = { value: string, timestampMethod: TimestampMethod };

export function flattenPlotRanges(ranges: ?$ReadOnlyArray<$ReadOnlyArray<TooltipItem>>): TooltipItem[] {
  if (!ranges) {
    return [];
  }
  const items = [];
  for (const range of ranges) {
    for (const item of range) {
      items.push(item);
    }
  }
  return items;
}

export function buildStateTransitionData(
  paths: StateTransitionPath[],
  itemsByPath: PlotDataByPath,
  startTime: Time,
  endTimeSeconds: ?number
): {|
  data: {| yLabels: string[], datasets: any[] |},
  tooltips: TimeBasedChartTooltipData[],
|} {
  const tooltips = [];
  const data = {
    yLabels: paths.map((_path, pathIndex) => pathIndex.toString()),
    datasets: paths.map(({ value: path, timestampMethod }, pathIndex) => {
      const dataItem = {
        borderWidth: 10,
        colors: [undefined], // First should be undefined to make sure we don't color in the bar before the change.
        data: [],
        fill: false,
        label: pathIndex.toString(),
        key: pathIndex.toString(),
        pointBackgroundColor: [],
        pointBorderColor: "transparent",
        pointHoverRadius: 3,
        pointRadius: 1.25,
        pointStyle: "circle",
        showLine: true,
        datalabels: {
          display: [],
        },
      };
      const baseColors = getGlobalHooks().perPanelHooks().StateTransitions.customStateTransitionColors[path] || [
        grey,
        ...lineColors,
      ];
      let previousValue, previousTimestamp;
      const items = flattenPlotRanges(itemsByPath[path]);
      for (let index = 0; index < items.length; index++) {
        const item = items[index];
        if (item.queriedData.length !== 1) {
          continue;
        }

        const timestamp = timestampMethod === "headerStamp" ? item.headerStamp : item.receiveTime;
        if (!timestamp) {
          continue;
        }

        const { constantName, value } = item.queriedData[0];

        // Skip duplicates.
        if (previousTimestamp && toSec(subtractTimes(previousTimestamp, timestamp)) === 0 && previousValue === value) {
          continue;
        }
        previousTimestamp = timestamp;

        // Skip anything that cannot be cast to a number or is a string.
        if (Number.isNaN(value) && typeof value !== "string") {
          continue;
        }

        if (typeof value !== "number" && typeof value !== "boolean" && typeof value !== "string") {
          continue;
        }

        const valueForColor = typeof value === "string" ? stringHash(value) : Math.round(Number(value));
        const color = baseColors[positiveModulo(valueForColor, Object.values(baseColors).length)];
        // We add all points, colors, tooltips, etc to the *beginning* of the list, not the end. When
        // datalabels overlap we usually care about the later ones (further right). By putting those points
        // first in the list, we prioritize datalabels there when the library does its autoclipping.
        dataItem.pointBackgroundColor.unshift(darkColor(color));
        dataItem.colors.unshift(color);
        const label = constantName ? `${constantName} (${String(value)})` : String(value);
        const x = toSec(subtractTimes(timestamp, startTime));
        const y = pathIndex;
        const tooltip: TimeBasedChartTooltipData = {
          x,
          y,
          item,
          path,
          value,
          constantName,
          startTime,
        };
        tooltips.unshift(tooltip);
        const dataPoint: DataPoint = { x, y };
        const showDatalabel = previousValue === undefined || previousValue !== value;
        // Use "auto" here so that the datalabels library can clip datalabels if they overlap.
        dataItem.datalabels.display.unshift(showDatalabel ? "auto" : undefined);
        if (showDatalabel) {
          dataPoint.label = label;
          dataPoint.labelColor = color;
        }
        dataItem.data.unshift(dataPoint);
        previousValue = value;
      }
      // Hold the last discrete value through the end of the recording so the
      // timeline covers the full visualization range, not only message times.
      if (
        endTimeSeconds != null &&
        dataItem.data.length > 0 &&
        typeof dataItem.data[0].x === "number" &&
        endTimeSeconds > dataItem.data[0].x
      ) {
        dataItem.pointBackgroundColor.unshift(dataItem.pointBackgroundColor[0]);
        dataItem.colors.unshift(dataItem.colors[0]);
        dataItem.datalabels.display.unshift(undefined);
        dataItem.data.unshift({ x: endTimeSeconds, y: pathIndex });
      }
      return dataItem;
    }),
  };

  return { data, tooltips };
}

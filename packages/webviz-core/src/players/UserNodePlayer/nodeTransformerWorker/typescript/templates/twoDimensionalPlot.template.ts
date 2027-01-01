import { Input } from "./types";
import { TwoDimensionalPlot, TwoDimensionalPlotLine } from "./types";

type GlobalVariables = { id: number };

export const inputs = [];
export const output = "/user_script/";

// Populate 'Input' with a parameter to properly type your inputs, e.g. 'Input<"/your_input_topic">'
export default function script(message: Input<"/input/topic">, globalVars: GlobalVariables): TwoDimensionalPlot {
  const lines: TwoDimensionalPlotLine[] = [];
  const points: TwoDimensionalPlotLine[] = [];
  const polygons: TwoDimensionalPlotLine[] = [];

  return {
    lines,
    points,
    polygons,
  };
}

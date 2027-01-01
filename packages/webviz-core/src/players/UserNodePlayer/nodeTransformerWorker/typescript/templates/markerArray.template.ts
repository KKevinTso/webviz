import { Input, Message } from "./types";
import { Marker, MarkerTypes } from "./markers";

type GlobalVariables = { id: number };

export const inputs = [];
export const output = "/user_script/";

// Populate 'Input' with a parameter to properly type your inputs, e.g. 'Input<"/your_input_topic">'
export default function script(
  message: Input<"/input/topic">,
  globalVars: GlobalVariables
): Message<"visualization_msgs/MarkerArray"> {
  const markers: Marker[] = [
    new Marker({
      /* e.g 'type: MarkerTypes.ARROW' */
    }),
  ];
  return {
    markers,
  };
}

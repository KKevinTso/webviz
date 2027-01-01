# User Scripts

User Scripts are layout-local TypeScript transforms. A script reads one or more input topics and publishes a new output topic. The older Node Playground editor is the same panel: historical scripts keep working.

Scripts handle both kinds of data:

- Playback data: messages that arrive for the current frame, used by panels such as Raw Messages.
- Range data: messages across the loaded time range, used by panels such as Plot.

When a range panel uses the output topic, a second instance of the script runs on the full loaded range. Each instance receives messages in log time order. A script runs only when some panel in the layout subscribes to its output topic.

## Getting started

Every script must export three things:

- `inputs`: an array of input topic names.
- `output`: the name of the new output topic.
- `script`: the default-exported function that transforms each input message.

Historical Node Playground scripts may still export a default function with another name, and may still publish under `/webviz_node/`. Layout migration keeps those scripts and topics so old layouts do not break. New scripts should publish a different topic name, for example `/user_script/plus_one`.

```typescript
import { Input, Message } from "./types.ts";

export const inputs = ["/turtle1/pose"];
export const output = "/user_script/plus_one";

export default function script(event: Input<"/turtle1/pose">): { x: number } {
  return { x: event.message.x + 1 };
}
```

You can still import helpers from `"ros"`. `./types.ts` is accepted and treated as `./types`. `Input` is generic: fill it with the input topic name. The input event is read-only.

Third-party packages cannot be imported. Only `"ros"` and local `./` utilities shipped with the editor are allowed.

## Multiple inputs

```typescript
import { Input } from "./types.ts";

export const inputs = ["/rosout", "/tf"];
export const output = "/user_script/echo";

export default function script(event: Input<"/rosout"> | Input<"/tf">): { data: number[] } {
  if (event.topic === "/rosout") {
    // handle /rosout
  } else {
    // handle /tf
  }
  return { data: [] };
}
```

To combine topics, keep values in script-level variables and compare timestamps before publishing.

## Global variables

The script function receives layout variables as its second argument on every call. Do not modify that object.

```typescript
import { Input } from "./types.ts";

type GlobalVariables = { someNumericVar: number };

export const inputs = ["/foo_marker"];
export const output = "/user_script/marker_match";

export default function script(event: Input<"/foo_marker">, globalVars: GlobalVariables): { matches: boolean } {
  return { matches: event.message.id === globalVars.someNumericVar };
}
```

## Debugging

Add a Raw Messages panel on the output topic, then call `log()` to print values in the Logs section. `log()` cannot print functions. Plotting a script output does not show `log()` lines; use Raw Messages for that.

## Skipping output

Return without a value when the script should not publish for that input.

```typescript
export default function script(event: Input<"/state">): { metrics: number } | undefined {
  if (event.message.constant === 3) {
    return;
  }
  return { metrics: 1 };
}
```

## Layout compatibility

Existing layouts that store Node Playground nodes in `userNodes` continue to load. Outputs under `/webviz_node/` stay subscribed and playable. New scripts may use other topic names. See the layout migration that records this compatibility.

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import FoxgloveWebsocketPlayer from "./FoxgloveWebsocketPlayer";
import tick from "webviz-core/shared/tick";
import { deepParse } from "webviz-core/src/util/binaryObjects";

class FakeWebSocket {
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState: number = 0;
  binaryType: string = "blob";
  sent: string[] = [];
  onopen: ?(event: any) => void;
  onmessage: ?(event: any) => void;
  onclose: ?(event: any) => void;
  onerror: ?(event: any) => void;
  url: string;
  protocols: any;

  constructor(url: string, protocols: any) {
    this.url = url;
    this.protocols = protocols;
    FakeWebSocket.instances.push(this);
  }

  send(data: any) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    if (this.onclose) {
      this.onclose({});
    }
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    if (this.onopen) {
      this.onopen({});
    }
  }

  receive(message: any) {
    if (this.onmessage) {
      this.onmessage({ data: JSON.stringify(message) });
    }
  }

  receiveBinary(bytes: Uint8Array) {
    if (this.onmessage) {
      this.onmessage({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    }
  }
}

describe("FoxgloveWebsocketPlayer parameters", () => {
  let originalWebSocket;

  beforeEach(() => {
    FakeWebSocket.instances = [];
    originalWebSocket = window.WebSocket;
    // $FlowFixMe
    window.WebSocket = FakeWebSocket;
  });

  afterEach(() => {
    window.WebSocket = originalWebSocket;
  });

  it("reads and sets parameters on a live server that advertises the capability", async () => {
    const player = new FoxgloveWebsocketPlayer("ws://localhost:8765");
    const states = [];
    player.setListener(async (state) => {
      states.push(state);
    });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive({
      op: "serverInfo",
      name: "test",
      capabilities: ["parameters", "parametersSubscribe"],
    });
    await tick();
    expect(socket.sent.some((item) => item.includes('"op":"getParameters"'))).toBe(true);
    const getRequest = JSON.parse(socket.sent.find((item) => item.includes('"op":"getParameters"')));
    socket.receive({
      op: "parameterValues",
      id: getRequest.id,
      parameters: [{ name: "/turtlesim/background_r", value: 69 }, { name: "/robot_name", value: "turtle1" }],
    });
    await tick();
    const latest = states[states.length - 1];
    expect(latest.capabilities).toContain("parameters");
    expect(latest.activeData.parameters).toEqual([
      { name: "/robot_name", value: "turtle1" },
      { name: "/turtlesim/background_r", value: 69 },
    ]);
    expect(latest.activeData.parametersReady).toBe(true);

    player.setParameters([{ name: "/turtlesim/background_r", value: 12 }]);
    const setRequest = JSON.parse(socket.sent.filter((item) => item.includes('"op":"setParameters"')).pop());
    expect(setRequest.parameters).toEqual([{ name: "/turtlesim/background_r", value: 12 }]);
    socket.receive({
      op: "parameterValues",
      id: setRequest.id,
      parameters: [{ name: "/turtlesim/background_r", value: 12 }],
    });
    await tick();
    const updated = states[states.length - 1];
    expect(updated.activeData.parameters.find((item) => item.name === "/turtlesim/background_r").value).toBe(12);
    player.close();
  });

  it("advertises clientPublish and sends a published message to the server", async () => {
    const player = new FoxgloveWebsocketPlayer("ws://localhost:8765");
    const states = [];
    player.setListener(async (state) => {
      states.push(state);
    });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive({
      op: "serverInfo",
      name: "publish-test",
      capabilities: ["clientPublish"],
      supportedEncodings: ["json"],
    });
    await tick();
    expect(states[states.length - 1].capabilities).toContain("advertise");
    expect(states[states.length - 1].activeData).toBeUndefined();

    socket.receive({
      op: "advertise",
      channels: [
        {
          id: 1,
          topic: "/cmd_vel",
          encoding: "json",
          schemaName: "geometry_msgs/Twist",
          schema: "",
        },
      ],
    });
    await tick();
    expect(states[states.length - 1].activeData.topics.map((topic) => topic.name)).toEqual(["/cmd_vel"]);

    player.setPublishers([{ topic: "/cmd_vel", datatype: "geometry_msgs/Twist" }]);
    const advertise = JSON.parse(
      socket.sent.find((item) => typeof item === "string" && item.includes('"op":"advertise"'))
    );
    expect(advertise.channels[0].topic).toBe("/cmd_vel");
    expect(advertise.channels[0].encoding).toBe("json");

    player.publish({
      topic: "/cmd_vel",
      msg: { linear: { x: 1.5, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0.2 } },
    });
    const sent = socket.sent.find((item) => item instanceof Uint8Array || item instanceof ArrayBuffer);
    expect(sent).toBeTruthy();
    const frame = sent instanceof Uint8Array ? sent : new Uint8Array(sent);
    expect(frame[0]).toBe(0x01);
    const payload = JSON.parse(new TextDecoder().decode(frame.subarray(5)));
    expect(payload.linear.x).toBe(1.5);
    expect(payload.angular.z).toBe(0.2);
    player.close();
  });

  it("keeps nested JSON transform fields when the advertised schema is incomplete", async () => {
    const player = new FoxgloveWebsocketPlayer("ws://localhost:8765");
    const states = [];
    player.setListener(async (state) => {
      states.push(state);
    });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive({
      op: "serverInfo",
      name: "tf-test",
      capabilities: [],
      supportedEncodings: ["json"],
    });
    socket.receive({
      op: "advertise",
      channels: [
        {
          id: 1,
          topic: "/tf",
          encoding: "json",
          schemaName: "tf2_msgs/TFMessage",
          schemaEncoding: "jsonschema",
          schema: JSON.stringify({
            type: "object",
            properties: {
              transforms: {
                type: "array",
                items: { type: "object", properties: { child_frame_id: { type: "string" } } },
              },
            },
          }),
        },
      ],
    });
    await tick();
    const advertisedDatatypes = states[states.length - 1].activeData.datatypes;
    player.setSubscriptions([{ topic: "/tf", format: "bobjects" }]);
    const payload = Buffer.from(
      JSON.stringify({
        transforms: [
          {
            header: { stamp: { sec: 1, nsec: 2 }, frame_id: "world" },
            child_frame_id: "base_link",
            transform: {
              translation: { x: 0, y: 0, z: 0 },
              rotation: { x: 0, y: 0, z: 0, w: 1 },
            },
          },
        ],
      })
    );
    const frame = Buffer.alloc(13 + payload.length);
    frame.writeUInt8(1, 0);
    frame.writeUInt32LE(1, 1);
    frame.writeUInt32LE(1000000000, 5);
    frame.writeUInt32LE(0, 9);
    payload.copy(frame, 13);
    socket.receiveBinary(frame);
    await tick();
    const latest = states[states.length - 1];
    const message = latest.activeData.bobjects[0].message;
    const parsed = deepParse(message);
    expect(parsed.transforms[0].child_frame_id).toBe("base_link");
    expect(parsed.transforms[0].header.frame_id).toBe("world");
    expect(latest.activeData.datatypes).toBe(advertisedDatatypes);
    player.close();
  });

  it("lists advertised services and returns a live service response", async () => {
    const player = new FoxgloveWebsocketPlayer("ws://localhost:8765");
    const states = [];
    player.setListener(async (state) => {
      states.push(state);
    });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive({
      op: "serverInfo",
      name: "service-test",
      capabilities: ["services"],
      supportedEncodings: ["json"],
    });
    socket.receive({
      op: "advertiseServices",
      services: [
        {
          id: 4,
          name: "/add",
          type: "example/Add",
          request: {
            encoding: "json",
            schemaName: "AddRequest",
            schemaEncoding: "jsonschema",
            schema: JSON.stringify({ type: "object", properties: { a: { type: "number" }, b: { type: "number" } } }),
          },
          response: {
            encoding: "json",
            schemaName: "AddResponse",
            schemaEncoding: "jsonschema",
            schema: JSON.stringify({ type: "object", properties: { sum: { type: "number" } } }),
          },
        },
      ],
    });
    await tick();
    expect(states[states.length - 1].capabilities).toContain("callService");

    const pending = player.callService({ service: "/add", payload: { a: 2, b: 3 } });
    const sent = socket.sent.find((item) => item instanceof Uint8Array || item instanceof ArrayBuffer);
    expect(sent).toBeTruthy();
    const frame = sent instanceof Uint8Array ? sent : new Uint8Array(sent);
    expect(frame[0]).toBe(0x02);
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    expect(view.getUint32(1, true)).toBe(4);
    const callId = view.getUint32(5, true);
    const encodingLength = view.getUint32(9, true);
    const requestPayload = JSON.parse(new TextDecoder().decode(frame.subarray(13 + encodingLength)));
    expect(requestPayload).toEqual({ a: 2, b: 3 });

    const encoding = new TextEncoder().encode("json");
    const responsePayload = new TextEncoder().encode(JSON.stringify({ sum: 5, a: 2, b: 3 }));
    const response = new Uint8Array(13 + encoding.byteLength + responsePayload.byteLength);
    response[0] = 0x03;
    const responseView = new DataView(response.buffer);
    responseView.setUint32(1, 4, true);
    responseView.setUint32(5, callId, true);
    responseView.setUint32(9, encoding.byteLength, true);
    response.set(encoding, 13);
    response.set(responsePayload, 13 + encoding.byteLength);
    socket.receiveBinary(response);
    await expect(pending).resolves.toEqual({ sum: 5, a: 2, b: 3 });
    player.close();
  });

  it("subscribes to connection graph updates and applies live topology changes", async () => {
    const player = new FoxgloveWebsocketPlayer("ws://localhost:8765");
    const states = [];
    player.setListener(async (state) => {
      states.push(state);
    });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive({
      op: "serverInfo",
      name: "graph-test",
      capabilities: ["connectionGraph"],
    });
    await tick();
    expect(states[states.length - 1].capabilities).toContain("connectionGraph");
    expect(socket.sent.some((item) => typeof item === "string" && item.includes("subscribeConnectionGraph"))).toBe(
      true
    );

    socket.receive({
      op: "advertise",
      channels: [
        {
          id: 1,
          topic: "/camera",
          encoding: "json",
          schemaName: "camera",
          schema: JSON.stringify({ type: "object", properties: { ok: { type: "boolean" } } }),
          schemaEncoding: "jsonschema",
        },
      ],
    });
    socket.receive({
      op: "connectionGraphUpdate",
      publishedTopics: [{ name: "/camera", publisherIds: ["/camera_driver"] }],
      subscribedTopics: [{ name: "/camera", subscriberIds: ["/perception"] }],
      advertisedServices: [{ name: "/reset", providerIds: ["/perception"] }],
      removedTopics: [],
      removedServices: [],
    });
    await tick();
    let latest = states[states.length - 1];
    expect(latest.activeData.connectionGraphReady).toBe(true);
    expect(latest.activeData.connectionGraph.publishedTopics).toEqual([
      { name: "/camera", publisherIds: ["/camera_driver"] },
    ]);
    expect(latest.activeData.connectionGraph.advertisedServices).toEqual([
      { name: "/reset", providerIds: ["/perception"] },
    ]);

    socket.receive({
      op: "connectionGraphUpdate",
      publishedTopics: [{ name: "/camera", publisherIds: ["/camera_driver", "/logger"] }],
      advertisedServices: [],
      removedServices: ["/reset"],
    });
    await tick();
    latest = states[states.length - 1];
    expect(latest.activeData.connectionGraph.publishedTopics).toEqual([
      { name: "/camera", publisherIds: ["/camera_driver", "/logger"] },
    ]);
    expect(latest.activeData.connectionGraph.advertisedServices).toEqual([]);
    player.close();
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import FoxgloveWebsocketPlayer from "./FoxgloveWebsocketPlayer";
import tick from "webviz-core/shared/tick";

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
    const frame = socket.sent.find((item) => item instanceof Uint8Array);
    expect(frame).toBeTruthy();
    expect(frame[0]).toBe(0x01);
    const payload = JSON.parse(new TextDecoder().decode(frame.subarray(5)));
    expect(payload.linear.x).toBe(1.5);
    expect(payload.angular.z).toBe(0.2);
    player.close();
  });
});

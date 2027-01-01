// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { addMessages, defaultDiagnosticsBuffer, diagnosticsBufferUpToTime } from "./useDiagnostics";
import { computeDiagnosticInfo, type Level, type DiagnosticInfo, LEVELS } from "./util";
import type { Message } from "webviz-core/src/players/types";

const messageAtLevel = (level: Level): Message => ({
  message: {
    status: [
      {
        level,
        name: "MCTM Logger",
        message: "No triggers since launch!",
        hardware_id: "mctm_logger",
        values: [],
      },
    ],
    header: { stamp: { sec: 1547062466, nsec: 1674890 } },
  },
  topic: "/foo",
  receiveTime: { sec: 1547062466, nsec: 1674890 },
});

const diagnosticInfoAtLevel = (level: Level): DiagnosticInfo => {
  const { message } = messageAtLevel(level);
  return computeDiagnosticInfo(message.status[0], message.header.stamp, {
    sec: 1547062466,
    nsec: 1674890,
  });
};

describe("addMessages", () => {
  it("adds a message at the right warning level", () => {
    const message = messageAtLevel(LEVELS.OK);
    const info = diagnosticInfoAtLevel(LEVELS.OK);
    const hardwareId = `|${info.status.hardware_id}|`;
    expect(addMessages(defaultDiagnosticsBuffer(), [message])).toEqual({
      diagnosticsByNameByTrimmedHardwareId: new Map([[info.status.hardware_id, new Map([[info.status.name, info]])]]),
      sortedAutocompleteEntries: [
        {
          displayName: info.status.hardware_id,
          hardware_id: info.status.hardware_id,
          id: hardwareId,
          name: undefined,
          sortKey: info.status.hardware_id.toLowerCase(),
        },
        {
          displayName: info.displayName,
          hardware_id: info.status.hardware_id,
          id: info.id,
          name: info.status.name,
          sortKey: info.displayName.toLowerCase(),
        },
      ],
    });
  });

  it("reads a ROS 2 DiagnosticArray without a header sequence", () => {
    const message: Message = {
      topic: "/diagnostics",
      receiveTime: { sec: 10, nsec: 0 },
      message: {
        header: { stamp: { sec: 10, nanosec: 5 }, frame_id: "" },
        status: [
          {
            level: 1,
            name: "Controller",
            message: "slow",
            hardware_id: "controller",
            values: [{ key: "rate", value: "12.5" }],
          },
        ],
      },
    };
    const buffer = addMessages(defaultDiagnosticsBuffer(), [message]);
    const info = buffer.diagnosticsByNameByTrimmedHardwareId.get("controller").get("Controller");
    expect(info.status.level).toBe(LEVELS.WARN);
    expect(info.stamp).toEqual({ sec: 10, nsec: 5 });
    expect(info.receiveTime).toEqual({ sec: 10, nsec: 0 });
  });

  it("keeps a previously seen diagnostic after later arrays omit it", () => {
    const earlier: Message = {
      topic: "/diagnostics",
      receiveTime: { sec: 2, nsec: 0 },
      message: {
        header: { stamp: { sec: 2, nsec: 0 } },
        status: [
          {
            level: 0,
            name: "Battery",
            message: "battery charged",
            hardware_id: "battery",
            values: [],
          },
          {
            level: 0,
            name: "Camera",
            message: "camera streaming",
            hardware_id: "camera_front",
            values: [],
          },
        ],
      },
    };
    const later: Message = {
      topic: "/diagnostics",
      receiveTime: { sec: 8, nsec: 0 },
      message: {
        header: { stamp: { sec: 8, nsec: 0 } },
        status: [
          {
            level: 0,
            name: "Camera",
            message: "camera streaming",
            hardware_id: "camera_front",
            values: [],
          },
        ],
      },
    };
    const buffer = diagnosticsBufferUpToTime([later, earlier], { sec: 8, nsec: 0 });
    expect(buffer.diagnosticsByNameByTrimmedHardwareId.get("battery").get("Battery").status.message).toBe(
      "battery charged"
    );
    expect(buffer.diagnosticsByNameByTrimmedHardwareId.get("camera_front").get("Camera").receiveTime).toEqual({
      sec: 8,
      nsec: 0,
    });
  });

  it("can move a message from one level to another", () => {
    const message1 = messageAtLevel(LEVELS.OK);
    const message2 = messageAtLevel(LEVELS.ERROR);
    const info = diagnosticInfoAtLevel(LEVELS.ERROR);
    const hardwareId = `|${info.status.hardware_id}|`;
    expect(addMessages(defaultDiagnosticsBuffer(), [message1, message2])).toEqual({
      diagnosticsByNameByTrimmedHardwareId: new Map([[info.status.hardware_id, new Map([[info.status.name, info]])]]),
      sortedAutocompleteEntries: [
        {
          displayName: info.status.hardware_id,
          hardware_id: info.status.hardware_id,
          id: hardwareId,
          name: undefined,
          sortKey: info.status.hardware_id.toLowerCase(),
        },
        {
          displayName: info.displayName,
          hardware_id: info.status.hardware_id,
          id: info.id,
          name: info.status.name,
          sortKey: info.displayName.toLowerCase(),
        },
      ],
    });
  });
});

// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import {
  canonicalLevel,
  currentTimeLineIndex,
  DEFAULT_LOG_CONFIG,
  filterLogs,
  formatLogLine,
  isLogDatatype,
  parseLogMessage,
} from "./logMessages";

const receiveTime = { sec: 1700000000, nsec: 0 };

describe("Log messages", () => {
  it("recognizes documented log schemas", () => {
    expect(isLogDatatype("rosgraph_msgs/Log")).toBe(true);
    expect(isLogDatatype("rcl_interfaces/msg/Log")).toBe(true);
    expect(isLogDatatype("foxglove.Log")).toBe(true);
    expect(isLogDatatype("foxglove_msgs/Log")).toBe(true);
    expect(isLogDatatype("turtlesim/Pose")).toBe(false);
  });

  it("maps ROS 1, ROS 2, and foxglove levels onto one severity scale", () => {
    expect(canonicalLevel(4, "rosgraph_msgs/Log").level).toBe("WARN");
    expect(canonicalLevel(30, "rcl_interfaces/msg/Log").level).toBe("WARN");
    expect(canonicalLevel(3, "foxglove.Log")).toEqual({ level: "WARN", label: "WARNING" });
  });

  it("parses ROS 1, ROS 2, and foxglove log fields", () => {
    const ros1 = parseLogMessage(
      {
        header: { stamp: { sec: 1700000001, nsec: 5 } },
        level: 8,
        name: "/controller",
        msg: "controller fault",
        file: "src/foo.cpp",
        line: 42,
      },
      "rosgraph_msgs/Log",
      receiveTime,
      0
    );
    expect(ros1 && ros1.level).toBe("ERROR");
    expect(ros1 && ros1.message).toBe("controller fault");
    expect(ros1 && ros1.stamp).toEqual({ sec: 1700000001, nsec: 5 });

    const ros2 = parseLogMessage(
      {
        stamp: { sec: 2, nanosec: 7 },
        level: 40,
        name: "/controller",
        msg: "ros2 fault",
        file: "ctrl.cpp",
        line: 0,
      },
      "rcl_interfaces/msg/Log",
      receiveTime,
      1
    );
    expect(ros2 && ros2.level).toBe("ERROR");
    expect(ros2 && ros2.stamp).toEqual({ sec: 2, nsec: 7 });

    const fox = parseLogMessage(
      {
        timestamp: { sec: 3, nsec: 9 },
        level: 3,
        name: "/planner",
        message: "slow planning",
        file: "plan.cpp",
        line: 8,
      },
      "foxglove.Log",
      receiveTime,
      2
    );
    expect(fox && fox.levelLabel).toBe("WARNING");
    expect(fox && fox.message).toBe("slow planning");
  });

  it("always applies the minimum level, even when search matches", () => {
    const debug = parseLogMessage(
      { level: 1, name: "/planner", msg: "controller heartbeat", file: "", line: 0 },
      "rosgraph_msgs/Log",
      receiveTime,
      0
    );
    const error = parseLogMessage(
      { level: 8, name: "/controller", msg: "controller fault", file: "", line: 0 },
      "rosgraph_msgs/Log",
      receiveTime,
      1
    );
    const filtered = filterLogs([debug, error].filter(Boolean), {
      ...DEFAULT_LOG_CONFIG,
      minLogLevel: "WARN",
      searchTerms: ["controller"],
    });
    expect(filtered.map((entry) => entry.message)).toEqual(["controller fault"]);
  });

  it("filters namespaces and matches any search term against message text", () => {
    const planner = parseLogMessage(
      { level: 2, name: "/planner", msg: "planner ready", file: "", line: 0 },
      "rosgraph_msgs/Log",
      receiveTime,
      0
    );
    const controller = parseLogMessage(
      { level: 2, name: "/controller", msg: "controller ready", file: "", line: 0 },
      "rosgraph_msgs/Log",
      { sec: 1700000001, nsec: 0 },
      1
    );
    const entries = [planner, controller].filter(Boolean);
    expect(
      filterLogs(entries, { ...DEFAULT_LOG_CONFIG, hiddenNamespaces: ["/planner"] }).map((entry) => entry.name)
    ).toEqual(["/controller"]);
    expect(
      filterLogs(entries, { ...DEFAULT_LOG_CONFIG, searchTerms: ["planner", "missing"] }).map((entry) => entry.message)
    ).toEqual(["planner ready"]);
  });

  it("renders the documented SEC line and omits :0 source lines", () => {
    const entry = parseLogMessage(
      {
        header: { stamp: { sec: 1700000000, nsec: 0 } },
        level: 2,
        name: "/some/node",
        msg: "this is a log message",
        file: "src/foo.cpp",
        line: 42,
      },
      "rosgraph_msgs/Log",
      receiveTime,
      0
    );
    expect(entry).toBeTruthy();
    if (!entry) {
      return;
    }
    expect(formatLogLine(entry, DEFAULT_LOG_CONFIG.visibility, "ROS")).toBe(
      "[ INFO][1700000000.000000000][/some/node]: this is a log message"
    );
    expect(formatLogLine(entry, { ...DEFAULT_LOG_CONFIG.visibility, sourceLocation: true }, "ROS")).toBe(
      "[ INFO][1700000000.000000000][/some/node][src/foo.cpp:42]: this is a log message"
    );
    expect(
      formatLogLine({ ...entry, line: 0 }, { ...DEFAULT_LOG_CONFIG.visibility, sourceLocation: true }, "ROS")
    ).toBe("[ INFO][1700000000.000000000][/some/node][src/foo.cpp]: this is a log message");
    expect(
      formatLogLine(
        entry,
        {
          level: false,
          date: false,
          time: false,
          timezone: false,
          name: false,
          sourceLocation: false,
        },
        "ROS"
      )
    ).toBe("this is a log message");
  });

  it("places the current-time line before later messages", () => {
    const first = parseLogMessage(
      { level: 2, name: "/a", msg: "one", file: "", line: 0 },
      "rosgraph_msgs/Log",
      { sec: 1, nsec: 0 },
      0
    );
    const second = parseLogMessage(
      { level: 2, name: "/a", msg: "two", file: "", line: 0 },
      "rosgraph_msgs/Log",
      { sec: 3, nsec: 0 },
      1
    );
    expect(currentTimeLineIndex([first, second].filter(Boolean), { sec: 2, nsec: 0 })).toBe(1);
  });
});

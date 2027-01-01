#!/usr/bin/env python3
"""Generate a local Log-panel MCAP from public ROS and Foxglove schemas.

Requires: mcap
Optional: mcap-ros2-support for the ROS 2 Log topic
"""

import json
import os
import struct

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "example-log.mcap")
START_NS = 1_700_000_000_000_000_000

ROS1_LOG_DEF = """byte DEBUG=1
byte INFO=2
byte WARN=4
byte ERROR=8
byte FATAL=16
std_msgs/Header header
byte level
string name
string msg
string file
string function
uint32 line
string[] topics
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
"""

FOXGLOVE_LOG_SCHEMA = {
    "title": "foxglove.Log",
    "type": "object",
    "properties": {
        "timestamp": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "level": {"type": "integer"},
        "message": {"type": "string"},
        "name": {"type": "string"},
        "file": {"type": "string"},
        "line": {"type": "integer"},
    },
}

ROS1_MESSAGES = [
    (0.0, 1, "/planner", "debug detail", "planner.cpp", "tick", 10),
    (1.0, 2, "/planner", "planner ready", "planner.cpp", "init", 20),
    (2.0, 4, "/planner", "slow planning", "src/foo.cpp", "plan", 42),
    (3.0, 8, "/controller", "controller fault", "controller.cpp", "spin", 7),
    (4.0, 16, "/controller", "fatal abort", "controller.cpp", "halt", 9),
    (5.0, 2, "/controller", "controller recovered", "controller.cpp", "spin", 0),
    (6.0, 4, "/planner", "planner warning without line", "src/foo.cpp", "plan", 0),
    (7.0, 2, "/planner", "planner idle", "planner.cpp", "tick", 11),
]

FOLLOW_MESSAGES = ROS1_MESSAGES + [
    (8.0, 2, "/controller", "controller heartbeat 1", "controller.cpp", "spin", 12),
    (9.0, 1, "/planner", "planner debug 2", "planner.cpp", "tick", 13),
    (10.0, 2, "/planner", "planner heartbeat 2", "planner.cpp", "tick", 14),
    (11.0, 4, "/controller", "controller slow cycle", "controller.cpp", "spin", 15),
    (12.0, 2, "/controller", "controller heartbeat 3", "controller.cpp", "spin", 16),
    (13.0, 2, "/planner", "planner heartbeat 4", "planner.cpp", "tick", 17),
    (14.0, 8, "/controller", "controller recovered again", "controller.cpp", "spin", 18),
    (15.0, 2, "/planner", "planner heartbeat 5", "planner.cpp", "tick", 19),
    (16.0, 2, "/controller", "controller heartbeat 6", "controller.cpp", "spin", 20),
    (17.0, 4, "/planner", "planner queue growing", "planner.cpp", "plan", 21),
    (18.0, 2, "/planner", "planner heartbeat 7", "planner.cpp", "tick", 22),
    (19.0, 2, "/controller", "controller heartbeat 8", "controller.cpp", "spin", 23),
    (20.0, 2, "/planner", "planner idle again", "planner.cpp", "tick", 24),
]


def write_string(value):
    encoded = value.encode("utf-8")
    return struct.pack("<I", len(encoded)) + encoded


def encode_ros1_log(seq, stamp_ns, level, name, msg, file, function, line):
    sec = stamp_ns // 1_000_000_000
    nsec = stamp_ns % 1_000_000_000
    out = struct.pack("<I", seq)
    out += struct.pack("<II", sec, nsec)
    out += write_string("")
    out += struct.pack("<B", level)
    out += write_string(name)
    out += write_string(msg)
    out += write_string(file)
    out += write_string(function)
    out += struct.pack("<I", line)
    out += struct.pack("<I", 0)
    return out


def stamp_obj(stamp_ns):
    return {"sec": stamp_ns // 1_000_000_000, "nsec": stamp_ns % 1_000_000_000}


def write_ros2(path):
    try:
        from mcap_ros2.writer import Writer as Ros2Writer
    except ImportError:
        return False
    ros2_path = path.replace(".mcap", "-ros2.mcap")
    schema = """uint8 DEBUG=10
uint8 INFO=20
uint8 WARN=30
uint8 ERROR=40
uint8 FATAL=50
builtin_interfaces/Time stamp
uint8 level
string name
string msg
string file
string function
uint32 line
================================================================================
MSG: builtin_interfaces/msg/Time
int32 sec
uint32 nanosec
"""
    with Ros2Writer(ros2_path) as writer:
        registered = writer.register_msgdef("rcl_interfaces/msg/Log", schema)
        rows = [
            (0.0, 10, "/planner", "ros2 debug"),
            (1.0, 20, "/planner", "ros2 info"),
            (2.0, 30, "/controller", "ros2 warn"),
            (3.0, 40, "/controller", "ros2 error"),
        ]
        for index, (offset, level, name, msg) in enumerate(rows):
            stamp_ns = START_NS + int(offset * 1_000_000_000)
            writer.write_message(
                topic="/rosout",
                schema=registered,
                message={
                    "stamp": {"sec": stamp_ns // 1_000_000_000, "nanosec": stamp_ns % 1_000_000_000},
                    "level": level,
                    "name": name,
                    "msg": msg,
                    "file": "ros2.cpp",
                    "function": "main",
                    "line": 3,
                },
                log_time=stamp_ns,
                publish_time=stamp_ns,
                sequence=index,
            )
    print(f"wrote {ros2_path}")
    return True


def main():
    with open(OUT, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-log-slice")
        ros1_schema = writer.register_schema(
            name="rosgraph_msgs/Log", encoding="ros1msg", data=ROS1_LOG_DEF.encode("utf-8")
        )
        ros1_channel = writer.register_channel(
            topic="/rosout", message_encoding="ros1", schema_id=ros1_schema
        )
        json_schema = writer.register_schema(
            name="foxglove.Log", encoding="jsonschema", data=json.dumps(FOXGLOVE_LOG_SCHEMA).encode("utf-8")
        )
        json_channel = writer.register_channel(
            topic="/foxglove_log", message_encoding="json", schema_id=json_schema
        )
        for index, (offset, level, name, msg, file, function, line) in enumerate(ROS1_MESSAGES):
            stamp_ns = START_NS + int(offset * 1_000_000_000)
            writer.add_message(
                channel_id=ros1_channel,
                log_time=stamp_ns,
                data=encode_ros1_log(index, stamp_ns, level, name, msg, file, function, line),
                publish_time=stamp_ns,
                sequence=index,
            )
            fox_level = {1: 1, 2: 2, 4: 3, 8: 4, 16: 5}[level]
            payload = {
                "timestamp": stamp_obj(stamp_ns),
                "level": fox_level,
                "message": f"foxglove {msg}",
                "name": name,
                "file": file,
                "line": line,
            }
            writer.add_message(
                channel_id=json_channel,
                log_time=stamp_ns,
                data=json.dumps(payload).encode("utf-8"),
                publish_time=stamp_ns,
                sequence=index,
            )
        writer.finish()
    print(f"wrote {OUT}")
    write_follow()
    write_ros2(OUT)


def write_follow():
    path = os.path.join(HERE, "example-log-follow.mcap")
    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-log-slice-follow")
        ros1_schema = writer.register_schema(
            name="rosgraph_msgs/Log", encoding="ros1msg", data=ROS1_LOG_DEF.encode("utf-8")
        )
        ros1_channel = writer.register_channel(
            topic="/rosout", message_encoding="ros1", schema_id=ros1_schema
        )
        for index, (offset, level, name, msg, file, function, line) in enumerate(FOLLOW_MESSAGES):
            stamp_ns = START_NS + int(offset * 1_000_000_000)
            writer.add_message(
                channel_id=ros1_channel,
                log_time=stamp_ns,
                data=encode_ros1_log(index, stamp_ns, level, name, msg, file, function, line),
                publish_time=stamp_ns,
                sequence=index,
            )
        writer.finish()
    print(f"wrote {path}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Generate local Diagnostics-panel MCAPs from public ROS DiagnosticArray schemas."""

import os
import struct

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "example-diagnostics.mcap")
START_NS = 1_700_000_000_000_000_000

ROS1_DIAGNOSTIC_DEF = """std_msgs/Header header
diagnostic_msgs/DiagnosticStatus[] status
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: diagnostic_msgs/DiagnosticStatus
byte OK=0
byte WARN=1
byte ERROR=2
byte STALE=3
byte level
string name
string message
string hardware_id
diagnostic_msgs/KeyValue[] values
================================================================================
MSG: diagnostic_msgs/KeyValue
string key
string value
"""

ROS2_DIAGNOSTIC_DEF = """std_msgs/Header header
diagnostic_msgs/DiagnosticStatus[] status
================================================================================
MSG: std_msgs/msg/Header
builtin_interfaces/Time stamp
string frame_id
================================================================================
MSG: builtin_interfaces/msg/Time
int32 sec
uint32 nanosec
================================================================================
MSG: diagnostic_msgs/msg/DiagnosticStatus
byte OK=0
byte WARN=1
byte ERROR=2
byte STALE=3
byte level
string name
string message
string hardware_id
diagnostic_msgs/KeyValue[] values
================================================================================
MSG: diagnostic_msgs/msg/KeyValue
string key
string value
"""


def write_string(value):
    encoded = value.encode("utf-8")
    return struct.pack("<I", len(encoded)) + encoded


def encode_key_values(values):
    out = struct.pack("<I", len(values))
    for key, value in values:
        out += write_string(key)
        out += write_string(value)
    return out


def encode_status(level, name, message, hardware_id, values):
    out = struct.pack("<B", level)
    out += write_string(name)
    out += write_string(message)
    out += write_string(hardware_id)
    out += encode_key_values(values)
    return out


def encode_ros1_array(seq, stamp_ns, statuses):
    sec = stamp_ns // 1_000_000_000
    nsec = stamp_ns % 1_000_000_000
    out = struct.pack("<I", seq)
    out += struct.pack("<II", sec, nsec)
    out += write_string("")
    out += struct.pack("<I", len(statuses))
    for status in statuses:
        out += encode_status(*status)
    return out


def statuses_at(offset):
    rows = [
        (0, "Camera", "camera streaming", "camera_front", [("fps", "30")]),
        (1, "Controller", "controller slow", "controller", [("cycle_ms", "18.5")]),
        (2, "Planner", "planner timeout", "planner", [("queue", "12")]),
        (
            0,
            "IMU",
            "imu ok",
            "imu_front",
            [
                ("voltage", "12.34567"),
                ("health", "<b>OK</b>"),
                ("table", "<table><tr><td>temp</td><td>42</td></tr></table>"),
            ],
        ),
    ]
    if offset <= 2.0:
        rows.append((0, "Battery", "battery charged", "battery", [("percent", "97.0")]))
    return rows


def write_ros1():
    with open(OUT, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-diagnostics-slice")
        schema = writer.register_schema(
            name="diagnostic_msgs/DiagnosticArray",
            encoding="ros1msg",
            data=ROS1_DIAGNOSTIC_DEF.encode("utf-8"),
        )
        channel = writer.register_channel(topic="/diagnostics", message_encoding="ros1", schema_id=schema)
        seq = 0
        offset = 0.0
        while offset <= 8.0 + 1e-9:
            stamp_ns = START_NS + int(offset * 1_000_000_000)
            writer.add_message(
                channel_id=channel,
                log_time=stamp_ns,
                data=encode_ros1_array(seq, stamp_ns, statuses_at(offset)),
                publish_time=stamp_ns,
                sequence=seq,
            )
            seq += 1
            offset += 0.5
        writer.finish()
    print(f"wrote {OUT}")


def write_ros2():
    try:
        from mcap_ros2.writer import Writer as Ros2Writer
    except ImportError:
        return False
    ros2_path = os.path.join(HERE, "example-diagnostics-ros2.mcap")
    with Ros2Writer(ros2_path) as writer:
        registered = writer.register_msgdef("diagnostic_msgs/msg/DiagnosticArray", ROS2_DIAGNOSTIC_DEF)
        seq = 0
        offset = 0.0
        while offset <= 8.0 + 1e-9:
            stamp_ns = START_NS + int(offset * 1_000_000_000)
            statuses = []
            for level, name, message, hardware_id, values in statuses_at(offset):
                statuses.append(
                    {
                        "level": level,
                        "name": name,
                        "message": message,
                        "hardware_id": hardware_id,
                        "values": [{"key": key, "value": value} for key, value in values],
                    }
                )
            writer.write_message(
                topic="/diagnostics",
                schema=registered,
                message={
                    "header": {
                        "stamp": {
                            "sec": stamp_ns // 1_000_000_000,
                            "nanosec": stamp_ns % 1_000_000_000,
                        },
                        "frame_id": "",
                    },
                    "status": statuses,
                },
                log_time=stamp_ns,
                publish_time=stamp_ns,
                sequence=seq,
            )
            seq += 1
            offset += 0.5
    print(f"wrote {ros2_path}")
    return True


def main():
    write_ros1()
    write_ros2()


if __name__ == "__main__":
    main()

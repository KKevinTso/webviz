#!/usr/bin/env python3
"""Generate a local Table-panel MCAP with a multi-element object array.

The recording is a real ROS 1 MCAP. Each /tracked_objects message contains
several tracked objects so the Table panel can sort and expand rows.
"""

import os
import struct

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "example-table.mcap")
START_NS = 1_700_000_200_000_000_000

SCHEMA = """example_msgs/TrackedObject[] objects
================================================================================
MSG: example_msgs/TrackedObject
uint32 id
string type
bool isMoving
float32 score
geometry_msgs/Point position
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
"""


def write_string(value):
    encoded = value.encode("utf-8")
    return struct.pack("<I", len(encoded)) + encoded


def encode_object(obj):
    out = struct.pack("<I", obj["id"])
    out += write_string(obj["type"])
    out += struct.pack("<?", obj["isMoving"])
    out += struct.pack("<f", obj["score"])
    out += struct.pack("<ddd", obj["x"], obj["y"], obj["z"])
    return out


def encode_message(objects):
    out = struct.pack("<I", len(objects))
    for obj in objects:
        out += encode_object(obj)
    return out


FRAMES = [
    [
        {"id": 123, "type": "human", "isMoving": True, "score": 0.20, "x": 1.0, "y": 2.0, "z": 0.0},
        {"id": 456, "type": "car", "isMoving": False, "score": 0.90, "x": 3.0, "y": 4.0, "z": 0.0},
        {"id": 789, "type": "car", "isMoving": True, "score": 0.50, "x": 5.0, "y": 6.0, "z": 0.0},
        {"id": 321, "type": "bike", "isMoving": False, "score": 0.10, "x": 7.0, "y": 8.0, "z": 0.0},
    ],
    [
        {"id": 123, "type": "human", "isMoving": True, "score": 0.80, "x": 1.5, "y": 2.5, "z": 0.0},
        {"id": 456, "type": "car", "isMoving": False, "score": 0.30, "x": 3.5, "y": 4.5, "z": 0.0},
        {"id": 789, "type": "car", "isMoving": True, "score": 0.60, "x": 5.5, "y": 6.5, "z": 0.0},
        {"id": 321, "type": "bike", "isMoving": True, "score": 0.40, "x": 7.5, "y": 8.5, "z": 0.0},
    ],
]


def main():
    with open(OUT, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-table-slice")
        schema = writer.register_schema(
            name="example_msgs/TrackedObjects",
            encoding="ros1msg",
            data=SCHEMA.encode("utf-8"),
        )
        channel = writer.register_channel(
            topic="/tracked_objects",
            message_encoding="ros1",
            schema_id=schema,
        )
        for index, objects in enumerate(FRAMES):
            stamp_ns = START_NS + index * 500_000_000
            writer.add_message(
                channel_id=channel,
                log_time=stamp_ns,
                data=encode_message(objects),
                publish_time=stamp_ns,
                sequence=index,
            )
        writer.finish()
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()

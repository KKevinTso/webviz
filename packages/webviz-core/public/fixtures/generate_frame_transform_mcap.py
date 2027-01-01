#!/usr/bin/env python3
"""Generate local foxglove.FrameTransform MCAP fixtures.

Requires the public `mcap` Python package.
"""

import json
import os

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
START_NS = 1545060520565366503

FRAME_TRANSFORM_SCHEMA = {
    "title": "foxglove.FrameTransform",
    "type": "object",
    "properties": {
        "timestamp": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "parent_frame_id": {"type": "string"},
        "child_frame_id": {"type": "string"},
        "translation": {
            "type": "object",
            "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}},
        },
        "rotation": {
            "type": "object",
            "properties": {
                "x": {"type": "number"},
                "y": {"type": "number"},
                "z": {"type": "number"},
                "w": {"type": "number"},
            },
        },
    },
}

MARKER_SCHEMA = {
    "title": "visualization_msgs/Marker",
    "type": "object",
    "properties": {
        "header": {
            "type": "object",
            "properties": {
                "seq": {"type": "integer"},
                "stamp": {
                    "type": "object",
                    "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
                },
                "frame_id": {"type": "string"},
            },
        },
        "ns": {"type": "string"},
        "id": {"type": "integer"},
        "type": {"type": "integer"},
        "action": {"type": "integer"},
        "pose": {
            "type": "object",
            "properties": {
                "position": {
                    "type": "object",
                    "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}},
                },
                "orientation": {
                    "type": "object",
                    "properties": {
                        "x": {"type": "number"},
                        "y": {"type": "number"},
                        "z": {"type": "number"},
                        "w": {"type": "number"},
                    },
                },
            },
        },
        "scale": {
            "type": "object",
            "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}},
        },
        "color": {
            "type": "object",
            "properties": {
                "r": {"type": "number"},
                "g": {"type": "number"},
                "b": {"type": "number"},
                "a": {"type": "number"},
            },
        },
        "lifetime": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "frame_locked": {"type": "boolean"},
        "text": {"type": "string"},
        "mesh_resource": {"type": "string"},
        "mesh_use_embedded_materials": {"type": "boolean"},
    },
}


def stamp(offset_ns):
    total = START_NS + offset_ns
    return {"sec": total // 1_000_000_000, "nsec": total % 1_000_000_000}


def marker_message(offset_ns):
    time = stamp(offset_ns)
    return {
        "header": {"seq": 0, "stamp": time, "frame_id": "cube_frame"},
        "ns": "",
        "id": 0,
        "type": 1,
        "action": 0,
        "pose": {
            "position": {"x": 0, "y": 0, "z": 0},
            "orientation": {"x": 0, "y": 0, "z": 0, "w": 1},
        },
        "scale": {"x": 1, "y": 1, "z": 1},
        "color": {"r": 0, "g": 0, "b": 1, "a": 0.5},
        "lifetime": {"sec": 0, "nsec": 0},
        "frame_locked": False,
        "text": "",
        "mesh_resource": "",
        "mesh_use_embedded_materials": False,
    }


def transform_message(parent, child, translation, offset_ns):
    return {
        "timestamp": stamp(offset_ns),
        "parent_frame_id": parent,
        "child_frame_id": child,
        "translation": translation,
        "rotation": {"x": 0, "y": 0, "z": 0, "w": 1},
    }


def write_fixture(path, include_transforms):
    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="", library="webviz-slice7-frame-transform")
        marker_schema = writer.register_schema(
            name="visualization_msgs/Marker",
            encoding="jsonschema",
            data=json.dumps(MARKER_SCHEMA).encode("utf-8"),
        )
        marker_channel = writer.register_channel(
            topic="/cube_marker", message_encoding="json", schema_id=marker_schema
        )
        transform_channel = None
        if include_transforms:
            transform_schema = writer.register_schema(
                name="foxglove.FrameTransform",
                encoding="jsonschema",
                data=json.dumps(FRAME_TRANSFORM_SCHEMA).encode("utf-8"),
            )
            transform_channel = writer.register_channel(
                topic="/transforms", message_encoding="json", schema_id=transform_schema
            )
        for i in range(8):
            log_time = START_NS + i * 100_000_000
            writer.add_message(
                channel_id=marker_channel,
                log_time=log_time,
                data=json.dumps(marker_message(i * 100_000_000)).encode("utf-8"),
                publish_time=log_time,
                sequence=i,
            )
            if transform_channel is not None:
                for parent, child, translation in (
                    ("world", "base_link", {"x": 1.0, "y": 0.0, "z": 0.0}),
                    ("base_link", "cube_frame", {"x": 0.0, "y": 0.5, "z": 0.0}),
                ):
                    writer.add_message(
                        channel_id=transform_channel,
                        log_time=log_time,
                        data=json.dumps(transform_message(parent, child, translation, i * 100_000_000)).encode(
                            "utf-8"
                        ),
                        publish_time=log_time,
                        sequence=i,
                    )
        writer.finish()
    print(f"wrote {path}")


def main():
    write_fixture(os.path.join(HERE, "example-frame-transform.mcap"), True)
    write_fixture(os.path.join(HERE, "example-frame-transform-no-tf.mcap"), False)


if __name__ == "__main__":
    main()

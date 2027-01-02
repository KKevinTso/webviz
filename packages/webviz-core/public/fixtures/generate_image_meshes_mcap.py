#!/usr/bin/env python3
"""Rewrite Image-panel mesh fixture schemas so JSON SceneUpdate and VoxelGrid decode fully."""

import json
import os
import struct

from mcap.reader import make_reader
from mcap.writer import Writer

from generate_image_settings_mcap import COLOR, POSE, SCENE_SCHEMA, VEC3

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, "example-image-meshes.mcap")
TARGET = SOURCE

VOXEL_SCHEMA = {
    "title": "foxglove.VoxelGrid",
    "type": "object",
    "properties": {
        "timestamp": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "frame_id": {"type": "string"},
        "pose": POSE,
        "row_count": {"type": "integer"},
        "column_count": {"type": "integer"},
        "cell_size": VEC3,
        "slice_stride": {"type": "integer"},
        "row_stride": {"type": "integer"},
        "cell_stride": {"type": "integer"},
        "fields": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "offset": {"type": "integer"},
                    "type": {"type": "integer"},
                },
            },
        },
        "data": {"type": "array", "items": {"type": "integer"}},
    },
}


def write_cube_glb(path):
    # Unit-ish cube in glTF Y-up. The Image panel converts glTF Y-up into ROS Z-up.
    positions = [
        -0.28, 0.0, -0.28,
        0.28, 0.0, -0.28,
        0.28, 0.0, 0.28,
        -0.28, 0.0, 0.28,
        -0.28, 0.56, -0.28,
        0.28, 0.56, -0.28,
        0.28, 0.56, 0.28,
        -0.28, 0.56, 0.28,
    ]
    indices = [
        0, 1, 2, 0, 2, 3,
        4, 6, 5, 4, 7, 6,
        0, 4, 5, 0, 5, 1,
        1, 5, 6, 1, 6, 2,
        2, 6, 7, 2, 7, 3,
        3, 7, 4, 3, 4, 0,
    ]
    blob = struct.pack("<" + "f" * len(positions), *positions) + struct.pack("<" + "H" * len(indices), *indices)
    json_chunk = json.dumps(
        {
            "asset": {"version": "2.0"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"mesh": 0}],
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "material": 0}]}],
            "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [0.95, 0.2, 0.85, 1.0]}}],
            "buffers": [{"byteLength": len(blob)}],
            "bufferViews": [
                {"buffer": 0, "byteOffset": 0, "byteLength": 96, "target": 34962},
                {"buffer": 0, "byteOffset": 96, "byteLength": 72, "target": 34963},
            ],
            "accessors": [
                {
                    "bufferView": 0,
                    "componentType": 5126,
                    "count": 8,
                    "type": "VEC3",
                    "min": [-0.28, 0.0, -0.28],
                    "max": [0.28, 0.56, 0.28],
                },
                {"bufferView": 1, "componentType": 5123, "count": 36, "type": "SCALAR"},
            ],
        },
        separators=(",", ":"),
    ).encode("utf-8")
    json_pad = (4 - (len(json_chunk) % 4)) % 4
    json_chunk += b" " * json_pad
    bin_pad = (4 - (len(blob) % 4)) % 4
    blob += b"\x00" * bin_pad
    total = 12 + 8 + len(json_chunk) + 8 + len(blob)
    with open(path, "wb") as out:
        out.write(struct.pack("<III", 0x46546C67, 2, total))
        out.write(struct.pack("<II", len(json_chunk), 0x4E4F534A))
        out.write(json_chunk)
        out.write(struct.pack("<II", len(blob), 0x004E4942))
        out.write(blob)


def shrink_laser_ranges(payload):
    # Keep the polar arc, but pull ranges in so the scan lands near the image center.
    seq_header = 12
    name_len = struct.unpack_from("<I", payload, seq_header)[0]
    offset = seq_header + 4 + name_len + 28
    count = struct.unpack_from("<I", payload, offset)[0]
    offset += 4
    ranges = list(struct.unpack_from("<" + "f" * count, payload, offset))
    shrunk = [0.28 + 0.08 * ((index % 5) / 4.0) for index in range(count)]
    if len(ranges) != count:
        return payload
    return payload[:offset] + struct.pack("<" + "f" * count, *shrunk) + payload[offset + 4 * count :]


def main():
    write_cube_glb(os.path.join(HERE, "image-cube.glb"))
    source = SOURCE if os.path.exists(SOURCE) else TARGET
    tmp = TARGET + ".tmp"
    with open(source, "rb") as src, open(tmp, "wb") as dst:
        reader = make_reader(src)
        summary = reader.get_summary()
        writer = Writer(dst)
        writer.start(profile="ros1", library="webviz-slice31-image-meshes")
        schema_ids = {}
        for schema in summary.schemas.values():
            data = schema.data
            if schema.name == "foxglove.SceneUpdate":
                data = json.dumps(SCENE_SCHEMA).encode("utf-8")
            elif schema.name == "foxglove.VoxelGrid":
                data = json.dumps(VOXEL_SCHEMA).encode("utf-8")
            schema_ids[schema.id] = writer.register_schema(name=schema.name, encoding=schema.encoding, data=data)
        channel_ids = {}
        for channel in summary.channels.values():
            channel_ids[channel.id] = writer.register_channel(
                topic=channel.topic,
                message_encoding=channel.message_encoding,
                schema_id=schema_ids[channel.schema_id],
                metadata=channel.metadata,
            )
        for schema, channel, message in reader.iter_messages():
            payload = message.data
            if channel.topic == "/camera/scan":
                payload = shrink_laser_ranges(payload)
            writer.add_message(
                channel_ids[channel.id],
                message.log_time,
                payload,
                message.publish_time,
                message.sequence,
            )
        writer.finish()
    os.replace(tmp, TARGET)
    print(f"wrote {TARGET}")


if __name__ == "__main__":
    main()

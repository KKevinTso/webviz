#!/usr/bin/env python3
"""Generate CDR, JSON, protobuf, and ROS 2 IDL MCAP fixtures with public tools.

Requires:
  pip packages: mcap, mcap-ros2-support
  protoc for the protobuf FileDescriptorSet
"""

import json
import os
import subprocess
import tempfile

from mcap.writer import Writer
from mcap_ros2.writer import Writer as Ros2Writer

HERE = os.path.dirname(os.path.abspath(__file__))
START_NS = 1396293887844783943

POSE_MSG = """float32 x
float32 y
float32 theta
float32 linear_velocity
float32 angular_velocity
"""

POSE_IDL = """================================================================================
IDL: turtlesim/msg/Pose
module turtlesim {
  module msg {
    struct Pose {
      float x;
      float y;
      float theta;
      float linear_velocity;
      float angular_velocity;
    };
  };
};
"""

JSON_SCHEMA = {
    "type": "object",
    "properties": {
        "ok": {"type": "boolean"},
        "count": {"type": "integer"},
        "label": {"type": "string"},
        "pose": {
            "type": "object",
            "properties": {"x": {"type": "number"}, "y": {"type": "number"}},
        },
    },
}


def write_ros2_cdr():
    path = os.path.join(HERE, "example-ros2-cdr.mcap")
    with Ros2Writer(path) as writer:
        schema = writer.register_msgdef("turtlesim/msg/Pose", POSE_MSG)
        for i in range(20):
            writer.write_message(
                topic="/turtle1/pose",
                schema=schema,
                message={
                    "x": float(i),
                    "y": float(i) + 0.5,
                    "theta": 0.25,
                    "linear_velocity": 1.0,
                    "angular_velocity": 0.1,
                },
                log_time=START_NS + i * 100_000_000,
                publish_time=START_NS + i * 100_000_000,
                sequence=i,
            )
    print(f"wrote {path}")


def write_ros2_idl():
    path = os.path.join(HERE, "example-ros2-idl.mcap")
    # Reuse CDR payloads from the ros2msg fixture by reading them back after writing.
    src = os.path.join(HERE, "example-ros2-cdr.mcap")
    from mcap.reader import make_reader

    with open(src, "rb") as stream, open(path, "wb") as out:
        reader = make_reader(stream)
        writer = Writer(out)
        writer.start(profile="ros2", library="webviz-slice4-idl")
        schema_id = writer.register_schema(
            name="turtlesim/msg/Pose", encoding="ros2idl", data=POSE_IDL.encode("utf-8")
        )
        channel_id = writer.register_channel(
            topic="/turtle1/pose", message_encoding="cdr", schema_id=schema_id
        )
        for _schema, _channel, message in reader.iter_messages():
            writer.add_message(
                channel_id=channel_id,
                log_time=message.log_time,
                data=message.data,
                publish_time=message.publish_time,
                sequence=message.sequence,
            )
        writer.finish()
    print(f"wrote {path}")


def write_json():
    path = os.path.join(HERE, "example-json.mcap")
    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="", library="webviz-slice4-json")
        schema_id = writer.register_schema(
            name="example.JsonStatus",
            encoding="jsonschema",
            data=json.dumps(JSON_SCHEMA).encode("utf-8"),
        )
        channel_id = writer.register_channel(
            topic="/json_status", message_encoding="json", schema_id=schema_id
        )
        for i in range(10):
            payload = json.dumps(
                {"ok": i % 2 == 0, "count": i, "label": f"sample-{i}", "pose": {"x": i * 0.5, "y": i * 0.25}}
            ).encode("utf-8")
            writer.add_message(
                channel_id=channel_id,
                log_time=START_NS + i * 100_000_000,
                data=payload,
                publish_time=START_NS + i * 100_000_000,
                sequence=i,
            )
        writer.finish()
    print(f"wrote {path}")


def write_protobuf():
    path = os.path.join(HERE, "example-protobuf.mcap")
    proto = """
syntax = "proto3";
package example;
message Status {
  bool ok = 1;
  int32 count = 2;
  string label = 3;
  double x = 4;
}
"""
    with tempfile.TemporaryDirectory() as tmp:
        proto_path = os.path.join(tmp, "status.proto")
        descriptor_path = os.path.join(tmp, "status.bin")
        with open(proto_path, "w", encoding="utf-8") as handle:
            handle.write(proto)
        subprocess.check_call(
            [
                "protoc",
                f"--proto_path={tmp}",
                f"--descriptor_set_out={descriptor_path}",
                "--include_imports",
                proto_path,
            ]
        )
        with open(descriptor_path, "rb") as handle:
            descriptor = handle.read()

        # Encode Status messages with a tiny protobuf writer matching proto3 fields.
        def encode_status(ok, count, label, x):
            out = bytearray()
            if ok:
                out += b"\x08\x01"
            out += b"\x10" + _varint(count)
            label_bytes = label.encode("utf-8")
            out += b"\x1a" + _varint(len(label_bytes)) + label_bytes
            import struct

            out += b"\x21" + struct.pack("<d", x)
            return bytes(out)

        with open(path, "wb") as out:
            writer = Writer(out)
            writer.start(profile="", library="webviz-slice4-protobuf")
            schema_id = writer.register_schema(name="example.Status", encoding="protobuf", data=descriptor)
            channel_id = writer.register_channel(
                topic="/protobuf_status", message_encoding="protobuf", schema_id=schema_id
            )
            for i in range(10):
                writer.add_message(
                    channel_id=channel_id,
                    log_time=START_NS + i * 100_000_000,
                    data=encode_status(i % 2 == 0, i, f"proto-{i}", i * 1.5),
                    publish_time=START_NS + i * 100_000_000,
                    sequence=i,
                )
            writer.finish()
    print(f"wrote {path}")


def _varint(value: int) -> bytes:
    out = bytearray()
    while value > 0x7F:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    out.append(value & 0x7F)
    return bytes(out)


def main():
    write_ros2_cdr()
    write_ros2_idl()
    write_json()
    write_protobuf()


if __name__ == "__main__":
    main()

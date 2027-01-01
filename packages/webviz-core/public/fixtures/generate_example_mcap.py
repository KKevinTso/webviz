#!/usr/bin/env python3
"""Regenerate ROS 1 MCAP playback fixtures from example.bag using public tools.

Requires:
  - the public `mcap` CLI (`mcap convert`) from https://github.com/foxglove/mcap
  - pip packages: mcap
"""

import os
import shutil
import subprocess
import sys

from mcap.reader import make_reader
from mcap.writer import CompressionType, IndexType, Writer

HERE = os.path.dirname(os.path.abspath(__file__))
BAG = os.path.join(HERE, "example.bag")
INDEXED = os.path.join(HERE, "example.mcap")
UNINDEXED = os.path.join(HERE, "example-unindexed.mcap")
MIXED = os.path.join(HERE, "example-mixed-unsupported.mcap")


def convert_indexed():
    mcap = shutil.which("mcap")
    if not mcap:
        raise SystemExit("public mcap CLI not found on PATH")
    subprocess.check_call([mcap, "convert", BAG, INDEXED, "--compression", "none"])


def write_unindexed():
    with open(INDEXED, "rb") as src:
        reader = make_reader(src)
        summary = reader.get_summary()
        with open(UNINDEXED, "wb") as dst:
            writer = Writer(
                dst,
                compression=CompressionType.NONE,
                index_types=IndexType.NONE,
                repeat_channels=False,
                repeat_schemas=False,
                use_statistics=False,
            )
            writer.start(profile="ros1", library="webviz-slice3-fixture")
            schema_map = {}
            channel_map = {}
            if summary:
                for sid, schema in summary.schemas.items():
                    schema_map[sid] = writer.register_schema(
                        name=schema.name, encoding=schema.encoding, data=schema.data
                    )
                for cid, channel in summary.channels.items():
                    channel_map[cid] = writer.register_channel(
                        topic=channel.topic,
                        message_encoding=channel.message_encoding,
                        schema_id=schema_map.get(channel.schema_id, 0),
                        metadata=channel.metadata,
                    )
            for schema, channel, message in reader.iter_messages():
                if channel.id not in channel_map:
                    schema_id = 0
                    if schema is not None:
                        if schema.id not in schema_map:
                            schema_map[schema.id] = writer.register_schema(
                                name=schema.name, encoding=schema.encoding, data=schema.data
                            )
                        schema_id = schema_map[schema.id]
                    channel_map[channel.id] = writer.register_channel(
                        topic=channel.topic,
                        message_encoding=channel.message_encoding,
                        schema_id=schema_id,
                        metadata=channel.metadata,
                    )
                writer.add_message(
                    channel_id=channel_map[channel.id],
                    log_time=message.log_time,
                    data=message.data,
                    publish_time=message.publish_time,
                    sequence=message.sequence,
                )
            writer.finish()


def write_mixed():
    with open(INDEXED, "rb") as src, open(MIXED, "wb") as dst:
        reader = make_reader(src)
        summary = reader.get_summary()
        writer = Writer(dst, compression=CompressionType.NONE)
        writer.start(profile="ros1", library="webviz-slice3-fixture")
        schema_map = {}
        channel_map = {}
        for sid, schema in summary.schemas.items():
            schema_map[sid] = writer.register_schema(name=schema.name, encoding=schema.encoding, data=schema.data)
        for cid, channel in summary.channels.items():
            channel_map[cid] = writer.register_channel(
                topic=channel.topic,
                message_encoding=channel.message_encoding,
                schema_id=schema_map.get(channel.schema_id, 0),
                metadata=channel.metadata,
            )
        json_schema = writer.register_schema(
            name="example.JsonStatus", encoding="jsonschema", data=b'{"type":"object"}'
        )
        json_channel = writer.register_channel(
            topic="/unsupported_json", message_encoding="json", schema_id=json_schema
        )
        first_time = None
        for schema, channel, message in reader.iter_messages():
            if first_time is None:
                first_time = message.log_time
            writer.add_message(
                channel_id=channel_map[channel.id],
                log_time=message.log_time,
                data=message.data,
                publish_time=message.publish_time,
                sequence=message.sequence,
            )
        writer.add_message(
            channel_id=json_channel,
            log_time=first_time or 0,
            data=b'{"ok":true}',
            publish_time=first_time or 0,
            sequence=1,
        )
        writer.finish()


def main():
    if not os.path.exists(BAG):
        raise SystemExit(f"missing {BAG}")
    convert_indexed()
    write_unindexed()
    write_mixed()
    print(f"wrote {INDEXED}")
    print(f"wrote {UNINDEXED}")
    print(f"wrote {MIXED}")


if __name__ == "__main__":
    sys.exit(main())

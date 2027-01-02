#!/usr/bin/env python3
"""Generate a local Raw Messages MCAP with simultaneous timestamps.

The recording is a real ROS 1 MCAP. Several /burst messages share one
receive timestamp so the Raw Messages panel can show a 1 / 3 counter.
"""

import os
import struct

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "example-raw-messages.mcap")
START_NS = 1_700_000_300_000_000_000

SCHEMA = """float32 x
string label
"""


def encode_message(x, label):
    encoded = label.encode("utf-8")
    return struct.pack("<f", x) + struct.pack("<I", len(encoded)) + encoded


FRAMES = [
    (START_NS, 1.0, "one"),
    (START_NS + 1_000_000_000, 2.0, "two-a"),
    (START_NS + 1_000_000_000, 3.0, "two-b"),
    (START_NS + 1_000_000_000, 4.0, "two-c"),
    (START_NS + 2_000_000_000, 5.0, "three"),
]


def main():
    with open(OUT, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-raw-messages-slice")
        schema = writer.register_schema(
            name="example_msgs/Burst",
            encoding="ros1msg",
            data=SCHEMA.encode("utf-8"),
        )
        channel = writer.register_channel(
            topic="/burst",
            message_encoding="ros1",
            schema_id=schema,
        )
        for index, (stamp_ns, x, label) in enumerate(FRAMES):
            writer.add_message(
                channel_id=channel,
                log_time=stamp_ns,
                data=encode_message(x, label),
                publish_time=stamp_ns,
                sequence=index,
            )
        writer.finish()
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()

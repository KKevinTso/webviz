#!/usr/bin/env python3
# Regenerates MCAP test fixtures with the public mcap Python writer and the public spec.
# Requires: pip install mcap lz4 zstandard

import os
import struct

from mcap.writer import CompressionType, IndexType, Writer

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
SCHEMA = "uint32 seq\nstring data\n"
PROFILE = "ros1"
LIBRARY = "webviz-mcap-fixture"
MESSAGES = [
    ("/chatter", 100, 90, 1, b"hello-1"),
    ("/chatter", 200, 190, 2, b"hello-2"),
    ("/status", 150, 140, 1, b"ok"),
    ("/chatter", 300, 290, 3, b"hello-3"),
]
MAGIC = bytes([0x89, ord("M"), ord("C"), ord("A"), ord("P"), 0x30, 0x0D, 0x0A])


def write_messages(writer, ch_chatter, ch_status):
    for topic, log_t, pub_t, seq, payload in MESSAGES:
        channel = ch_chatter if topic == "/chatter" else ch_status
        writer.add_message(channel_id=channel, log_time=log_t, data=payload, publish_time=pub_t, sequence=seq)


def make_writer(path, **kwargs):
    stream = open(path, "wb")
    writer = Writer(stream, **kwargs)
    writer.start(profile=PROFILE, library=LIBRARY)
    schema_id = writer.register_schema(name="std_msgs/String", encoding="ros1msg", data=SCHEMA.encode())
    ch_chatter = writer.register_channel(
        topic="/chatter", message_encoding="ros1", schema_id=schema_id, metadata={"callerid": "/talker"}
    )
    ch_status = writer.register_channel(topic="/status", message_encoding="ros1", schema_id=schema_id)
    return stream, writer, ch_chatter, ch_status


def rec(opcode, content):
    return bytes([opcode]) + struct.pack("<Q", len(content)) + content


def mcap_str(text):
    encoded = text.encode()
    return struct.pack("<I", len(encoded)) + encoded


def main():
    path = os.path.join(OUT_DIR, "indexed-none.mcap")
    stream, writer, c1, c2 = make_writer(path, compression=CompressionType.NONE, chunk_size=64, enable_crcs=True)
    write_messages(writer, c1, c2)
    writer.finish()
    stream.close()

    path = os.path.join(OUT_DIR, "indexed-none-crc0.mcap")
    stream, writer, c1, c2 = make_writer(
        path, compression=CompressionType.NONE, chunk_size=64, enable_crcs=False, enable_data_crcs=False
    )
    write_messages(writer, c1, c2)
    writer.finish()
    stream.close()

    for name, compression in [("indexed-lz4.mcap", CompressionType.LZ4), ("indexed-zstd.mcap", CompressionType.ZSTD)]:
        path = os.path.join(OUT_DIR, name)
        stream, writer, c1, c2 = make_writer(path, compression=compression, chunk_size=64, enable_crcs=True)
        write_messages(writer, c1, c2)
        writer.finish()
        stream.close()

    path = os.path.join(OUT_DIR, "no-summary.mcap")
    stream, writer, c1, c2 = make_writer(
        path,
        compression=CompressionType.NONE,
        chunk_size=64,
        index_types=IndexType.NONE,
        repeat_channels=False,
        repeat_schemas=False,
        use_statistics=False,
        use_summary_offsets=False,
        enable_crcs=True,
    )
    write_messages(writer, c1, c2)
    writer.finish()
    stream.close()

    path = os.path.join(OUT_DIR, "no-chunk-index.mcap")
    stream, writer, c1, c2 = make_writer(
        path,
        compression=CompressionType.NONE,
        use_chunking=False,
        index_types=IndexType.NONE,
        repeat_channels=True,
        repeat_schemas=True,
        use_statistics=True,
        use_summary_offsets=True,
        enable_crcs=True,
    )
    write_messages(writer, c1, c2)
    writer.finish()
    stream.close()

    path = os.path.join(OUT_DIR, "attachments-metadata.mcap")
    stream, writer, c1, c2 = make_writer(path, compression=CompressionType.NONE, chunk_size=1024, enable_crcs=True)
    write_messages(writer, c1, c2)
    writer.add_attachment(create_time=10, log_time=20, name="calib.txt", media_type="text/plain", data=b"fx=1")
    writer.add_attachment(
        create_time=11, log_time=21, name="blob.bin", media_type="application/octet-stream", data=b"\x00\x01\x02"
    )
    writer.add_metadata("device_info", {"part_id": "A1", "serial": "42"})
    writer.add_metadata("session", {"run": "demo"})
    writer.finish()
    stream.close()

    src = open(os.path.join(OUT_DIR, "indexed-none.mcap"), "rb").read()
    open(os.path.join(OUT_DIR, "bad-magic.mcap"), "wb").write(b"NOTMCAP!" + src[8:])
    open(os.path.join(OUT_DIR, "truncated-trailing-magic.mcap"), "wb").write(src[:-3])

    header = rec(0x01, mcap_str("ros1") + mcap_str(LIBRARY) + b"\x00\x00\x00\x00")
    schema0 = rec(0x03, struct.pack("<H", 0) + mcap_str("bad") + mcap_str("ros1msg") + struct.pack("<I", 0))
    schema_bytes = SCHEMA.encode()
    schema1 = rec(
        0x03,
        struct.pack("<H", 1) + mcap_str("std_msgs/String") + mcap_str("ros1msg") + struct.pack("<I", len(schema_bytes)) + schema_bytes,
    )
    channel = rec(0x04, struct.pack("<HH", 1, 1) + mcap_str("/chatter") + mcap_str("ros1") + struct.pack("<I", 0))
    message = rec(0x05, struct.pack("<HIQQ", 1, 1, 100, 90) + b"hello-1")
    data_end = rec(0x0F, struct.pack("<I", 0))
    footer = rec(0x02, struct.pack("<QQI", 0, 0, 0))
    open(os.path.join(OUT_DIR, "schema-id-zero.mcap"), "wb").write(
        MAGIC + header + schema0 + schema1 + channel + message + data_end + footer + MAGIC
    )


if __name__ == "__main__":
    main()

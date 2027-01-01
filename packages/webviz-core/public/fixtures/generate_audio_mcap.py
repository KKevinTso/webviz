#!/usr/bin/env python3
"""Generate local Audio-panel MCAPs from public Foxglove RawAudio / CompressedAudio schemas."""

import base64
import json
import math
import os
import struct
import subprocess
import tempfile
import wave

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "example-audio.mcap")
START_NS = 1_700_000_000_000_000_000
SAMPLE_RATE = 16000
DURATION_SEC = 3.0
BLOCK_SAMPLES = 320

ROS1_RAW_DEF = """time timestamp
uint8[] data
string format
uint32 sample_rate
uint32 number_of_channels
"""

ROS1_COMPRESSED_DEF = """time timestamp
uint8[] data
string format
"""

RAW_JSON_SCHEMA = {
    "title": "foxglove.RawAudio",
    "type": "object",
    "properties": {
        "timestamp": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "data": {"type": "string", "contentEncoding": "base64"},
        "format": {"type": "string"},
        "sample_rate": {"type": "integer"},
        "number_of_channels": {"type": "integer"},
    },
}

COMPRESSED_JSON_SCHEMA = {
    "title": "foxglove.CompressedAudio",
    "type": "object",
    "properties": {
        "timestamp": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "data": {"type": "string", "contentEncoding": "base64"},
        "format": {"type": "string"},
    },
}


def write_string(value):
    encoded = value.encode("utf-8")
    return struct.pack("<I", len(encoded)) + encoded


def stamp_obj(stamp_ns):
    return {"sec": stamp_ns // 1_000_000_000, "nsec": stamp_ns % 1_000_000_000}


def tone_samples(count, offset, rate, freq, burst=False):
    samples = []
    for i in range(count):
        t = (offset + i) / rate
        amp = 0.0 if 1.2 <= t < 1.5 else 0.6
        if burst and 2.0 <= t < 2.05:
            amp = 0.95
        samples.append(int(max(-32767, min(32767, amp * 32767 * math.sin(2 * math.pi * freq * t)))))
    return samples


def pcm_s16_bytes(samples):
    return b"".join(struct.pack("<h", sample) for sample in samples)


def encode_ulaw(sample):
    sign = 0x80 if sample < 0 else 0
    pcm = min(32635, abs(sample)) + 0x84
    exponent = 7
    mask = 0x4000
    while (pcm & mask) == 0 and exponent > 0:
        mask >>= 1
        exponent -= 1
    mantissa = (pcm >> (exponent + 3)) & 0x0F
    return (~(sign | (exponent << 4) | mantissa)) & 0xFF


def encode_ros1_raw(stamp_ns, data, fmt, sample_rate, channels):
    sec = stamp_ns // 1_000_000_000
    nsec = stamp_ns % 1_000_000_000
    out = struct.pack("<II", sec, nsec)
    out += struct.pack("<I", len(data)) + data
    out += write_string(fmt)
    out += struct.pack("<II", sample_rate, channels)
    return out


def encode_ros1_compressed(stamp_ns, data, fmt):
    sec = stamp_ns // 1_000_000_000
    nsec = stamp_ns % 1_000_000_000
    out = struct.pack("<II", sec, nsec)
    out += struct.pack("<I", len(data)) + data
    out += write_string(fmt)
    return out


def write_wav(path, samples, rate):
    with wave.open(path, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(pcm_s16_bytes(samples))


def split_adts(data):
    frames = []
    offset = 0
    while offset + 7 <= len(data):
        if data[offset] != 0xFF or (data[offset + 1] & 0xF0) != 0xF0:
            break
        length = ((data[offset + 3] & 0x03) << 11) | (data[offset + 4] << 3) | ((data[offset + 5] & 0xE0) >> 5)
        frames.append(data[offset : offset + length])
        offset += length
    return frames


def extract_ogg_opus_packets(data):
    packets = []
    offset = 0
    pending = b""
    while offset + 27 <= len(data):
        if data[offset : offset + 4] != b"OggS":
            break
        nsegs = data[offset + 26]
        table = data[offset + 27 : offset + 27 + nsegs]
        body_start = offset + 27 + nsegs
        body_size = sum(table)
        body = data[body_start : body_start + body_size]
        cursor = 0
        for seg in table:
            pending += body[cursor : cursor + seg]
            cursor += seg
            if seg < 255:
                packets.append(pending)
                pending = b""
        offset = body_start + body_size
    audio = [packet for packet in packets if packet and not packet.startswith(b"OpusHead") and not packet.startswith(b"OpusTags")]
    return audio


def ffmpeg_encode(samples, rate, args, suffix):
    with tempfile.TemporaryDirectory() as tmp:
        wav_path = os.path.join(tmp, "in.wav")
        out_path = os.path.join(tmp, f"out.{suffix}")
        write_wav(wav_path, samples, rate)
        cmd = ["ffmpeg", "-y", "-i", wav_path, *args, out_path]
        subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with open(out_path, "rb") as handle:
            return handle.read()


def write_ros2(path):
    try:
        from mcap_ros2.writer import Writer as Ros2Writer
    except ImportError:
        return False
    schema = """builtin_interfaces/Time timestamp
uint8[] data
string format
uint32 sample_rate
uint32 number_of_channels
================================================================================
MSG: builtin_interfaces/msg/Time
int32 sec
uint32 nanosec
"""
    ros2_path = path.replace(".mcap", "-ros2.mcap")
    total = int(SAMPLE_RATE * DURATION_SEC)
    samples = tone_samples(total, 0, SAMPLE_RATE, 440)
    with Ros2Writer(ros2_path) as writer:
        registered = writer.register_msgdef("foxglove_msgs/msg/RawAudio", schema)
        for index, start in enumerate(range(0, total, BLOCK_SAMPLES)):
            block = samples[start : start + BLOCK_SAMPLES]
            stamp_ns = START_NS + int(start * 1_000_000_000 / SAMPLE_RATE)
            writer.write_message(
                topic="/audio/ros2",
                schema=registered,
                message={
                    "timestamp": {"sec": stamp_ns // 1_000_000_000, "nanosec": stamp_ns % 1_000_000_000},
                    "data": list(pcm_s16_bytes(block)),
                    "format": "pcm-s16",
                    "sample_rate": SAMPLE_RATE,
                    "number_of_channels": 1,
                },
                log_time=stamp_ns,
                publish_time=stamp_ns,
                sequence=index,
            )
    print(f"wrote {ros2_path}")
    return True


def main():
    total = int(SAMPLE_RATE * DURATION_SEC)
    pcm = tone_samples(total, 0, SAMPLE_RATE, 440, burst=True)
    ulaw = bytes(encode_ulaw(sample) for sample in pcm)
    g726_samples = tone_samples(int(8000 * DURATION_SEC), 0, 8000, 440, burst=True)
    try:
        g726 = ffmpeg_encode(g726_samples, 8000, ["-c:a", "g726le", "-b:a", "32k", "-f", "g726le"], "g726")
        aal2 = ffmpeg_encode(g726_samples, 8000, ["-c:a", "g726", "-b:a", "32k", "-f", "g726"], "g726")
    except (subprocess.CalledProcessError, FileNotFoundError):
        g726 = b""
        aal2 = b""
    try:
        opus_ogg = ffmpeg_encode(pcm, SAMPLE_RATE, ["-c:a", "libopus", "-frame_duration", "20", "-f", "opus"], "opus")
        opus_packets = extract_ogg_opus_packets(opus_ogg)
    except (subprocess.CalledProcessError, FileNotFoundError):
        opus_packets = []
    try:
        adts = ffmpeg_encode(pcm, SAMPLE_RATE, ["-c:a", "aac", "-f", "adts"], "aac")
        aac_frames = split_adts(adts)
    except (subprocess.CalledProcessError, FileNotFoundError):
        aac_frames = []

    with open(OUT, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-audio-slice")
        raw_schema = writer.register_schema(name="foxglove_msgs/RawAudio", encoding="ros1msg", data=ROS1_RAW_DEF.encode("utf-8"))
        compressed_schema = writer.register_schema(
            name="foxglove_msgs/CompressedAudio", encoding="ros1msg", data=ROS1_COMPRESSED_DEF.encode("utf-8")
        )
        json_raw_schema = writer.register_schema(
            name="foxglove.RawAudio", encoding="jsonschema", data=json.dumps(RAW_JSON_SCHEMA).encode("utf-8")
        )
        json_compressed_schema = writer.register_schema(
            name="foxglove.CompressedAudio", encoding="jsonschema", data=json.dumps(COMPRESSED_JSON_SCHEMA).encode("utf-8")
        )
        pcm_channel = writer.register_channel(topic="/audio/pcm", message_encoding="ros1", schema_id=raw_schema)
        ulaw_channel = writer.register_channel(topic="/audio/ulaw", message_encoding="ros1", schema_id=raw_schema)
        json_channel = writer.register_channel(topic="/audio/json", message_encoding="json", schema_id=json_raw_schema)
        g726_channel = writer.register_channel(topic="/audio/g726", message_encoding="ros1", schema_id=compressed_schema)
        aal2_channel = writer.register_channel(topic="/audio/g726_aal2", message_encoding="ros1", schema_id=compressed_schema)
        opus_channel = writer.register_channel(topic="/audio/opus", message_encoding="json", schema_id=json_compressed_schema)
        aac_channel = writer.register_channel(topic="/audio/aac", message_encoding="json", schema_id=json_compressed_schema)

        for index, start in enumerate(range(0, total, BLOCK_SAMPLES)):
            block = pcm[start : start + BLOCK_SAMPLES]
            stamp_ns = START_NS + int(start * 1_000_000_000 / SAMPLE_RATE)
            writer.add_message(
                channel_id=pcm_channel,
                log_time=stamp_ns,
                data=encode_ros1_raw(stamp_ns, pcm_s16_bytes(block), "pcm-s16", SAMPLE_RATE, 1),
                publish_time=stamp_ns,
                sequence=index,
            )
            writer.add_message(
                channel_id=ulaw_channel,
                log_time=stamp_ns,
                data=encode_ros1_raw(stamp_ns, ulaw[start : start + BLOCK_SAMPLES], "g711-ulaw", SAMPLE_RATE, 1),
                publish_time=stamp_ns,
                sequence=index,
            )
            payload = {
                "timestamp": stamp_obj(stamp_ns),
                "data": base64.b64encode(pcm_s16_bytes(block)).decode("ascii"),
                "format": "pcm-s16",
                "sample_rate": SAMPLE_RATE,
                "number_of_channels": 1,
            }
            writer.add_message(
                channel_id=json_channel,
                log_time=stamp_ns,
                data=json.dumps(payload).encode("utf-8"),
                publish_time=stamp_ns,
                sequence=index,
            )

        if g726:
            packet = 80
            for index, start in enumerate(range(0, len(g726), packet)):
                stamp_ns = START_NS + int((start * 2) * 1_000_000_000 / 8000)
                chunk = g726[start : start + packet]
                if len(chunk) < packet:
                    break
                writer.add_message(
                    channel_id=g726_channel,
                    log_time=stamp_ns,
                    data=encode_ros1_compressed(stamp_ns, chunk, "g726-32"),
                    publish_time=stamp_ns,
                    sequence=index,
                )
        if aal2:
            packet = 80
            for index, start in enumerate(range(0, len(aal2), packet)):
                stamp_ns = START_NS + int((start * 2) * 1_000_000_000 / 8000)
                chunk = aal2[start : start + packet]
                if len(chunk) < packet:
                    break
                writer.add_message(
                    channel_id=aal2_channel,
                    log_time=stamp_ns,
                    data=encode_ros1_compressed(stamp_ns, chunk, "aal2-g726-32"),
                    publish_time=stamp_ns,
                    sequence=index,
                )
        for index, packet in enumerate(opus_packets):
            stamp_ns = START_NS + int(index * 20_000_000)
            payload = {
                "timestamp": stamp_obj(stamp_ns),
                "data": base64.b64encode(packet).decode("ascii"),
                "format": "opus",
            }
            writer.add_message(
                channel_id=opus_channel,
                log_time=stamp_ns,
                data=json.dumps(payload).encode("utf-8"),
                publish_time=stamp_ns,
                sequence=index,
            )
        for index, packet in enumerate(aac_frames):
            stamp_ns = START_NS + int(index * 1024 * 1_000_000_000 / SAMPLE_RATE)
            payload = {
                "timestamp": stamp_obj(stamp_ns),
                "data": base64.b64encode(packet).decode("ascii"),
                "format": "mp4a.40.2",
            }
            writer.add_message(
                channel_id=aac_channel,
                log_time=stamp_ns,
                data=json.dumps(payload).encode("utf-8"),
                publish_time=stamp_ns,
                sequence=index,
            )
        writer.finish()
    print(f"wrote {OUT}")
    write_ros2(OUT)


if __name__ == "__main__":
    main()

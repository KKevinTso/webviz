#!/usr/bin/env python3
"""Generate local Image-panel MCAP fixtures from public ROS / Foxglove schemas.

Requires: pillow, numpy, mcap. ffmpeg is used for the video fixture when present.
"""

import io
import json
import os
import struct
import subprocess
import tempfile

import numpy as np
from mcap.writer import Writer
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
START_NS = 1_700_000_000_000_000_000
WIDTH = 160
HEIGHT = 120

IMAGE_DEF = """std_msgs/Header header
uint32 height
uint32 width
string encoding
uint8 is_bigendian
uint32 step
uint8[] data
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
"""

COMPRESSED_DEF = """std_msgs/Header header
string format
uint8[] data
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
"""

CAMERA_INFO_DEF = """std_msgs/Header header
uint32 height
uint32 width
string distortion_model
float64[] D
float64[9] K
float64[9] R
float64[12] P
uint32 binning_x
uint32 binning_y
sensor_msgs/RegionOfInterest roi
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: sensor_msgs/RegionOfInterest
uint32 x_offset
uint32 y_offset
uint32 height
uint32 width
bool do_rectify
"""

ANNOTATIONS_SCHEMA = {
    "title": "foxglove.ImageAnnotations",
    "type": "object",
    "properties": {
        "circles": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "timestamp": {
                        "type": "object",
                        "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
                    },
                    "position": {
                        "type": "object",
                        "properties": {"x": {"type": "number"}, "y": {"type": "number"}},
                    },
                    "diameter": {"type": "number"},
                    "thickness": {"type": "number"},
                    "fill_color": {
                        "type": "object",
                        "properties": {
                            "r": {"type": "number"},
                            "g": {"type": "number"},
                            "b": {"type": "number"},
                            "a": {"type": "number"},
                        },
                    },
                    "outline_color": {
                        "type": "object",
                        "properties": {
                            "r": {"type": "number"},
                            "g": {"type": "number"},
                            "b": {"type": "number"},
                            "a": {"type": "number"},
                        },
                    },
                },
            },
        },
        "points": {"type": "array", "items": {"type": "object"}},
        "texts": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "timestamp": {
                        "type": "object",
                        "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
                    },
                    "position": {
                        "type": "object",
                        "properties": {"x": {"type": "number"}, "y": {"type": "number"}},
                    },
                    "text": {"type": "string"},
                    "font_size": {"type": "number"},
                    "text_color": {
                        "type": "object",
                        "properties": {
                            "r": {"type": "number"},
                            "g": {"type": "number"},
                            "b": {"type": "number"},
                            "a": {"type": "number"},
                        },
                    },
                    "background_color": {
                        "type": "object",
                        "properties": {
                            "r": {"type": "number"},
                            "g": {"type": "number"},
                            "b": {"type": "number"},
                            "a": {"type": "number"},
                        },
                    },
                },
            },
        },
    },
}

VIDEO_SCHEMA = {
    "title": "foxglove.CompressedVideo",
    "type": "object",
    "properties": {
        "timestamp": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "frame_id": {"type": "string"},
        "data": {"type": "string", "contentEncoding": "base64"},
        "format": {"type": "string"},
    },
}


def write_string(value):
    data = value.encode("utf-8")
    return struct.pack("<I", len(data)) + data


def write_header(seq, stamp_ns, frame_id):
    sec = stamp_ns // 1_000_000_000
    nsec = stamp_ns % 1_000_000_000
    return struct.pack("<III", seq, sec, nsec) + write_string(frame_id)


def stamp_obj(stamp_ns):
    return {"sec": stamp_ns // 1_000_000_000, "nsec": stamp_ns % 1_000_000_000}


def checkerboard(width, height, invert=False):
    image = Image.new("RGB", (width, height), (20, 20, 20) if not invert else (240, 240, 40))
    draw = ImageDraw.Draw(image)
    cell = 16
    for y in range(0, height, cell):
        for x in range(0, width, cell):
            if ((x // cell) + (y // cell)) % 2 == 0:
                color = (220, 40, 40) if not invert else (40, 80, 220)
                draw.rectangle([x, y, x + cell - 1, y + cell - 1], fill=color)
    draw.line([(0, height // 2), (width, height // 2)], fill=(255, 255, 255), width=2)
    draw.line([(width // 2, 0), (width // 2, height)], fill=(255, 255, 255), width=2)
    return image


def rgb_bytes(image):
    return np.asarray(image.convert("RGB"), dtype=np.uint8).tobytes()


def jpeg_bytes(image):
    buf = io.BytesIO()
    image.save(buf, format="JPEG", quality=90)
    return buf.getvalue()


def png_bytes(image):
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def webp_bytes(image):
    buf = io.BytesIO()
    image.save(buf, format="WEBP", quality=90)
    return buf.getvalue()


def avif_bytes(image):
    buf = io.BytesIO()
    image.save(buf, format="AVIF", quality=90)
    return buf.getvalue()


def encode_image(stamp_ns, encoding, payload, width, height, step, frame_id="camera"):
    return (
        write_header(0, stamp_ns, frame_id)
        + struct.pack("<II", height, width)
        + write_string(encoding)
        + struct.pack("<BI", 0, step)
        + struct.pack("<I", len(payload))
        + payload
    )


def encode_compressed(stamp_ns, fmt, payload, frame_id="camera"):
    return write_header(0, stamp_ns, frame_id) + write_string(fmt) + struct.pack("<I", len(payload)) + payload


def encode_camera_info(stamp_ns, width, height, frame_id="camera"):
    fx = fy = 90.0
    cx = width / 2.0
    cy = height / 2.0
    d = [-0.45, 0.18, 0.0, 0.0, 0.0]
    k = [fx, 0.0, cx, 0.0, fy, cy, 0.0, 0.0, 1.0]
    r = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]
    p = [fx, 0.0, cx, 0.0, 0.0, fy, cy, 0.0, 0.0, 0.0, 1.0, 0.0]
    out = write_header(0, stamp_ns, frame_id)
    out += struct.pack("<II", height, width)
    out += write_string("plumb_bob")
    out += struct.pack("<I", len(d)) + struct.pack("<" + "d" * len(d), *d)
    out += struct.pack("<" + "d" * 9, *k)
    out += struct.pack("<" + "d" * 9, *r)
    out += struct.pack("<" + "d" * 12, *p)
    out += struct.pack("<II", 0, 0)
    out += struct.pack("<IIII", 0, 0, 0, 0)
    out += struct.pack("<?", False)
    return out


def annotations_message(stamp_ns):
    stamp = stamp_obj(stamp_ns)
    return {
        "circles": [
            {
                "timestamp": stamp,
                "position": {"x": 40, "y": 40},
                "diameter": 28,
                "thickness": 3,
                "fill_color": {"r": 0, "g": 0, "b": 0, "a": 0},
                "outline_color": {"r": 0, "g": 1, "b": 0, "a": 1},
            }
        ],
        "points": [],
        "texts": [
            {
                "timestamp": stamp,
                "position": {"x": 12, "y": 110},
                "text": "image-slice",
                "font_size": 14,
                "text_color": {"r": 1, "g": 1, "b": 0, "a": 1},
                "background_color": {"r": 0, "g": 0, "b": 0, "a": 0.6},
            }
        ],
    }


def add_ros_channel(writer, topic, schema_name, definition):
    schema = writer.register_schema(name=schema_name, encoding="ros1msg", data=definition.encode("utf-8"))
    return writer.register_channel(topic=topic, message_encoding="ros1", schema_id=schema)


def write_main_fixture():
    path = os.path.join(HERE, "example-images.mcap")
    raw = checkerboard(WIDTH, HEIGHT)
    compressed = checkerboard(WIDTH, HEIGHT, invert=True)
    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-slice9-image")
        raw_ch = add_ros_channel(writer, "/camera/raw", "sensor_msgs/Image", IMAGE_DEF)
        compressed_ch = add_ros_channel(
            writer, "/camera/compressed", "sensor_msgs/CompressedImage", COMPRESSED_DEF
        )
        info_ch = add_ros_channel(writer, "/camera/camera_info", "sensor_msgs/CameraInfo", CAMERA_INFO_DEF)
        png_ch = add_ros_channel(writer, "/camera/png", "sensor_msgs/CompressedImage", COMPRESSED_DEF)
        webp_ch = add_ros_channel(writer, "/camera/webp", "sensor_msgs/CompressedImage", COMPRESSED_DEF)
        avif_ch = add_ros_channel(writer, "/camera/avif", "sensor_msgs/CompressedImage", COMPRESSED_DEF)
        mono_ch = add_ros_channel(writer, "/camera/mono", "sensor_msgs/Image", IMAGE_DEF)
        bgr_ch = add_ros_channel(writer, "/camera/bgr", "sensor_msgs/Image", IMAGE_DEF)
        ann_schema = writer.register_schema(
            name="foxglove.ImageAnnotations",
            encoding="jsonschema",
            data=json.dumps(ANNOTATIONS_SCHEMA).encode("utf-8"),
        )
        ann_ch = writer.register_channel(
            topic="/camera/annotations", message_encoding="json", schema_id=ann_schema
        )
        rgb = rgb_bytes(raw)
        mono = np.asarray(raw.convert("L"), dtype=np.uint8).tobytes()
        bgr = np.asarray(raw.convert("RGB"), dtype=np.uint8)[:, :, ::-1].tobytes()
        jpeg = jpeg_bytes(compressed)
        png = png_bytes(raw)
        webp = webp_bytes(compressed)
        avif = avif_bytes(compressed)
        for i in range(8):
            stamp = START_NS + i * 200_000_000
            writer.add_message(raw_ch, stamp, encode_image(stamp, "rgb8", rgb, WIDTH, HEIGHT, WIDTH * 3), stamp, i)
            writer.add_message(compressed_ch, stamp, encode_compressed(stamp, "jpeg", jpeg), stamp, i)
            writer.add_message(info_ch, stamp, encode_camera_info(stamp, WIDTH, HEIGHT), stamp, i)
            writer.add_message(png_ch, stamp, encode_compressed(stamp, "png", png), stamp, i)
            writer.add_message(webp_ch, stamp, encode_compressed(stamp, "webp", webp), stamp, i)
            writer.add_message(avif_ch, stamp, encode_compressed(stamp, "avif", avif), stamp, i)
            writer.add_message(mono_ch, stamp, encode_image(stamp, "mono8", mono, WIDTH, HEIGHT, WIDTH), stamp, i)
            writer.add_message(bgr_ch, stamp, encode_image(stamp, "bgr8", bgr, WIDTH, HEIGHT, WIDTH * 3), stamp, i)
            writer.add_message(
                ann_ch,
                stamp,
                json.dumps(annotations_message(stamp)).encode("utf-8"),
                stamp,
                i,
            )
        writer.finish()
    print(f"wrote {path}")


def rccg12_bytes(width, height):
    data = np.zeros((height, width), dtype=np.uint16)
    for y in range(0, height, 2):
        for x in range(0, width, 2):
            data[y, x] = 800  # R
            data[y, x + 1] = 400  # C
            data[y + 1, x] = 400  # C
            data[y + 1, x + 1] = 200  # G
    return data.astype("<u2").tobytes()


def write_rccg_fixture():
    path = os.path.join(HERE, "example-images-rccg.mcap")
    payload = rccg12_bytes(WIDTH, HEIGHT)
    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-slice9-rccg")
        channel = add_ros_channel(writer, "/camera/rccg", "sensor_msgs/Image", IMAGE_DEF)
        writer.add_metadata(
            "foxglove.raw_image_color_correction",
            {
                "topic": "/camera/rccg",
                "m00": "1",
                "m01": "0",
                "m02": "0",
                "m10": "0",
                "m11": "0",
                "m12": "1",
                "m20": "0",
                "m21": "1",
                "m22": "0",
            },
        )
        for i in range(4):
            stamp = START_NS + i * 200_000_000
            writer.add_message(
                channel,
                stamp,
                encode_image(stamp, "rccg12", payload, WIDTH, HEIGHT, WIDTH * 2),
                stamp,
                i,
            )
        writer.finish()
    print(f"wrote {path}")


def ffmpeg_available():
    try:
        subprocess.check_call(["ffmpeg", "-version"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except (OSError, subprocess.CalledProcessError):
        return False


def strip_ivf(payload):
    if len(payload) < 44 or payload[:4] != b"DKIF":
        return payload
    frame_size = struct.unpack_from("<I", payload, 32)[0]
    return payload[44 : 44 + frame_size]


def encode_one_frame(codec_args, suffix):
    with tempfile.TemporaryDirectory() as tmp:
        raw_path = os.path.join(tmp, "frame.png")
        out_path = os.path.join(tmp, f"frame.{suffix}")
        checkerboard(64, 48).save(raw_path)
        cmd = ["ffmpeg", "-y", "-i", raw_path, "-frames:v", "1", "-pix_fmt", "yuv420p", *codec_args, out_path]
        subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with open(out_path, "rb") as handle:
            payload = handle.read()
        if suffix == "ivf":
            payload = strip_ivf(payload)
        return payload


def write_video_fixture():
    path = os.path.join(HERE, "example-images-video.mcap")
    if not ffmpeg_available():
        print("ffmpeg not available; skipped video fixture")
        return
    codecs = {
        "h264": (["-c:v", "libx264", "-profile:v", "baseline", "-bf", "0", "-f", "h264"], "h264"),
        "h265": (["-c:v", "libx265", "-x265-params", "bframes=0:keyint=1", "-f", "hevc"], "h265"),
        "vp9": (["-c:v", "libvpx-vp9", "-f", "ivf"], "ivf"),
        "av1": (["-c:v", "libaom-av1", "-cpu-used", "8", "-f", "obu"], "obu"),
    }
    frames = {}
    for name, (args, suffix) in codecs.items():
        try:
            frames[name] = encode_one_frame(args, suffix)
            print(f"encoded {name}: {len(frames[name])} bytes")
        except subprocess.CalledProcessError as error:
            print(f"failed to encode {name}: {error}")
    if not frames:
        return
    import base64

    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="", library="webviz-slice9-video")
        schema = writer.register_schema(
            name="foxglove.CompressedVideo",
            encoding="jsonschema",
            data=json.dumps(VIDEO_SCHEMA).encode("utf-8"),
        )
        channels = {
            name: writer.register_channel(topic=f"/camera/{name}", message_encoding="json", schema_id=schema)
            for name in frames
        }
        for i in range(4):
            stamp = START_NS + i * 250_000_000
            for name, payload in frames.items():
                message = {
                    "timestamp": stamp_obj(stamp),
                    "frame_id": "camera",
                    "data": base64.b64encode(payload).decode("ascii"),
                    "format": name,
                }
                writer.add_message(
                    channels[name],
                    stamp,
                    json.dumps(message).encode("utf-8"),
                    stamp,
                    i,
                )
        writer.finish()
    print(f"wrote {path}")


def main():
    write_main_fixture()
    write_rccg_fixture()
    write_video_fixture()


if __name__ == "__main__":
    main()

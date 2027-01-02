#!/usr/bin/env python3
"""Generate Image-panel settings fixtures from public ROS / Foxglove schemas."""

import json
import os
import struct

import numpy as np
from mcap.writer import Writer
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
START_NS = 1_700_000_100_000_000_000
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

TF_DEF = """geometry_msgs/TransformStamped[] transforms
================================================================================
MSG: geometry_msgs/TransformStamped
std_msgs/Header header
string child_frame_id
geometry_msgs/Transform transform
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/Transform
geometry_msgs/Vector3 translation
geometry_msgs/Quaternion rotation
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w
"""

MARKER_DEF = """std_msgs/Header header
string ns
int32 id
int32 type
int32 action
geometry_msgs/Pose pose
geometry_msgs/Vector3 scale
std_msgs/ColorRGBA color
duration lifetime
bool frame_locked
geometry_msgs/Point[] points
std_msgs/ColorRGBA[] colors
string text
string mesh_resource
bool mesh_use_embedded_materials
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/Pose
geometry_msgs/Point position
geometry_msgs/Quaternion orientation
================================================================================
MSG: geometry_msgs/Point
float64 x
float64 y
float64 z
================================================================================
MSG: geometry_msgs/Quaternion
float64 x
float64 y
float64 z
float64 w
================================================================================
MSG: geometry_msgs/Vector3
float64 x
float64 y
float64 z
================================================================================
MSG: std_msgs/ColorRGBA
float32 r
float32 g
float32 b
float32 a
================================================================================
MSG: duration
int32 sec
int32 nsec
"""

COLOR = {
    "type": "object",
    "properties": {
        "r": {"type": "number"},
        "g": {"type": "number"},
        "b": {"type": "number"},
        "a": {"type": "number"},
    },
}
META = {
    "type": "array",
    "items": {"type": "object", "properties": {"key": {"type": "string"}, "value": {"type": "string"}}},
}
ANNOTATIONS_SCHEMA = {
    "title": "foxglove.ImageAnnotations",
    "type": "object",
    "properties": {
        "timestamp": {"type": "object", "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}}},
        "metadata": META,
        "circles": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "timestamp": {
                        "type": "object",
                        "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
                    },
                    "position": {"type": "object", "properties": {"x": {"type": "number"}, "y": {"type": "number"}}},
                    "diameter": {"type": "number"},
                    "thickness": {"type": "number"},
                    "fill_color": COLOR,
                    "outline_color": COLOR,
                    "metadata": META,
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
                    "position": {"type": "object", "properties": {"x": {"type": "number"}, "y": {"type": "number"}}},
                    "text": {"type": "string"},
                    "font_size": {"type": "number"},
                    "text_color": COLOR,
                    "background_color": COLOR,
                    "metadata": META,
                },
            },
        },
    },
}

VEC3 = {"type": "object", "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}}}
QUAT = {
    "type": "object",
    "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}, "w": {"type": "number"}},
}
POSE = {"type": "object", "properties": {"position": VEC3, "orientation": QUAT}}
SCENE_SCHEMA = {
    "title": "foxglove.SceneUpdate",
    "type": "object",
    "properties": {
        "deletions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "timestamp": {
                        "type": "object",
                        "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
                    },
                    "type": {"type": "integer"},
                    "id": {"type": "string"},
                },
            },
        },
        "entities": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "timestamp": {
                        "type": "object",
                        "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
                    },
                    "frame_id": {"type": "string"},
                    "id": {"type": "string"},
                    "lifetime": {
                        "type": "object",
                        "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
                    },
                    "frame_locked": {"type": "boolean"},
                    "metadata": META,
                    "arrows": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "pose": POSE,
                                "shaft_length": {"type": "number"},
                                "shaft_diameter": {"type": "number"},
                                "head_length": {"type": "number"},
                                "head_diameter": {"type": "number"},
                                "color": COLOR,
                            },
                        },
                    },
                    "cubes": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {"pose": POSE, "size": VEC3, "color": COLOR},
                        },
                    },
                    "spheres": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {"pose": POSE, "size": VEC3, "color": COLOR},
                        },
                    },
                    "cylinders": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "pose": POSE,
                                "size": VEC3,
                                "bottom_scale": {"type": "number"},
                                "top_scale": {"type": "number"},
                                "color": COLOR,
                            },
                        },
                    },
                    "lines": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "type": {"type": "integer"},
                                "pose": POSE,
                                "thickness": {"type": "number"},
                                "scale_invariant": {"type": "boolean"},
                                "points": {"type": "array", "items": VEC3},
                                "color": COLOR,
                            },
                        },
                    },
                    "triangles": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "pose": POSE,
                                "points": {"type": "array", "items": VEC3},
                                "color": COLOR,
                                "indices": {"type": "array", "items": {"type": "integer"}},
                                "colors": {"type": "array", "items": COLOR},
                            },
                        },
                    },
                    "texts": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "pose": POSE,
                                "billboard": {"type": "boolean"},
                                "font_size": {"type": "number"},
                                "scale_invariant": {"type": "boolean"},
                                "color": COLOR,
                                "text": {"type": "string"},
                            },
                        },
                    },
                    "models": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "pose": POSE,
                                "scale": VEC3,
                                "color": COLOR,
                                "override_color": {"type": "boolean"},
                                "url": {"type": "string"},
                                "media_type": {"type": "string"},
                            },
                        },
                    },
                },
            },
        },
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


def encode_image(stamp_ns, encoding, payload, width, height, step, frame_id="camera"):
    return (
        write_header(0, stamp_ns, frame_id)
        + struct.pack("<II", height, width)
        + write_string(encoding)
        + struct.pack("<BI", 0, step)
        + struct.pack("<I", len(payload))
        + payload
    )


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


def encode_tf(stamp_ns):
    out = struct.pack("<I", 1)
    out += write_header(0, stamp_ns, "camera")
    out += write_string("base_link")
    out += struct.pack("<ddd", 0.0, 0.0, 2.0)
    out += struct.pack("<dddd", 0.0, 0.0, 0.0, 1.0)
    return out


def encode_marker(stamp_ns):
    out = write_header(0, stamp_ns, "base_link")
    out += write_string("cube")
    out += struct.pack("<iii", 1, 1, 0)  # id, CUBE, ADD
    out += struct.pack("<ddd", 0.0, 0.0, 0.0)
    out += struct.pack("<dddd", 0.0, 0.0, 0.0, 1.0)
    out += struct.pack("<ddd", 0.6, 0.4, 0.4)
    out += struct.pack("<ffff", 0.1, 0.9, 0.2, 1.0)
    out += struct.pack("<ii", 0, 0)
    out += struct.pack("<?", False)
    out += struct.pack("<I", 0)
    out += struct.pack("<I", 0)
    out += write_string("")
    out += write_string("")
    out += struct.pack("<?", False)
    return out


def checkerboard():
    image = Image.new("RGB", (WIDTH, HEIGHT), (20, 20, 20))
    draw = ImageDraw.Draw(image)
    for y in range(0, HEIGHT, 16):
        for x in range(0, WIDTH, 16):
            if ((x // 16) + (y // 16)) % 2 == 0:
                draw.rectangle([x, y, x + 15, y + 15], fill=(220, 40, 40))
    return image


def overlay_mask():
    data = np.zeros((HEIGHT, WIDTH), dtype=np.uint8)
    data[16:72, 12:68] = 255
    data[28:56, 24:52] = 40
    return data.tobytes()


def overlay_mismatch():
    data = np.full((60, 80), 180, dtype=np.uint8)
    return data.tobytes()


def add_ros_channel(writer, topic, schema_name, definition):
    schema = writer.register_schema(name=schema_name, encoding="ros1msg", data=definition.encode("utf-8"))
    return writer.register_channel(topic=topic, message_encoding="ros1", schema_id=schema)


def main():
    path = os.path.join(HERE, "example-image-settings.mcap")
    raw = checkerboard()
    rgb = np.asarray(raw.convert("RGB"), dtype=np.uint8).tobytes()
    mono = np.asarray(raw.convert("L"), dtype=np.uint8).tobytes()
    mask = overlay_mask()
    mismatch = overlay_mismatch()
    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-slice31-image-settings")
        raw_ch = add_ros_channel(writer, "/camera/raw", "sensor_msgs/Image", IMAGE_DEF)
        mono_ch = add_ros_channel(writer, "/camera/mono", "sensor_msgs/Image", IMAGE_DEF)
        mask_ch = add_ros_channel(writer, "/camera/mask", "sensor_msgs/Image", IMAGE_DEF)
        mismatch_ch = add_ros_channel(writer, "/camera/mismatch", "sensor_msgs/Image", IMAGE_DEF)
        other_frame_ch = add_ros_channel(writer, "/camera/other_frame", "sensor_msgs/Image", IMAGE_DEF)
        info_ch = add_ros_channel(writer, "/camera/camera_info", "sensor_msgs/CameraInfo", CAMERA_INFO_DEF)
        tf_ch = add_ros_channel(writer, "/tf", "tf2_msgs/TFMessage", TF_DEF)
        marker_ch = add_ros_channel(writer, "/camera/cube", "visualization_msgs/Marker", MARKER_DEF)
        ann_schema = writer.register_schema(
            name="foxglove.ImageAnnotations",
            encoding="jsonschema",
            data=json.dumps(ANNOTATIONS_SCHEMA).encode("utf-8"),
        )
        scene_schema = writer.register_schema(
            name="foxglove.SceneUpdate",
            encoding="jsonschema",
            data=json.dumps(SCENE_SCHEMA).encode("utf-8"),
        )
        ann_ch = writer.register_channel(topic="/camera/annotations", message_encoding="json", schema_id=ann_schema)
        late_ch = writer.register_channel(topic="/camera/annotations_late", message_encoding="json", schema_id=ann_schema)
        scene_ch = writer.register_channel(topic="/camera/scene", message_encoding="json", schema_id=scene_schema)
        for i in range(6):
            stamp = START_NS + i * 200_000_000
            writer.add_message(raw_ch, stamp, encode_image(stamp, "rgb8", rgb, WIDTH, HEIGHT, WIDTH * 3), stamp, i)
            writer.add_message(mono_ch, stamp, encode_image(stamp, "mono8", mono, WIDTH, HEIGHT, WIDTH), stamp, i)
            writer.add_message(mask_ch, stamp, encode_image(stamp, "mono8", mask, WIDTH, HEIGHT, WIDTH), stamp, i)
            writer.add_message(mismatch_ch, stamp, encode_image(stamp, "mono8", mismatch, 80, 60, 80), stamp, i)
            writer.add_message(
                other_frame_ch, stamp, encode_image(stamp, "mono8", mask, WIDTH, HEIGHT, WIDTH, "other_camera"), stamp, i
            )
            writer.add_message(info_ch, stamp, encode_camera_info(stamp, WIDTH, HEIGHT), stamp, i)
            writer.add_message(tf_ch, stamp, encode_tf(stamp), stamp, i)
            writer.add_message(marker_ch, stamp, encode_marker(stamp), stamp, i)
            annotations = {
                "timestamp": stamp_obj(stamp),
                "metadata": [{"key": "source", "value": "settings-fixture"}],
                "circles": [
                    {
                        "timestamp": stamp_obj(stamp),
                        "position": {"x": 40, "y": 40},
                        "diameter": 28,
                        "thickness": 3,
                        "fill_color": {"r": 0, "g": 0, "b": 0, "a": 0},
                        "outline_color": {"r": 0, "g": 1, "b": 0, "a": 1},
                        "metadata": [{"key": "label", "value": "target"}],
                    }
                ],
                "points": [],
                "texts": [
                    {
                        "timestamp": stamp_obj(stamp),
                        "position": {"x": 12, "y": 110},
                        "text": "settings",
                        "font_size": 14,
                        "text_color": {"r": 1, "g": 1, "b": 0, "a": 1},
                        "background_color": {"r": 0, "g": 0, "b": 0, "a": 0.6},
                    }
                ],
            }
            scene = {
                "deletions": [],
                "entities": [
                    {
                        "timestamp": stamp_obj(stamp),
                        "frame_id": "base_link",
                        "id": "box",
                        "lifetime": {"sec": 0, "nsec": 0},
                        "frame_locked": True,
                        "metadata": [{"key": "kind", "value": "scene"}],
                        "arrows": [],
                        "cubes": [
                            {
                                "pose": {
                                    "position": {"x": 0.4, "y": 0.0, "z": 0.0},
                                    "orientation": {"x": 0, "y": 0, "z": 0, "w": 1},
                                },
                                "size": {"x": 0.4, "y": 0.4, "z": 0.4},
                                "color": {"r": 0.2, "g": 0.4, "b": 1.0, "a": 1},
                            }
                        ],
                        "spheres": [],
                        "cylinders": [],
                        "lines": [],
                        "triangles": [],
                        "texts": [],
                        "models": [],
                    }
                ],
            }
            writer.add_message(ann_ch, stamp, json.dumps(annotations).encode("utf-8"), stamp, i)
            late_stamp = stamp + 50_000_000
            late_annotations = {
                "timestamp": stamp_obj(late_stamp),
                "metadata": [{"key": "source", "value": "late-fixture"}],
                "circles": [
                    {
                        "timestamp": stamp_obj(late_stamp),
                        "position": {"x": 120, "y": 40},
                        "diameter": 24,
                        "thickness": 3,
                        "fill_color": {"r": 0, "g": 0, "b": 0, "a": 0},
                        "outline_color": {"r": 1, "g": 0, "b": 1, "a": 1},
                        "metadata": [{"key": "label", "value": "late"}],
                    }
                ],
                "points": [],
                "texts": [],
            }
            writer.add_message(late_ch, stamp, json.dumps(late_annotations).encode("utf-8"), stamp, i)
            writer.add_message(scene_ch, stamp, json.dumps(scene).encode("utf-8"), stamp, i)
        writer.finish()
    print(f"wrote {path}")


if __name__ == "__main__":
    main()

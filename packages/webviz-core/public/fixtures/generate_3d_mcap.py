#!/usr/bin/env python3
"""Generate local 3D-panel fixtures from public ROS schemas.

Requires: pip package mcap
"""

import base64
import json
import math
import os
import struct

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
START_NS = 1_700_000_100_000_000_000


def stamp(offset_ns):
    total = START_NS + offset_ns
    return {"sec": total // 1_000_000_000, "nsec": total % 1_000_000_000}


def header(frame_id, offset_ns, seq):
    return {"seq": seq, "stamp": stamp(offset_ns), "frame_id": frame_id}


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

TF_SCHEMA = {
    "title": "tf2_msgs/TFMessage",
    "type": "object",
    "properties": {
        "transforms": {
            "type": "array",
            "items": {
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
                    "child_frame_id": {"type": "string"},
                    "transform": {
                        "type": "object",
                        "properties": {
                            "translation": {
                                "type": "object",
                                "properties": {
                                    "x": {"type": "number"},
                                    "y": {"type": "number"},
                                    "z": {"type": "number"},
                                },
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
                    },
                },
            },
        }
    },
}

POINTCLOUD_SCHEMA = {
    "title": "sensor_msgs/PointCloud2",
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
        "height": {"type": "integer"},
        "width": {"type": "integer"},
        "fields": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "offset": {"type": "integer"},
                    "datatype": {"type": "integer"},
                    "count": {"type": "integer"},
                },
            },
        },
        "is_bigendian": {"type": "boolean"},
        "point_step": {"type": "integer"},
        "row_step": {"type": "integer"},
        "data": {"type": "string", "contentEncoding": "base64"},
        "is_dense": {"type": "boolean"},
    },
}

STRING_SCHEMA = {
    "title": "std_msgs/String",
    "type": "object",
    "properties": {"data": {"type": "string"}},
}

POSE_SCHEMA = {
    "title": "geometry_msgs/PoseStamped",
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
    },
}


def yaw_quat(yaw):
    return {"x": 0.0, "y": 0.0, "z": math.sin(yaw / 2.0), "w": math.cos(yaw / 2.0)}


def marker_message(offset_ns, seq, x):
    return {
        "header": header("base_link", offset_ns, seq),
        "ns": "",
        "id": 0,
        "type": 1,
        "action": 0,
        "pose": {
            "position": {"x": x, "y": 0.0, "z": 1.2},
            "orientation": {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0},
        },
        "scale": {"x": 1.4, "y": 1.4, "z": 1.4},
        "color": {"r": 0.1, "g": 0.9, "b": 0.2, "a": 1.0},
        "lifetime": {"sec": 0, "nsec": 0},
        "frame_locked": False,
        "text": "",
        "mesh_resource": "",
        "mesh_use_embedded_materials": False,
    }


def tf_message(offset_ns, seq, x, yaw):
    time_header_world = header("world", offset_ns, seq)
    time_header_base = header("base_link", offset_ns, seq)
    return {
        "transforms": [
            {
                "header": time_header_world,
                "child_frame_id": "base_link",
                "transform": {
                    "translation": {"x": x, "y": 0.0, "z": 0.0},
                    "rotation": yaw_quat(yaw),
                },
            },
            {
                "header": time_header_base,
                "child_frame_id": "lidar",
                "transform": {
                    "translation": {"x": 0.0, "y": 0.0, "z": 0.4},
                    "rotation": {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0},
                },
            },
        ]
    }


def pointcloud_message(offset_ns, seq):
    points = []
    for i in range(12):
        angle = i * math.pi / 6.0
        points.append((2.2 * math.cos(angle), 2.2 * math.sin(angle), 0.15, float(i)))
    raw = b"".join(struct.pack("<ffff", x, y, z, intensity) for x, y, z, intensity in points)
    return {
        "header": header("lidar", offset_ns, seq),
        "height": 1,
        "width": len(points),
        "fields": [
            {"name": "x", "offset": 0, "datatype": 7, "count": 1},
            {"name": "y", "offset": 4, "datatype": 7, "count": 1},
            {"name": "z", "offset": 8, "datatype": 7, "count": 1},
            {"name": "intensity", "offset": 12, "datatype": 7, "count": 1},
        ],
        "is_bigendian": False,
        "point_step": 16,
        "row_step": 16 * len(points),
        "data": base64.b64encode(raw).decode("ascii"),
        "is_dense": True,
    }


def pose_message(offset_ns, seq, x):
    return {
        "header": header("base_link", offset_ns, seq),
        "pose": {
            "position": {"x": x, "y": 0.0, "z": 0.0},
            "orientation": {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0},
        },
    }


def write_glb(path):
    # Unit cube, bright magenta, with positions, normals, and indices.
    positions = []
    normals = []
    indices = []
    faces = [
        ([0, 0, 1], [(-0.5, -0.5, 0.5), (0.5, -0.5, 0.5), (0.5, 0.5, 0.5), (-0.5, 0.5, 0.5)]),
        ([0, 0, -1], [(-0.5, 0.5, -0.5), (0.5, 0.5, -0.5), (0.5, -0.5, -0.5), (-0.5, -0.5, -0.5)]),
        ([0, 1, 0], [(-0.5, 0.5, -0.5), (-0.5, 0.5, 0.5), (0.5, 0.5, 0.5), (0.5, 0.5, -0.5)]),
        ([0, -1, 0], [(-0.5, -0.5, 0.5), (-0.5, -0.5, -0.5), (0.5, -0.5, -0.5), (0.5, -0.5, 0.5)]),
        ([1, 0, 0], [(0.5, -0.5, -0.5), (0.5, 0.5, -0.5), (0.5, 0.5, 0.5), (0.5, -0.5, 0.5)]),
        ([-1, 0, 0], [(-0.5, -0.5, 0.5), (-0.5, 0.5, 0.5), (-0.5, 0.5, -0.5), (-0.5, -0.5, -0.5)]),
    ]
    for normal, verts in faces:
        base = len(positions) // 3
        for vx, vy, vz in verts:
            positions.extend([vx, vy, vz])
            normals.extend(normal)
        indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])

    pos_bytes = struct.pack("<" + "f" * len(positions), *positions)
    nrm_bytes = struct.pack("<" + "f" * len(normals), *normals)
    idx_bytes = struct.pack("<" + "H" * len(indices), *indices)
    while len(idx_bytes) % 4:
        idx_bytes += b"\x00"
    blob = pos_bytes + nrm_bytes + idx_bytes
    json_dict = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [
            {
                "primitives": [
                    {
                        "attributes": {"POSITION": 0, "NORMAL": 1},
                        "indices": 2,
                        "material": 0,
                    }
                ]
            }
        ],
        "materials": [
            {
                "pbrMetallicRoughness": {
                    "baseColorFactor": [0.95, 0.15, 0.85, 1.0],
                    "metallicFactor": 0.0,
                    "roughnessFactor": 1.0,
                }
            }
        ],
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(pos_bytes), "target": 34962},
            {"buffer": 0, "byteOffset": len(pos_bytes), "byteLength": len(nrm_bytes), "target": 34962},
            {
                "buffer": 0,
                "byteOffset": len(pos_bytes) + len(nrm_bytes),
                "byteLength": len(indices) * 2,
                "target": 34963,
            },
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": 24,
                "type": "VEC3",
                "min": [-0.5, -0.5, -0.5],
                "max": [0.5, 0.5, 0.5],
            },
            {"bufferView": 1, "componentType": 5126, "count": 24, "type": "VEC3"},
            {"bufferView": 2, "componentType": 5123, "count": 36, "type": "SCALAR"},
        ],
    }
    json_bytes = json.dumps(json_dict, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    total = 12 + 8 + len(json_bytes) + 8 + len(blob)
    with open(path, "wb") as out:
        out.write(struct.pack("<III", 0x46546C67, 2, total))
        out.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        out.write(json_bytes)
        out.write(struct.pack("<II", len(blob), 0x004E4942))
        out.write(blob)
    print(f"wrote {path}")


def ros_str(text):
    encoded = text.encode("utf-8")
    return struct.pack("<I", len(encoded)) + encoded


def ros_header(frame_id, offset_ns, seq):
    time = stamp(offset_ns)
    return struct.pack("<III", seq, time["sec"], time["nsec"]) + ros_str(frame_id)


def ros_marker(offset_ns, seq, x):
    payload = ros_header("base_link", offset_ns, seq)
    payload += ros_str("")
    payload += struct.pack("<iii", 0, 1, 0)
    # Keep the marker beside the origin so URDF and glTF geometry stay visible.
    payload += struct.pack("<ddddddd", 3.4, 0.0, 0.7, 0.0, 0.0, 0.0, 1.0)
    payload += struct.pack("<ddd", 1.2, 1.2, 1.2)
    payload += struct.pack("<ffff", 0.1, 0.95, 0.2, 1.0)
    payload += struct.pack("<ii", 0, 0)
    payload += struct.pack("<?", False)
    payload += struct.pack("<I", 0)  # points
    payload += struct.pack("<I", 0)  # colors
    payload += ros_str("")
    payload += ros_str("")
    payload += struct.pack("<?", False)
    return payload


def ros_tf(offset_ns, seq, x, yaw):
    q = yaw_quat(yaw)
    transforms = [
        ("world", "base_link", (x, 0.0, 0.0), (q["x"], q["y"], q["z"], q["w"])),
        ("base_link", "lidar", (0.0, 0.0, 0.4), (0.0, 0.0, 0.0, 1.0)),
    ]
    payload = struct.pack("<I", len(transforms))
    for parent, child, translation, rotation in transforms:
        payload += ros_header(parent, offset_ns, seq)
        payload += ros_str(child)
        payload += struct.pack("<ddddddd", *(translation + rotation))
    return payload


def ros_cloud(offset_ns, seq):
    points = []
    for i in range(16):
        angle = i * math.pi / 8.0
        points.append((2.2 * math.cos(angle), 2.2 * math.sin(angle), 0.15, float(i)))
    raw = b"".join(struct.pack("<ffff", *point) for point in points)
    payload = ros_header("lidar", offset_ns, seq)
    payload += struct.pack("<II", 1, len(points))
    fields = [("x", 0), ("y", 4), ("z", 8), ("intensity", 12)]
    payload += struct.pack("<I", len(fields))
    for name, offset in fields:
        payload += ros_str(name) + struct.pack("<IBI", offset, 7, 1)
    payload += struct.pack("<?II", False, 16, 16 * len(points))
    payload += struct.pack("<I", len(raw)) + raw
    payload += struct.pack("<?", True)
    return payload


def ros_pose(offset_ns, seq, x):
    return ros_header("base_link", offset_ns, seq) + struct.pack("<ddddddd", x, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0)


MARKER_DEF = """Header header
string ns
int32 id
int32 type
int32 action
Pose pose
Vector3 scale
ColorRGBA color
duration lifetime
bool frame_locked
Point[] points
ColorRGBA[] colors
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
Point position
Quaternion orientation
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
"""

TF_DEF = """geometry_msgs/TransformStamped[] transforms
================================================================================
MSG: geometry_msgs/TransformStamped
Header header
string child_frame_id
Transform transform
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/Transform
Vector3 translation
Quaternion rotation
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

CLOUD_DEF = """Header header
uint32 height
uint32 width
PointField[] fields
bool is_bigendian
uint32 point_step
uint32 row_step
uint8[] data
bool is_dense
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: sensor_msgs/PointField
string name
uint32 offset
uint8 datatype
uint32 count
"""

POSE_DEF = """Header header
Pose pose
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: geometry_msgs/Pose
Point position
Quaternion orientation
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
"""


def write_mcap(path, urdf_xml):
    with open(path, "wb") as out:
        writer = Writer(out)
        writer.start(profile="ros1", library="webviz-slice10-3d")
        schemas = {
            "marker": writer.register_schema(
                name="visualization_msgs/Marker", encoding="ros1msg", data=MARKER_DEF.encode("utf-8")
            ),
            "tf": writer.register_schema(name="tf2_msgs/TFMessage", encoding="ros1msg", data=TF_DEF.encode("utf-8")),
            "cloud": writer.register_schema(
                name="sensor_msgs/PointCloud2", encoding="ros1msg", data=CLOUD_DEF.encode("utf-8")
            ),
            "string": writer.register_schema(name="std_msgs/String", encoding="ros1msg", data=b"string data\n"),
            "pose": writer.register_schema(
                name="geometry_msgs/PoseStamped", encoding="ros1msg", data=POSE_DEF.encode("utf-8")
            ),
        }
        # TF, PointCloud2, pose, and robot description stay JSON because that path already
        # decoded in this app. Marker uses ROS 1 so int32 fields survive binary rewrite.
        json_schemas = {
            "tf": writer.register_schema(
                name="tf2_msgs/TFMessage", encoding="jsonschema", data=json.dumps(TF_SCHEMA).encode("utf-8")
            ),
            "cloud": writer.register_schema(
                name="sensor_msgs/PointCloud2", encoding="jsonschema", data=json.dumps(POINTCLOUD_SCHEMA).encode("utf-8")
            ),
            "string": writer.register_schema(
                name="std_msgs/String", encoding="jsonschema", data=json.dumps(STRING_SCHEMA).encode("utf-8")
            ),
            "pose": writer.register_schema(
                name="geometry_msgs/PoseStamped", encoding="jsonschema", data=json.dumps(POSE_SCHEMA).encode("utf-8")
            ),
        }
        channels = {
            "marker": writer.register_channel(topic="/cube_marker", message_encoding="ros1", schema_id=schemas["marker"]),
            "tf": writer.register_channel(topic="/tf", message_encoding="json", schema_id=json_schemas["tf"]),
            "cloud": writer.register_channel(topic="/points", message_encoding="json", schema_id=json_schemas["cloud"]),
            "urdf": writer.register_channel(
                topic="/robot_description", message_encoding="json", schema_id=json_schemas["string"]
            ),
            "pose": writer.register_channel(topic="/robot_pose", message_encoding="json", schema_id=json_schemas["pose"]),
        }
        for i in range(21):
            offset_ns = i * 100_000_000
            log_time = START_NS + offset_ns
            x = 0.15 * i
            yaw = 0.08 * i
            writer.add_message(
                channel_id=channels["tf"],
                log_time=log_time,
                data=json.dumps(tf_message(offset_ns, i, x, yaw)).encode("utf-8"),
                publish_time=log_time,
                sequence=i,
            )
            writer.add_message(
                channel_id=channels["marker"],
                log_time=log_time,
                data=ros_marker(offset_ns, i, x),
                publish_time=log_time,
                sequence=i,
            )
            writer.add_message(
                channel_id=channels["cloud"],
                log_time=log_time,
                data=json.dumps(pointcloud_message(offset_ns, i)).encode("utf-8"),
                publish_time=log_time,
                sequence=i,
            )
            writer.add_message(
                channel_id=channels["pose"],
                log_time=log_time,
                data=json.dumps(pose_message(offset_ns, i, x)).encode("utf-8"),
                publish_time=log_time,
                sequence=i,
            )
            if i == 0:
                writer.add_message(
                    channel_id=channels["urdf"],
                    log_time=log_time,
                    data=json.dumps({"data": urdf_xml}).encode("utf-8"),
                    publish_time=log_time,
                    sequence=i,
                )
        writer.finish()
    print(f"wrote {path}")


def main():
    urdf_path = os.path.join(HERE, "simple-robot.urdf")
    with open(urdf_path, "r", encoding="utf-8") as handle:
        urdf_xml = handle.read()
    write_glb(os.path.join(HERE, "simple-cube.glb"))
    write_mcap(os.path.join(HERE, "example-3d.mcap"), urdf_xml)


if __name__ == "__main__":
    main()

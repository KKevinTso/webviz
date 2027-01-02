#!/usr/bin/env python3
"""Generate remaining 3D-panel fixtures from public ROS and Foxglove schemas."""

import base64
import json
import math
import os
import struct
import subprocess

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
START_NS = 1_700_000_200_000_000_000


def stamp(offset_ns):
    total = START_NS + offset_ns
    return {"sec": total // 1_000_000_000, "nsec": total % 1_000_000_000}


def header(frame_id, offset_ns, seq):
    return {"seq": seq, "stamp": stamp(offset_ns), "frame_id": frame_id}


POSE = {
    "type": "object",
    "properties": {
        "position": {"type": "object", "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}}},
        "orientation": {
            "type": "object",
            "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}, "w": {"type": "number"}},
        },
    },
}
COLOR = {
    "type": "object",
    "properties": {"r": {"type": "number"}, "g": {"type": "number"}, "b": {"type": "number"}, "a": {"type": "number"}},
}
TIME = {"type": "object", "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}}}


def schema(title, properties):
    return {"title": title, "type": "object", "properties": properties}


def ident():
    return {"position": {"x": 0, "y": 0, "z": 0}, "orientation": {"x": 0, "y": 0, "z": 0, "w": 1}}


def write_draco(path):
    script = r"""
const draco3d = require("draco3d");
const fs = require("fs");
const path = require("path");
const wasmBinary = fs.readFileSync(path.join(path.dirname(require.resolve("draco3d")), "draco_encoder.wasm"));
draco3d.createEncoderModule({ wasmBinary }).then((module) => {
  const encoder = new module.Encoder();
  const builder = new module.PointCloudBuilder();
  const cloud = new module.PointCloud();
  const points = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    points.push(Math.cos(a) * 1.4, Math.sin(a) * 1.4, 0.35);
  }
  builder.AddFloatAttribute(cloud, module.POSITION, 24, 3, points);
  const output = new module.DracoInt8Array();
  encoder.EncodePointCloudToDracoBuffer(cloud, true, output);
  const bytes = Buffer.alloc(output.size());
  for (let i = 0; i < output.size(); i++) bytes[i] = output.GetValue(i) & 0xff;
  fs.writeFileSync(process.argv[1], bytes);
  module.destroy(output);
  module.destroy(cloud);
  module.destroy(builder);
  module.destroy(encoder);
});
"""
    subprocess.check_call(
        ["node", "-e", script, path],
        cwd=os.path.join(HERE, "../.."),
    )


def main():
    draco_path = os.path.join(HERE, "compressed-points.drc")
    write_draco(draco_path)
    with open(draco_path, "rb") as handle:
        draco_bytes = list(handle.read())

    video_path = os.path.join(HERE, "camera-video.h264")
    subprocess.check_call([
        "ffmpeg", "-y", "-f", "lavfi", "-i", "color=c=orange:s=32x24:d=1",
        "-vf", "drawbox=x=4:y=4:w=12:h=12:color=blue:t=fill",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "1", "-bf", "0",
        "-f", "h264", video_path,
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with open(video_path, "rb") as handle:
        video_bytes = handle.read()

    path = os.path.join(HERE, "example-3d-remaining.mcap")
    with open(path, "wb") as stream:
        writer = Writer(stream)
        writer.start()
        schemas = {
            "tf": writer.register_schema(
                name="tf2_msgs/TFMessage",
                encoding="jsonschema",
                data=json.dumps(
                    schema(
                        "tf2_msgs/TFMessage",
                        {
                            "transforms": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "header": {
                                            "type": "object",
                                            "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}},
                                        },
                                        "child_frame_id": {"type": "string"},
                                        "transform": {
                                            "type": "object",
                                            "properties": {
                                                "translation": {"type": "object", "properties": {"x": {"type": "number"}, "y": {"type": "number"}, "z": {"type": "number"}}},
                                                "rotation": POSE["properties"]["orientation"],
                                            },
                                        },
                                    },
                                },
                            }
                        },
                    )
                ).encode("utf-8"),
            ),
            "scene": writer.register_schema(
                name="foxglove.SceneUpdate",
                encoding="jsonschema",
                data=json.dumps(
                    schema(
                        "foxglove.SceneUpdate",
                        {
                            "entities": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "timestamp": TIME,
                                        "frame_id": {"type": "string"},
                                        "id": {"type": "string"},
                                        "cubes": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "size": POSE["properties"]["position"], "color": COLOR}}},
                                        "spheres": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "size": POSE["properties"]["position"], "color": COLOR}}},
                                        "cylinders": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "size": POSE["properties"]["position"], "color": COLOR}}},
                                        "arrows": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "shaft_length": {"type": "number"}, "shaft_diameter": {"type": "number"}, "head_length": {"type": "number"}, "head_diameter": {"type": "number"}, "color": COLOR}}},
                                        "lines": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "type": {"type": "integer"}, "thickness": {"type": "number"}, "points": {"type": "array", "items": POSE["properties"]["position"]}, "color": COLOR}}},
                                        "triangles": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "points": {"type": "array", "items": POSE["properties"]["position"]}, "color": COLOR}}},
                                        "texts": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "text": {"type": "string"}, "font_size": {"type": "number"}, "color": COLOR}}},
                                        "models": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "scale": POSE["properties"]["position"], "url": {"type": "string"}, "color": COLOR}}},
                                    },
                                },
                            }
                        },
                    )
                ).encode("utf-8"),
            ),
            "cloud": writer.register_schema(name="sensor_msgs/PointCloud2", encoding="jsonschema", data=json.dumps(schema("sensor_msgs/PointCloud2", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "height": {"type": "integer"}, "width": {"type": "integer"}, "fields": {"type": "array", "items": {"type": "object", "properties": {"name": {"type": "string"}, "offset": {"type": "integer"}, "datatype": {"type": "integer"}, "count": {"type": "integer"}}}}, "is_bigendian": {"type": "boolean"}, "point_step": {"type": "integer"}, "row_step": {"type": "integer"}, "data": {"type": "string", "contentEncoding": "base64"}, "is_dense": {"type": "boolean"}})).encode()),
            "compressed": writer.register_schema(name="foxglove.CompressedPointCloud", encoding="jsonschema", data=json.dumps(schema("foxglove.CompressedPointCloud", {"timestamp": TIME, "frame_id": {"type": "string"}, "pose": POSE, "data": {"type": "string", "contentEncoding": "base64"}, "format": {"type": "string"}})).encode()),
            "scan": writer.register_schema(name="sensor_msgs/LaserScan", encoding="jsonschema", data=json.dumps(schema("sensor_msgs/LaserScan", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "angle_min": {"type": "number"}, "angle_max": {"type": "number"}, "angle_increment": {"type": "number"}, "time_increment": {"type": "number"}, "scan_time": {"type": "number"}, "range_min": {"type": "number"}, "range_max": {"type": "number"}, "ranges": {"type": "array", "items": {"type": "number"}}, "intensities": {"type": "array", "items": {"type": "number"}}})).encode()),
            "grid": writer.register_schema(name="nav_msgs/OccupancyGrid", encoding="jsonschema", data=json.dumps(schema("nav_msgs/OccupancyGrid", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "info": {"type": "object", "properties": {"map_load_time": TIME, "resolution": {"type": "number"}, "width": {"type": "integer"}, "height": {"type": "integer"}, "origin": POSE}}, "data": {"type": "array", "items": {"type": "integer"}}})).encode()),
            "voxel": writer.register_schema(name="foxglove.VoxelGrid", encoding="jsonschema", data=json.dumps(schema("foxglove.VoxelGrid", {"timestamp": TIME, "frame_id": {"type": "string"}, "pose": POSE, "row_count": {"type": "integer"}, "column_count": {"type": "integer"}, "cell_size": POSE["properties"]["position"], "slice_stride": {"type": "integer"}, "row_stride": {"type": "integer"}, "cell_stride": {"type": "integer"}, "fields": {"type": "array", "items": {"type": "object", "properties": {"name": {"type": "string"}, "offset": {"type": "integer"}, "type": {"type": "integer"}}}}, "data": {"type": "string", "contentEncoding": "base64"}})).encode()),
            "path": writer.register_schema(name="nav_msgs/Path", encoding="jsonschema", data=json.dumps(schema("nav_msgs/Path", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "poses": {"type": "array", "items": {"type": "object", "properties": {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "pose": POSE}}}})).encode()),
            "pose": writer.register_schema(name="geometry_msgs/PoseStamped", encoding="jsonschema", data=json.dumps(schema("geometry_msgs/PoseStamped", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "pose": POSE})).encode()),
            "image": writer.register_schema(name="sensor_msgs/Image", encoding="jsonschema", data=json.dumps(schema("sensor_msgs/Image", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "height": {"type": "integer"}, "width": {"type": "integer"}, "encoding": {"type": "string"}, "is_bigendian": {"type": "integer"}, "step": {"type": "integer"}, "data": {"type": "string", "contentEncoding": "base64"}})).encode()),
            "info": writer.register_schema(name="sensor_msgs/CameraInfo", encoding="jsonschema", data=json.dumps(schema("sensor_msgs/CameraInfo", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "height": {"type": "integer"}, "width": {"type": "integer"}, "distortion_model": {"type": "string"}, "D": {"type": "array", "items": {"type": "number"}}, "K": {"type": "array", "items": {"type": "number"}}, "R": {"type": "array", "items": {"type": "number"}}, "P": {"type": "array", "items": {"type": "number"}}, "binning_x": {"type": "integer"}, "binning_y": {"type": "integer"}})).encode()),
            "joints": writer.register_schema(name="sensor_msgs/JointState", encoding="jsonschema", data=json.dumps(schema("sensor_msgs/JointState", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "name": {"type": "array", "items": {"type": "string"}}, "position": {"type": "array", "items": {"type": "number"}}, "velocity": {"type": "array", "items": {"type": "number"}}, "effort": {"type": "array", "items": {"type": "number"}}})).encode()),
            "marker": writer.register_schema(name="visualization_msgs/Marker", encoding="jsonschema", data=json.dumps(schema("visualization_msgs/Marker", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "ns": {"type": "string"}, "id": {"type": "integer"}, "type": {"type": "integer"}, "action": {"type": "integer"}, "pose": POSE, "scale": POSE["properties"]["position"], "color": COLOR, "lifetime": TIME, "frame_locked": {"type": "boolean"}, "points": {"type": "array", "items": POSE["properties"]["position"]}, "colors": {"type": "array", "items": COLOR}, "text": {"type": "string"}, "mesh_resource": {"type": "string"}, "mesh_use_embedded_materials": {"type": "boolean"}})).encode()),
            "fix": writer.register_schema(name="sensor_msgs/NavSatFix", encoding="jsonschema", data=json.dumps(schema("sensor_msgs/NavSatFix", {"header": {"type": "object"}, "latitude": {"type": "number"}, "longitude": {"type": "number"}, "altitude": {"type": "number"}})).encode()),
            "late": writer.register_schema(name="foxglove.SceneUpdate", encoding="jsonschema", data=json.dumps(schema("foxglove.SceneUpdate", {"entities": {"type": "array", "items": {"type": "object", "properties": {"timestamp": TIME, "frame_id": {"type": "string"}, "id": {"type": "string"}, "cubes": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "size": POSE["properties"]["position"], "color": COLOR}}}}}}} )).encode()),
            "fggrid": writer.register_schema(name="foxglove.Grid", encoding="jsonschema", data=json.dumps(schema("foxglove.Grid", {"timestamp": TIME, "frame_id": {"type": "string"}, "pose": POSE, "column_count": {"type": "integer"}, "cell_size": POSE["properties"]["position"], "row_stride": {"type": "integer"}, "cell_stride": {"type": "integer"}, "fields": {"type": "array", "items": {"type": "object"}}, "data": {"type": "string", "contentEncoding": "base64"}})).encode()),
            "gridmap": writer.register_schema(name="grid_map_msgs/GridMap", encoding="jsonschema", data=json.dumps(schema("grid_map_msgs/GridMap", {"info": {"type": "object", "properties": {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "resolution": {"type": "number"}, "length_x": {"type": "number"}, "length_y": {"type": "number"}, "pose": POSE}}, "layers": {"type": "array", "items": {"type": "string"}}, "basic_layers": {"type": "array", "items": {"type": "string"}}, "data": {"type": "array", "items": {"type": "object", "properties": {"layout": {"type": "object"}, "data": {"type": "array", "items": {"type": "number"}}}}}})).encode()),
            "mapupdate": writer.register_schema(name="map_msgs/OccupancyGridUpdate", encoding="jsonschema", data=json.dumps(schema("map_msgs/OccupancyGridUpdate", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "x": {"type": "integer"}, "y": {"type": "integer"}, "width": {"type": "integer"}, "height": {"type": "integer"}, "data": {"type": "array", "items": {"type": "integer"}}})).encode()),
            "velodyne": writer.register_schema(name="velodyne_msgs/VelodyneScan", encoding="jsonschema", data=json.dumps(schema("velodyne_msgs/VelodyneScan", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "packets": {"type": "array", "items": {"type": "object", "properties": {"stamp": TIME, "data": {"type": "string", "contentEncoding": "base64"}}}}})).encode()),
            "video": writer.register_schema(name="foxglove.CompressedVideo", encoding="jsonschema", data=json.dumps(schema("foxglove.CompressedVideo", {"timestamp": TIME, "frame_id": {"type": "string"}, "data": {"type": "string", "contentEncoding": "base64"}, "format": {"type": "string"}})).encode()),
            "depth": writer.register_schema(name="sensor_msgs/Image", encoding="jsonschema", data=json.dumps(schema("sensor_msgs/Image", {"header": {"type": "object", "properties": {"seq": {"type": "integer"}, "stamp": TIME, "frame_id": {"type": "string"}}}, "height": {"type": "integer"}, "width": {"type": "integer"}, "encoding": {"type": "string"}, "is_bigendian": {"type": "integer"}, "step": {"type": "integer"}, "data": {"type": "string", "contentEncoding": "base64"}})).encode()),
            "logdepth": writer.register_schema(name="foxglove.SceneUpdate", encoding="jsonschema", data=json.dumps(schema("foxglove.SceneUpdate", {"entities": {"type": "array", "items": {"type": "object", "properties": {"timestamp": TIME, "frame_id": {"type": "string"}, "id": {"type": "string"}, "cubes": {"type": "array", "items": {"type": "object", "properties": {"pose": POSE, "size": POSE["properties"]["position"], "color": COLOR}}}}}}} )).encode()),
        }
        channels = {name: writer.register_channel(topic=topic, message_encoding="json", schema_id=schemas[name]) for name, topic in {
            "tf": "/tf",
            "scene": "/scene",
            "cloud": "/points",
            "compressed": "/compressed_points",
            "scan": "/scan",
            "grid": "/map",
            "voxel": "/voxels",
            "path": "/path",
            "pose": "/pose",
            "image": "/camera/image",
            "info": "/camera/camera_info",
            "joints": "/joint_states",
            "marker": "/mesh_marker",
            "fix": "/fix",
            "late": "/scene_late",
            "fggrid": "/foxglove_grid",
            "gridmap": "/grid_map",
            "mapupdate": "/map_updates",
            "velodyne": "/velodyne",
            "video": "/camera/video",
            "depth": "/camera/depth",
            "logdepth": "/log_depth",
        }.items()}

        width, height = 32, 24
        image = []
        for y in range(height):
            for x in range(width):
                image.extend([220 if (x // 4 + y // 4) % 2 == 0 else 30, 80, 200 if x > 16 else 40])

        for i in range(12):
            offset = i * 100_000_000
            log_time = START_NS + offset
            yaw = 0.15 * i
            writer.add_message(channels["tf"], log_time, json.dumps({
                "transforms": [
                    {"header": header("world", offset, i), "child_frame_id": "base_link", "transform": {"translation": {"x": 0.1 * i, "y": 0, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0, "w": 1}}},
                    # Optical frame pitched down so plane projection hits the world XY plane.
                    {"header": header("base_link", offset, i), "child_frame_id": "camera", "transform": {"translation": {"x": 0.4, "y": 0, "z": 1.4}, "rotation": {"x": -0.6648724087367018, "y": 0.664872408736702, "z": -0.24071701248697824, "w": 0.24071701248697824}}},
                    {"header": header("world", offset, i), "child_frame_id": "enu", "transform": {"translation": {"x": 0, "y": 0, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0, "w": 1}}},
                ]
            }).encode(), log_time, i)
            scene = {
                "entities": [{
                    "timestamp": stamp(offset),
                    "frame_id": "world",
                    "id": "demo",
                    "cubes": [{"pose": {"position": {"x": -1.2, "y": 0, "z": 0.3}, "orientation": ident()["orientation"]}, "size": {"x": 0.4, "y": 0.4, "z": 0.4}, "color": {"r": 0.1, "g": 0.85, "b": 0.3, "a": 1}}],
                    "spheres": [{"pose": {"position": {"x": -0.6, "y": 0, "z": 0.3}, "orientation": ident()["orientation"]}, "size": {"x": 0.35, "y": 0.35, "z": 0.35}, "color": {"r": 0.2, "g": 0.4, "b": 1, "a": 1}}],
                    "cylinders": [{"pose": {"position": {"x": 0, "y": 0, "z": 0.3}, "orientation": ident()["orientation"]}, "size": {"x": 0.3, "y": 0.3, "z": 0.5}, "color": {"r": 1, "g": 0.5, "b": 0.1, "a": 1}}],
                    "arrows": [{"pose": ident(), "shaft_length": 0.6, "shaft_diameter": 0.08, "head_length": 0.2, "head_diameter": 0.16, "color": {"r": 1, "g": 0.2, "b": 0.2, "a": 1}}],
                    "lines": [{"pose": ident(), "type": 0, "thickness": 0.05, "points": [{"x": -1.5, "y": -1, "z": 0.05}, {"x": 1.5, "y": -1, "z": 0.05}], "color": {"r": 1, "g": 1, "b": 0.2, "a": 1}}],
                    "triangles": [{"pose": ident(), "points": [{"x": 0.8, "y": 0.6, "z": 0.05}, {"x": 1.4, "y": 0.6, "z": 0.05}, {"x": 1.1, "y": 1.2, "z": 0.4}], "color": {"r": 1, "g": 0.85, "b": 0.1, "a": 1}}],
                    "texts": [{"pose": {"position": {"x": 0, "y": 1.3, "z": 0.6}, "orientation": ident()["orientation"]}, "text": "SceneUpdate", "font_size": 0.25, "color": {"r": 1, "g": 1, "b": 1, "a": 1}}],
                    "models": [{"pose": {"position": {"x": 1.6, "y": 0, "z": 0}, "orientation": ident()["orientation"]}, "scale": {"x": 1, "y": 1, "z": 1}, "url": "/fixtures/scene-cube.glb", "color": {"r": 0.9, "g": 0.2, "b": 0.8, "a": 1}}],
                }]
            }
            writer.add_message(channels["scene"], log_time, json.dumps(scene).encode(), log_time, i)
            late = json.loads(json.dumps(scene))
            late["entities"][0]["id"] = "late"
            late["entities"][0]["cubes"][0]["pose"]["position"]["y"] = 1.4
            late["entities"][0]["cubes"][0]["color"] = {"r": 0.95, "g": 0.2, "b": 0.7, "a": 1}
            # Same stamp as /scene, but the message arrives 50 ms later in log time.
            writer.add_message(channels["late"], log_time + 50_000_000, json.dumps(late).encode(), log_time + 50_000_000, i)
            cloud_count = 48
            cloud_bytes = b"".join(
                struct.pack(
                    "<fff",
                    math.cos((p / cloud_count) * math.pi * 2) * 1.15,
                    math.sin((p / cloud_count) * math.pi * 2) * 1.15 + 0.2,
                    0.15,
                )
                for p in range(cloud_count)
            )
            writer.add_message(channels["cloud"], log_time, json.dumps({
                "header": header("world", offset, i),
                "height": 1,
                "width": cloud_count,
                "fields": [{"name": "x", "offset": 0, "datatype": 7, "count": 1}, {"name": "y", "offset": 4, "datatype": 7, "count": 1}, {"name": "z", "offset": 8, "datatype": 7, "count": 1}],
                "is_bigendian": False,
                "point_step": 12,
                "row_step": cloud_count * 12,
                "data": base64.b64encode(cloud_bytes).decode("ascii"),
                "is_dense": True,
            }).encode(), log_time, i)
            writer.add_message(channels["compressed"], log_time, json.dumps({
                "timestamp": stamp(offset),
                "frame_id": "world",
                "pose": ident(),
                "data": base64.b64encode(bytes(draco_bytes)).decode("ascii"),
                "format": "draco",
            }).encode(), log_time, i)
            writer.add_message(channels["scan"], log_time, json.dumps({
                "header": header("world", offset, i),
                "angle_min": -0.9,
                "angle_max": 0.9,
                "angle_increment": 0.03,
                "range_min": 0.1,
                "range_max": 10,
                "ranges": [2.2] * 61,
            }).encode(), log_time, i)
            writer.add_message(channels["grid"], log_time, json.dumps({
                "header": header("world", offset, i),
                "info": {"resolution": 0.25, "width": 8, "height": 8, "origin": {"position": {"x": -2.2, "y": -2.2, "z": 0}, "orientation": ident()["orientation"]}},
                "data": [100 if (x + y) % 2 == 0 else 0 for y in range(8) for x in range(8)],
            }).encode(), log_time, i)
            writer.add_message(channels["voxel"], log_time, json.dumps({
                "timestamp": stamp(offset),
                "frame_id": "world",
                "pose": {"position": {"x": -0.4, "y": -1.8, "z": 0}, "orientation": ident()["orientation"]},
                "row_count": 2,
                "column_count": 2,
                "cell_size": {"x": 0.25, "y": 0.25, "z": 0.25},
                "cell_stride": 1,
                "row_stride": 2,
                "slice_stride": 4,
                "fields": [{"name": "occupancy", "offset": 0, "type": 1}],
                "data": base64.b64encode(bytes([1, 0, 0, 1, 0, 1, 1, 0])).decode("ascii"),
            }).encode(), log_time, i)
            writer.add_message(channels["path"], log_time, json.dumps({
                "header": header("world", offset, i),
                "poses": [{"header": header("world", offset, i), "pose": {"position": {"x": -1.4 + 0.4 * k, "y": 0.7 if k % 2 == 0 else -0.7, "z": 0.08}, "orientation": ident()["orientation"]}} for k in range(8)],
            }).encode(), log_time, i)
            writer.add_message(channels["pose"], log_time, json.dumps({
                "header": header("world", offset, i),
                "pose": {"position": {"x": 0.9, "y": 0.8, "z": 0.15}, "orientation": ident()["orientation"]},
            }).encode(), log_time, i)
            writer.add_message(channels["image"], log_time, json.dumps({
                "header": header("camera", offset, i),
                "height": height,
                "width": width,
                "encoding": "rgb8",
                "is_bigendian": 0,
                "step": width * 3,
                "data": base64.b64encode(bytes(image)).decode("ascii"),
            }).encode(), log_time, i)
            writer.add_message(channels["info"], log_time, json.dumps({
                "header": header("camera", offset, i),
                "height": height,
                "width": width,
                "K": [24, 0, 16, 0, 24, 12, 0, 0, 1],
                "P": [24, 0, 16, 0, 0, 24, 12, 0, 0, 0, 1, 0],
            }).encode(), log_time, i)
            writer.add_message(channels["joints"], log_time, json.dumps({
                "header": header("base_link", offset, i),
                "name": ["arm_joint"],
                "position": [yaw],
            }).encode(), log_time, i)
            writer.add_message(channels["marker"], log_time, json.dumps({
                "header": header("world", offset, i),
                "ns": "mesh",
                "id": 1,
                "type": 10,
                "action": 0,
                "pose": {"position": {"x": -1.8, "y": 0.8, "z": 0}, "orientation": ident()["orientation"]},
                "scale": {"x": 1, "y": 1, "z": 1},
                "color": {"r": 0.2, "g": 0.9, "b": 0.9, "a": 1},
                "mesh_resource": "/fixtures/scene-fin.stl",
                "mesh_use_embedded_materials": False,
            }).encode(), log_time, i)
            grid_bytes = bytes([0 if (x + y) % 2 == 0 else 200 for y in range(6) for x in range(6)])
            writer.add_message(channels["fggrid"], log_time, json.dumps({
                "timestamp": stamp(offset),
                "frame_id": "world",
                "pose": {"position": {"x": 1.6, "y": -1.8, "z": 0}, "orientation": ident()["orientation"]},
                "column_count": 6,
                "cell_size": {"x": 0.22, "y": 0.22, "z": 0.04},
                "row_stride": 6,
                "cell_stride": 1,
                "fields": [{"name": "occupancy", "offset": 0, "type": 1}],
                "data": base64.b64encode(grid_bytes).decode("ascii"),
            }).encode(), log_time, i)
            elevation = [0.05 * ((x + y) % 4) for y in range(5) for x in range(5)]
            writer.add_message(channels["gridmap"], log_time, json.dumps({
                "info": {"header": header("world", offset, i), "resolution": 0.25, "length_x": 1.25, "length_y": 1.25, "pose": {"position": {"x": -1.8, "y": 1.6, "z": 0}, "orientation": ident()["orientation"]}},
                "layers": ["elevation"],
                "basic_layers": ["elevation"],
                "data": [{"layout": {"dim": [], "data_offset": 0}, "data": elevation}],
            }).encode(), log_time, i)
            if i >= 6:
                writer.add_message(channels["mapupdate"], log_time, json.dumps({
                    "header": header("world", offset, i),
                    "x": 2,
                    "y": 2,
                    "width": 4,
                    "height": 4,
                    "data": [90] * 16,
                }).encode(), log_time, i)
            packet = bytearray(1206)
            for block in range(12):
                base = block * 100
                packet[base] = 0xFF
                packet[base + 1] = 0xEE
                azimuth = int((block * 30) * 100)
                packet[base + 2] = azimuth & 0xFF
                packet[base + 3] = (azimuth >> 8) & 0xFF
                for firing in range(32):
                    distance = 900
                    off = base + 4 + firing * 3
                    packet[off] = distance & 0xFF
                    packet[off + 1] = (distance >> 8) & 0xFF
                    packet[off + 2] = 40
            writer.add_message(channels["velodyne"], log_time, json.dumps({
                "header": header("world", offset, i),
                "packets": [{"stamp": stamp(offset), "data": base64.b64encode(bytes(packet)).decode("ascii")}],
            }).encode(), log_time, i)
            writer.add_message(channels["video"], log_time, json.dumps({
                "timestamp": stamp(offset),
                "frame_id": "camera",
                "format": "h264",
                "data": base64.b64encode(video_bytes).decode("ascii"),
            }).encode(), log_time, i)
            depth = []
            for y in range(height):
                for x in range(width):
                    depth.append(struct.pack("<f", 1.2 + 0.02 * x + 0.03 * y))
            writer.add_message(channels["depth"], log_time, json.dumps({
                "header": header("camera", offset, i),
                "height": height,
                "width": width,
                "encoding": "32FC1",
                "is_bigendian": 0,
                "step": width * 4,
                "data": base64.b64encode(b"".join(depth)).decode("ascii"),
            }).encode(), log_time, i)
            writer.add_message(channels["logdepth"], log_time, json.dumps({
                "entities": [{
                    "timestamp": stamp(offset),
                    "frame_id": "world",
                    "id": "log-depth",
                    "cubes": [
                        {"pose": {"position": {"x": 40, "y": 0, "z": 0.2}, "orientation": ident()["orientation"]}, "size": {"x": 10, "y": 10, "z": 0.08}, "color": {"r": 0.95, "g": 0.15, "b": 0.12, "a": 1}},
                        {"pose": {"position": {"x": 40, "y": 0, "z": 0.202}, "orientation": ident()["orientation"]}, "size": {"x": 7, "y": 7, "z": 0.08}, "color": {"r": 0.12, "g": 0.9, "b": 0.25, "a": 1}},
                        {"pose": {"position": {"x": 40, "y": 6.2, "z": 1.2}, "orientation": ident()["orientation"]}, "size": {"x": 1.4, "y": 1.4, "z": 1.4}, "color": {"r": 0.2, "g": 0.45, "b": 1, "a": 1}},
                    ],
                }]
            }).encode(), log_time, i)
            writer.add_message(channels["fix"], log_time, json.dumps({
                "header": header("enu", offset, i),
                "latitude": 37.4,
                "longitude": -122.1,
                "altitude": 12,
            }).encode(), log_time, i)
        writer.finish()
    print("wrote", path)


if __name__ == "__main__":
    main()

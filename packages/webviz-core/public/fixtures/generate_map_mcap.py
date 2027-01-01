#!/usr/bin/env python3
"""Generate a local Map-panel MCAP from public ROS and Foxglove schemas.

Requires: mcap
"""

import json
import math
import os
import struct

from mcap.writer import Writer

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "example-map.mcap")
START_NS = 1_700_000_000_000_000_000
STEP_NS = 500_000_000
COUNT = 40

NAV_SAT_FIX_DEF = """std_msgs/Header header
sensor_msgs/NavSatStatus status
float64 latitude
float64 longitude
float64 altitude
float64[9] position_covariance
uint8 position_covariance_type
================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
================================================================================
MSG: sensor_msgs/NavSatStatus
int8 status
uint16 service
"""

LOCATION_FIX_SCHEMA = {
    "title": "foxglove.LocationFix",
    "type": "object",
    "properties": {
        "timestamp": {
            "type": "object",
            "properties": {"sec": {"type": "integer"}, "nsec": {"type": "integer"}},
        },
        "frame_id": {"type": "string"},
        "latitude": {"type": "number"},
        "longitude": {"type": "number"},
        "altitude": {"type": "number"},
        "position_covariance": {"type": "array", "items": {"type": "number"}},
        "position_covariance_type": {"type": "integer"},
        "heading": {"type": "number"},
        "velocity": {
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
        "metadata": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"key": {"type": "string"}, "value": {"type": "string"}},
            },
        },
    },
}

LOCATION_FIXES_SCHEMA = {
    "title": "foxglove.LocationFixes",
    "type": "object",
    "properties": {"fixes": {"type": "array", "items": LOCATION_FIX_SCHEMA}},
}

GEOJSON_SCHEMA = {
    "title": "foxglove.GeoJSON",
    "type": "object",
    "properties": {"geojson": {"type": "string"}},
}


def write_string(value):
    encoded = value.encode("utf-8")
    return struct.pack("<I", len(encoded)) + encoded


def stamp_parts(stamp_ns):
    return stamp_ns // 1_000_000_000, stamp_ns % 1_000_000_000


def encode_navsat(seq, stamp_ns, lat, lon, alt, frame_id="gps"):
    sec, nsec = stamp_parts(stamp_ns)
    out = struct.pack("<I", seq)
    out += struct.pack("<II", sec, nsec)
    out += write_string(frame_id)
    out += struct.pack("<bH", 0, 1)
    out += struct.pack("<ddd", lat, lon, alt)
    out += struct.pack("<" + "d" * 9, *([0.0] * 9))
    out += struct.pack("<B", 0)
    return out


def stamp_obj(stamp_ns):
    sec, nsec = stamp_parts(stamp_ns)
    return {"sec": sec, "nsec": nsec}


def location_fix(stamp_ns, lat, lon, heading, frame_id, east, north):
    return {
        "timestamp": stamp_obj(stamp_ns),
        "frame_id": frame_id,
        "latitude": lat,
        "longitude": lon,
        "altitude": 8.0,
        "position_covariance": [0.0] * 9,
        "position_covariance_type": 0,
        "heading": heading,
        "velocity": {"x": east, "y": north, "z": 0.0},
        "color": {"r": 0.2, "g": 0.7, "b": 1.0, "a": 1.0},
        "metadata": [{"key": "source", "value": frame_id}],
    }


def geojson_message(i):
    lat = 37.7749 + i * 0.00012
    lon = -122.4194 + i * 0.00012
    collection = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "name": "route-box",
                    "metadata": [{"key": "Zone", "value": "north-sector"}],
                    "style": {"color": "#ff0000", "weight": 4, "fillColor": "#ff0000", "fillOpacity": 0.15},
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[
                        [lon - 0.0004, lat - 0.0004],
                        [lon + 0.0004, lat - 0.0004],
                        [lon + 0.0004, lat + 0.0004],
                        [lon - 0.0004, lat + 0.0004],
                        [lon - 0.0004, lat - 0.0004],
                    ]],
                },
            }
        ],
    }
    return {"geojson": json.dumps(collection)}


def main():
    with open(OUT, "wb") as out:
        writer = Writer(out)
        writer.start(profile="", library="webviz-slice14-map")
        nav_schema = writer.register_schema(
            name="sensor_msgs/NavSatFix", encoding="ros1msg", data=NAV_SAT_FIX_DEF.encode("utf-8")
        )
        loc_schema = writer.register_schema(
            name="foxglove.LocationFix",
            encoding="jsonschema",
            data=json.dumps(LOCATION_FIX_SCHEMA).encode("utf-8"),
        )
        fixes_schema = writer.register_schema(
            name="foxglove.LocationFixes",
            encoding="jsonschema",
            data=json.dumps(LOCATION_FIXES_SCHEMA).encode("utf-8"),
        )
        geo_schema = writer.register_schema(
            name="foxglove.GeoJSON", encoding="jsonschema", data=json.dumps(GEOJSON_SCHEMA).encode("utf-8")
        )
        nav_ch = writer.register_channel(topic="/gps/fix", message_encoding="ros1", schema_id=nav_schema)
        loc_ch = writer.register_channel(topic="/location", message_encoding="json", schema_id=loc_schema)
        fixes_ch = writer.register_channel(topic="/locations", message_encoding="json", schema_id=fixes_schema)
        geo_ch = writer.register_channel(topic="/map/geojson", message_encoding="json", schema_id=geo_schema)

        for i in range(COUNT):
            stamp = START_NS + i * STEP_NS
            lat = 37.7749 + i * 0.00015
            lon = -122.4194 + i * 0.00018
            heading = math.atan2(0.00018, 0.00015)
            writer.add_message(nav_ch, stamp, encode_navsat(i, stamp, lat, lon, 10.0), stamp, i)
            writer.add_message(
                loc_ch,
                stamp,
                json.dumps(location_fix(stamp, lat + 0.00025, lon, heading, "gps", 1.5, 1.2)).encode("utf-8"),
                stamp,
                i,
            )
            writer.add_message(
                fixes_ch,
                stamp,
                json.dumps(
                    {
                        "fixes": [
                            location_fix(stamp, lat - 0.0002, lon - 0.0002, heading, "gps_front", 1.0, 1.0),
                            location_fix(stamp, lat - 0.00035, lon - 0.00035, heading, "gps_rear", 1.0, 1.0),
                        ]
                    }
                ).encode("utf-8"),
                stamp,
                i,
            )
            writer.add_message(geo_ch, stamp, json.dumps(geojson_message(i)).encode("utf-8"), stamp, i)
        writer.finish()
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()

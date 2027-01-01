# Map

Shows geographic points and GeoJSON on a world map.

Supported messages: `sensor_msgs/NavSatFix`, `sensor_msgs/msg/NavSatFix`, `foxglove.LocationFix`, `foxglove.LocationFixes`, and `foxglove.GeoJSON`.

Base layers are street, satellite, shaded relief, or a custom tile URL. Extra layers can add sea marks, isobaths, or another tile source. Each location topic can set point style, heading, velocity, color, and time range. Click a point to seek playback to that message time. Scroll to zoom and drag to pan.

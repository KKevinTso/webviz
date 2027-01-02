# Image

The Image panel displays raw images, compressed images, and compressed video, and can overlay 2D annotations, image overlays, and calibrated 3D markers.

Supported raw encodings include `8UC1`, `8UC3`, `16UC1`, `32FC1`, Bayer 8/12-bit, `bgr8`/`bgra8`/`rgb8`/`rgba8`, `mono8`/`mono16`, `nv12`, `rccg12`, `uyvy`/`yuv422`, and `yuyv`. Compressed stills: `webp`, `jpeg`/`jpg`, `png`, `avif`. Video: `h264`, `h265`, `vp9`, `av1`.

When a `CameraInfo` or `CameraCalibration` topic is present, **Rectify** undistorts the image. Hover the image to read pixel coordinates and values. Right-click to download a PNG.

16-bit images (`16UC1`) are currently displayed assuming the values fall into the 0&ndash;10000 range, consistent with the defaults of the ROS `image_view` tool.

The **markers** dropdown can be used to toggle on and off topics with type `visualization_msgs/ImageMarker`, which will be overlayed on top of the selected image topic. Note that markers are only available if the `CameraInfo` for the selected camera is being published. If the image is unrectified, the markers will be transformed by webviz based on `CameraInfo`.

The **scale** dropdown allows you to adjust the scale of the image.  Since the images are fairly large, it is recommended to use the smallest scale you need to conserve bandwidth.  Currently using `scale 1.0` can negatively impact rendering speed, particularly if you have a limited bandwidth connection. (Note: only applies to streaming connections, which is not part of the open source version yet.)

Open **Settings** on the panel toolbar for Topic, Calibration, Rectify, timestamp sync, flips, rotation, single-channel color maps, image overlays, 3D topics, transforms, custom layers, and cursor publish.

Shortcuts:

- Scroll: zoom
- Drag: pan
- 1: Reset zoom and pan
- i: Show or hide the object inspector
- =: Zoom in
- -: Zoom out
- Command + (1 2 3 ... 9 0): Go to percentage 10% - 100%. Note that 10% may be less than the minimum zoom size based on panel and image size.

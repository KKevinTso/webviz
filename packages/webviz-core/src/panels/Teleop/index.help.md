# Teleop

Teleoperate a robot by publishing `geometry_msgs/Twist` or `geometry_msgs/msg/Twist` messages on a given topic.

Requires a live connection that supports publishing. Recorded ROS 1 bag and MCAP files can still show the documented directional pad and settings, but the buttons stay disabled.

The directional pad has up, down, left, and right buttons, plus a center stop button. Each button publishes one Twist field (`linear` or `angular` x, y, or z) at the configured value. Other Twist fields are zero.

While a directional button is held, messages are published at the Publish rate (default 1 Hz). When Stop on release is on, releasing a directional button sends the stop button's configured message.

In Comparison mode, the Data source picker in the panel toolbar chooses slot A or slot B.

# Diagnostics - Detail

Displays diagnostics data for a given diagnostic name/hardware_id.  Select a diagnostic from the dropdown and the values will be displayed and updated in the panel below.

Diagnostic keys and values support rich formatting with some basic HTML tags, such as `<b>`, `<i>`, `<u>`, `<tt>`, `<table>`, and more.

Numeric precision sets how many decimal places to show for numeric values. Stale timeout is the number of seconds after which the selected diagnostic is marked stale if no newer message has arrived. The panel accepts ROS 1 `diagnostic_msgs/DiagnosticArray` and ROS 2 `diagnostic_msgs/msg/DiagnosticArray` topics.

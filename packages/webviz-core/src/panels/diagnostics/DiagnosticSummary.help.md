# Diagnostics - Summary

Displays the status of all the nodes it has seen in groups from:

- Pinned nodes
- Stale
- Error
- Warn
- Ok

You can pin a specific node you are interested in by clicking the pin icon next to it (appears on hover).

You can also click a key to see it show up in the Runtime Monitor Details Panel.

Entries can be filtered by a fuzzy (subsequence) match against hardware\_id and name. When a filter string is used, entries are ordered by the how early the filter characters appear in the matched label.

Use the minimum-level dropdown to hide diagnostics below the selected level. Stale timeout is the number of seconds after which an entry is marked stale if no newer message has arrived. The panel accepts ROS 1 `diagnostic_msgs/DiagnosticArray` and ROS 2 `diagnostic_msgs/msg/DiagnosticArray` topics.

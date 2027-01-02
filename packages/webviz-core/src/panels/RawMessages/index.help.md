# Raw Messages

Inspect values from the data source with a FoxQL expression. As new messages arrive, the tree shows the latest matching message. Expand and collapse state stays in place during playback.

Font size is a panel setting. Field names can be dragged onto another Raw Messages panel or a Plot. Hold Alt while dragging to select the field name as text. Hover a numeric value and click Plot to open a Plot for that path.

On recordings, previous and next buttons next to the timestamp step to the previous or next message on the path. When several messages share a timestamp, a counter such as `1 / 3` shows which one is displayed. When the panel is selected, Alt+[ and Alt+] do the same stepping. Live data sources do not offer stepping.

Diff mode compares the current path with the previous message or with a custom path. Copy msg copies the current message. The icon next to the expression expands or collapses every nested field.

The schema name at the top of the display links to the topic schema. If an installed converter matches `fromSchemaName`, the schema name becomes a dropdown of target schemas.

Time-series functions `.delta()`, `.derivative()`, `.integral()`, and `.timedelta()` are not supported in this panel.

View in Search is only available for recordings stored in Foxglove. This local app does not include a Search page.

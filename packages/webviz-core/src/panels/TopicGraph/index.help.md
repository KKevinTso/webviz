# Topic Graph

Display a graph visualization of the current node and topic topology.

A live connection is required. For ROS, connect with Foxglove Bridge or Rosbridge. For a custom Foxglove SDK or Foxglove WebSocket source, the server must publish a Connection Graph update.

The graph shows nodes, topics, and services. Nodes implement services, and either subscribe or publish to topics. Arrow direction shows whether a node is publishing or subscribing.

- Nodes are purple rounded rectangles
- Topics are gray rounded rectangles with monospace labels
- Services are blue dashed rounded rectangles

Scroll to zoom. Click and drag a graph item to reposition it. Zoom fit fits the graph in the viewport. Orientation toggles the graph layout. Showing services and Hiding services toggle service visibility. Showing x topics switches among topic groups: all topics, no topics, published topics, subscribed topics, connected topics, disconnected published topics, and disconnected subscribed topics.

Recorded ROS 1 bag and MCAP files do not provide a live connection graph. On those files the panel says a live connection is required and does not draw recorded topics as a node graph.

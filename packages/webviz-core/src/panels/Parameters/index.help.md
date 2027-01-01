# Parameters

Read and set parameters from the connected data source.

Requires a live connection that supports parameters. Recorded ROS 1 bag and MCAP files do not provide a live parameter server.

Edit a parameter value to publish the update back to the connected stack. Filter by parameter name; the list updates as you type.

Supported values follow the live source: booleans, numbers, strings, arrays, objects, and typed `byte_array`, `float64`, and `float64_array` values.

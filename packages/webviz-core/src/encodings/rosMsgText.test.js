// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { parseMessageDefinition } from "rosbag";

import { normalizeRos2MsgDefinition } from "./rosMsgText";

describe("normalizeRos2MsgDefinition", () => {
  it("rewrites pkg/Type fields to pkg/msg/Type when the nested schema uses that name", () => {
    const text = `builtin_interfaces/Time stamp
uint8 level
string msg
================================================================================
MSG: builtin_interfaces/msg/Time
int32 sec
uint32 nanosec
`;
    const normalized = normalizeRos2MsgDefinition(text);
    expect(normalized).toContain("builtin_interfaces/msg/Time stamp");
    expect(() => parseMessageDefinition(normalized)).not.toThrow();
  });
});

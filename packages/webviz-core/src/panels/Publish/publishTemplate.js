// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import buildSampleMessage from "./buildSampleMessage";
import { datatypesForSchema } from "./commonRosSchemas";
import type { RosDatatypes } from "webviz-core/src/types/RosDatatypes";

export function jsonTemplateForSchema(schemaName: string, sourceDatatypes: RosDatatypes): string {
  if (!schemaName) {
    return "";
  }
  const datatypes = datatypesForSchema(schemaName, sourceDatatypes);
  if (!datatypes[schemaName]) {
    return "{\n}";
  }
  const sample = buildSampleMessage(datatypes, schemaName);
  if (sample == null) {
    return "{\n}";
  }
  return JSON.stringify(sample, null, 2);
}

export function schemasShareTemplate(left: string, right: string): boolean {
  return !!left && left === right;
}

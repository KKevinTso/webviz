// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type ParametersConfig = {|
  filter: string,
|};

export const DEFAULT_PARAMETERS_CONFIG: ParametersConfig = {
  filter: "",
};

export function mergeParametersConfig(raw: mixed): ParametersConfig {
  const value = raw && typeof raw === "object" ? raw : {};
  return {
    filter: typeof value.filter === "string" ? value.filter : DEFAULT_PARAMETERS_CONFIG.filter,
  };
}

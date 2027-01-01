// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type ServiceCallLayout = "vertical" | "horizontal";

export type ServiceCallConfig = {|
  serviceName: string,
  layout: ServiceCallLayout,
  editingMode: boolean,
  timeoutSeconds: number,
  buttonText: string,
  buttonTooltip: string,
  buttonColor: string,
  request: string,
|};

export const DEFAULT_SERVICE_CALL_CONFIG: ServiceCallConfig = {
  serviceName: "",
  layout: "vertical",
  editingMode: true,
  timeoutSeconds: 10,
  buttonText: "Call service",
  buttonTooltip: "",
  buttonColor: "#00A871",
  request: "{}",
};

export function mergeServiceCallConfig(config: ?$Shape<ServiceCallConfig>): ServiceCallConfig {
  const merged = {
    ...DEFAULT_SERVICE_CALL_CONFIG,
    ...(config || {}),
  };
  if (merged.layout !== "horizontal") {
    merged.layout = "vertical";
  }
  if (
    !(typeof merged.timeoutSeconds === "number") ||
    !Number.isFinite(merged.timeoutSeconds) ||
    merged.timeoutSeconds < 0
  ) {
    merged.timeoutSeconds = DEFAULT_SERVICE_CALL_CONFIG.timeoutSeconds;
  }
  return merged;
}

export function parseServiceRequestJson(value: string): {| parsedObject: ?any, error: ?string |} {
  let parsedObject;
  let error = null;
  try {
    const parsedAny = JSON.parse(value);
    if (Array.isArray(parsedAny)) {
      error = "Service request must be an object, not an array";
    } else if (parsedAny === null) {
      error = "Service request must be an object, not null";
    } else if (typeof parsedAny !== "object") {
      error = `Service request must be an object, not ‘${typeof parsedAny}’`;
    } else {
      parsedObject = parsedAny;
    }
  } catch (e) {
    error = value ? e.message : "Service request must be valid JSON";
  }
  return { error, parsedObject };
}

export function formatServiceResponse(value: any): string {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch (e) {
    return String(value);
  }
}

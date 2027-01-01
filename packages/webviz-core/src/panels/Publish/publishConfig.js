// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

export type PublishConfig = {|
  topicName: string,
  datatype: string,
  buttonText: string,
  buttonTooltip: string,
  buttonColor: string,
  advancedView: boolean,
  value: string,
|};

export const DEFAULT_PUBLISH_CONFIG: PublishConfig = {
  topicName: "",
  datatype: "",
  buttonText: "Publish",
  buttonTooltip: "",
  buttonColor: "#00A871",
  advancedView: true,
  value: "",
};

export function mergePublishConfig(config: ?$Shape<PublishConfig>): PublishConfig {
  return {
    ...DEFAULT_PUBLISH_CONFIG,
    ...(config || {}),
  };
}

export function parsePublishJson(value: string): {| parsedObject: ?any, error: ?string |} {
  let parsedObject;
  let error = null;
  try {
    const parsedAny = JSON.parse(value);
    if (Array.isArray(parsedAny)) {
      error = "Message content must be an object, not an array";
    } else if (parsedAny === null) {
      error = "Message content must be an object, not null";
    } else if (typeof parsedAny !== "object") {
      error = `Message content must be an object, not ‘${typeof parsedAny}’`;
    } else {
      parsedObject = parsedAny;
    }
  } catch (e) {
    error = value ? e.message : "";
  }
  return { error, parsedObject };
}

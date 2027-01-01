// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Flow 0.110 cannot type BigInt values, so uint64 fields are decimal strings at the API boundary.
export type Uint64 = string;

export const UINT64_ZERO: Uint64 = "0";

export function uint64FromBytes(high: number, low: number): Uint64 {
  // $FlowFixMe - globals.js.flow declares BigInt incorrectly for Flow 0.110
  return (BigInt(high) * BigInt(0x100000000) + BigInt(low)).toString();
}

export function compareUint64(a: Uint64, b: Uint64): number {
  // $FlowFixMe - globals.js.flow declares BigInt incorrectly for Flow 0.110
  const left = BigInt(a);
  // $FlowFixMe - globals.js.flow declares BigInt incorrectly for Flow 0.110
  const right = BigInt(b);
  // $FlowFixMe - globals.js.flow declares BigInt incorrectly for Flow 0.110
  if (left < right) {
    return -1;
  }
  // $FlowFixMe - globals.js.flow declares BigInt incorrectly for Flow 0.110
  if (left > right) {
    return 1;
  }
  return 0;
}

export function uint64ToNumber(value: Uint64, what: string): number {
  const numberValue = Number(value);
  if (!Number.isSafeInteger(numberValue) || numberValue < 0) {
    throw new Error(`MCAP ${what} ${value} exceeds supported size`);
  }
  return numberValue;
}

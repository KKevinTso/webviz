// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import fs from "fs";
import path from "path";

import { decodeUtf8, unzipFoxe } from "webviz-core/src/extensions/unzipFoxe";

describe("unzipFoxe", () => {
  it("reads package.json and the compiled entrypoint from the sample foxe", async () => {
    const foxePath = path.join(__dirname, "../../public/fixtures/webviz-sample-extension.foxe");
    const buffer = fs.readFileSync(foxePath);
    const bytes = Uint8Array.from(buffer);
    const files = await unzipFoxe(bytes.buffer);
    expect(files["package.json"]).toBeDefined();
    expect(files["dist/extension.js"]).toBeDefined();
    const pkg = JSON.parse(decodeUtf8(files["package.json"]));
    expect(pkg.name).toBe("webviz-sample-extension");
    expect(decodeUtf8(files["dist/extension.js"])).toContain("registerPanel");
  });
});

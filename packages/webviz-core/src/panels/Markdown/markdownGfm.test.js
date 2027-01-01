// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { markdownToHtml } from "./markdownGfm";

describe("markdownGfm", () => {
  it("renders CommonMark headings, emphasis, lists, quotes, and code", () => {
    const html = markdownToHtml(`# Drive log

Notes for the **NuScenes** sample.

- Cameras
- Lidar

> Pause on any frame.

\`0:10\` and a [link](https://example.com).
`);
    expect(html).toContain("<h1>Drive log</h1>");
    expect(html).toContain("<strong>NuScenes</strong>");
    expect(html).toContain("<li>Cameras</li>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<code>0:10</code>");
    expect(html).toContain('href="https://example.com"');
  });

  it("renders remark-gfm tables, task lists, strikethrough, autolinks, and footnotes", () => {
    const html = markdownToHtml(`- [x] Cameras calibrated
- [ ] Review the lane change

| Topic | Purpose |
| --- | --- |
| /turtle1/pose | Pose |

~~old~~ and https://foxglove.dev and www.example.com

A note[^1]

[^1]: Footnote text.
`);
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("checked");
    expect(html).toContain("Cameras calibrated");
    expect(html).toContain("<table>");
    expect(html).toContain("<th");
    expect(html).toContain("/turtle1/pose");
    expect(html).toContain("<del>old</del>");
    expect(html).toContain('href="https://foxglove.dev"');
    expect(html).toContain('href="http://www.example.com"');
    expect(html).toContain("md-footnote-ref");
    expect(html).toContain("Footnote text.");
  });

  it("escapes raw HTML script tags", () => {
    const html = markdownToHtml("<script>alert(1)</script>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("alert(1)");
  });
});

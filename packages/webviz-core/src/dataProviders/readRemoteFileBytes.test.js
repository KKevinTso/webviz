// @flow
//
//  Copyright (c) 2021-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import fs from "fs";
import http from "http";
import path from "path";

import McapDataProvider from "webviz-core/src/dataProviders/McapDataProvider";
import { readRemoteFileBytes, remoteHasMcapMagic } from "webviz-core/src/dataProviders/readRemoteFileBytes";

// Jest 23's jsdom environment does not expose Node's fetch. Browser playback uses native fetch.
function installNodeFetch() {
  if (typeof global.Headers !== "function") {
    global.Headers = class Headers {
      _map: { [string]: string };
      constructor(init: ?{ [string]: string }) {
        this._map = {};
        if (init) {
          for (const key of Object.keys(init)) {
            this._map[key.toLowerCase()] = init[key];
          }
        }
      }
      forEach(callback: (string, string) => void) {
        for (const key of Object.keys(this._map)) {
          // eslint-disable-next-line callback-return
          callback(this._map[key], key);
        }
        return undefined;
      }
    };
  }
  if (typeof global.fetch === "function" && global.fetch.name !== "nodeHttpFetch") {
    return;
  }
  const nodeHttpFetch = (url, options = {}) => {
    return new Promise((resolve, reject) => {
      const parsed = new URL(url);
      const headers = {};
      if (options.headers) {
        if (typeof options.headers.forEach === "function") {
          options.headers.forEach((value, key) => {
            headers[key] = value;
          });
        } else {
          Object.assign(headers, options.headers);
        }
      }
      const req = http.request(
        {
          hostname: parsed.hostname,
          port: parsed.port,
          path: `${parsed.pathname}${parsed.search}`,
          method: options.method || "GET",
          headers,
        },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const body = Buffer.concat(chunks);
            resolve({
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              headers: {
                get(name) {
                  const value = res.headers[String(name).toLowerCase()];
                  return value == null ? null : String(value);
                },
              },
              body: {
                getReader() {
                  let sent = false;
                  return {
                    read() {
                      if (sent) {
                        return Promise.resolve({ done: true, value: undefined });
                      }
                      sent = true;
                      return Promise.resolve({ done: false, value: new Uint8Array(body) });
                    },
                  };
                },
              },
            });
          });
        }
      );
      req.on("error", reject);
      if (options.signal) {
        const abort = () => {
          req.destroy();
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        };
        if (options.signal.aborted) {
          abort();
          return;
        }
        options.signal.addEventListener("abort", abort);
      }
      req.end();
    });
  };
  global.fetch = nodeHttpFetch;
}

installNodeFetch();

const INDEXED = path.join(__dirname, "../../public/fixtures/example.mcap");
const BAG = path.join(__dirname, "../../public/fixtures/example.bag");

const dummyExtensionPoint = {
  progressCallback() {},
  reportMetadataCallback() {},
  notifyPlayerManager: async () => {},
};

function startRangeCorsServer(rootDir: string): Promise<{| server: http.Server, baseUrl: string |}> {
  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Expose-Headers", "Accept-Ranges, Content-Length, Content-Range, ETag");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const fileName = decodeURIComponent((req.url || "/").split("?")[0].replace(/^\//, ""));
    const filePath = path.join(rootDir, fileName);
    if (!fileName || !fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end("missing");
      return;
    }
    const stat = fs.statSync(filePath);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("ETag", `"${stat.size}-${stat.mtimeMs}"`);
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d+)-(\d+)$/.exec(range);
      if (!match) {
        res.writeHead(416);
        res.end();
        return;
      }
      const start = Number(match[1]);
      const end = Math.min(Number(match[2]), stat.size - 1);
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Content-Length": String(end - start + 1),
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { "Content-Length": String(stat.size) });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("expected TCP address");
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

describe("remote MCAP Range reads", () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    ({ server, baseUrl } = await startRangeCorsServer(path.join(__dirname, "../../public/fixtures")));
  });

  afterAll((done) => {
    server.close(done);
  });

  it("detects MCAP magic over HTTP Range and CORS", async () => {
    expect(await remoteHasMcapMagic(`${baseUrl}/example.mcap`)).toBe(true);
    expect(await remoteHasMcapMagic(`${baseUrl}/example.bag`)).toBe(false);
  });

  it("reads the remote MCAP bytes and initializes playback metadata", async () => {
    const bytes = await readRemoteFileBytes(`${baseUrl}/example.mcap`);
    const local = fs.readFileSync(INDEXED);
    expect(bytes.byteLength).toBe(local.byteLength);
    expect(Buffer.from(bytes).equals(local)).toBe(true);

    const provider = new McapDataProvider({ mcapPath: { type: "remoteUrl", url: `${baseUrl}/example.mcap` } }, []);
    const result = await provider.initialize(dummyExtensionPoint);
    expect(result.start).toEqual({ sec: 1396293887, nsec: 844783943 });
    expect(result.topics.map((topic) => topic.name)).toEqual(expect.arrayContaining(["/tf", "/turtle1/pose"]));

    const messages = await provider.getMessages(
      { sec: 1396293887, nsec: 844783943 },
      { sec: 1396293888, nsec: 60000000 },
      { rosBinaryMessages: ["/tf"] }
    );
    expect(messages.rosBinaryMessages && messages.rosBinaryMessages.length).toBe(2);
  });

  it("does not treat a remote ROS 1 bag as MCAP", async () => {
    expect(await remoteHasMcapMagic(`${baseUrl}/example.bag`)).toBe(false);
    const bytes = await readRemoteFileBytes(`${baseUrl}/example.bag`);
    expect(bytes.byteLength).toBe(fs.statSync(BAG).size);
  });
});

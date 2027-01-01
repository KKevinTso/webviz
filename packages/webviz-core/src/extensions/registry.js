// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import { loadActivateFunction } from "webviz-core/src/extensions/loadExtensionModule";
import {
  deleteStoredExtension,
  loadStoredExtensions,
  saveStoredExtension,
  type StoredExtension,
} from "webviz-core/src/extensions/storage";
import { decodeUtf8, unzipFoxe } from "webviz-core/src/extensions/unzipFoxe";
import sendNotification from "webviz-core/src/util/sendNotification";

export type SchemaConverter = {|
  extensionId: string,
  fromSchemaName: string,
  toSchemaName: string,
  converter: (msg: any, event: any) => any,
|};

export type TopicConverter = {|
  extensionId: string,
  inputTopics: string[],
  outputTopic: string,
  outputSchemaName: string,
  outputSchemaDescription?: any,
  watchVariables?: string[],
  create: (globalVariables: any) => (event: any) => any,
|};

export type TopicAliasFn = {|
  extensionId: string,
  fn: (args: any) => Array<{| name: string, sourceTopicName: string |}>,
|};

export type RegisteredPanel = {|
  extensionId: string,
  extensionName: string,
  name: string,
  panelType: string,
  initPanel: (context: any) => void | (() => void),
|};

export type DataLoaderRegistration = {|
  extensionId: string,
  type: string,
  wasmUrl: string,
  supportedFileType: string,
  supportsMultiFile?: boolean,
|};

export type UserScriptUtility = {|
  extensionId: string,
  name: string,
  source: string,
|};

export type InstalledExtensionInfo = {|
  id: string,
  name: string,
  publisher: string,
  version: string,
  description: string,
  panels: string[],
  schemaConverters: number,
  topicConverters: number,
  topicAliases: number,
  dataLoaders: string[],
  userScriptUtilities: string[],
  error?: string,
|};

type Listener = () => void;

const listeners: Set<Listener> = new Set();
let generation = 0;
let installed: InstalledExtensionInfo[] = [];
let panels: RegisteredPanel[] = [];
let schemaConverters: SchemaConverter[] = [];
let topicConverters: TopicConverter[] = [];
let topicAliasFns: TopicAliasFn[] = [];
let dataLoaders: DataLoaderRegistration[] = [];
let userScriptUtilities: UserScriptUtility[] = [];
let loadPromise: ?Promise<void> = null;

function emit() {
  generation += 1;
  listeners.forEach((listener) => listener());
}

export function subscribeExtensionRegistry(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getExtensionRegistryGeneration(): number {
  return generation;
}

export function getInstalledExtensions(): InstalledExtensionInfo[] {
  return installed;
}

export function getRegisteredPanels(): RegisteredPanel[] {
  return panels;
}

export function getSchemaConverters(): SchemaConverter[] {
  return schemaConverters;
}

export function getTopicConverters(): TopicConverter[] {
  return topicConverters;
}

export function getTopicAliasFns(): TopicAliasFn[] {
  return topicAliasFns;
}

export function getDataLoaders(): DataLoaderRegistration[] {
  return dataLoaders;
}

export function getUserScriptUtilities(): UserScriptUtility[] {
  return userScriptUtilities;
}

export function getConvertibleSchemas(fromSchemaName: string): string[] {
  const names = [];
  for (const converter of schemaConverters) {
    if (converter.fromSchemaName === fromSchemaName && !names.includes(converter.toSchemaName)) {
      names.push(converter.toSchemaName);
    }
  }
  return names;
}

export function convertMessageWithSchema(fromSchemaName: string, toSchemaName: string, message: any, event: any): any {
  const converter = schemaConverters.find(
    (item) => item.fromSchemaName === fromSchemaName && item.toSchemaName === toSchemaName
  );
  if (!converter) {
    return undefined;
  }
  return converter.converter(message, event);
}

function parsePackageName(name: string): { namespace?: string, name: string } {
  const match = /^@([^/]+)\/(.+)/.exec(name);
  if (!match) {
    return { name };
  }
  return { namespace: match[1], name: match[2] };
}

function extensionIdFromPackage(pkg: any): string {
  if (typeof pkg.name !== "string") {
    throw new Error('package.json is missing required "name" field');
  }
  if (typeof pkg.version !== "string") {
    throw new Error('package.json is missing required "version" field');
  }
  const parsed = parsePackageName(pkg.name);
  let publisher = pkg.publisher ?? parsed.namespace;
  if (publisher == null) {
    throw new Error('package.json is missing required "publisher" field');
  }
  publisher = String(publisher)
    .toLowerCase()
    .replace(/\W+/g, "");
  if (!publisher) {
    throw new Error('package.json contains an invalid "publisher" field');
  }
  return `${publisher}.${parsed.name.toLowerCase()}`;
}

function sanitizePanelType(extensionName: string, panelName: string): string {
  return `${extensionName}.${panelName}`.replace(/!/g, "_");
}

function findMainSource(files: { [string]: Uint8Array }, pkg: any): string {
  const candidates = [];
  if (typeof pkg.main === "string") {
    candidates.push(pkg.main.replace(/^\.\//, ""));
  }
  candidates.push("dist/extension.js", "extension.js", "dist/index.js");
  for (const candidate of candidates) {
    if (files[candidate]) {
      return decodeUtf8(files[candidate]);
    }
  }
  throw new Error("The .foxe package does not contain a compiled extension entrypoint");
}

function createContext(extensionId: string, extensionName: string, collected: any) {
  return {
    mode: "production",
    registerPanel(params: { name: string, initPanel: any }) {
      if (!params || typeof params.name !== "string" || typeof params.initPanel !== "function") {
        throw new Error("registerPanel requires a name and initPanel function");
      }
      collected.panels.push({
        extensionId,
        extensionName,
        name: params.name,
        panelType: sanitizePanelType(extensionName, params.name),
        initPanel: params.initPanel,
      });
    },
    registerMessageConverter(args: any) {
      if (!args) {
        throw new Error("registerMessageConverter requires arguments");
      }
      const type = args.type || (args.inputTopics ? "topic" : "schema");
      if (type === "topic") {
        collected.topicConverters.push({
          extensionId,
          inputTopics: args.inputTopics || [],
          outputTopic: args.outputTopic,
          outputSchemaName: args.outputSchemaName || args.schemaName,
          outputSchemaDescription: args.outputSchemaDescription || args.schemaDescription,
          watchVariables: args.watchVariables,
          create: args.create,
        });
        return;
      }
      collected.schemaConverters.push({
        extensionId,
        fromSchemaName: args.fromSchemaName,
        toSchemaName: args.toSchemaName,
        converter: args.converter,
      });
    },
    registerTopicAliases(aliasFunction: any) {
      if (typeof aliasFunction !== "function") {
        throw new Error("registerTopicAliases requires a function");
      }
      collected.topicAliasFns.push({ extensionId, fn: aliasFunction });
    },
    registerDataLoader(args: any) {
      collected.dataLoaders.push({
        extensionId,
        type: args?.type || "file",
        wasmUrl: args?.wasmUrl,
        supportedFileType: args?.supportedFileType,
        supportsMultiFile: args?.supportsMultiFile,
      });
    },
    registerUserScriptUtility(args: any) {
      if (!args || typeof args.name !== "string" || typeof args.source !== "string") {
        throw new Error("registerUserScriptUtility requires name and source");
      }
      collected.userScriptUtilities.push({
        extensionId,
        name: args.name,
        source: args.source,
      });
    },
  };
}

async function activateStored(record: StoredExtension): Promise<void> {
  const collected = {
    panels: [],
    schemaConverters: [],
    topicConverters: [],
    topicAliasFns: [],
    dataLoaders: [],
    userScriptUtilities: [],
  };
  const activate = loadActivateFunction(record.sourceCode);
  const context = createContext(record.id, record.name, collected);
  await Promise.resolve(activate(context));

  panels = panels.filter((item) => item.extensionId !== record.id).concat(collected.panels);
  schemaConverters = schemaConverters
    .filter((item) => item.extensionId !== record.id)
    .concat(collected.schemaConverters);
  topicConverters = topicConverters.filter((item) => item.extensionId !== record.id).concat(collected.topicConverters);
  topicAliasFns = topicAliasFns.filter((item) => item.extensionId !== record.id).concat(collected.topicAliasFns);
  dataLoaders = dataLoaders.filter((item) => item.extensionId !== record.id).concat(collected.dataLoaders);
  userScriptUtilities = userScriptUtilities
    .filter((item) => item.extensionId !== record.id)
    .concat(collected.userScriptUtilities);

  const info: InstalledExtensionInfo = {
    id: record.id,
    name: record.name,
    publisher: record.publisher,
    version: record.version,
    description: record.description,
    panels: collected.panels.map((panel) => panel.name),
    schemaConverters: collected.schemaConverters.length,
    topicConverters: collected.topicConverters.length,
    topicAliases: collected.topicAliasFns.length,
    dataLoaders: collected.dataLoaders.map((loader) => loader.supportedFileType).filter(Boolean),
    userScriptUtilities: collected.userScriptUtilities.map((utility) => utility.name),
  };
  installed = installed.filter((item) => item.id !== record.id).concat([info]);
}

function dropExtensionState(id: string) {
  installed = installed.filter((item) => item.id !== id);
  panels = panels.filter((item) => item.extensionId !== id);
  schemaConverters = schemaConverters.filter((item) => item.extensionId !== id);
  topicConverters = topicConverters.filter((item) => item.extensionId !== id);
  topicAliasFns = topicAliasFns.filter((item) => item.extensionId !== id);
  dataLoaders = dataLoaders.filter((item) => item.extensionId !== id);
  userScriptUtilities = userScriptUtilities.filter((item) => item.extensionId !== id);
}

export async function installFoxeBuffer(buffer: ArrayBuffer): Promise<InstalledExtensionInfo> {
  const files = await unzipFoxe(buffer);
  const packageBytes = files["package.json"];
  if (!packageBytes) {
    throw new Error(".foxe package is missing package.json");
  }
  const pkg = JSON.parse(decodeUtf8(packageBytes));
  const id = extensionIdFromPackage(pkg);
  const sourceCode = findMainSource(files, pkg);
  const record: StoredExtension = {
    id,
    name: pkg.name,
    publisher: String(pkg.publisher || ""),
    version: pkg.version,
    description: String(pkg.description || ""),
    sourceCode,
    installedAt: Date.now(),
  };
  dropExtensionState(id);
  await activateStored(record);
  await saveStoredExtension(record);
  emit();
  const info = installed.find((item) => item.id === id);
  if (!info) {
    throw new Error("Extension installed but was not registered");
  }
  return info;
}

export async function installFoxeFile(file: File): Promise<InstalledExtensionInfo> {
  const buffer = await file.arrayBuffer();
  return installFoxeBuffer(buffer);
}

export async function uninstallExtension(id: string): Promise<void> {
  dropExtensionState(id);
  await deleteStoredExtension(id);
  emit();
}

export async function ensureExtensionsLoaded(): Promise<void> {
  if (loadPromise) {
    return loadPromise;
  }
  loadPromise = (async () => {
    const records = await loadStoredExtensions();
    for (const record of records) {
      try {
        await activateStored(record);
      } catch (error) {
        installed = installed.concat([
          {
            id: record.id,
            name: record.name,
            publisher: record.publisher,
            version: record.version,
            description: record.description,
            panels: [],
            schemaConverters: 0,
            topicConverters: 0,
            topicAliases: 0,
            dataLoaders: [],
            userScriptUtilities: [],
            error: error.message || String(error),
          },
        ]);
        sendNotification("Failed to load extension", error.stack || String(error), "user", "error");
      }
    }
    emit();
  })();
  return loadPromise;
}

export function resetExtensionRegistryForTests() {
  installed = [];
  panels = [];
  schemaConverters = [];
  topicConverters = [];
  topicAliasFns = [];
  dataLoaders = [];
  userScriptUtilities = [];
  loadPromise = null;
  generation = 0;
}

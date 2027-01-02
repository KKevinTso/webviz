// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.
import CheckboxBlankOutlineIcon from "@mdi/svg/svg/checkbox-blank-outline.svg";
import CheckboxMarkedIcon from "@mdi/svg/svg/checkbox-marked.svg";
import ConsoleLineIcon from "@mdi/svg/svg/console-line.svg";
import PlusMinusIcon from "@mdi/svg/svg/plus-minus.svg";
import LessIcon from "@mdi/svg/svg/unfold-less-horizontal.svg";
import MoreIcon from "@mdi/svg/svg/unfold-more-horizontal.svg";
// eslint-disable-next-line no-restricted-imports
import { first, isEqual, get, last } from "lodash";
import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { hot } from "react-hot-loader/root";
import ReactHoverObserver from "react-hover-observer";
import Tree from "react-json-tree";
import { TimeUtil } from "rosbag";

import { HighlightedValue, SDiffSpan, MaybeCollapsedValue } from "./Diff";
import { type ValueAction, getValueActionForValue, getStructureItemForPath } from "./getValueActionForValue";
import helpContent from "./index.help.md";
import styles from "./index.module.scss";
import Metadata from "./Metadata";
import {
  comparisonAvailable,
  CUSTOM_METHOD,
  DEFAULT_RAW_MESSAGES_CONFIG,
  mergeRawMessagesConfig,
  OTHER_SOURCE_METHOD,
  pathForDataSource,
  PREV_MSG_METHOD,
  type RawMessagesConfig,
} from "./rawMessagesConfig";
import { appendFieldPath, RAW_MESSAGES_FIELD_DRAG_TYPE, readDroppedFieldPath } from "./rawMessagesDrag";
import { rawMessagesRejectsTimeSeries } from "./rawMessagesFoxql";
import RawMessagesIcons from "./RawMessagesIcons";
import { collectTopicMessages, lastIndexAtOrBefore, simultaneousLabel, stepTarget } from "./rawMessagesStepping";
import { DATA_ARRAY_PREVIEW_LIMIT, getItemString, getItemStringForDiff } from "./utils";
import Dropdown from "webviz-core/src/components/Dropdown";
import EmptyState from "webviz-core/src/components/EmptyState";
import Flex from "webviz-core/src/components/Flex";
import Icon from "webviz-core/src/components/Icon";
import type { RosPath, MessagePathStructureItem } from "webviz-core/src/components/MessagePathSyntax/constants";
import MessagePathInput from "webviz-core/src/components/MessagePathSyntax/MessagePathInput";
import {
  messagePathStructures,
  traverseStructure,
} from "webviz-core/src/components/MessagePathSyntax/messagePathsForDatatype";
import parseRosPath, { resolveRosPathTopic } from "webviz-core/src/components/MessagePathSyntax/parseRosPath";
import {
  useCachedGetMessagePathDataItems,
  type MessagePathDataItem,
} from "webviz-core/src/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import { useLatestMessageDataItem } from "webviz-core/src/components/MessagePathSyntax/useLatestMessageDataItem";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import { usePanelContext } from "webviz-core/src/components/PanelContext";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import Tooltip from "webviz-core/src/components/Tooltip";
import { parsedMessageObject, toMessageEvent } from "webviz-core/src/extensions/messageEvents";
import {
  convertMessageWithSchema,
  getConvertibleSchemas,
  subscribeExtensionRegistry,
} from "webviz-core/src/extensions/registry";
import { useBlocksByTopic, useDataSourceInfo, useMessagesByTopic } from "webviz-core/src/PanelAPI";
import getDiff, { diffLabels, diffLabelsByLabelText } from "webviz-core/src/panels/RawMessages/getDiff";
import { cast, PlayerCapabilities, type Topic } from "webviz-core/src/players/types";
import type { PanelConfig } from "webviz-core/src/types/panels";
import { objectValues } from "webviz-core/src/util";
import {
  type ArrayView,
  deepParse,
  fieldNames,
  getField,
  getIndex,
  isArrayView,
  isBobject,
} from "webviz-core/src/util/binaryObjects";
import { jsonTreeTheme, $WEBVIZ_SOURCE_2 } from "webviz-core/src/util/globalConstants";
import { enumValuesByDatatypeAndField } from "webviz-core/src/util/selectors";

export { CUSTOM_METHOD, PREV_MSG_METHOD, OTHER_SOURCE_METHOD };
export type { RawMessagesConfig };

type Props = {
  config: RawMessagesConfig,
  saveConfig: ($Shape<RawMessagesConfig>) => void,
  openSiblingPanel: (string, cb: (PanelConfig) => PanelConfig) => void,
};

const isSingleElemArray = (obj) => {
  if (!Array.isArray(obj) && !isArrayView(obj)) {
    return false;
  }
  const arr = isArrayView(obj) ? cast<ArrayView<any>>(obj).toArray() : cast<any[]>(obj);
  return arr.filter((a) => a != null).length === 1;
};
const dataWithoutWrappingArray = (data) => {
  return isSingleElemArray(data) && typeof getIndex(data, 0) === "object" ? getIndex(data, 0) : data;
};

const maybeShallowParse = (obj: mixed): mixed => {
  if (!isBobject(obj)) {
    return obj;
  }
  if (isArrayView(obj)) {
    return cast<ArrayView<any>>(obj).toArray();
  }
  const ret = {};
  // $FlowFixMe: We've checked obj is a bobject above.
  fieldNames(obj).forEach((field) => {
    ret[field] = getField(obj, field, true);
  });
  return ret;
};

const maybeDeepParse = (obj: mixed): mixed => {
  if (!isBobject(obj)) {
    return obj;
  }
  return deepParse(obj);
};

function RawMessages(props: Props) {
  const { saveConfig, openSiblingPanel } = props;
  const config = mergeRawMessagesConfig(props.config);
  const {
    topicPath,
    diffMethod,
    diffTopicPath,
    diffEnabled,
    showFullMessageForDiff,
    convertedSchema,
    fontSize,
    dataSource,
  } = config;
  const { topics, datatypes, capabilities } = useDataSourceInfo();
  const { isFocused } = usePanelContext();
  const [, setConverterGeneration] = useState(0);
  React.useEffect(() => subscribeExtensionRegistry(() => setConverterGeneration((value) => value + 1)), []);

  const comparison = comparisonAvailable(topics);
  const evaluationPath = pathForDataSource(topicPath, dataSource, comparison);
  const evaluationDiffPath = pathForDataSource(diffTopicPath, dataSource, comparison);
  const timeSeriesUnsupported =
    rawMessagesRejectsTimeSeries(evaluationPath) || (diffEnabled && rawMessagesRejectsTimeSeries(evaluationDiffPath));

  const topicRosPath: ?RosPath = useMemo(() => {
    const parsed = parseRosPath(evaluationPath);
    return parsed ? resolveRosPathTopic(parsed, topics.map(({ name }) => name)) : parsed;
  }, [evaluationPath, topics]);
  const topic: ?Topic = useMemo(() => topicRosPath && topics.find(({ name }) => name === topicRosPath.topicName), [
    topicRosPath,
    topics,
  ]);
  const rootStructureItem: ?MessagePathStructureItem = useMemo(() => {
    if (!topic || !topicRosPath) {
      return;
    }
    return traverseStructure(messagePathStructures(datatypes)[topic.datatype], topicRosPath.messagePath).structureItem;
  }, [datatypes, topic, topicRosPath]);

  const [expandAll, setExpandAll] = useState(config.expandAll);
  const [expandedFields, setExpandedFields] = useState(() => new Set(config.expandedFields));
  const [altHeld, setAltHeld] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [stepIndex, setStepIndex] = useState<?number>(null);
  const pendingStepIndex = useRef<?number>(null);

  const expandedFieldsKey = config.expandedFields.join("\0");
  useEffect(() => {
    setExpandAll(config.expandAll);
    setExpandedFields(new Set(expandedFieldsKey ? expandedFieldsKey.split("\0") : []));
  }, [config.expandAll, expandedFieldsKey, evaluationPath]);

  const topicName = topicRosPath?.topicName || "";
  const convertibleSchemas = topic ? getConvertibleSchemas(topic.datatype) : [];
  const consecutiveMsgs = useMessagesByTopic({ topics: [topicName], historySize: 2, format: "bobjects" })[topicName];
  const cachedGetMessagePathDataItems = useCachedGetMessagePathDataItems(
    [evaluationPath, evaluationDiffPath].filter(Boolean)
  );
  const latestItem = useLatestMessageDataItem(timeSeriesUnsupported ? "" : evaluationPath, "bobjects", true);
  const blocks = useBlocksByTopic(topicName ? [topicName] : []);
  const { currentTime, seekPlayback } = useMessagePipeline(
    useCallback(
      (messagePipeline) => ({
        currentTime: messagePipeline.playerState.activeData?.currentTime,
        seekPlayback: messagePipeline.seekPlayback,
      }),
      []
    )
  );
  const recordingSource = capabilities.includes(PlayerCapabilities.setSpeed);

  const matchingMessages = useMemo(() => {
    if (!evaluationPath || timeSeriesUnsupported) {
      return [];
    }
    return collectTopicMessages(blocks, topicName).filter((message) => {
      const queried = cachedGetMessagePathDataItems(evaluationPath, message, true);
      return queried != null && queried.length > 0;
    });
  }, [blocks, cachedGetMessagePathDataItems, evaluationPath, timeSeriesUnsupported, topicName]);

  const playbackIndex = lastIndexAtOrBefore(matchingMessages, currentTime);
  const displayIndex = stepIndex != null && matchingMessages[stepIndex] ? stepIndex : playbackIndex;
  const steppedMessage = displayIndex >= 0 ? matchingMessages[displayIndex] : null;
  const steppedItem = useMemo(() => {
    if (!steppedMessage || !evaluationPath) {
      return null;
    }
    const queriedData = cachedGetMessagePathDataItems(evaluationPath, steppedMessage, true);
    if (!queriedData || queriedData.length === 0) {
      return null;
    }
    return { message: steppedMessage, queriedData };
  }, [cachedGetMessagePathDataItems, evaluationPath, steppedMessage]);

  const prevMatch = displayIndex > 0 ? matchingMessages[displayIndex - 1] : consecutiveMsgs[consecutiveMsgs.length - 2];
  const prevTickObj =
    prevMatch && evaluationPath
      ? {
          message: prevMatch,
          queriedData: cachedGetMessagePathDataItems(evaluationPath, prevMatch, true) || [],
        }
      : null;
  const currTickObj = steppedItem || latestItem;

  const otherSourceTopic = topicName.startsWith($WEBVIZ_SOURCE_2)
    ? topicName.replace($WEBVIZ_SOURCE_2, "")
    : `${$WEBVIZ_SOURCE_2}${topicName}`;
  const inOtherSourceDiffMode = diffEnabled && diffMethod === OTHER_SOURCE_METHOD;
  const diffTopicObj = useLatestMessageDataItem(
    diffEnabled ? (inOtherSourceDiffMode ? otherSourceTopic : evaluationDiffPath) : "",
    "parsedMessages",
    true
  );

  const inTimetickDiffMode = diffEnabled && diffMethod === PREV_MSG_METHOD;
  const baseItem = inTimetickDiffMode ? prevTickObj : currTickObj;
  const diffItem = inTimetickDiffMode ? currTickObj : diffTopicObj;

  const saveMerged = useCallback((patch: $Shape<RawMessagesConfig>) => {
    saveConfig(mergeRawMessagesConfig({ ...config, ...patch }));
  }, [config, saveConfig]);

  const onTopicPathChange = useCallback((newTopicPath: string) => {
    saveMerged({ topicPath: newTopicPath, expandedFields: [], expandAll: false, convertedSchema: "" });
  }, [saveMerged]);

  const onDiffTopicPathChange = useCallback((newDiffTopicPath: string) => {
    saveMerged({ diffTopicPath: newDiffTopicPath });
  }, [saveMerged]);

  const onToggleDiff = useCallback(() => {
    saveMerged({ diffEnabled: !diffEnabled });
  }, [diffEnabled, saveMerged]);

  const persistExpansion = useCallback((nextExpandAll: ?boolean, nextFields: Set<string>) => {
    setExpandAll(nextExpandAll);
    setExpandedFields(nextFields);
    saveMerged({ expandAll: nextExpandAll, expandedFields: Array.from(nextFields) });
  }, [saveMerged]);

  const onToggleExpandAll = useCallback(() => {
    persistExpansion(!expandAll, new Set());
  }, [expandAll, persistExpansion]);

  const onLabelClick = useCallback((keypath: string[]) => {
    const key = keypath.join("~");
    const expandedFieldsCopy = new Set(expandedFields);
    if (expandedFieldsCopy.has(key)) {
      expandedFieldsCopy.delete(key);
    } else {
      expandedFieldsCopy.add(key);
    }
    persistExpansion(null, expandedFieldsCopy);
  }, [expandedFields, persistExpansion]);

  const steppingEnabled = recordingSource && !!topicName;
  const canStepPrevious = steppingEnabled && displayIndex > 0;
  const canStepNext = steppingEnabled && displayIndex >= 0 && displayIndex < matchingMessages.length - 1;
  const countLabel = steppingEnabled ? simultaneousLabel(matchingMessages, displayIndex) : null;

  const applyStep = useCallback((direction: "previous" | "next") => {
    const target = stepTarget(matchingMessages, displayIndex, direction);
    if (!target) {
      return;
    }
    const currentMessage = matchingMessages[displayIndex];
    if (currentMessage && TimeUtil.areSame(currentMessage.receiveTime, target.time)) {
      setStepIndex(target.index);
      return;
    }
    pendingStepIndex.current = target.index;
    setStepIndex(target.index);
    if (seekPlayback) {
      seekPlayback(target.time);
    }
  }, [displayIndex, matchingMessages, seekPlayback]);

  useEffect(() => {
    if (pendingStepIndex.current != null) {
      setStepIndex(pendingStepIndex.current);
      pendingStepIndex.current = null;
      return;
    }
    setStepIndex(null);
  }, [currentTime, evaluationPath]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Alt") {
        setAltHeld(true);
      }
      if (!isFocused || !steppingEnabled || !event.altKey) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if (event.code === "BracketLeft" || event.key === "[") {
        event.preventDefault();
        applyStep("previous");
      } else if (event.code === "BracketRight" || event.key === "]") {
        event.preventDefault();
        applyStep("next");
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Alt") {
        setAltHeld(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [applyStep, isFocused, steppingEnabled]);

  const valueRenderer = useCallback(
    (
      structureItem: ?MessagePathStructureItem,
      data: mixed[],
      queriedData: MessagePathDataItem[],
      label: string,
      itemValue: mixed,
      ...keyPath: (number | string)[]
    ) => (
      <ReactHoverObserver className={styles.iconWrapper}>
        {({ isHovering }) => {
          // $FlowFixMe: We make sure to always pass in a number at the end, but that's hard to express in Flow.
          const lastKeyPath: number = last(keyPath);
          let valueAction: ?ValueAction;
          if (isHovering && structureItem) {
            valueAction = getValueActionForValue(data[lastKeyPath], structureItem, keyPath.slice(0, -1).reverse());
          }

          let constantName: ?string;
          if (structureItem) {
            const childStructureItem = getStructureItemForPath(
              structureItem,
              keyPath
                .slice(0, -1)
                .reverse()
                .join(",")
            );
            if (childStructureItem) {
              const field = keyPath[0];
              if (typeof field === "string") {
                const enumMapping = enumValuesByDatatypeAndField(datatypes);
                const datatype = childStructureItem.datatype;
                if (enumMapping[datatype] && enumMapping[datatype][field] && enumMapping[datatype][field][itemValue]) {
                  constantName = enumMapping[datatype][field][itemValue];
                }
              }
            }
          }
          if (
            constantName == null &&
            keyPath.length === 1 &&
            typeof keyPath[0] === "number" &&
            itemValue === queriedData[keyPath[0]].value
          ) {
            constantName = queriedData[keyPath[0]].constantName;
          }
          const basePath: string = queriedData[lastKeyPath] && queriedData[lastKeyPath].path;
          let itemLabel = label;
          let smallNumberArrayStr = "";
          if (ArrayBuffer.isView(itemValue)) {
            // $FlowFixMe flow doesn't know itemValue is an array
            smallNumberArrayStr = `(${itemValue.length}) [${itemValue.slice(0, DATA_ARRAY_PREVIEW_LIMIT).join(", ")}${
              // $FlowFixMe
              itemValue.length >= DATA_ARRAY_PREVIEW_LIMIT ? ", ..." : ""
            }] `;
            // $FlowFixMe
            itemLabel = itemValue.constructor.name;
          }
          if (constantName) {
            itemLabel = `${itemLabel} (${constantName})`;
          }
          // eslint-disable-next-line valid-typeof
          const numericValue = typeof itemValue === "number" || typeof itemValue === "bigint";
          return (
            <span>
              <HighlightedValue itemLabel={itemLabel} />
              {smallNumberArrayStr && (
                <>
                  {smallNumberArrayStr}
                  <Icon
                    fade
                    className={styles.icon}
                    onClick={() => console.log(itemValue)}
                    tooltip="Log data to browser console">
                    <ConsoleLineIcon />
                  </Icon>
                </>
              )}
              <span className={styles.iconBox}>
                {numericValue && !valueAction ? (
                  <RawMessagesIcons
                    valueAction={{
                      type: "primitive",
                      singleSlicePath: "",
                      multiSlicePath: "",
                      primitiveType: "float64",
                    }}
                    basePath={appendFieldPath(evaluationPath, keyPath.slice(0, -1))}
                    onTopicPathChange={onTopicPathChange}
                    openSiblingPanel={openSiblingPanel}
                  />
                ) : null}
                {valueAction && (
                  <RawMessagesIcons
                    valueAction={valueAction}
                    basePath={basePath || evaluationPath}
                    onTopicPathChange={onTopicPathChange}
                    openSiblingPanel={openSiblingPanel}
                  />
                )}
              </span>
            </span>
          );
        }}
      </ReactHoverObserver>
    ),
    [datatypes, evaluationPath, onTopicPathChange, openSiblingPanel]
  );

  const renderSingleTopicOrDiffOutput = useCallback(() => {
    let shouldExpandNode;
    if (expandAll === true) {
      shouldExpandNode = () => true;
    } else if (expandAll === false && expandedFields.size === 0) {
      shouldExpandNode = () => false;
    } else {
      shouldExpandNode = (keypath) => {
        return expandedFields.has(keypath.join("~"));
      };
    }

    if (!topicPath) {
      return <EmptyState>No topic selected</EmptyState>;
    }
    if (timeSeriesUnsupported) {
      return <EmptyState>Time-series functions are not supported in the Raw Messages panel</EmptyState>;
    }
    if (diffEnabled && diffMethod === CUSTOM_METHOD && (!baseItem || !diffItem)) {
      return (
        <EmptyState>{`Waiting to diff next messages from "${evaluationPath}" and "${evaluationDiffPath}"`}</EmptyState>
      );
    }
    if (diffEnabled && diffMethod === OTHER_SOURCE_METHOD && (!baseItem || !diffItem)) {
      return (
        <EmptyState>{`Waiting to diff next messages from "${evaluationPath}" and "${otherSourceTopic}"`}</EmptyState>
      );
    }
    if (!baseItem) {
      return <EmptyState>Waiting for next message</EmptyState>;
    }

    const data = dataWithoutWrappingArray(baseItem.queriedData.map(({ value }) => (value: any)));
    const hideWrappingArray = baseItem.queriedData.length === 1 && typeof baseItem.queriedData[0].value === "object";
    const shouldDisplaySingleVal =
      (data !== undefined && typeof data !== "object") ||
      (isSingleElemArray(data) && getIndex(data, 0) != null && typeof getIndex(data, 0) !== "object");
    let singleVal = String(isSingleElemArray(data) ? getIndex(data, 0) : data);
    if (baseItem.queriedData.length && baseItem.queriedData[0].constantName) {
      singleVal += ` (${baseItem.queriedData[0].constantName})`;
    }

    const diffData = diffItem && dataWithoutWrappingArray(diffItem.queriedData.map(({ value }) => (value: any)));
    const diff = diffEnabled && getDiff(maybeDeepParse(data), maybeDeepParse(diffData), null, showFullMessageForDiff);
    const diffLabelTexts = objectValues(diffLabels).map(({ labelText }) => labelText);

    const CheckboxComponent = showFullMessageForDiff ? CheckboxMarkedIcon : CheckboxBlankOutlineIcon;
    return (
      <Flex col clip scroll className={styles.container} style={{ fontSize: `${fontSize}px` }}>
        <Metadata
          data={data}
          diffData={diffData}
          diff={diff}
          datatype={topic?.datatype}
          message={baseItem.message}
          diffMessage={diffItem?.message}
          steppingEnabled={steppingEnabled}
          simultaneousLabel={countLabel}
          onStepPrevious={() => applyStep("previous")}
          onStepNext={() => applyStep("next")}
          canStepPrevious={canStepPrevious}
          canStepNext={canStepNext}
        />
        {shouldDisplaySingleVal ? (
          <div className={styles.singleVal} data-test="raw-messages-single-value">
            <MaybeCollapsedValue itemLabel={singleVal} />
            {typeof (isSingleElemArray(data) ? getIndex(data, 0) : data) === "number" ? (
              <RawMessagesIcons
                valueAction={{
                  type: "primitive",
                  singleSlicePath: "",
                  multiSlicePath: "",
                  primitiveType: "float64",
                }}
                basePath={evaluationPath}
                onTopicPathChange={onTopicPathChange}
                openSiblingPanel={openSiblingPanel}
              />
            ) : null}
          </div>
        ) : diffEnabled && isEqual({}, diff) ? (
          <EmptyState>No difference found</EmptyState>
        ) : (
          <>
            {diffEnabled && (
              <div
                style={{ cursor: "pointer", fontSize: "11px" }}
                onClick={() => saveMerged({ showFullMessageForDiff: !showFullMessageForDiff })}>
                <Icon style={{ verticalAlign: "middle" }}>
                  <CheckboxComponent />
                </Icon>{" "}
                Show full msg
              </div>
            )}
            <Tree
              labelRenderer={(raw) => {
                const fieldPath = appendFieldPath(evaluationPath, raw);
                return (
                  <SDiffSpan
                    data-test={`raw-messages-field ${String(first(raw))}`}
                    draggable={!altHeld}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(RAW_MESSAGES_FIELD_DRAG_TYPE, fieldPath);
                      event.dataTransfer.setData("text/plain", fieldPath);
                      event.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => onLabelClick(raw)}>
                    {first(raw)}
                  </SDiffSpan>
                );
              }}
              shouldExpandNode={shouldExpandNode}
              hideRoot
              invertTheme={false}
              getItemString={diffEnabled ? getItemStringForDiff : getItemString}
              isCustomNode={(value) => {
                // Tree otherwise renders these as "<BigInt>"
                // eslint-disable-next-line valid-typeof
                return typeof value === "bigint";
              }}
              valueRenderer={(...args) => {
                if (diffEnabled) {
                  return valueRenderer(null, diff, diff, ...args);
                }
                if (hideWrappingArray) {
                  return valueRenderer(rootStructureItem, [data], baseItem.queriedData, ...args, 0);
                }
                return valueRenderer(rootStructureItem, data, baseItem.queriedData, ...args);
              }}
              postprocessValue={(rawVal: mixed) => {
                const val = maybeShallowParse(rawVal);
                if (
                  val != null &&
                  typeof val === "object" &&
                  (!Array.isArray(val) && !ArrayBuffer.isView(val)) &&
                  Object.keys(val).length === 1 &&
                  diffLabelTexts.includes(Object.keys(val)[0])
                ) {
                  if (Object.keys(val)[0] !== diffLabels.ID.labelText) {
                    return objectValues(val)[0];
                  }
                }
                return val;
              }}
              theme={{
                ...jsonTreeTheme,
                tree: { margin: 0, fontSize: `${fontSize}px` },
                nestedNode: ({ style }, keyPath) => {
                  const baseStyle = {
                    ...style,
                    padding: "2px 0 2px 5px",
                    marginTop: 2,
                    textDecoration: "inherit",
                  };
                  if (!diffEnabled) {
                    return { style: baseStyle };
                  }
                  let backgroundColor;
                  let textDecoration;
                  if (diffLabelsByLabelText[keyPath[0]]) {
                    backgroundColor = diffLabelsByLabelText[keyPath[0]].backgroundColor;
                    textDecoration = keyPath[0] === diffLabels.DELETED.labelText ? "line-through" : "none";
                  }
                  const nestedObj = get(diff, keyPath.slice().reverse(), {});
                  const nestedObjKey = Object.keys(nestedObj)[0];
                  if (diffLabelsByLabelText[nestedObjKey]) {
                    backgroundColor = diffLabelsByLabelText[nestedObjKey].backgroundColor;
                    textDecoration = nestedObjKey === diffLabels.DELETED.labelText ? "line-through" : "none";
                  }
                  return {
                    style: { ...baseStyle, backgroundColor, textDecoration: textDecoration || "inherit" },
                  };
                },
                nestedNodeLabel: ({ style }) => ({
                  style: { ...style, textDecoration: "inherit" },
                }),
                nestedNodeChildren: ({ style }) => ({
                  style: { ...style, textDecoration: "inherit" },
                }),
                value: ({ style }, nodeType, keyPath) => {
                  const baseStyle = { ...style, textDecoration: "inherit" };
                  if (!diffEnabled) {
                    return { style: baseStyle };
                  }
                  let backgroundColor;
                  let textDecoration;
                  const nestedObj = get(diff, keyPath.slice().reverse(), {});
                  const nestedObjKey = Object.keys(nestedObj)[0];
                  if (diffLabelsByLabelText[nestedObjKey]) {
                    backgroundColor = diffLabelsByLabelText[nestedObjKey].backgroundColor;
                    textDecoration = nestedObjKey === diffLabels.DELETED.labelText ? "line-through" : "none";
                  }
                  return {
                    style: { ...baseStyle, backgroundColor, textDecoration: textDecoration || "inherit" },
                  };
                },
                label: { textDecoration: "inherit" },
              }}
              data={diffEnabled ? diff : data}
            />
          </>
        )}
      </Flex>
    );
  }, [
    altHeld,
    applyStep,
    baseItem,
    canStepNext,
    canStepPrevious,
    countLabel,
    diffEnabled,
    diffItem,
    diffMethod,
    evaluationDiffPath,
    evaluationPath,
    expandAll,
    expandedFields,
    fontSize,
    onLabelClick,
    onTopicPathChange,
    openSiblingPanel,
    otherSourceTopic,
    rootStructureItem,
    saveMerged,
    showFullMessageForDiff,
    steppingEnabled,
    timeSeriesUnsupported,
    topic,
    topicPath,
    valueRenderer,
  ]);

  const selectedConvertedMessage = steppedMessage || consecutiveMsgs[consecutiveMsgs.length - 1];

  return (
    <div
      data-test="raw-messages-panel"
      data-drag-over={dragOver ? "true" : "false"}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDragOver(false);
        const dropped = readDroppedFieldPath(event.dataTransfer);
        if (dropped) {
          onTopicPathChange(dropped);
        }
      }}
      style={{ display: "flex", flexDirection: "column", flex: "1 1 auto", minHeight: 0, position: "relative" }}>
      <PanelToolbar helpContent={helpContent}>
        {comparison ? (
          <select
            data-test="raw-messages-data-source"
            value={dataSource}
            onChange={(event) => saveMerged({ dataSource: event.target.value === "B" ? "B" : "A" })}>
            <option value="A">Slot A</option>
            <option value="B">Slot B</option>
          </select>
        ) : null}
        <Icon
          tooltip="Toggle diff"
          medium
          fade
          onClick={onToggleDiff}
          active={diffEnabled}
          dataTest="raw-messages-toggle-diff">
          <PlusMinusIcon />
        </Icon>
        <Icon
          tooltip={expandAll ? "Collapse all" : "Expand all"}
          medium
          fade
          onClick={onToggleExpandAll}
          dataTest="raw-messages-expand-all"
          style={{ position: "relative", top: 1 }}>
          {expandAll ? <LessIcon /> : <MoreIcon />}
        </Icon>
        <div className={styles.topicInputs}>
          <MessagePathInput index={0} path={topicPath} onChange={onTopicPathChange} inputStyle={{ height: "100%" }} />
          <Icon
            tooltip={expandAll ? "Collapse all" : "Expand all"}
            medium
            fade
            onClick={onToggleExpandAll}
            dataTest="raw-messages-expand-all-beside-expression"
            style={{ position: "relative", top: 1 }}>
            {expandAll ? <LessIcon /> : <MoreIcon />}
          </Icon>
          {convertibleSchemas.length > 0 && topic ? (
            <Dropdown
              dataTest="raw-messages-schema-dropdown"
              value={convertedSchema || topic.datatype}
              onChange={(schema) => saveMerged({ convertedSchema: schema === topic.datatype ? "" : schema })}
              noPortal>
              <span value={topic.datatype} data-test={`raw-messages-schema ${topic.datatype}`}>
                {topic.datatype}
              </span>
              {convertibleSchemas.map((schema) => (
                <span key={schema} value={schema} data-test={`raw-messages-schema ${schema}`}>
                  {schema}
                </span>
              ))}
            </Dropdown>
          ) : null}
          {diffEnabled && (
            <Flex>
              <Tooltip contents="Diff method" placement="top">
                <>
                  <Dropdown
                    value={diffMethod}
                    onChange={(newDiffMethod) => saveMerged({ diffMethod: newDiffMethod })}
                    noPortal>
                    <span value={PREV_MSG_METHOD}>{PREV_MSG_METHOD}</span>
                    <span value={OTHER_SOURCE_METHOD}>{OTHER_SOURCE_METHOD}</span>
                    <span value={CUSTOM_METHOD}>custom</span>
                  </Dropdown>
                </>
              </Tooltip>
              {diffMethod === CUSTOM_METHOD ? (
                <MessagePathInput
                  index={1}
                  path={diffTopicPath}
                  onChange={onDiffTopicPathChange}
                  inputStyle={{ height: "100%" }}
                  prioritizedDatatype={topic?.datatype}
                />
              ) : null}
            </Flex>
          )}
        </div>
      </PanelToolbar>
      <div className={styles.settings} data-test="raw-messages-settings">
        <label>
          Font size
          <input
            data-test="raw-messages-font-size"
            type="number"
            min="8"
            max="48"
            value={fontSize}
            onChange={(event) => saveMerged({ fontSize: Number(event.target.value) })}
          />
        </label>
      </div>
      {convertedSchema && topic && convertedSchema !== topic.datatype
        ? (() => {
            if (!selectedConvertedMessage) {
              return <EmptyState>Waiting for next message</EmptyState>;
            }
            const parsedLatest = {
              ...selectedConvertedMessage,
              message: parsedMessageObject(selectedConvertedMessage.message),
            };
            const event = toMessageEvent(parsedLatest, topic.datatype);
            const converted = convertMessageWithSchema(topic.datatype, convertedSchema, parsedLatest.message, event);
            if (converted === undefined) {
              return <EmptyState>{`No converted message for ${convertedSchema}`}</EmptyState>;
            }
            return (
              <div
                data-test="raw-messages-converted"
                style={{ padding: 8, overflow: "auto", fontSize: `${fontSize}px` }}>
                <Metadata
                  data={converted}
                  diffData={null}
                  diff={null}
                  datatype={convertedSchema}
                  message={selectedConvertedMessage}
                  steppingEnabled={steppingEnabled}
                  simultaneousLabel={countLabel}
                  onStepPrevious={() => applyStep("previous")}
                  onStepNext={() => applyStep("next")}
                  canStepPrevious={canStepPrevious}
                  canStepNext={canStepNext}
                />
                <div data-test="raw-messages-converted-schema" style={{ marginBottom: 8, color: "#9cdcfe" }}>
                  {convertedSchema}
                </div>
                <Tree
                  data={converted}
                  theme={{ ...jsonTreeTheme, tree: { margin: 0, fontSize: `${fontSize}px` } }}
                  invertTheme={false}
                  hideRoot
                />
              </div>
            );
          })()
        : renderSingleTopicOrDiffOutput()}
    </div>
  );
}

RawMessages.defaultConfig = DEFAULT_RAW_MESSAGES_CONFIG;
RawMessages.panelType = "RawMessages";
RawMessages.shortcuts = [
  { description: "Previous message", keys: ["Alt", "["] },
  { description: "Next message", keys: ["Alt", "]"] },
];

export default hot(Panel<RawMessagesConfig>(RawMessages));

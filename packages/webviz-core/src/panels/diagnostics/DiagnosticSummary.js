// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import CheckboxBlankOutlineIcon from "@mdi/svg/svg/checkbox-blank-outline.svg";
import CheckboxMarkedIcon from "@mdi/svg/svg/checkbox-marked.svg";
import PinIcon from "@mdi/svg/svg/pin.svg";
import cx from "classnames";
import { compact } from "lodash";
import * as React from "react"; // eslint-disable-line import/no-duplicates
import { hot } from "react-hot-loader/root";
import { List, AutoSizer } from "react-virtualized";

import type { Config as DiagnosticStatusConfig } from "./DiagnosticStatusPanel";
import helpContent from "./DiagnosticSummary.help.md";
import styles from "./DiagnosticSummary.module.scss";
import {
  LEVELS,
  DIAGNOSTIC_DATATYPES,
  MIN_LEVEL_OPTIONS,
  type DiagnosticId,
  type DiagnosticInfo,
  applyStaleTimeout,
  diagnosticsFromBuffer,
  getSortedDiagnostics,
  meetsMinLevel,
  secondsUntilStaleOrDefault,
} from "./util";
import EmptyState from "webviz-core/src/components/EmptyState";
import Flex from "webviz-core/src/components/Flex";
import Icon from "webviz-core/src/components/Icon";
import { Item } from "webviz-core/src/components/Menu";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import TopicToRenderMenu from "webviz-core/src/components/TopicToRenderMenu";
import filterMap from "webviz-core/src/filterMap";
import { getGlobalHooks } from "webviz-core/src/loadWebviz";
import useDiagnostics, { type DiagnosticsBuffer } from "webviz-core/src/panels/diagnostics/useDiagnostics";
import type { Topic } from "webviz-core/src/players/types";
import type { PanelConfig } from "webviz-core/src/types/panels";
import { $DIAGNOSTICS } from "webviz-core/src/util/globalConstants";
import toggle from "webviz-core/src/util/toggle";

const LevelClasses = {
  [LEVELS.OK]: styles.ok,
  [LEVELS.WARN]: styles.warn,
  [LEVELS.ERROR]: styles.error,
  [LEVELS.STALE]: styles.stale,
};

type NodeRowProps = {
  info: DiagnosticInfo,
  isPinned: boolean,
  onClick: (info: DiagnosticInfo) => void,
  onClickPin: (info: DiagnosticInfo) => void,
};
class NodeRow extends React.PureComponent<NodeRowProps> {
  onClick = () => {
    const { info, onClick } = this.props;
    onClick(info);
  };
  onClickPin = () => {
    const { info, onClickPin } = this.props;
    onClickPin(info);
  };

  render() {
    const { info, isPinned } = this.props;

    return (
      <div
        className={cx(LevelClasses[info.status.level], styles.nodeRow)}
        onClick={this.onClick}
        data-test-diagnostic-row
        data-test-diagnostic-level={info.status.level}
        data-test-diagnostic-name={info.displayName}>
        <Icon
          fade={!isPinned}
          onClick={this.onClickPin}
          className={cx(styles.pinIcon, { [styles.pinned]: isPinned })}
          dataTest="diagnostic-pin">
          <PinIcon />
        </Icon>
        <span>{info.displayName}</span> &ndash; <span className={styles.message}>{info.status.message}</span>
      </div>
    );
  }
}

type Config = {|
  pinnedIds: DiagnosticId[],
  topicToRender: string,
  hardwareIdFilter: string,
  sortByLevel?: boolean,
  minLevel?: number | string,
  secondsUntilStale?: number,
|};
type Props = {
  config: Config,
  saveConfig: ($Shape<Config>) => void,
  openSiblingPanel: (string, cb: (PanelConfig) => PanelConfig) => void,
  topics: Topic[],
};

function DiagnosticSummary({ config, saveConfig, openSiblingPanel, topics }: Props) {
  const { hardwareIdFilter, topicToRender, sortByLevel = true, minLevel = "", secondsUntilStale } = config;
  const staleTimeout = secondsUntilStaleOrDefault(secondsUntilStale);
  const currentTime = useMessagePipeline(
    React.useCallback((ctx) => ctx.playerState.activeData && ctx.playerState.activeData.currentTime, [])
  );

  const hardwareFilter = React.useMemo(
    () => (
      <input
        data-test="diagnostics-filter"
        style={{ width: "100%", padding: "0", background: "transparent", opacity: "0.8" }}
        value={hardwareIdFilter}
        placeholder={"Filter hardware ID and name"}
        onChange={(e) => saveConfig({ hardwareIdFilter: e.target.value })}
      />
    ),
    [hardwareIdFilter, saveConfig]
  );

  const minLevelSelect = React.useMemo(
    () => (
      <select
        data-test="diagnostics-min-level"
        value={minLevel === "" || minLevel == null ? "" : String(minLevel)}
        onChange={(e) => saveConfig({ minLevel: e.target.value === "" ? "" : Number(e.target.value) })}
        style={{ marginRight: 8, background: "transparent", color: "inherit" }}>
        {MIN_LEVEL_OPTIONS.map((option) => (
          <option key={option.label} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    ),
    [minLevel, saveConfig]
  );

  const topicToRenderMenu = React.useMemo(
    () => (
      <TopicToRenderMenu
        topicToRender={topicToRender}
        onChange={(newTopicToRender) => saveConfig({ topicToRender: newTopicToRender })}
        topics={topics}
        singleTopicDatatypes={DIAGNOSTIC_DATATYPES}
        defaultTopicToRender={$DIAGNOSTICS}
      />
    ),
    [topicToRender, topics, saveConfig]
  );

  const menuContent = React.useMemo(
    () => (
      <>
        <Item
          icon={sortByLevel ? <CheckboxMarkedIcon /> : <CheckboxBlankOutlineIcon />}
          onClick={() => saveConfig({ sortByLevel: !sortByLevel })}>
          Sort by level
        </Item>
        <Item>
          <label style={{ display: "flex", alignItems: "center", width: "100%" }}>
            Stale timeout
            <input
              data-test="diagnostics-stale-timeout"
              type="number"
              min="0"
              step="0.5"
              value={staleTimeout}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => saveConfig({ secondsUntilStale: Number(event.target.value) })}
              style={{ width: 64, marginLeft: 8 }}
            />
          </label>
        </Item>
      </>
    ),
    [saveConfig, sortByLevel, staleTimeout]
  );

  const buffer = useDiagnostics(topicToRender, currentTime);
  const displayed = React.useMemo(
    () => diagnosticsFromBuffer(buffer).map((info) => applyStaleTimeout(info, currentTime, staleTimeout)),
    [buffer, currentTime, staleTimeout]
  );

  return (
    <Flex col className={styles.panel}>
      <PanelToolbar helpContent={helpContent} additionalIcons={topicToRenderMenu} menuContent={menuContent}>
        {minLevelSelect}
        {hardwareFilter}
      </PanelToolbar>
      <Flex col>
        {buffer.diagnosticsByNameByTrimmedHardwareId.size === 0 ? (
          <EmptyState>
            Waiting for <code>{topicToRender}</code> messages
          </EmptyState>
        ) : (
          <SummaryPanelContents
            openSiblingPanel={openSiblingPanel}
            saveConfig={saveConfig}
            topics={topics}
            config={config}
            buffer={buffer}
            displayed={displayed}
          />
        )}
      </Flex>
    </Flex>
  );
}

function SummaryPanelContents({
  saveConfig,
  openSiblingPanel,
  config,
  displayed,
}: {
  ...Props,
  buffer: DiagnosticsBuffer,
  displayed: DiagnosticInfo[],
}) {
  const { hardwareIdFilter, pinnedIds, topicToRender, sortByLevel = true, minLevel = "" } = config;

  const togglePinned = React.useCallback((info: DiagnosticInfo) => {
    saveConfig({ pinnedIds: toggle(config.pinnedIds, info.id) });
  }, [saveConfig, config.pinnedIds]);

  const showDetails = React.useCallback((info: DiagnosticInfo) => {
    openSiblingPanel(
      "DiagnosticStatusPanel",
      () =>
        ({
          selectedHardwareId: info.status.hardware_id,
          selectedName: info.status.name,
          topicToRender,
          collapsedSections: [],
        }: DiagnosticStatusConfig)
    );
  }, [openSiblingPanel, topicToRender]);

  const renderRow = ({ item, style, key }) => {
    return (
      <div key={key} style={style}>
        <NodeRow
          info={item}
          isPinned={pinnedIds.indexOf(item.id) !== -1}
          onClick={showDetails}
          onClickPin={togglePinned}
        />
      </div>
    );
  };

  const visible = displayed.filter((info) => meetsMinLevel(info.status.level, minLevel));
  const byId = new Map(visible.map((info) => [info.id, info]));

  const pinnedNodes = filterMap(pinnedIds, (id) => byId.get(id));

  const nodesByLevel = {
    [LEVELS.OK]: [],
    [LEVELS.WARN]: [],
    [LEVELS.ERROR]: [],
    [LEVELS.STALE]: [],
  };
  for (const diagnostic of visible) {
    if (nodesByLevel[diagnostic.status.level]) {
      nodesByLevel[diagnostic.status.level].push(diagnostic);
    }
  }
  const sortedNodes = sortByLevel
    ? [].concat(
        ...[LEVELS.STALE, LEVELS.ERROR, LEVELS.WARN, LEVELS.OK].map((level) =>
          getSortedDiagnostics(nodesByLevel[level], hardwareIdFilter, pinnedIds)
        )
      )
    : getSortedDiagnostics(
        [].concat(...[LEVELS.STALE, LEVELS.ERROR, LEVELS.WARN, LEVELS.OK].map((level) => nodesByLevel[level])),
        hardwareIdFilter,
        pinnedIds
      );

  const nodes: DiagnosticInfo[] = [...compact(pinnedNodes), ...sortedNodes];
  return !nodes.length ? (
    <EmptyState>No diagnostics match the current filter</EmptyState>
  ) : (
    <AutoSizer>
      {({ height, width }) => (
        <List
          width={width}
          height={height}
          style={{ outline: "none" }}
          rowHeight={25}
          rowRenderer={(rowProps) => renderRow({ ...rowProps, item: nodes[rowProps.index] })}
          rowCount={nodes.length}
          overscanRowCount={10}
        />
      )}
    </AutoSizer>
  );
}

DiagnosticSummary.panelType = "DiagnosticSummary";
DiagnosticSummary.defaultConfig = { ...getGlobalHooks().perPanelHooks().DiagnosticSummary.defaultConfig };

export default hot(Panel<Config>(DiagnosticSummary));

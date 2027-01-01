// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import * as React from "react";
import { hot } from "react-hot-loader/root";
import styled from "styled-components";

import EmptyState from "webviz-core/src/components/EmptyState";
import { useMessagePipeline } from "webviz-core/src/components/MessagePipeline";
import Panel from "webviz-core/src/components/Panel";
import PanelToolbar from "webviz-core/src/components/PanelToolbar";
import {
  buildTransformTreeNodes,
  frameIsInHistory,
  type TreeNode,
} from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/transformMessages";
import useTransformHistory from "webviz-core/src/panels/ThreeDimensionalViz/Transforms/useTransformHistory";
import { formatTimeRaw } from "webviz-core/src/util/time";

const SRoot = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: auto;
  padding: 8px 12px;
  font-size: 13px;
`;

const SRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 3px 4px;
  cursor: pointer;
  background: ${(props: { selected: boolean }) => (props.selected ? "#2c4a6e" : "transparent")};
  &:hover {
    background: #333;
  }
`;

const SMeta = styled.span`
  opacity: 0.75;
  font-variant-numeric: tabular-nums;
`;

const SDetails = styled.div`
  margin-top: 12px;
  padding: 8px;
  background: #222;
  line-height: 1.5;
`;

function formatStamp(stamp: ?{ sec: number, nsec: number }): string {
  if (!stamp) {
    return "none";
  }
  return formatTimeRaw(stamp);
}

function TreeRows({
  nodes,
  depth,
  selectedId,
  onSelect,
}: {|
  nodes: TreeNode[],
  depth: number,
  selectedId: ?string,
  onSelect: (TreeNode) => void,
|}): React.Node {
  return nodes.map((node) => (
    <React.Fragment key={node.id}>
      <SRow
        selected={selectedId === node.id}
        style={{ paddingLeft: 4 + depth * 16 }}
        data-test={`transform-tree-frame ${node.id}`}
        onClick={() => onSelect(node)}>
        <span>{node.id}</span>
        {node.parent ? <SMeta>parent {node.parent}</SMeta> : <SMeta>root</SMeta>}
        <SMeta data-test={`transform-tree-time ${node.id}`}>latest {formatStamp(node.lastTime)}</SMeta>
        <SMeta data-test={`transform-tree-count ${node.id}`}>count {node.count}</SMeta>
      </SRow>
      <TreeRows nodes={node.children} depth={depth + 1} selectedId={selectedId} onSelect={onSelect} />
    </React.Fragment>
  ));
}

function TransformTree(): React.Node {
  const history = useTransformHistory();
  const roots = React.useMemo(() => buildTransformTreeNodes(history), [history]);
  const [selected, setSelected] = React.useState<?TreeNode>(null);
  const { currentTime, playerId } = useMessagePipeline(
    React.useCallback(
      ({ playerState: { activeData, playerId: currentPlayerId } }) => ({
        currentTime: (activeData && activeData.currentTime) || null,
        playerId: currentPlayerId || "",
      }),
      []
    )
  );

  React.useEffect(() => {
    setSelected(null);
  }, [playerId]);

  React.useEffect(() => {
    if (selected && !frameIsInHistory(history, selected.id)) {
      setSelected(null);
    }
  }, [history, selected]);

  const selectedNode = React.useMemo(() => {
    if (!selected || !frameIsInHistory(history, selected.id)) {
      return null;
    }
    const info = history.frames[selected.id];
    if (!info) {
      return {
        ...selected,
        parent: null,
        lastTime: null,
        count: 0,
      };
    }
    return {
      ...selected,
      parent: info.parentFrame,
      lastTime: info.lastTime,
      count: info.count,
    };
  }, [history, selected]);

  return (
    <>
      <PanelToolbar />
      <SRoot data-test="transform-tree">
        {roots.length === 0 ? (
          <EmptyState>Waiting for transform messages</EmptyState>
        ) : (
          <>
            <div data-test="transform-tree-hierarchy">
              <TreeRows nodes={roots} depth={0} selectedId={selectedNode && selectedNode.id} onSelect={setSelected} />
            </div>
            {selectedNode && (
              <SDetails data-test="transform-tree-details">
                <div>Frame: {selectedNode.id}</div>
                <div>Parent: {selectedNode.parent || "(root)"}</div>
                <div>Latest transform time: {formatStamp(selectedNode.lastTime)}</div>
                <div>Transform count: {selectedNode.count}</div>
                {currentTime && <div>Playback time: {formatStamp(currentTime)}</div>}
              </SDetails>
            )}
          </>
        )}
      </SRoot>
    </>
  );
}

TransformTree.panelType = "TransformTree";
TransformTree.defaultConfig = {};

export default hot(Panel<{}>(TransformTree));

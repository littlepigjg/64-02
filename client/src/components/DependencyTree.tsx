import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import Tree, { CustomNodeElementProps, TreeNode } from 'react-d3-tree';
import { AlertCircle, CheckCircle, RefreshCcw, ChevronRight, ChevronDown, Package } from 'lucide-react';
import type { DependencyNode, RegistryType } from '../types';
import clsx from 'clsx';

interface DependencyTreeProps {
  data: DependencyNode;
  onNodeClick?: (node: DependencyNode) => void;
}

function transformToTreeData(node: DependencyNode): TreeNode & { _raw: DependencyNode } {
  return {
    name: node.name,
    attributes: {
      version: node.version,
      registry: node.registry,
      existsInRegistry: String(node.existsInRegistry),
      isCyclic: String(node.isCyclic || false),
    },
    children: node.children.map(transformToTreeData),
    _raw: node,
  };
}

function CustomNode({ nodeDatum, toggleNode, onNodeClick, hasChildren }: CustomNodeElementProps) {
  const navigate = useNavigate();
  const raw = (nodeDatum as any)._raw as DependencyNode;
  const isCollapsed = nodeDatum.__rd3t.collapsed;
  const existsInRegistry = nodeDatum.attributes?.existsInRegistry === 'true';
  const isCyclic = nodeDatum.attributes?.isCyclic === 'true';
  const registry = nodeDatum.attributes?.registry as RegistryType;

  const handleClick = useCallback(() => {
    if (existsInRegistry) {
      navigate(`/packages/${registry}/${encodeURIComponent(raw.name)}`);
    }
    if (onNodeClick) {
      onNodeClick(raw);
    }
  }, [existsInRegistry, navigate, registry, raw.name, raw, onNodeClick]);

  const handleToggle = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      toggleNode();
    },
    [toggleNode]
  );

  return (
    <g
      className="cursor-pointer"
      onClick={handleClick}
      style={{ fontFamily: 'system-ui, -apple-system, sans-serif' }}
    >
      <foreignObject
        x={-110}
        y={-28}
        width={220}
        height={56}
        className="overflow-visible"
      >
        <div
          className={clsx(
            'flex items-center gap-2 px-3 py-2 rounded-lg border shadow-sm transition-all hover:shadow-md',
            existsInRegistry
              ? 'bg-white border-indigo-200 hover:border-indigo-400'
              : 'bg-slate-50 border-slate-200 hover:border-slate-400',
            isCyclic && 'border-amber-300 bg-amber-50'
          )}
        >
          {hasChildren && (
            <button
              onClick={handleToggle}
              className="flex-shrink-0 w-5 h-5 flex items-center justify-center rounded hover:bg-slate-100 text-slate-500"
            >
              {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
          {!hasChildren && <div className="w-5" />}

          <div
            className={clsx(
              'w-6 h-6 rounded flex items-center justify-center flex-shrink-0',
              registry === 'npm' ? 'bg-orange-100 text-orange-600' : 'bg-sky-100 text-sky-600'
            )}
          >
            <Package size={14} />
          </div>

          <div className="flex-1 min-w-0">
            <div className="font-medium text-sm text-slate-800 truncate">
              {nodeDatum.name}
            </div>
            <div className="text-xs text-slate-500 font-mono">
              v{nodeDatum.attributes?.version}
            </div>
          </div>

          <div className="flex-shrink-0 relative group">
            {isCyclic ? (
              <>
                <RefreshCcw size={14} className="text-amber-500" />
                <span className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-1 bg-slate-800 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                  循环依赖
                </span>
              </>
            ) : existsInRegistry ? (
              <>
                <CheckCircle size={14} className="text-emerald-500" />
                <span className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-1 bg-slate-800 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                  本地存在，点击跳转
                </span>
              </>
            ) : (
              <>
                <AlertCircle size={14} className="text-slate-400" />
                <span className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-1 bg-slate-800 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
                  本地不存在
                </span>
              </>
            )}
          </div>
        </div>
      </foreignObject>
    </g>
  );
}

export default function DependencyTree({ data, onNodeClick }: DependencyTreeProps) {
  const treeData = useMemo(() => transformToTreeData(data), [data]);

  const renderCustomNode = useCallback(
    (props: CustomNodeElementProps) => (
      <CustomNode
        {...props}
        onNodeClick={onNodeClick || (() => {})}
      />
    ),
    [onNodeClick]
  );

  return (
    <div className="w-full h-full min-h-[400px]">
      <Tree
        data={treeData}
        orientation="vertical"
        pathFunc="diagonal"
        transitionDuration={300}
        initialDepth={1}
        depthFactor={80}
        separation={{ siblings: 2, nonSiblings: 2 }}
        nodeSize={{ x: 240, y: 100 }}
        renderCustomNodeElement={renderCustomNode}
        styles={{
          links: {
            stroke: '#cbd5e1',
            strokeWidth: 2,
          },
        }}
        svgClassName="w-full h-full"
      />
    </div>
  );
}

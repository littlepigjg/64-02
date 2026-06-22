declare module 'react-d3-tree' {
  import React from 'react';

  export interface TreeNode {
    name: string;
    attributes?: Record<string, string | number | boolean>;
    children?: TreeNode[];
  }

  export interface CustomNodeElementProps {
    nodeDatum: TreeNode & {
      __rd3t: {
        id: string;
        depth: number;
        collapsed: boolean;
      };
    };
    toggleNode: () => void;
    onNodeClick: (nodeDatum: any) => void;
    onNodeMouseOver: (nodeDatum: any) => void;
    onNodeMouseOut: (nodeDatum: any) => void;
    hasChildren: boolean;
  }

  export interface TreeProps {
    data: TreeNode;
    orientation?: 'horizontal' | 'vertical';
    translate?: { x: number; y: number };
    pathFunc?: 'diagonal' | 'elbow' | 'straight' | ((linkData: any) => string);
    pathClassFunc?: (linkData: any) => string;
    transitionDuration?: number;
    initialDepth?: number;
    depthFactor?: number;
    separation?: { nonSiblings: number; siblings: number };
    nodeSize?: { x: number; y: number };
    nodeRadius?: number;
    nodeLabelComponent?: React.FC<CustomNodeElementProps>;
    renderCustomNodeElement?: React.FC<CustomNodeElementProps>;
    orientation?: 'horizontal' | 'vertical';
    enableLegacyTransitions?: boolean;
    onNodeClick?: (nodeDatum: any) => void;
    onNodeMouseOver?: (nodeDatum: any) => void;
    onNodeMouseOut?: (nodeDatum: any) => void;
    onLinkClick?: (linkData: any) => void;
    onLinkMouseOver?: (linkData: any) => void;
    onLinkMouseOut?: (linkData: any) => void;
    hasChildren?: boolean;
    collapsible?: boolean;
    useCollapseData?: boolean;
    onClick?: (nodeDatum: any) => void;
    styles?: {
      nodes?: {
        node?: {
          circle?: React.CSSProperties;
        };
        leafNode?: {
          circle?: React.CSSProperties;
        };
      };
      links?: {
        stroke?: string;
        strokeWidth?: number;
      };
    };
    svgClassName?: string;
    className?: string;
  }

  const Tree: React.FC<TreeProps>;
  export default Tree;
}

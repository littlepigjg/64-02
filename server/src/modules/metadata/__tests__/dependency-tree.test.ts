import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { MetadataIndex } from '../index';
import type { RegistryType } from '../../../types';

describe('MetadataIndex.getDependencyTree', () => {
  let tempDir: string;
  let metadata: MetadataIndex;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'metadata-test-'));
    metadata = new MetadataIndex(tempDir);
  });

  afterEach(() => {
    metadata.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function addPkg(
    name: string,
    version: string,
    registry: RegistryType = 'npm',
    dependencies?: Record<string, string>,
    source: 'cache' | 'private' = 'cache'
  ) {
    const id = metadata.getOrCreatePackage(name, registry, source);
    metadata.upsertPackageInfo({
      name,
      registry,
      latestVersion: version,
      source,
    });
    metadata.addVersion(id, version, 1000, `/fake/${name}-${version}.tgz`, undefined, dependencies);
  }

  function collectCyclicNodes(node: any): string[] {
    const result: string[] = [];
    function walk(n: any) {
      if (n.isCyclic) {
        result.push(`${n.name}@${n.version}`);
      }
      for (const child of n.children || []) {
        walk(child);
      }
    }
    walk(node);
    return result;
  }

  function findNode(node: any, name: string, minDepth: number = 0, _depth: number = 0): any | null {
    if (node.name === name && _depth >= minDepth) return node;
    for (const child of node.children || []) {
      const found = findNode(child, name, minDepth, _depth + 1);
      if (found) return found;
    }
    return null;
  }

  function findAllNodes(node: any, name: string): any[] {
    const result: any[] = [];
    function walk(n: any) {
      if (n.name === name) result.push(n);
      for (const child of n.children || []) walk(child);
    }
    walk(node);
    return result;
  }

  function countNodes(node: any): number {
    let count = 1;
    for (const child of node.children || []) {
      count += countNodes(child);
    }
    return count;
  }

  describe('基础功能', () => {
    it('包不存在时返回 null', () => {
      const result = metadata.getDependencyTree('nonexistent', 'npm');
      expect(result).toBeNull();
    });

    it('无依赖的包返回正确结构', () => {
      addPkg('solo', '1.0.0', 'npm', undefined);

      const tree = metadata.getDependencyTree('solo', 'npm');

      expect(tree).not.toBeNull();
      expect(tree!.name).toBe('solo');
      expect(tree!.version).toBe('1.0.0');
      expect(tree!.children).toEqual([]);
      expect(tree!.isCyclic).toBe(false);
      expect(tree!.existsInRegistry).toBe(true);
    });

    it('单层直接依赖正确展开', () => {
      addPkg('parent', '1.0.0', 'npm', { child1: '^1.0.0', child2: '^2.0.0' });
      addPkg('child1', '1.5.0');
      addPkg('child2', '2.1.0');

      const tree = metadata.getDependencyTree('parent', 'npm');

      expect(tree!.children).toHaveLength(2);
      expect(tree!.children.map(c => c.name).sort()).toEqual(['child1', 'child2']);
      expect(tree!.children.find(c => c.name === 'child1')!.version).toBe('1.5.0');
      expect(tree!.children.find(c => c.name === 'child2')!.version).toBe('2.1.0');
    });
  });

  describe('共享依赖 (DAG 结构) - 核心修复验证', () => {
    it('两个父节点共享同一个子依赖时，两个子节点都不应标记为循环依赖', () => {
      // 结构: A → B → D
      //           ↘ C ↗
      addPkg('D', '1.0.0', 'npm', {});
      addPkg('B', '1.0.0', 'npm', { D: '^1.0.0' });
      addPkg('C', '1.0.0', 'npm', { D: '^1.0.0' });
      addPkg('A', '1.0.0', 'npm', { B: '^1.0.0', C: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm');
      const cyclic = collectCyclicNodes(tree);

      expect(cyclic).toEqual([]);
    });

    it('共享依赖节点的子依赖在两个分支都应完整展开', () => {
      // 结构: A → B → D → E
      //           ↘ C ↗
      addPkg('E', '1.0.0', 'npm', {});
      addPkg('D', '1.0.0', 'npm', { E: '^1.0.0' });
      addPkg('B', '1.0.0', 'npm', { D: '^1.0.0' });
      addPkg('C', '1.0.0', 'npm', { D: '^1.0.0' });
      addPkg('A', '1.0.0', 'npm', { B: '^1.0.0', C: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm');

      const bNode = findNode(tree, 'B')!;
      const cNode = findNode(tree, 'C')!;

      // B 和 C 都应该有 D 子节点
      const bHasD = bNode.children.some((c: any) => c.name === 'D');
      const cHasD = cNode.children.some((c: any) => c.name === 'D');
      expect(bHasD).toBe(true);
      expect(cHasD).toBe(true);

      // 两个 D 节点都应该展开到 E
      const bD = bNode.children.find((c: any) => c.name === 'D')!;
      const cD = cNode.children.find((c: any) => c.name === 'D')!;
      expect(bD.children.some((c: any) => c.name === 'E')).toBe(true);
      expect(cD.children.some((c: any) => c.name === 'E')).toBe(true);
    });

    it('多父节点共享深层依赖不应误判', () => {
      // 结构: root → pkg-a → shared-lib → utils
      //            ↘ pkg-b → shared-lib → utils
      //            ↘ pkg-c → shared-lib → utils
      addPkg('utils', '1.0.0', 'npm', {});
      addPkg('shared-lib', '2.0.0', 'npm', { utils: '^1.0.0' });
      addPkg('pkg-a', '1.0.0', 'npm', { 'shared-lib': '^2.0.0' });
      addPkg('pkg-b', '1.0.0', 'npm', { 'shared-lib': '^2.0.0' });
      addPkg('pkg-c', '1.0.0', 'npm', { 'shared-lib': '^2.0.0' });
      addPkg('root', '1.0.0', 'npm', {
        'pkg-a': '^1.0.0',
        'pkg-b': '^1.0.0',
        'pkg-c': '^1.0.0',
      });

      const tree = metadata.getDependencyTree('root', 'npm');
      const cyclic = collectCyclicNodes(tree);

      expect(cyclic).toEqual([]);

      // 每个 pkg 下都应该能找到 shared-lib 和 utils
      for (const pkgName of ['pkg-a', 'pkg-b', 'pkg-c']) {
        const pkgNode = findNode(tree, pkgName)!;
        expect(pkgNode).not.toBeNull();
        const sharedNode = pkgNode.children.find((c: any) => c.name === 'shared-lib');
        expect(sharedNode).not.toBeUndefined();
        expect(sharedNode.isCyclic).toBe(false);
        const utilsNode = sharedNode.children.find((c: any) => c.name === 'utils');
        expect(utilsNode).not.toBeUndefined();
        expect(utilsNode.isCyclic).toBe(false);
      }
    });
  });

  describe('真正的循环依赖检测', () => {
    it('自引用（A → A）应标记为循环依赖', () => {
      addPkg('A', '1.0.0', 'npm', { A: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm');
      const cyclic = collectCyclicNodes(tree);

      expect(cyclic).toContain('A@1.0.0');
    });

    it('两节点环（A → B → A）应正确标记', () => {
      addPkg('B', '1.0.0', 'npm', { A: '^1.0.0' });
      addPkg('A', '1.0.0', 'npm', { B: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm');
      const cyclic = collectCyclicNodes(tree);

      // B 下面的 A 应该是循环依赖
      expect(cyclic).toContain('A@1.0.0');
      expect(cyclic.length).toBeGreaterThanOrEqual(1);

      // 循环节点应该没有子节点（被截断）
      const bNode = findNode(tree, 'B')!;
      const cyclicA = bNode.children.find((c: any) => c.name === 'A')!;
      expect(cyclicA.isCyclic).toBe(true);
      expect(cyclicA.children).toEqual([]);
    });

    it('三节点环（A → B → C → A）应正确标记', () => {
      addPkg('C', '1.0.0', 'npm', { A: '^1.0.0' });
      addPkg('B', '1.0.0', 'npm', { C: '^1.0.0' });
      addPkg('A', '1.0.0', 'npm', { B: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm');
      const cyclic = collectCyclicNodes(tree);

      // C 下面的 A 应该是循环依赖
      expect(cyclic).toContain('A@1.0.0');

      // 根节点 A 本身不应该是循环依赖
      expect(tree!.isCyclic).toBe(false);
    });

    it('共享依赖 + 循环依赖混合场景', () => {
      // 结构: A → B → D（共享）
      //      ↓     ↓
      //      C → E → F → C（循环）
      //
      // 路径分析:
      //   A→B→D:            正常
      //   A→B→E→F→C→E:      E 在路径 [A,B,E,F,C] 上重复 → 这个 E 是循环 ✅
      //   A→B→E→F→C→E→...   C 和 E 都在环上，都会出现循环标记
      //   A→C→E→F→C:        C 在路径 [A,C,E,F] 上重复 → 这个 C 是循环 ✅
      //   关键验证: B→E 的 E 和 C→E 的 E 虽然是同一个包，
      //            但只有当它们在同一条递归路径上重复时才算循环
      addPkg('D', '1.0.0', 'npm', {});
      addPkg('F', '1.0.0', 'npm', { C: '^1.0.0' });
      addPkg('E', '1.0.0', 'npm', { F: '^1.0.0', D: '^1.0.0' });
      addPkg('C', '1.0.0', 'npm', { E: '^1.0.0' });
      addPkg('B', '1.0.0', 'npm', { D: '^1.0.0', E: '^1.0.0' });
      addPkg('A', '1.0.0', 'npm', { B: '^1.0.0', C: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm');
      const cyclic = collectCyclicNodes(tree);

      // C 和 E 都在 C→E→F→C 环上，循环路径上重复出现时会被标记
      expect(cyclic).toContain('C@1.0.0');
      expect(cyclic).toContain('E@1.0.0');

      // D 是纯粹的共享依赖（不在任何环上），绝对不应该被标记为循环
      expect(cyclic).not.toContain('D@1.0.0');

      // 所有的 D 节点都不应标记为循环
      const allD = findAllNodes(tree, 'D');
      expect(allD.length).toBeGreaterThanOrEqual(2); // B→D 和 E→D 都应该展开
      for (const d of allD) {
        expect(d.isCyclic).toBe(false);
      }

      // 验证根节点 A、B 都不是循环
      expect(tree!.isCyclic).toBe(false);
      const bNode = tree!.children.find((c: any) => c.name === 'B')!;
      expect(bNode.isCyclic).toBe(false);

      // B 分支下的 E 不是循环（它是路径上的第一个 E）
      const bE = bNode.children.find((c: any) => c.name === 'E')!;
      expect(bE.isCyclic).toBe(false);
      // B 分支下的 E 应该有完整的子依赖（F 和 D）
      expect(bE.children.some((c: any) => c.name === 'F')).toBe(true);
      expect(bE.children.some((c: any) => c.name === 'D')).toBe(true);

      // 根节点下的 C 不是循环（它是路径上的第一个 C）
      const cNode = tree!.children.find((c: any) => c.name === 'C')!;
      expect(cNode.isCyclic).toBe(false);
      // C→E→F 路径上的 C 才是循环
      const cE = cNode.children.find((c: any) => c.name === 'E')!;
      const cEF = cE.children.find((c: any) => c.name === 'F')!;
      const cyclicC = cEF.children.find((c: any) => c.name === 'C')!;
      expect(cyclicC.isCyclic).toBe(true);
      expect(cyclicC.children).toEqual([]); // 循环节点子依赖被截断
    });
  });

  describe('深度控制', () => {
    it('maxDepth=1 只展开一层', () => {
      addPkg('C', '1.0.0', 'npm', {});
      addPkg('B', '1.0.0', 'npm', { C: '^1.0.0' });
      addPkg('A', '1.0.0', 'npm', { B: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm', undefined, 1);

      expect(tree!.children).toHaveLength(1); // B
      expect(tree!.children[0].children).toEqual([]); // B 的子节点不应展开
    });

    it('maxDepth=0 不展开任何子节点', () => {
      addPkg('B', '1.0.0', 'npm', {});
      addPkg('A', '1.0.0', 'npm', { B: '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm', undefined, 0);

      expect(tree!.children).toEqual([]);
    });

    it('默认深度为 5 层', () => {
      // 构建 7 层依赖链
      const names = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'];
      for (let i = names.length - 1; i >= 0; i--) {
        const deps = i < names.length - 1 ? { [names[i + 1]]: '^1.0.0' } : {};
        addPkg(names[i], '1.0.0', 'npm', deps);
      }

      const tree = metadata.getDependencyTree('L0', 'npm');
      const total = countNodes(tree);

      // 默认深度 5，应该有 L0-L5 共 6 个节点，L6 不展开
      expect(total).toBe(6);
    });
  });

  describe('依赖解析', () => {
    it('本地不存在的依赖包标记为 existsInRegistry=false', () => {
      addPkg('A', '1.0.0', 'npm', { 'unknown-pkg': '^1.0.0' });

      const tree = metadata.getDependencyTree('A', 'npm');

      const unknownNode = tree!.children.find(c => c.name === 'unknown-pkg')!;
      expect(unknownNode).not.toBeUndefined();
      expect(unknownNode.existsInRegistry).toBe(false);
      expect(unknownNode.children).toEqual([]);
    });

    it('指定版本查询使用对应版本的依赖', () => {
      addPkg('shared', '1.0.0', 'npm', {});
      addPkg('mypkg', '1.0.0', 'npm', { shared: '^1.0.0' });
      addPkg('mypkg', '2.0.0', 'npm', {}); // v2 没有依赖

      const treeV1 = metadata.getDependencyTree('mypkg', 'npm', '1.0.0');
      const treeV2 = metadata.getDependencyTree('mypkg', 'npm', '2.0.0');

      expect(treeV1!.children).toHaveLength(1);
      expect(treeV2!.children).toEqual([]);
    });

    it('PyPI registry 同样正常工作', () => {
      addPkg('requests', '2.0.0', 'pypi', { urllib3: '^1.0.0' });
      addPkg('urllib3', '1.26.0', 'pypi', {});

      const tree = metadata.getDependencyTree('requests', 'pypi');

      expect(tree!.registry).toBe('pypi');
      expect(tree!.children[0].name).toBe('urllib3');
      expect(tree!.children[0].registry).toBe('pypi');
    });
  });
});

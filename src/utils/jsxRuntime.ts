import React from 'react';
import * as Babel from '@babel/standalone';

const RESOLVE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];

function getDirname(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx < 0 ? '' : path.slice(0, idx);
}

function joinPath(dir: string, rel: string): string {
  const parts = (dir ? dir.split('/') : []).concat(rel.split('/'));
  const stack: string[] = [];
  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      stack.pop();
      continue;
    }
    stack.push(seg);
  }
  return stack.join('/');
}

function splitMultiFile(source: string): { entryPath: string; files: Map<string, string> } | null {
  const trimmed = source.trimStart();
  if (!trimmed.startsWith('// === ')) return null;

  const lines = source.split('\n');
  const files = new Map<string, string>();
  let currentPath: string | null = null;
  let buffer: string[] = [];
  for (const line of lines) {
    const m = line.match(/^\/\/ === (.+?) ===\s*$/);
    if (m) {
      if (currentPath !== null) {
        files.set(currentPath, buffer.join('\n').replace(/\n+$/, ''));
      }
      currentPath = m[1];
      buffer = [];
    } else if (currentPath !== null) {
      buffer.push(line);
    }
  }
  if (currentPath !== null) {
    files.set(currentPath, buffer.join('\n').replace(/\n+$/, ''));
  }
  if (files.size === 0) return null;
  const entryPath = files.keys().next().value as string;
  return { entryPath, files };
}

function compileSingleFile(source: string): React.ComponentType {
  const sourceWithoutImports = source.replace(
    /^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"]\s*;?\s*$/gm,
    ''
  );

  const compiledResult = Babel.transform(sourceWithoutImports, {
    presets: [
      ['typescript', { isTSX: true, allExtensions: true }],
      ['react', { runtime: 'classic' }],
    ],
    plugins: ['transform-modules-commonjs'],
    sourceType: 'module',
    filename: 'StyledModule.tsx',
  });

  if (!compiledResult || !compiledResult.code) {
    throw new Error('Babel 编译失败：没有输出代码');
  }

  const moduleExports: Record<string, unknown> = {};
  const moduleObject = { exports: moduleExports };

  function fakeRequire(moduleName: string) {
    if (moduleName === 'react') return React;
    throw new Error(`模块 "${moduleName}" 不可用。预览环境仅支持 React。`);
  }

  const executeModule = new Function(
    'React',
    'require',
    'exports',
    'module',
    compiledResult.code
  );
  executeModule(React, fakeRequire, moduleExports, moduleObject);

  const exportedComponent =
    (moduleObject.exports as { default?: React.ComponentType }).default ||
    (moduleExports.default as React.ComponentType);

  if (typeof exportedComponent !== 'function') {
    throw new Error('组件必须通过 export default 导出一个函数组件');
  }
  return exportedComponent;
}

function compileMultiFile(
  files: Map<string, string>,
  entryPath: string,
): React.ComponentType {
  const registry = new Map<string, Record<string, unknown>>();
  const fileList = Array.from(files.keys());

  function resolveImport(spec: string, fromPath: string): string | null {
    let target = spec;
    if (target.startsWith('@/')) target = 'src/' + target.slice(2);

    const fromDir = getDirname(fromPath);
    if (target.startsWith('.')) {
      target = joinPath(fromDir, target);
    } else if (!target.startsWith('src/') && !files.has(target)) {
      return null;
    }

    if (files.has(target)) return target;
    for (const ext of RESOLVE_EXTENSIONS) {
      if (files.has(target + ext)) return target + ext;
    }
    for (const ext of RESOLVE_EXTENSIONS) {
      const idxPath = target + '/index' + ext;
      if (files.has(idxPath)) return idxPath;
    }
    return null;
  }

  function loadModule(path: string): Record<string, unknown> {
    const cached = registry.get(path);
    if (cached) return cached;

    if (/\.(css|less|scss)$/i.test(path)) {
      const empty: Record<string, unknown> = { default: {} };
      registry.set(path, empty);
      return empty;
    }
    if (/\.json$/i.test(path)) {
      const content = files.get(path) || '{}';
      try {
        const parsed = JSON.parse(content);
        const m = { default: parsed, ...parsed };
        registry.set(path, m);
        return m;
      } catch {
        const m = { default: {} };
        registry.set(path, m);
        return m;
      }
    }

    const content = files.get(path);
    if (content === undefined) {
      throw new Error(`找不到模块: ${path}`);
    }

    const compiled = Babel.transform(content, {
      presets: [
        ['typescript', { isTSX: true, allExtensions: true }],
        ['react', { runtime: 'classic' }],
      ],
      plugins: ['transform-modules-commonjs'],
      sourceType: 'module',
      filename: path,
    });
    if (!compiled || !compiled.code) {
      throw new Error(`Babel 编译失败: ${path}`);
    }

    const exportsObj: Record<string, unknown> = {};
    const moduleObj = { exports: exportsObj };

    const fakeRequire = (spec: string): unknown => {
      if (spec === 'react') return React;
      if (spec === 'react-dom') return {};
      const resolved = resolveImport(spec, path);
      if (!resolved) {
        if (typeof console !== 'undefined') {
          console.warn(`[preview] 未解析的模块 "${spec}"（来自 ${path}），返回空对象`);
        }
        return {};
      }
      return loadModule(resolved);
    };

    const exec = new Function('React', 'require', 'exports', 'module', compiled.code);
    try {
      exec(React, fakeRequire, exportsObj, moduleObj);
    } catch (e) {
      throw new Error(`执行 ${path} 失败: ${(e as Error).message}`);
    }

    const finalExports = moduleObj.exports as Record<string, unknown>;
    registry.set(path, finalExports);
    return finalExports;
  }

  const entryExports = loadModule(entryPath);
  const Component = entryExports.default as React.ComponentType | undefined;
  if (typeof Component !== 'function') {
    throw new Error(
      `入口文件 ${entryPath} 必须 export default 一个函数组件（共 ${fileList.length} 个文件）`,
    );
  }
  return Component;
}

export function compileComponent(source: string): { Component: React.ComponentType } {
  const multi = splitMultiFile(source);
  if (multi) {
    return { Component: compileMultiFile(multi.files, multi.entryPath) };
  }
  return { Component: compileSingleFile(source) };
}

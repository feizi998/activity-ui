import { useEffect, useMemo, useRef, useState } from 'react';
import styles from './index.module.css';

interface CodePreviewProps {
  code: string;
  /** 渲染节流毫秒数，默认 350ms */
  debounceMs?: number;
  /** 当 iframe 内容尺寸变化时回调，宽固定为设计视口（786），高为单实例内容高度 */
  onContentSizeChange?: (width: number, height: number) => void;
}

const MESSAGE_KEY = '__codePreviewHeight';
const DEVICE_WIDTH = 786;
const ONE_PAGE_HEIGHT = 1700; // 786 设计稿下"一屏"高度（19.5:9 近似 iPhone X+）
const MAX_INSTANCES = 20;
const SCALE_OPTIONS = [0.5, 0.75, 1] as const;
const DEFAULT_SCALE = 0.5;
const PHONE_PADDING = 18; // 与 .phone CSS padding 对应
const SAFE_PADDING_TOP = 120; // 786 视口内的顶部安全区（rpx == px）
const SAFE_PADDING_X = 24;    // 786 视口内的左右页边距

const PREVIEW_BODY_STYLE = `
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; }
  html { padding: 0; }
  body {
    padding: ${SAFE_PADDING_TOP}px ${SAFE_PADDING_X}px 0;
    font-family: -apple-system, "PingFang SC", "Segoe UI", sans-serif;
    background: transparent;
    color: #222;
  }
  #root { display: flex; flex-direction: row; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
  .__err { color: #c0392b; font-family: ui-monospace, Menlo, monospace; white-space: pre-wrap; padding: 16px; background: #fff5f5; border: 1px solid #fadbdb; border-radius: 8px; max-width: 100%; box-sizing: border-box; }
`;

function isCompleteHtml(code: string): boolean {
  const head = code.trimStart().slice(0, 500).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

function buildSrcDoc(userCode: string, instances: number): string {
  if (isCompleteHtml(userCode)) {
    return userCode;
  }
  const safeCode = JSON.stringify(userCode);
  const messageKey = JSON.stringify(MESSAGE_KEY);
  const safeInstances = Math.max(1, Math.min(MAX_INSTANCES, Math.floor(instances) || 1));
  return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${DEVICE_WIDTH}, initial-scale=1, user-scalable=no" />
<style>${PREVIEW_BODY_STYLE}</style>
<script crossorigin src="https://unpkg.com/react@18/umd/react.development.js"></script>
<script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body>
<div id="root"></div>
<script>
(function () {
  var rootEl = document.getElementById('root');
  var root = ReactDOM.createRoot(rootEl);
  var KEY = ${messageKey};

  function reportSize() {
    try {
      var h = Math.max(rootEl.scrollHeight, rootEl.offsetHeight, document.body.scrollHeight);
      var first = rootEl.firstElementChild;
      var unitW = first ? first.offsetWidth : 0;
      var unitH = first ? first.offsetHeight : 0;
      parent.postMessage({ key: KEY, height: h, unitWidth: unitW, unitHeight: unitH }, '*');
    } catch (e) { /* noop */ }
  }

  function showError(msg) {
    root.render(React.createElement('div', { className: '__err' }, String(msg)));
    setTimeout(reportSize, 0);
  }

  window.addEventListener('error', function (e) { showError(e.message); });
  window.addEventListener('unhandledrejection', function (e) { showError((e.reason && e.reason.message) || e.reason); });

  function splitMulti(src) {
    var lines = src.split('\\n');
    var files = new Map();
    var curr = null;
    var buf = [];
    var hasMarker = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var m = line.match(/^\\/\\/ === (.+?) ===\\s*$/);
      if (m) {
        hasMarker = true;
        if (curr !== null) files.set(curr, buf.join('\\n').replace(/\\n+$/, ''));
        curr = m[1];
        buf = [];
      } else if (curr !== null) {
        buf.push(line);
      }
    }
    if (curr !== null) files.set(curr, buf.join('\\n').replace(/\\n+$/, ''));
    if (!hasMarker || files.size === 0) return null;
    console.log('[preview] 检测到多文件源，共 ' + files.size + ' 个文件，入口：' + files.keys().next().value);
    return { entryPath: files.keys().next().value, files: files };
  }

  function getDirname(p) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
  function joinPath(dir, rel) {
    var parts = (dir ? dir.split('/') : []).concat(rel.split('/'));
    var stack = [];
    for (var k = 0; k < parts.length; k++) {
      var seg = parts[k];
      if (!seg || seg === '.') continue;
      if (seg === '..') { stack.pop(); continue; }
      stack.push(seg);
    }
    return stack.join('/');
  }

  function compileMulti(files, entryPath) {
    var EXTS = ['.tsx', '.ts', '.jsx', '.js'];
    var registry = new Map();

    function resolveImport(spec, fromPath) {
      var target = spec;
      if (target.indexOf('@/') === 0) target = 'src/' + target.slice(2);
      var fromDir = getDirname(fromPath);
      if (target.charAt(0) === '.') target = joinPath(fromDir, target);
      else if (target.indexOf('src/') !== 0 && !files.has(target)) return null;
      if (files.has(target)) return target;
      for (var i = 0; i < EXTS.length; i++) if (files.has(target + EXTS[i])) return target + EXTS[i];
      for (var j = 0; j < EXTS.length; j++) {
        var ip = target + '/index' + EXTS[j];
        if (files.has(ip)) return ip;
      }
      return null;
    }

    function loadModule(path) {
      if (registry.has(path)) return registry.get(path);
      if (/\\.(css|less|scss)$/i.test(path)) {
        var cssContent = files.get(path);
        if (cssContent && typeof document !== 'undefined') {
          var styleEl = document.createElement('style');
          styleEl.textContent = cssContent;
          styleEl.setAttribute('data-from', path);
          document.head.appendChild(styleEl);
        }
        var empty = { default: {} };
        registry.set(path, empty);
        return empty;
      }
      if (/\\.(png|jpe?g|gif|svg|webp|bmp)$/i.test(path)) {
        var imgContent = files.get(path);
        var imgStub = { default: imgContent || '' };
        registry.set(path, imgStub);
        return imgStub;
      }
      if (/\\.json$/i.test(path)) {
        var jsonContent = files.get(path) || '{}';
        try {
          var parsedJson = JSON.parse(jsonContent);
          var jm = Object.assign({ default: parsedJson }, parsedJson);
          registry.set(path, jm);
          return jm;
        } catch (e) {
          var emptyJson = { default: {} };
          registry.set(path, emptyJson);
          return emptyJson;
        }
      }
      var content = files.get(path);
      if (content === undefined) throw new Error('找不到模块: ' + path);
      var compiled = Babel.transform(content, {
        presets: [
          ['typescript', { isTSX: true, allExtensions: true }],
          ['react', { runtime: 'classic' }],
        ],
        plugins: ['transform-modules-commonjs'],
        sourceType: 'module',
        filename: path,
      });
      if (!compiled || !compiled.code) throw new Error('编译失败: ' + path);
      var exportsObj = {};
      var moduleObj = { exports: exportsObj };
      function fakeRequire(spec) {
        if (spec === 'react') return React;
        if (spec === 'react-dom') return ReactDOM;
        var resolved = resolveImport(spec, path);
        if (!resolved) {
          console.warn('[preview] 未解析的模块 "' + spec + '"（来自 ' + path + '），返回空对象');
          return {};
        }
        return loadModule(resolved);
      }
      var exec = new Function('React', 'require', 'exports', 'module', compiled.code);
      try {
        exec(React, fakeRequire, exportsObj, moduleObj);
      } catch (e) {
        throw new Error('执行 ' + path + ' 失败: ' + (e && e.message ? e.message : e));
      }
      var finalExports = moduleObj.exports;
      registry.set(path, finalExports);
      return finalExports;
    }

    var entryExports = loadModule(entryPath);
    var Comp = entryExports.default;
    if (typeof Comp !== 'function') throw new Error('入口 ' + entryPath + ' 必须 export default 一个函数组件');
    return Comp;
  }

  try {
    var src = ${safeCode};
    var Comp;
    var multi = splitMulti(src);
    if (multi) {
      Comp = compileMulti(multi.files, multi.entryPath);
    } else {
      var compiled = Babel.transform(src, {
        presets: [['react', { runtime: 'classic' }], 'typescript'],
        filename: 'snippet.tsx',
      }).code;
      var wrapped = compiled
        .replace(/export\\s+default\\s+function\\s+([A-Za-z0-9_$]+)/, 'var __Comp = function $1')
        .replace(/export\\s+default\\s+/, 'var __Comp = ');
      var factory = new Function(
        'React', 'useState', 'useEffect', 'useRef', 'useMemo', 'useCallback', 'useReducer',
        wrapped + '\\nreturn typeof __Comp !== "undefined" ? __Comp : null;'
      );
      Comp = factory(
        React, React.useState, React.useEffect, React.useRef, React.useMemo, React.useCallback, React.useReducer
      );
    }
    if (typeof Comp !== 'function') throw new Error('需要 export default 一个函数组件');
    var __INSTANCES = ${safeInstances};
    var __children = [];
    for (var __i = 0; __i < __INSTANCES; __i++) {
      __children.push(React.createElement(Comp, { key: __i }));
    }
    root.render(React.createElement(React.Fragment, null, __children));

    setTimeout(reportSize, 50);
    setTimeout(reportSize, 250);
    setTimeout(reportSize, 800);

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(reportSize).observe(rootEl);
    }
    window.addEventListener('load', reportSize);
  } catch (err) {
    showError(err && err.message ? err.message : err);
  }
})();
</script>
</body>
</html>`;
}

export default function CodePreview({ code, debounceMs = 350, onContentSizeChange }: CodePreviewProps) {
  const [debounced, setDebounced] = useState(code);
  const [contentHeight, setContentHeight] = useState(600);
  const [unitSize, setUnitSize] = useState<{ w: number; h: number }>({ w: DEVICE_WIDTH, h: 600 });
  const [instances, setInstances] = useState(1);
  const [scale, setScale] = useState<number>(DEFAULT_SCALE);
  const timerRef = useRef<number | null>(null);

  const screenHeight = ONE_PAGE_HEIGHT; // 手机屏幕固定 1 屏，内容多时在屏内滚动
  const phoneOuterW = DEVICE_WIDTH + PHONE_PADDING * 2;
  const phoneOuterH = screenHeight + PHONE_PADDING * 2;

  useEffect(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setDebounced(code), debounceMs);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [code, debounceMs]);

  useEffect(() => {
    function handle(e: MessageEvent) {
      const data = e.data;
      if (!data || data.key !== MESSAGE_KEY) return;
      if (typeof data.height === 'number') {
        const next = Math.max(120, Math.min(data.height, 20000));
        setContentHeight((prev) => (Math.abs(prev - next) < 2 ? prev : next));
      }
      if (typeof data.unitWidth === 'number' && typeof data.unitHeight === 'number'
        && data.unitWidth > 0 && data.unitHeight > 0) {
        const w = Math.min(data.unitWidth, 4096);
        const h = Math.min(data.unitHeight, 8192);
        setUnitSize((prev) => (Math.abs(prev.w - w) < 2 && Math.abs(prev.h - h) < 2 ? prev : { w, h }));
      }
    }
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, []);

  useEffect(() => {
    onContentSizeChange?.(unitSize.w, unitSize.h);
  }, [unitSize, onContentSizeChange]);

  const srcDoc = useMemo(() => buildSrcDoc(debounced || '', instances), [debounced, instances]);

  return (
    <div className={styles.wrap}>
      <div className={styles.stage}>
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.stepBtn}
            onClick={() => setInstances((n) => Math.max(1, n - 1))}
            disabled={instances <= 1}
            title="减少一个组件"
          >
            −
          </button>
          <div className={styles.controlsLabel}>
            <span className={styles.pageNum}>{instances}</span>
            <span className={styles.pageUnit}>个组件</span>
          </div>
          <button
            type="button"
            className={styles.stepBtn}
            onClick={() => setInstances((n) => Math.min(MAX_INSTANCES, n + 1))}
            disabled={instances >= MAX_INSTANCES}
            title="增加一个组件"
          >
            +
          </button>

          <span className={styles.controlsDivider} aria-hidden />

          <div className={styles.zoomGroup}>
            {SCALE_OPTIONS.map((s) => (
              <button
                key={s}
                type="button"
                className={`${styles.zoomBtn} ${s === scale ? styles.zoomBtnActive : ''}`}
                onClick={() => setScale(s)}
                title={`显示比例 ${Math.round(s * 100)}%`}
              >
                {Math.round(s * 100)}%
              </button>
            ))}
          </div>
        </div>

        <div
          className={styles.scaleWrap}
          style={{ width: phoneOuterW * scale, height: phoneOuterH * scale }}
        >
          <div className={styles.scaleInner} style={{ transform: `scale(${scale})` }}>
            <div className={styles.phone}>
              <div className={styles.phoneScreen} style={{ width: DEVICE_WIDTH, height: screenHeight }}>
                <div className={styles.dynamicIsland} aria-hidden />
                <div className={styles.scrollPort} style={{ height: screenHeight }}>
                  <iframe
                    className={styles.frame}
                    title="code preview"
                    sandbox="allow-scripts"
                    srcDoc={srcDoc}
                    style={{ width: DEVICE_WIDTH, height: contentHeight }}
                  />
                </div>
                <div className={styles.homeIndicator} aria-hidden />
              </div>
              <div className={styles.phoneButtonsLeft} aria-hidden>
                <span className={styles.btnMute} />
                <span className={styles.btnVolume} />
                <span className={styles.btnVolume} />
              </div>
              <div className={styles.phoneButtonsRight} aria-hidden>
                <span className={styles.btnPower} />
              </div>
            </div>
          </div>
        </div>

        <div className={styles.dimBadge}>
          {DEVICE_WIDTH} × {screenHeight} · 显示 {Math.round(scale * 100)}% · 内容 {contentHeight}px
        </div>
      </div>
    </div>
  );
}

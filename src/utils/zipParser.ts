import JSZip from 'jszip';

export interface ZipFile {
  path: string;
  content: string;
  size: number;
}

export interface EntryCandidate {
  path: string;
  score: number;
}

export interface ParsedZip {
  files: ZipFile[];
  entryCandidates: EntryCandidate[];
  rootStripped: string;
}

export interface AssembledSource {
  entryPath: string;
  includedFiles: ZipFile[];
  combined: string;
  skippedNonLocal: string[];
}

const TEXT_EXTENSIONS = new Set([
  '.tsx', '.ts', '.jsx', '.js', '.css', '.less', '.scss', '.json',
]);

const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp',
]);

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
};

const FONT_MIME: Record<string, string> = {
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.eot': 'application/vnd.ms-fontobject',
};

function uint8ArrayToBase64(arr: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    const chunk = arr.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(binary);
}

const IGNORED_DIR_PATTERNS = [
  /(^|\/)node_modules\//,
  /(^|\/)dist\//,
  /(^|\/)build\//,
  /(^|\/)\.git\//,
  /(^|\/)__tests__\//,
  /(^|\/)\.next\//,
  /(^|\/)coverage\//,
];

const IGNORED_FILE_PATTERNS = [
  /\.test\.[jt]sx?$/,
  /\.spec\.[jt]sx?$/,
  /\.d\.ts$/,
];


function getExtension(path: string): string {
  const idx = path.lastIndexOf('.');
  if (idx < 0) return '';
  return path.slice(idx).toLowerCase();
}

function getDirname(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx < 0 ? '' : path.slice(0, idx);
}

function getBasename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx < 0 ? path : path.slice(idx + 1);
}

function isIgnoredPath(path: string): boolean {
  if (IGNORED_DIR_PATTERNS.some((re) => re.test(path))) return true;
  if (IGNORED_FILE_PATTERNS.some((re) => re.test(path))) return true;
  return false;
}

function isTextFile(path: string): boolean {
  return TEXT_EXTENSIONS.has(getExtension(path));
}

function isImageFile(path: string): boolean {
  return IMAGE_EXTENSIONS.has(getExtension(path));
}

function isAcceptedFile(path: string): boolean {
  return isTextFile(path) || isImageFile(path);
}

function commonPrefixDir(paths: string[]): string {
  if (paths.length === 0) return '';
  if (paths.length === 1) return getDirname(paths[0]);
  const split = paths.map((p) => p.split('/'));
  const minLen = Math.min(...split.map((s) => s.length));
  let prefix = 0;
  for (let i = 0; i < minLen - 1; i++) {
    const seg = split[0][i];
    if (split.every((s) => s[i] === seg)) prefix++;
    else break;
  }
  if (prefix === 0) return '';
  return split[0].slice(0, prefix).join('/');
}

function scoreCandidate(path: string, content: string): number {
  let score = 0;
  const base = getBasename(path);
  if (base === 'index.tsx') score += 50;
  else if (base === 'index.jsx') score += 40;
  else if (base === 'App.tsx' || base === 'App.jsx') score += 30;
  else if (/\.tsx$/.test(base)) score += 5;

  if (/export\s+default\s+function/.test(content)) score += 20;
  else if (/export\s+default\s+/.test(content)) score += 10;

  if (/(^|\/)src\//.test(path)) score += 10;

  const depth = path.split('/').length - 1;
  score -= depth * 5;
  return score;
}

export async function parseZip(file: File): Promise<ParsedZip> {
  const zip = await JSZip.loadAsync(file);
  const entries = Object.values(zip.files).filter((e) => !e.dir);

  const files: ZipFile[] = [];
  for (const entry of entries) {
    if (isIgnoredPath(entry.name)) continue;
    if (!isAcceptedFile(entry.name)) continue;
    const blob = await entry.async('uint8array');
    let content: string;
    if (isImageFile(entry.name)) {
      const ext = getExtension(entry.name);
      const mime = IMAGE_MIME[ext] || 'application/octet-stream';
      content = `data:${mime};base64,${uint8ArrayToBase64(blob)}`;
    } else {
      content = new TextDecoder('utf-8', { fatal: false }).decode(blob);
    }
    files.push({ path: entry.name, content, size: blob.byteLength });
  }

  const rootStripped = commonPrefixDir(files.map((f) => f.path));
  const stripLen = rootStripped ? rootStripped.length + 1 : 0;
  const normalized: ZipFile[] = files.map((f) => ({
    ...f,
    path: stripLen ? f.path.slice(stripLen) : f.path,
  }));

  const candidates = normalized
    .filter((f) => /\.(tsx|jsx|ts|js)$/i.test(f.path))
    .map((f) => ({ path: f.path, score: scoreCandidate(f.path, f.content) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return {
    files: normalized,
    entryCandidates: candidates,
    rootStripped,
  };
}

const RESOLVE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.css', '.less', '.scss'];

function resolveImport(
  rawSpec: string,
  fromDir: string,
  fileMap: Map<string, ZipFile>,
): string | null {
  let spec = rawSpec;
  if (spec.startsWith('@/')) spec = 'src/' + spec.slice(2);

  if (!spec.startsWith('.') && !spec.startsWith('src/')) return null;

  const baseSegments = spec.startsWith('.') ? joinPath(fromDir, spec) : spec;

  if (fileMap.has(baseSegments)) return baseSegments;

  for (const ext of RESOLVE_EXTENSIONS) {
    const withExt = baseSegments + ext;
    if (fileMap.has(withExt)) return withExt;
  }
  for (const ext of RESOLVE_EXTENSIONS) {
    const indexPath = baseSegments + '/index' + ext;
    if (fileMap.has(indexPath)) return indexPath;
  }

  return null;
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

const IMPORT_RE = /import\s+(?:[\s\S]*?from\s+)?['"]([^'"]+)['"]/g;
const REQUIRE_RE = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

function extractImports(content: string): string[] {
  const found = new Set<string>();
  let m: RegExpExecArray | null;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(content))) found.add(m[1]);
  REQUIRE_RE.lastIndex = 0;
  while ((m = REQUIRE_RE.exec(content))) found.add(m[1]);
  return Array.from(found);
}

export function walkAndAssemble(parsed: ParsedZip, entryPath: string): AssembledSource {
  const fileMap = new Map<string, ZipFile>(parsed.files.map((f) => [f.path, f]));
  const entry = fileMap.get(entryPath);
  if (!entry) {
    return {
      entryPath,
      includedFiles: [],
      combined: '',
      skippedNonLocal: [],
    };
  }

  const visited = new Set<string>([entryPath]);
  const queue: string[] = [entryPath];
  const ordered: ZipFile[] = [entry];
  const skipped = new Set<string>();

  while (queue.length > 0) {
    const path = queue.shift()!;
    const file = fileMap.get(path);
    if (!file) continue;

    const imports = extractImports(file.content);
    for (const spec of imports) {
      const resolved = resolveImport(spec, getDirname(path), fileMap);
      if (!resolved) {
        if (!spec.startsWith('.') && !spec.startsWith('@/') && !spec.startsWith('src/')) {
          skipped.add(spec);
        }
        continue;
      }
      if (visited.has(resolved)) continue;
      visited.add(resolved);
      const resolvedFile = fileMap.get(resolved);
      if (resolvedFile) {
        ordered.push(resolvedFile);
        queue.push(resolved);
      }
    }
  }

  const combined = ordered
    .map((f) => `// === ${f.path} ===\n${f.content}`)
    .join('\n\n');

  return {
    entryPath,
    includedFiles: ordered,
    combined,
    skippedNonLocal: Array.from(skipped).sort(),
  };
}

export function assembleFromManualSelection(
  parsed: ParsedZip,
  entryPath: string,
  includedPaths: string[],
): AssembledSource {
  const fileMap = new Map<string, ZipFile>(parsed.files.map((f) => [f.path, f]));
  const seen = new Set<string>();
  const ordered: ZipFile[] = [];

  const entry = fileMap.get(entryPath);
  if (entry) {
    ordered.push(entry);
    seen.add(entryPath);
  }
  for (const p of includedPaths) {
    if (seen.has(p)) continue;
    const f = fileMap.get(p);
    if (f) {
      ordered.push(f);
      seen.add(p);
    }
  }

  const combined = ordered
    .map((f) => `// === ${f.path} ===\n${f.content}`)
    .join('\n\n');

  return {
    entryPath,
    includedFiles: ordered,
    combined,
    skippedNonLocal: [],
  };
}

export interface ViteDistResult {
  html: string;
  fileCount: number;
  totalBytes: number;
}

export async function assembleViteDist(file: File): Promise<ViteDistResult | null> {
  const zip = await JSZip.loadAsync(file);
  const entries = Object.values(zip.files).filter((e) => !e.dir);

  const htmlEntry = entries.find((e) => /(^|\/)dist\/index\.html$/.test(e.name));
  if (!htmlEntry) return null;

  const distRoot = htmlEntry.name.slice(0, htmlEntry.name.length - 'index.html'.length);

  const assets = new Map<string, { kind: 'text' | 'binary'; content: string; dataUrl?: string }>();
  let totalBytes = 0;

  for (const entry of entries) {
    if (!entry.name.startsWith(distRoot)) continue;
    const ext = getExtension(entry.name);
    const blob = await entry.async('uint8array');
    totalBytes += blob.byteLength;
    const relPath = '/' + entry.name.slice(distRoot.length);

    if (ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css' || ext === '.json' || ext === '.map') {
      const content = new TextDecoder('utf-8', { fatal: false }).decode(blob);
      assets.set(relPath, { kind: 'text', content });
    } else {
      const mime = IMAGE_MIME[ext] || FONT_MIME[ext] || 'application/octet-stream';
      const dataUrl = `data:${mime};base64,${uint8ArrayToBase64(blob)}`;
      assets.set(relPath, { kind: 'binary', content: dataUrl, dataUrl });
    }
  }

  const sortedBinaryRefs: Array<[string, string]> = [];
  for (const [path, asset] of assets.entries()) {
    if (asset.kind === 'binary' && asset.dataUrl) {
      sortedBinaryRefs.push([path, asset.dataUrl]);
    }
  }
  sortedBinaryRefs.sort((a, b) => b[0].length - a[0].length);

  function inlineBinaryRefs(text: string): string {
    let result = text;
    for (const [path, dataUrl] of sortedBinaryRefs) {
      if (result.indexOf(path) === -1) continue;
      result = result.split(path).join(dataUrl);
    }
    return result;
  }

  const inlinedTextAssets = new Map<string, string>();
  for (const [path, asset] of assets.entries()) {
    if (asset.kind === 'text' && (path.endsWith('.js') || path.endsWith('.mjs') || path.endsWith('.css'))) {
      inlinedTextAssets.set(path, inlineBinaryRefs(asset.content));
    }
  }

  let html = assets.get('/index.html')?.content;
  if (!html) return null;

  html = html.replace(/<link\b[^>]*\bhref="([^"]+\.css)"[^>]*\/?>/g, (full, href: string) => {
    const css = inlinedTextAssets.get(href);
    return css ? `<style data-inline-from="${href}">${css}</style>` : full;
  });

  html = html.replace(/<script\b([^>]*)\bsrc="([^"]+\.m?js)"([^>]*)>\s*<\/script>/g, (full, before: string, src: string, after: string) => {
    const js = inlinedTextAssets.get(src);
    if (!js) return full;
    const isModule = /\btype="module"/.test(before + after);
    const safeJs = js.replace(/<\/script>/gi, '<\\/script>');
    return `<script${isModule ? ' type="module"' : ''} data-inline-from="${src}">${safeJs}</script>`;
  });

  html = inlineBinaryRefs(html);

  return { html, fileCount: assets.size, totalBytes };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { parseZip, walkAndAssemble, assembleViteDist } from '../../utils/zipParser';
import type { ParsedZip, AssembledSource } from '../../utils/zipParser';
import styles from './index.module.css';

interface ZipUploaderProps {
  onApply: (combinedSource: string, summary: { entryPath: string; fileCount: number }) => void;
}

type UploaderState = 'idle' | 'parsing' | 'done' | 'error';

export default function ZipUploader({ onApply }: ZipUploaderProps) {
  const [state, setState] = useState<UploaderState>('idle');
  const [parsed, setParsed] = useState<ParsedZip | null>(null);
  const [entryPath, setEntryPath] = useState<string>('');
  const [assembled, setAssembled] = useState<AssembledSource | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [zipFileName, setZipFileName] = useState('');
  const [prebuiltHtml, setPrebuiltHtml] = useState<string | null>(null);
  const [prebuiltSummary, setPrebuiltSummary] = useState<{ fileCount: number; totalBytes: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state !== 'done' || prebuiltHtml) return;
    if (!parsed || !entryPath) return;
    const result = walkAndAssemble(parsed, entryPath);
    setAssembled(result);
    if (result.combined) {
      onApply(result.combined, {
        entryPath: result.entryPath,
        fileCount: result.includedFiles.length,
      });
    }
  }, [state, parsed, entryPath, onApply, prebuiltHtml]);

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setState('error');
      setErrorMsg('请上传 .zip 文件');
      return;
    }
    setState('parsing');
    setErrorMsg('');
    setZipFileName(file.name);
    setPrebuiltHtml(null);
    setPrebuiltSummary(null);
    try {
      const dist = await assembleViteDist(file);
      if (dist) {
        setPrebuiltHtml(dist.html);
        setPrebuiltSummary({ fileCount: dist.fileCount, totalBytes: dist.totalBytes });
        setState('done');
        onApply(dist.html, { entryPath: 'dist/index.html', fileCount: dist.fileCount });
        return;
      }
      const result = await parseZip(file);
      if (result.files.length === 0) {
        setState('error');
        setErrorMsg('zip 内未找到可识别的源文件 (.tsx/.ts/.jsx/.js/.css/.less/.scss)');
        return;
      }
      if (result.entryCandidates.length === 0) {
        setState('error');
        setErrorMsg('zip 内未找到 .tsx/.jsx 等组件入口文件');
        return;
      }
      setParsed(result);
      setEntryPath(result.entryCandidates[0].path);
      setState('done');
    } catch (e) {
      setState('error');
      setErrorMsg('解析 zip 失败：' + (e as Error).message);
    }
  }, [onApply]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleBrowseClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = '';
  }, [handleFile]);

  const handleReset = useCallback(() => {
    setState('idle');
    setParsed(null);
    setEntryPath('');
    setAssembled(null);
    setErrorMsg('');
    setZipFileName('');
    setPrebuiltHtml(null);
    setPrebuiltSummary(null);
  }, []);

  return (
    <div className={styles.container}>
      {state === 'idle' && (
        <div
          className={`${styles.dropZone} ${isDragging ? styles.dropZoneActive : ''}`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={handleBrowseClick}
          role="button"
          tabIndex={0}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip"
            className={styles.hiddenInput}
            onChange={handleFileInputChange}
          />
          <div className={styles.dropIcon}>📦</div>
          <div className={styles.dropTitle}>拖入项目 zip</div>
          <div className={styles.dropHint}>
            或点击选择文件 &nbsp;·&nbsp; AI 自动识别入口、抓取依赖、渲染预览
          </div>
          <div className={styles.dropMeta}>支持 .tsx / .jsx / .ts / .js / .css / .less / .scss</div>
        </div>
      )}

      {state === 'parsing' && (
        <div className={styles.statusArea}>
          <div className={styles.spinner} />
          <div className={styles.statusText}>正在解析 {zipFileName}...</div>
        </div>
      )}

      {state === 'error' && (
        <div className={styles.statusArea}>
          <div className={styles.errorIcon}>⚠️</div>
          <div className={styles.errorText}>{errorMsg}</div>
          <button className={styles.secondaryButton} onClick={handleReset} type="button">
            重新上传
          </button>
        </div>
      )}

      {state === 'done' && prebuiltHtml && prebuiltSummary && (
        <div className={styles.doneArea}>
          <div className={styles.successBanner}>
            <span className={styles.successIcon}>✅</span>
            <div className={styles.successText}>
              检测到 <code>dist/index.html</code>，已直接加载 Vite 打包产物
              （{prebuiltSummary.fileCount} 个文件，{(prebuiltSummary.totalBytes / 1024 / 1024).toFixed(1)} MB），
              已切到「实时预览」查看完整页面。
            </div>
          </div>

          <div className={styles.fileNameBar}>
            <span className={styles.fileNameIcon}>📦</span>
            <span className={styles.fileName}>{zipFileName}</span>
            <button className={styles.linkButton} onClick={handleReset} type="button">
              换一个 zip
            </button>
          </div>
        </div>
      )}

      {state === 'done' && !prebuiltHtml && parsed && assembled && (
        <div className={styles.doneArea}>
          <div className={styles.successBanner}>
            <span className={styles.successIcon}>✅</span>
            <div className={styles.successText}>
              已自动加载 <code>{assembled.entryPath}</code>
              {assembled.includedFiles.length > 1
                ? ` + ${assembled.includedFiles.length - 1} 个依赖文件`
                : ''}
              ，已切到「实时预览」查看渲染效果。
            </div>
          </div>

          <div className={styles.fileNameBar}>
            <span className={styles.fileNameIcon}>📦</span>
            <span className={styles.fileName}>{zipFileName}</span>
            <button className={styles.linkButton} onClick={handleReset} type="button">
              换一个 zip
            </button>
          </div>

          {parsed.entryCandidates.length > 1 && (
            <label className={styles.entrySwitcher}>
              <span className={styles.entrySwitcherLabel}>入口识别错了？切换：</span>
              <select
                className={styles.entrySelect}
                value={entryPath}
                onChange={(e) => setEntryPath(e.target.value)}
              >
                {parsed.entryCandidates.map((c) => (
                  <option key={c.path} value={c.path}>
                    {c.path}
                  </option>
                ))}
              </select>
            </label>
          )}

          {assembled.skippedNonLocal.length > 0 && (
            <details className={styles.detailsBlock}>
              <summary>已跳过 {assembled.skippedNonLocal.length} 个非本地 import（npm 包等）</summary>
              <div className={styles.skippedList}>
                {assembled.skippedNonLocal.slice(0, 30).join(', ')}
              </div>
            </details>
          )}

          <details className={styles.detailsBlock}>
            <summary>包含的 {assembled.includedFiles.length} 个文件</summary>
            <div className={styles.fileList}>
              {assembled.includedFiles.map((f) => (
                <div
                  key={f.path}
                  className={`${styles.fileItem} ${f.path === assembled.entryPath ? styles.fileItemEntry : ''}`}
                >
                  <span className={styles.filePath}>{f.path}</span>
                  {f.path === assembled.entryPath && (
                    <span className={styles.entryBadge}>入口</span>
                  )}
                  <span className={styles.fileSize}>{(f.size / 1024).toFixed(1)} KB</span>
                </div>
              ))}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

import React, { useState, useMemo, useCallback } from 'react';
import { compileComponent } from '../../utils/jsxRuntime';
import styles from './index.module.css';

interface PreviewPanelProps {
  designImageBase64: string;
  designImageMediaType: string;
  generatedCode: string;
}

type ActiveTab = 'design' | 'preview' | 'code';

export default function PreviewPanel({
  designImageBase64,
  designImageMediaType,
  generatedCode,
}: PreviewPanelProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('design');
  const [copySuccess, setCopySuccess] = useState(false);

  const hasDesignImage = !!designImageBase64;
  const hasCode = !!generatedCode;

  const compilationResult = useMemo(() => {
    if (!generatedCode) return null;
    try {
      const { Component } = compileComponent(generatedCode);
      return { Component, error: null };
    } catch (compileError) {
      return { Component: null, error: (compileError as Error).message };
    }
  }, [generatedCode]);

  const handleCopyCode = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(generatedCode);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = generatedCode;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    }
  }, [generatedCode]);

  // 自动切换到最新的 tab
  React.useEffect(() => {
    if (hasCode) {
      setActiveTab('preview');
    } else if (hasDesignImage) {
      setActiveTab('design');
    }
  }, [hasDesignImage, hasCode]);

  const imageDataUrl = hasDesignImage
    ? `data:${designImageMediaType};base64,${designImageBase64}`
    : '';

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.tabs}>
          <button
            className={`${styles.tab} ${activeTab === 'design' ? styles.tabActive : ''} ${!hasDesignImage ? styles.tabDisabled : ''}`}
            onClick={() => hasDesignImage && setActiveTab('design')}
            type="button"
          >
            <span className={styles.tabIcon}>🖼️</span>
            设计图
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'preview' ? styles.tabActive : ''} ${!hasCode ? styles.tabDisabled : ''}`}
            onClick={() => hasCode && setActiveTab('preview')}
            type="button"
          >
            <span className={styles.tabIcon}>👁️</span>
            预览
          </button>
          <button
            className={`${styles.tab} ${activeTab === 'code' ? styles.tabActive : ''} ${!hasCode ? styles.tabDisabled : ''}`}
            onClick={() => hasCode && setActiveTab('code')}
            type="button"
          >
            <span className={styles.tabIcon}>{'</>'}</span>
            代码
          </button>
        </div>
        {activeTab === 'code' && hasCode && (
          <button
            className={`${styles.copyButton} ${copySuccess ? styles.copySuccess : ''}`}
            onClick={handleCopyCode}
            type="button"
          >
            {copySuccess ? '✅ 已复制' : '📋 复制'}
          </button>
        )}
      </div>

      <div className={styles.content}>
        {!hasDesignImage && !hasCode ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon}>🪄</div>
            <p className={styles.emptyTitle}>等待生成</p>
            <p className={styles.emptyHint}>
              填写代码和风格描述后
              <br />
              Step 1 → AI 生成设计图
              <br />
              Step 2 → 确认后生成代码
            </p>
          </div>
        ) : activeTab === 'design' ? (
          <div className={styles.designArea}>
            {hasDesignImage ? (
              <img
                className={styles.designImage}
                src={imageDataUrl}
                alt="AI 生成的设计图"
              />
            ) : (
              <div className={styles.emptyState}>
                <p className={styles.emptyHint}>尚未生成设计图</p>
              </div>
            )}
          </div>
        ) : activeTab === 'preview' ? (
          <div className={styles.previewArea}>
            {compilationResult?.error ? (
              <div className={styles.compileError}>
                <span className={styles.compileErrorIcon}>❌</span>
                <div>
                  <p className={styles.compileErrorTitle}>编译/渲染失败</p>
                  <pre className={styles.compileErrorDetail}>{compilationResult.error}</pre>
                </div>
              </div>
            ) : compilationResult?.Component ? (
              <ErrorBoundary>
                <compilationResult.Component />
              </ErrorBoundary>
            ) : null}
          </div>
        ) : (
          <div className={styles.codeArea}>
            <pre className={styles.codeBlock}>{generatedCode}</pre>
          </div>
        )}
      </div>
    </div>
  );
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className={styles.compileError}>
          <span className={styles.compileErrorIcon}>💥</span>
          <div>
            <p className={styles.compileErrorTitle}>渲染错误</p>
            <pre className={styles.compileErrorDetail}>{this.state.errorMessage}</pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

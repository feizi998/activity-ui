import { useState, useRef, useCallback, useEffect } from 'react';
import CodeInput from '../components/CodeInput';
import CodePreview from '../components/CodePreview';
import PromptPanel from '../components/PromptPanel';
import type { WorkflowStep } from '../components/PromptPanel';
import PreviewPanel from '../components/PreviewPanel';
import ZipUploader from '../components/ZipUploader';
import { generateStyleImage } from '../services/imageEngine';
import { generateStyledModule } from '../services/skinEngine';
import { reviewStyledModule, summarizeFailFindings } from '../services/reviewEngine';
import type { ReviewResult } from '../services/reviewEngine';
import styles from './index.module.css';

const TOKEN_STORAGE_KEY = 'skin-tool-api-token';

type LeftTab = 'code' | 'preview' | 'upload';

export default function HomePage() {
  const [sourceCode, setSourceCode] = useState('');
  const [leftTab, setLeftTab] = useState<LeftTab>('code');
  const [previewSize, setPreviewSize] = useState<{ width: number; height: number }>({ width: 786, height: 600 });
  const [workflowStep, setWorkflowStep] = useState<WorkflowStep>('idle');
  const [stylePrompt, setStylePrompt] = useState('');
  const [designImageBase64, setDesignImageBase64] = useState('');
  const [designImageMediaType, setDesignImageMediaType] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [showTokenInput, setShowTokenInput] = useState(false);
  const [apiToken, setApiToken] = useState('');
  const [reviewResult, setReviewResult] = useState<ReviewResult | null>(null);
  const [reviewRetried, setReviewRetried] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    setApiToken(savedToken);
  }, []);

  function handleTokenSave(token: string) {
    setApiToken(token);
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    setShowTokenInput(false);
  }

  const handleApplyFromZip = useCallback((combined: string) => {
    setSourceCode(combined);
    setLeftTab('preview');
  }, []);

  // Step 1: 生成设计图
  const handlePreviewSizeChange = useCallback((width: number, height: number) => {
    setPreviewSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
  }, []);

  const handleGenerateImage = useCallback(async (prompt: string) => {
    if (!sourceCode.trim()) {
      setErrorMessage('请先在左侧粘贴你的 React 组件代码');
      return;
    }
    if (!apiToken.trim()) {
      setErrorMessage('请先点击右上角 ⚙️ 设置 API Token');
      setShowTokenInput(true);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setStylePrompt(prompt);
    setWorkflowStep('generating_image');
    setErrorMessage('');
    setDesignImageBase64('');
    setDesignImageMediaType('');

    try {
      const result = await generateStyleImage({
        sourceCode: sourceCode.trim(),
        stylePrompt: prompt,
        authToken: apiToken,
        targetWidth: previewSize.width,
        targetHeight: previewSize.height,
        signal: controller.signal,
      });
      setDesignImageBase64(result.imageBase64);
      setDesignImageMediaType(result.mediaType);
      setWorkflowStep('image_ready');
    } catch (generateError) {
      if ((generateError as Error).name === 'AbortError') return;
      setErrorMessage((generateError as Error).message || '设计图生成失败，请重试');
      setWorkflowStep('idle');
    } finally {
      abortControllerRef.current = null;
    }
  }, [sourceCode, apiToken, previewSize.width, previewSize.height]);

  // Step 2: 确认设计图，生成代码
  const handleConfirmDesign = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setWorkflowStep('generating_code');
    setErrorMessage('');
    setReviewResult(null);
    setReviewRetried(false);

    const trimmedSource = sourceCode.trim();
    const generate = (feedback?: string) =>
      generateStyledModule({
        sourceCode: trimmedSource,
        stylePrompt,
        designImageBase64,
        designImageMediaType,
        reviewerFeedback: feedback,
        signal: controller.signal,
      });

    try {
      let code = await generate();
      setWorkflowStep('reviewing_code');
      let review = await reviewStyledModule({
        sourceCode: trimmedSource,
        generatedCode: code,
        signal: controller.signal,
      });

      if (review.verdict === 'fail') {
        const feedback = summarizeFailFindings(review.findings);
        setReviewRetried(true);
        setWorkflowStep('generating_code');
        code = await generate(feedback);
        setWorkflowStep('reviewing_code');
        review = await reviewStyledModule({
          sourceCode: trimmedSource,
          generatedCode: code,
          signal: controller.signal,
        });
      }

      setGeneratedCode(code);
      setReviewResult(review);
      setWorkflowStep('code_ready');
    } catch (generateError) {
      if ((generateError as Error).name === 'AbortError') return;
      setErrorMessage((generateError as Error).message || '代码生成失败，请重试');
      setWorkflowStep('image_ready');
    } finally {
      abortControllerRef.current = null;
    }
  }, [sourceCode, stylePrompt, apiToken, designImageBase64, designImageMediaType]);

  // 跳过设计图，直接生代码（绕过生图链路用）
  const handleGenerateCodeOnly = useCallback(async (prompt: string) => {
    if (!sourceCode.trim()) {
      setErrorMessage('请先在左侧粘贴你的 React 组件代码');
      return;
    }
    if (!apiToken.trim()) {
      setErrorMessage('请先点击右上角 ⚙️ 设置 API Token');
      setShowTokenInput(true);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setStylePrompt(prompt);
    setDesignImageBase64('');
    setDesignImageMediaType('');
    setWorkflowStep('generating_code');
    setErrorMessage('');
    setReviewResult(null);
    setReviewRetried(false);

    const trimmedSource = sourceCode.trim();
    const generate = (feedback?: string) =>
      generateStyledModule({
        sourceCode: trimmedSource,
        stylePrompt: prompt,
        reviewerFeedback: feedback,
        signal: controller.signal,
      });

    try {
      let code = await generate();
      setWorkflowStep('reviewing_code');
      let review = await reviewStyledModule({
        sourceCode: trimmedSource,
        generatedCode: code,
        signal: controller.signal,
      });

      if (review.verdict === 'fail') {
        const feedback = summarizeFailFindings(review.findings);
        setReviewRetried(true);
        setWorkflowStep('generating_code');
        code = await generate(feedback);
        setWorkflowStep('reviewing_code');
        review = await reviewStyledModule({
          sourceCode: trimmedSource,
          generatedCode: code,
          signal: controller.signal,
        });
      }

      setGeneratedCode(code);
      setReviewResult(review);
      setWorkflowStep('code_ready');
    } catch (generateError) {
      if ((generateError as Error).name === 'AbortError') return;
      setErrorMessage((generateError as Error).message || '代码生成失败，请重试');
      setWorkflowStep('idle');
    } finally {
      abortControllerRef.current = null;
    }
  }, [sourceCode, apiToken]);

  // 重新生成设计图（不满意时）
  const handleRegenImage = useCallback(() => {
    handleGenerateImage(stylePrompt);
  }, [handleGenerateImage, stylePrompt]);

  // 重置整个流程
  const handleReset = useCallback(() => {
    setWorkflowStep('idle');
    setDesignImageBase64('');
    setDesignImageMediaType('');
    setGeneratedCode('');
    setErrorMessage('');
    setStylePrompt('');
    setReviewResult(null);
    setReviewRetried(false);
  }, []);

  return (
    <div className={styles.page}>
      <header className={styles.topBar}>
        <div className={styles.logoSection}>
          <span className={styles.logoIcon}>🎭</span>
          <h1 className={styles.logoText}>Skin Tool</h1>
          <span className={styles.divider} />
          <span className={styles.subtitle}>AI 驱动的组件换肤工具</span>
        </div>
        <div className={styles.actions}>
          <div className={styles.tokenStatus}>
            <span className={`${styles.statusDot} ${apiToken ? styles.statusActive : styles.statusInactive}`} />
            <span className={styles.statusLabel}>{apiToken ? 'Token 已配置' : '未配置 Token'}</span>
          </div>
          <button
            className={styles.settingsButton}
            onClick={() => setShowTokenInput(!showTokenInput)}
            type="button"
            title="设置 API Token"
          >
            ⚙️
          </button>
        </div>
      </header>

      {showTokenInput && (
        <div className={styles.tokenBar}>
          <label className={styles.tokenLabel}>AI Hub API Key</label>
          <input
            className={styles.tokenInput}
            type="password"
            value={apiToken}
            onChange={(event) => setApiToken(event.target.value)}
            placeholder="粘贴你的 AI Hub AK..."
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleTokenSave(apiToken);
            }}
          />
          <button
            className={styles.tokenSaveButton}
            onClick={() => handleTokenSave(apiToken)}
            type="button"
          >
            保存
          </button>
        </div>
      )}

      <main className={styles.workspace}>
        <div className={styles.panelLeft}>
          <div className={styles.leftTabs} role="tablist" aria-label="代码与预览切换">
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'code'}
              className={`${styles.leftTab} ${leftTab === 'code' ? styles.leftTabActive : ''}`}
              onClick={() => setLeftTab('code')}
            >
              <span className={styles.leftTabIcon}>📋</span>
              <span>代码输入</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'preview'}
              className={`${styles.leftTab} ${leftTab === 'preview' ? styles.leftTabActive : ''}`}
              onClick={() => setLeftTab('preview')}
            >
              <span className={styles.leftTabIcon}>👁️</span>
              <span>实时预览</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'upload'}
              className={`${styles.leftTab} ${leftTab === 'upload' ? styles.leftTabActive : ''}`}
              onClick={() => setLeftTab('upload')}
            >
              <span className={styles.leftTabIcon}>📦</span>
              <span>上传 zip</span>
            </button>
          </div>
          <div className={styles.leftTabBody}>
            <div
              className={styles.leftTabPane}
              style={{ display: leftTab === 'code' ? 'flex' : 'none' }}
            >
              <CodeInput value={sourceCode} onChange={setSourceCode} bare />
            </div>
            <div
              className={styles.leftTabPane}
              style={{ display: leftTab === 'preview' ? 'flex' : 'none' }}
            >
              <CodePreview code={sourceCode} onContentSizeChange={handlePreviewSizeChange} />
            </div>
            <div
              className={styles.leftTabPane}
              style={{ display: leftTab === 'upload' ? 'flex' : 'none' }}
            >
              <ZipUploader onApply={handleApplyFromZip} />
            </div>
          </div>
        </div>
        <div className={styles.panelCenter}>
          <PromptPanel
            workflowStep={workflowStep}
            onGenerateImage={handleGenerateImage}
            onGenerateCodeOnly={handleGenerateCodeOnly}
            onConfirmDesign={handleConfirmDesign}
            onRegenImage={handleRegenImage}
            onReset={handleReset}
            errorMessage={errorMessage}
            reviewResult={reviewResult}
            reviewRetried={reviewRetried}
          />
        </div>
        <div className={styles.panelRight}>
          <PreviewPanel
            designImageBase64={designImageBase64}
            designImageMediaType={designImageMediaType}
            generatedCode={generatedCode}
          />
        </div>
      </main>
    </div>
  );
}

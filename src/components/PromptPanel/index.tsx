import { useState } from 'react';
import styles from './index.module.css';
import type { ReviewResult } from '../../services/reviewEngine';

export type WorkflowStep =
  | 'idle'
  | 'generating_image'
  | 'image_ready'
  | 'generating_code'
  | 'reviewing_code'
  | 'code_ready';

interface PromptPanelProps {
  workflowStep: WorkflowStep;
  onGenerateImage: (prompt: string) => void;
  onGenerateCodeOnly: (prompt: string) => void;
  onConfirmDesign: () => void;
  onRegenImage: () => void;
  onReset: () => void;
  errorMessage: string;
  reviewResult: ReviewResult | null;
  reviewRetried: boolean;
}

interface StylePreset {
  label: string;
  emoji: string;
  description: string;
}

const STYLE_PRESETS: StylePreset[] = [
  {
    label: '小红书拼贴风',
    emoji: '🎀',
    description:
      '暖米色 (#FDF5E6) 背景，和纸胶带装饰（纯色块模拟），贴纸感的圆角卡片，卡片轻微随机倾斜 (rotate ±2deg)，手写风格的中文字体，柔和暖色调配色，散落的小装饰元素',
  },
  {
    label: '苹果简约风',
    emoji: '🍎',
    description:
      '纯白 (#FFFFFF) 背景，超大圆角 (20px+)，极细微的阴影层次，SF Pro 风格字重对比（标题粗 / 正文细），大量留白，深灰 (#1D1D1F) 文字搭配蓝色 (#0071E3) 强调色，悬浮时轻微上移动效',
  },
  {
    label: '赛博朋克霓虹风',
    emoji: '🌆',
    description:
      '深色 (#0A0A0F) 背景，霓虹紫 (#BF40FF) 和粉 (#FF2D95) 描边发光 (box-shadow 多层 glow)，文字带微弱发光效果 (text-shadow)，斜切角卡片 (clip-path)，细网格背景纹理，单色 accent 按钮',
  },
  {
    label: '极简新闻杂志风',
    emoji: '📰',
    description:
      '纯白背景，黑白灰三色为主，衬线字体标题 (Georgia/Times)，粗分割线 (3px solid #000) 区分板块，紧凑的多栏网格布局，强烈的字号对比 (标题 36px / 正文 14px)，无圆角方正卡片',
  },
];

export default function PromptPanel({
  workflowStep,
  onGenerateImage,
  onGenerateCodeOnly,
  onConfirmDesign,
  onRegenImage,
  onReset,
  errorMessage,
  reviewResult,
  reviewRetried,
}: PromptPanelProps) {
  const [promptText, setPromptText] = useState('');

  function handlePresetClick(preset: StylePreset) {
    setPromptText(preset.description);
  }

  function handleGenerateImage() {
    if (!promptText.trim()) return;
    onGenerateImage(promptText.trim());
  }

  function handleGenerateCodeOnly() {
    if (!promptText.trim()) return;
    onGenerateCodeOnly(promptText.trim());
  }

  const isGenerating =
    workflowStep === 'generating_image' ||
    workflowStep === 'generating_code' ||
    workflowStep === 'reviewing_code';
  const isImageReady = workflowStep === 'image_ready';
  const isCodeReady = workflowStep === 'code_ready';

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.titleRow}>
          <span className={styles.icon}>🎨</span>
          <h3 className={styles.title}>风格描述</h3>
        </div>
        <span className={styles.hint}>描述你想要的视觉风格，AI 会先出设计图供你确认</span>
      </div>

      <div className={styles.content}>
        {/* 流程进度指示器 */}
        <div className={styles.stepIndicator}>
          <div className={`${styles.step} ${workflowStep !== 'idle' ? styles.stepDone : styles.stepActive}`}>
            <span className={styles.stepDot}>1</span>
            <span className={styles.stepLabel}>描述风格</span>
          </div>
          <div className={styles.stepLine} />
          <div className={`${styles.step} ${isImageReady || workflowStep === 'generating_code' || isCodeReady ? styles.stepDone : workflowStep === 'generating_image' ? styles.stepActive : ''}`}>
            <span className={styles.stepDot}>2</span>
            <span className={styles.stepLabel}>生成设计图</span>
          </div>
          <div className={styles.stepLine} />
          <div className={`${styles.step} ${isCodeReady ? styles.stepDone : workflowStep === 'generating_code' ? styles.stepActive : ''}`}>
            <span className={styles.stepDot}>3</span>
            <span className={styles.stepLabel}>生成代码</span>
          </div>
        </div>

        {/* 预设标签 */}
        <div className={styles.presets}>
          <span className={styles.presetsLabel}>快速预设</span>
          <div className={styles.presetGrid}>
            {STYLE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                className={styles.presetButton}
                onClick={() => handlePresetClick(preset)}
                disabled={isGenerating}
                type="button"
              >
                <span className={styles.presetEmoji}>{preset.emoji}</span>
                <span className={styles.presetLabel}>{preset.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 提示词输入 */}
        <div className={styles.textareaWrapper}>
          <textarea
            className={styles.textarea}
            value={promptText}
            onChange={(event) => setPromptText(event.target.value)}
            placeholder="例：暖色调卡片风格，大圆角，柔和阴影，带有可爱的装饰元素..."
            rows={5}
            disabled={isGenerating}
          />
        </div>

        {/* 按钮区域 - 根据流程状态显示不同按钮 */}
        <div className={styles.buttonGroup}>
          {workflowStep === 'idle' && (
            <>
              <button
                className={styles.primaryButton}
                onClick={handleGenerateImage}
                disabled={!promptText.trim()}
                type="button"
              >
                <span>🖼️</span>
                <span>Step 1：生成设计图</span>
              </button>
              <button
                className={styles.secondaryButton}
                onClick={handleGenerateCodeOnly}
                disabled={!promptText.trim()}
                type="button"
                title="跳过设计图，直接由 Claude 根据风格描述生成代码"
              >
                <span>⚡</span>
                <span>跳过设计图，直接生成代码</span>
              </button>
            </>
          )}

          {workflowStep === 'generating_image' && (
            <button className={`${styles.primaryButton} ${styles.loadingButton}`} disabled type="button">
              <span className={styles.spinner} />
              <span>AI 正在绘制设计图...</span>
            </button>
          )}

          {isImageReady && (
            <>
              <button
                className={styles.primaryButton}
                onClick={onConfirmDesign}
                type="button"
              >
                <span>✅</span>
                <span>Step 2：确认设计，生成代码</span>
              </button>
              <button
                className={styles.secondaryButton}
                onClick={onRegenImage}
                type="button"
              >
                <span>🔄</span>
                <span>不满意，重新生成设计图</span>
              </button>
            </>
          )}

          {workflowStep === 'generating_code' && (
            <button className={`${styles.primaryButton} ${styles.loadingButton}`} disabled type="button">
              <span className={styles.spinner} />
              <span>{reviewRetried ? '审查不通过，正在重新生成...' : '正在根据设计图生成代码...'}</span>
            </button>
          )}

          {workflowStep === 'reviewing_code' && (
            <button className={`${styles.primaryButton} ${styles.loadingButton}`} disabled type="button">
              <span className={styles.spinner} />
              <span>独立审查员正在检查代码...</span>
            </button>
          )}

          {isCodeReady && (
            <button
              className={styles.secondaryButton}
              onClick={onReset}
              type="button"
            >
              <span>🔄</span>
              <span>重新开始</span>
            </button>
          )}
        </div>

        {errorMessage && (
          <div className={styles.errorBox}>
            <span className={styles.errorIcon}>⚠️</span>
            <span className={styles.errorText}>{errorMessage}</span>
          </div>
        )}

        {reviewResult && isCodeReady && (
          <div
            className={styles.errorBox}
            style={{
              background:
                reviewResult.verdict === 'pass'
                  ? 'rgba(34,197,94,0.08)'
                  : reviewResult.verdict === 'warn'
                  ? 'rgba(234,179,8,0.10)'
                  : 'rgba(239,68,68,0.10)',
              borderColor:
                reviewResult.verdict === 'pass'
                  ? 'rgba(34,197,94,0.4)'
                  : reviewResult.verdict === 'warn'
                  ? 'rgba(234,179,8,0.4)'
                  : 'rgba(239,68,68,0.4)',
            }}
          >
            <span className={styles.errorIcon}>
              {reviewResult.verdict === 'pass' ? '✅' : reviewResult.verdict === 'warn' ? '🟡' : '❌'}
            </span>
            <span className={styles.errorText}>
              <strong>
                审查 {reviewResult.verdict === 'pass' ? '通过' : reviewResult.verdict === 'warn' ? '警告' : '未通过'}
                {reviewRetried ? '（已自动重试 1 次）' : ''}
              </strong>
              {reviewResult.summary ? `：${reviewResult.summary}` : ''}
              {reviewResult.findings.length > 0 && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {reviewResult.findings.slice(0, 5).map((f, i) => (
                    <li key={i} style={{ fontSize: 12, lineHeight: 1.5 }}>
                      [{f.severity}/{f.category}] {f.message}
                    </li>
                  ))}
                </ul>
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

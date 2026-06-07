export interface ImageGenerateOptions {
  sourceCode: string;
  stylePrompt: string;
  authToken: string;
  /** 组件在预览中的实际渲染宽度（px），用于按比例选择生图尺寸 */
  targetWidth?: number;
  /** 组件在预览中的实际渲染高度（px），用于按比例选择生图尺寸 */
  targetHeight?: number;
  signal?: AbortSignal;
}

export interface ImageGenerateResult {
  imageBase64: string;
  mediaType: string;
  /** 实际请求 API 的尺寸（如 '1024x1536'），便于 UI 展示 */
  size: string;
}

const DEFAULT_MODEL = 'gpt-image-2-0421-global';
const API_HOST = 'https://ai-llm-gateway.amap.com';

interface SizeSpec { label: string; w: number; h: number }

const SUPPORTED_SIZES: readonly SizeSpec[] = [
  { label: '1024x1024', w: 1024, h: 1024 },
  { label: '1024x1536', w: 1024, h: 1536 },
  { label: '1536x1024', w: 1536, h: 1024 },
];

function pickSize(targetW?: number, targetH?: number): SizeSpec {
  if (!targetW || !targetH || targetW <= 0 || targetH <= 0) {
    return SUPPORTED_SIZES[0];
  }
  const ratio = targetW / targetH;
  let best: SizeSpec = SUPPORTED_SIZES[0];
  let bestDiff = Infinity;
  for (const s of SUPPORTED_SIZES) {
    const diff = Math.abs(s.w / s.h - ratio);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return best;
}

function buildImagePrompt(
  sourceCode: string,
  stylePrompt: string,
  targetW?: number,
  targetH?: number,
): string {
  const ratioLine = targetW && targetH
    ? `\n## 画面比例\n\n组件原始渲染尺寸约 ${targetW} × ${targetH} px（宽高比 ${(targetW / targetH).toFixed(2)}），请按此比例进行构图，让卡片本身充满画布，避免留出大块空白边距。\n`
    : '';
  return (
    `根据以下 React 组件的结构和内容，生成一张高保真 UI 设计稿图片。\n\n` +
    `## 组件代码\n\n` +
    '```tsx\n' + sourceCode + '\n```\n\n' +
    `## 期望的视觉风格\n\n` + stylePrompt + `\n` +
    ratioLine +
    `\n## 要求\n` +
    `1. 忠实还原组件的文本内容、卡片层级、按钮位置等信息架构\n` +
    `2. 颜色、圆角、阴影、字体、装饰元素严格贴合风格描述\n` +
    `3. 像 Figma 导出的设计稿那样精致\n` +
    `4. 保留中文内容`
  );
}

function buildProxyUrl(apiPath: string): string {
  const targetUrl = `${API_HOST}/v1${apiPath}`;
  return `/api/oneday-proxy/${encodeURIComponent(targetUrl)}`;
}

export async function generateStyleImage(options: ImageGenerateOptions): Promise<ImageGenerateResult> {
  const { sourceCode, stylePrompt, authToken, targetWidth, targetHeight, signal } = options;

  const apiKey = authToken || 'nGCjPGVF9wD4lkQC0bwmEvtP';
  const picked = pickSize(targetWidth, targetHeight);
  const prompt = buildImagePrompt(sourceCode, stylePrompt, targetWidth, targetHeight);

  const requestBody = {
    model: DEFAULT_MODEL,
    prompt,
    n: 1,
    size: picked.label,
    quality: 'low',
    expand: { return_url: true },
  };

  const proxyUrl = buildProxyUrl('/images/generations');
  const maxRetries = 3;
  let lastError = '';

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const response = await fetch(proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
      signal,
    });

    if (response.ok) {
      const data = await response.json();
      const imageData = data.data && data.data[0];

      if (!imageData) {
        throw new Error('API 未返回图片数据，请检查模型是否支持生图能力');
      }

      if (imageData.b64_json) {
        return {
          imageBase64: imageData.b64_json,
          mediaType: 'image/png',
          size: picked.label,
        };
      }

      if (imageData.url) {
        const imageProxyUrl = `/api/oneday-proxy/${encodeURIComponent(imageData.url)}`;
        const imageResponse = await fetch(imageProxyUrl, { signal });
        const base64Text = (await imageResponse.text()).trim();
        return {
          imageBase64: base64Text,
          mediaType: 'image/png',
          size: picked.label,
        };
      }

      throw new Error('API 返回格式异常，未找到图片数据');
    }

    const errorBody = await response.text();
    const isRetryable = response.status === 504 || response.status === 502 || response.status === 429
      || errorBody.includes('限流') || errorBody.includes('EngineOverloaded');

    if (!isRetryable || attempt === maxRetries) {
      throw new Error(
        `生图 API 请求失败 (${response.status})\n` +
        `URL: ${API_HOST}/v1/images/generations\n` +
        `响应: ${errorBody.substring(0, 500)}`
      );
    }

    lastError = `第 ${attempt} 次尝试失败 (${response.status})，${5 * attempt}秒后重试...`;
    console.warn(lastError);
    await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
  }

  throw new Error('生图 API 多次重试均失败，请稍后再试');
}

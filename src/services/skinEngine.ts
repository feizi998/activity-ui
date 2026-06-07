export interface GenerateOptions {
  sourceCode: string;
  stylePrompt: string;
  authToken?: string;
  designImageBase64?: string;
  designImageMediaType?: string;
  /** 上一次生成被审查员判定失败时的反馈，传入则附加到 user 消息提醒模型规避 */
  reviewerFeedback?: string;
  signal?: AbortSignal;
}

const SYSTEM_PROMPT = `你是一个前端样式生成助手。用户会给你一段 React 组件代码（JSX/TSX）和一段中文风格描述，你的任务是输出一份**新的 React 组件代码**，让它在风格上贴近用户的描述。

如果用户还提供了一张设计参考图，请按图中的**视觉风格**（配色、装饰、质感）实现代码——但**仅限视觉层**，不要照抄图中的字号和间距。

# 硬性约束

1. **保持语义结构不变**：原代码中的文本内容、数据字段、卡片层级、信息架构必须保留。允许调整 className、新增装饰性 div/span（用于做贴纸/徽章/背景层），但**不允许删除或改写业务内容**，也**不允许调整原有的布局容器嵌套结构**（不能把 flex 变 grid、不能改 flex 方向、不能合并/拆分原有容器）。
2. **禁止改字号和间距**（重点）：
   - 不要修改任何 \`font-size\`、\`line-height\`、\`letter-spacing\`、\`font-weight\`
   - 不要修改任何 \`margin\`、\`padding\`、\`gap\`、\`width\`、\`height\`、\`min-/max-\` 系列
   - 原代码里没写的尺寸属性，你也**不要新增**
   - 如果设计参考图字号/间距和原代码不一致，**以原代码为准**，只迁移配色和装饰
3. **可以改的视觉表现**：
   - 颜色：\`color\`、\`background\`（含渐变）、\`border-color\`
   - 圆角：\`border-radius\`
   - 阴影：\`box-shadow\`、\`text-shadow\`、\`filter: drop-shadow\`
   - 边框：\`border\`、\`outline\`
   - 装饰层：通过新增的纯色 div + 伪元素 ::before/::after 做贴纸、胶带、波纹、徽章等
   - 背景纹理：\`background-image\` 渐变、\`mask\`、\`filter\`
4. **单文件组件**：所有样式以**内联 \`<style>\` 标签**形式写在组件内（用 dangerouslySetInnerHTML），不要 import 外部 CSS 文件。className 用语义化 BEM 风格命名，加随机前缀避免污染（如 sk-xxx-card）。
5. **样式实现优先级**（重要）：
   - **CSS 优先**：border-radius、box-shadow、transform、background（含渐变）、mask、filter、伪元素 ::before/::after
   - **纯色块占位符**：装饰元素（胶带、贴纸、徽章等）**第一版统一用纯色 div + CSS 模拟**，不要用真实图片 url，也不要用 SVG
   - **SVG 兜底**：只有 CSS 实在无法表达的复杂图形（如手绘弧线箭头）才允许内联 SVG，且要克制
6. **必须默认导出**：组件必须 export default，函数式组件，名字叫 StyledModule。
7. **图片占位**：原代码里如有 <img src="...">，src 一律改为 https://picsum.photos/seed/<原 alt 或随机>/400/300，保证预览可见。
8. **不要 import 任何东西**：组件内不要写 import 语句，React 会在运行时注入。直接用 React.useState 等。

# 输出格式

只输出代码本身，**不要任何解释、Markdown 代码块标记、前言后语**。代码必须能被 @babel/standalone 的 typescript + react preset 直接编译运行。`;

const DEFAULT_MODEL = 'claude-opus-4-7';
const API_HOST = 'https://ai-llm-gateway.amap.com';
const DEFAULT_AUTH_TOKEN = 'Wuga65KXBm91ss3XuEwnTVgJ';

function genTraceId(): string {
  return Date.now().toString(16) + Math.random().toString(16).slice(2, 10);
}

function stripCodeFences(text: string): string {
  const fencePattern = /^```(?:tsx?|jsx?|javascript|typescript)?\s*\n([\s\S]*?)\n```$/;
  const match = text.trim().match(fencePattern);
  if (match) {
    return match[1].trim();
  }
  return text.trim();
}

function buildProxyUrl(apiPath: string): string {
  const targetUrl = `${API_HOST}${apiPath}`;
  return `/api/oneday-proxy/${encodeURIComponent(targetUrl)}`;
}

type UserContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export async function generateStyledModule(options: GenerateOptions): Promise<string> {
  const { sourceCode, stylePrompt, authToken, designImageBase64, designImageMediaType, reviewerFeedback, signal } = options;

  const apiKey = authToken || DEFAULT_AUTH_TOKEN;
  if (!apiKey) {
    throw new Error('未配置 AI Hub Claude AK，请联系管理员');
  }

  const feedbackBlock = reviewerFeedback && reviewerFeedback.trim()
    ? `\n\n# ⚠️ 上次生成被审查员判定不合格，请规避以下问题\n\n${reviewerFeedback.trim()}\n\n请严格遵守"硬性约束"重新生成。`
    : '';

  const userParts: UserContentPart[] = [];

  if (designImageBase64 && designImageMediaType) {
    userParts.push({
      type: 'image_url',
      image_url: {
        url: `data:${designImageMediaType};base64,${designImageBase64}`,
      },
    });
    userParts.push({
      type: 'text',
      text:
        `上面是已确认的设计参考图，请严格按照图中的视觉效果来实现代码。\n\n` +
        `# 原模块代码\n\n` +
        '```tsx\n' + sourceCode + '\n```\n\n' +
        `# 风格描述\n\n` + stylePrompt + feedbackBlock,
    });
  } else {
    userParts.push({
      type: 'text',
      text:
        `# 原模块代码\n\n` +
        '```tsx\n' + sourceCode + '\n```\n\n' +
        `# 风格描述\n\n` + stylePrompt + feedbackBlock,
    });
  }

  const requestBody = {
    model: DEFAULT_MODEL,
    max_tokens: 16000,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userParts },
    ],
  };

  const proxyUrl = buildProxyUrl('/open_api/v1/chat/completions');

  const response = await fetch(proxyUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'EagleEye-TraceId': genTraceId(),
    },
    body: JSON.stringify(requestBody),
    signal,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`代码生成 API 请求失败 (${response.status}): ${errorBody.substring(0, 500)}`);
  }

  const data = await response.json();

  if (data.error) {
    const msg = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
    throw new Error(`代码生成 API 业务错误: ${msg}`);
  }

  const choice = Array.isArray(data.choices) ? data.choices[0] : null;
  const message = choice && choice.message;
  if (!message) {
    throw new Error('API 返回内容为空');
  }

  const content = message.content;
  let text = '';
  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    text = content
      .filter((c: { type?: string; text?: string }) => c && c.type === 'text' && typeof c.text === 'string')
      .map((c: { text: string }) => c.text)
      .join('');
  }

  if (!text) {
    throw new Error('API 返回未包含文本内容');
  }

  return stripCodeFences(text);
}

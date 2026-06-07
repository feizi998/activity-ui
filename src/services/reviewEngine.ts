export interface ReviewOptions {
  sourceCode: string;
  generatedCode: string;
  authToken?: string;
  signal?: AbortSignal;
}

export type ReviewSeverity = 'fail' | 'warn';
export type ReviewCategory = 'structure' | 'typography' | 'spacing' | 'content' | 'output' | 'decoration';

export interface ReviewFinding {
  severity: ReviewSeverity;
  category: ReviewCategory;
  message: string;
  evidence?: string;
}

export interface ReviewResult {
  verdict: 'pass' | 'warn' | 'fail';
  findings: ReviewFinding[];
  summary: string;
  /** 是否走过 LLM 审查（false 表示静态检查就阻断了） */
  llmInvoked: boolean;
}

const REVIEWER_MODEL = 'claude-opus-4-7';
const API_HOST = 'https://ai-llm-gateway.amap.com';
const DEFAULT_AUTH_TOKEN = 'Wuga65KXBm91ss3XuEwnTVgJ';

const REVIEWER_SYSTEM_PROMPT = `你是 React 组件代码审查员。审查 AI 换肤后的代码是否违反硬约束。用户会给你两段代码：原代码、生成代码。

# 硬约束清单

1. **保留容器嵌套结构**（structure）：原有的布局容器（div/section/header/main 等）层级应保留。允许新增装饰性 div/span，但不能合并/拆分原有容器、不能把 flex 改成 grid、不能改 flex-direction。
2. **不改字号**（typography）：生成代码不应**新增** \`font-size\` / \`line-height\` / \`letter-spacing\` / \`font-weight\` 属性。如果原代码本来就写了这些属性，保留即可（值不能改）。
3. **不改间距/尺寸**（spacing）：生成代码不应**新增** \`margin\` / \`padding\` / \`gap\` / \`width\` / \`height\` / \`min-*\` / \`max-*\` 属性。如果原代码本来就写了，保留（值不能改）。
4. **装饰元素实现方式**（decoration）：贴纸/胶带/徽章/波纹应该用纯色 div + CSS（::before/::after、background、box-shadow、transform）实现。如果用了真实图片 url 或大段内联 SVG（>5 行），是 warn。
5. **保留语义结构**（content）：原代码中的文本、数据字段、卡片层级必须保留，不允许改写业务内容。

# 输出格式

只输出一个 JSON 对象，不要 markdown fence、不要解释、不要前后语：

{
  "verdict": "pass" | "warn" | "fail",
  "findings": [
    {
      "severity": "fail" | "warn",
      "category": "structure" | "typography" | "spacing" | "content" | "output" | "decoration",
      "message": "<具体问题，写清楚发生在哪个位置>",
      "evidence": "<相关代码片段，<= 100 字符，可省略>"
    }
  ],
  "summary": "<一句话总结>"
}

# verdict 规则
- 严重违反约束 1/2/3/5 → severity=fail
- 装饰用图片 url 或大段 SVG（约束 4） → severity=warn
- 没有问题 → verdict=pass，findings=[]
- 只有 warn → verdict=warn
- 任何 fail → verdict=fail`;

function genTraceId(): string {
  return Date.now().toString(16) + Math.random().toString(16).slice(2, 10);
}

function buildProxyUrl(apiPath: string): string {
  const targetUrl = `${API_HOST}${apiPath}`;
  return `/api/oneday-proxy/${encodeURIComponent(targetUrl)}`;
}

function staticChecks(source: string, generated: string): ReviewFinding[] {
  const findings: ReviewFinding[] = [];

  const hasStyledModuleExport =
    /export\s+default\s+(?:function\s+)?StyledModule\b/.test(generated) ||
    /export\s+default\s+StyledModule\b/.test(generated);
  if (!hasStyledModuleExport) {
    findings.push({
      severity: 'fail',
      category: 'output',
      message: '未找到 `export default StyledModule` 导出',
    });
  }

  const importMatch = generated.match(/^\s*import\s+/m);
  if (importMatch && importMatch.index !== undefined) {
    findings.push({
      severity: 'fail',
      category: 'output',
      message: '生成代码中包含 import 语句（运行时不支持，会编译失败）',
      evidence: generated.slice(importMatch.index, importMatch.index + 80),
    });
  }

  const sourceImgs = (source.match(/<img\b/g) || []).length;
  const generatedImgs = (generated.match(/<img\b/g) || []).length;
  if (sourceImgs !== generatedImgs) {
    findings.push({
      severity: 'fail',
      category: 'content',
      message: `<img> 数量不一致：原代码 ${sourceImgs} 个，生成代码 ${generatedImgs} 个`,
    });
  }

  const chinesePattern = /[一-鿿]{2,}/g;
  const sourceChinese = Array.from(new Set(source.match(chinesePattern) || []));
  const missing = sourceChinese.filter((text) => !generated.includes(text));
  if (missing.length > 0) {
    findings.push({
      severity: 'fail',
      category: 'content',
      message:
        `${missing.length} 处中文文本在生成代码中找不到：` +
        missing.slice(0, 3).map((m) => `"${m}"`).join('、') +
        (missing.length > 3 ? `…等` : ''),
    });
  }

  return findings;
}

interface LlmReviewParsed {
  findings: ReviewFinding[];
  summary: string;
}

async function llmReview(
  sourceCode: string,
  generatedCode: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<LlmReviewParsed> {
  const userText =
    `# 原代码\n\n` +
    '```tsx\n' + sourceCode + '\n```\n\n' +
    `# 生成代码\n\n` +
    '```tsx\n' + generatedCode + '\n```';

  const requestBody = {
    model: REVIEWER_MODEL,
    max_tokens: 2000,
    messages: [
      { role: 'system', content: REVIEWER_SYSTEM_PROMPT },
      { role: 'user', content: userText },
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
    throw new Error(`审查 API 请求失败 (${response.status}): ${errorBody.substring(0, 300)}`);
  }

  const data = await response.json();
  if (data.error) {
    const msg = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
    throw new Error(`审查 API 业务错误: ${msg}`);
  }

  const content = data.choices?.[0]?.message?.content;
  let text = '';
  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    text = content
      .filter((c: { type?: string; text?: string }) => c && c.type === 'text' && typeof c.text === 'string')
      .map((c: { text: string }) => c.text)
      .join('');
  }
  if (!text) throw new Error('审查 API 返回空内容');

  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('审查 API 返回非 JSON: ' + text.slice(0, 200));
  }

  let parsed: { findings?: unknown; summary?: unknown };
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch (e) {
    throw new Error('审查结果 JSON 解析失败: ' + (e as Error).message);
  }

  const findings: ReviewFinding[] = Array.isArray(parsed.findings)
    ? (parsed.findings as ReviewFinding[]).filter(
        (f) => f && (f.severity === 'fail' || f.severity === 'warn'),
      )
    : [];
  const summary = typeof parsed.summary === 'string' ? parsed.summary : '';
  return { findings, summary };
}

export async function reviewStyledModule(options: ReviewOptions): Promise<ReviewResult> {
  const { sourceCode, generatedCode, authToken, signal } = options;
  const apiKey = authToken || DEFAULT_AUTH_TOKEN;

  const staticFindings = staticChecks(sourceCode, generatedCode);
  const staticHasFatalOutput = staticFindings.some(
    (f) => f.severity === 'fail' && f.category === 'output',
  );

  if (staticHasFatalOutput) {
    return {
      verdict: 'fail',
      findings: staticFindings,
      summary: '静态检查发现致命输出格式错误',
      llmInvoked: false,
    };
  }

  let llmFindings: ReviewFinding[] = [];
  let llmSummary = '';
  let llmInvoked = true;
  try {
    const result = await llmReview(sourceCode, generatedCode, apiKey, signal);
    llmFindings = result.findings;
    llmSummary = result.summary;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    llmInvoked = false;
    const fallbackVerdict = staticFindings.some((f) => f.severity === 'fail') ? 'fail' : 'pass';
    return {
      verdict: fallbackVerdict,
      findings: staticFindings,
      summary: `LLM 审查失败已降级（${(e as Error).message.slice(0, 80)}）`,
      llmInvoked: false,
    };
  }

  const allFindings = [...staticFindings, ...llmFindings];
  const hasFail = allFindings.some((f) => f.severity === 'fail');
  const hasWarn = allFindings.some((f) => f.severity === 'warn');
  const verdict: ReviewResult['verdict'] = hasFail ? 'fail' : hasWarn ? 'warn' : 'pass';

  return {
    verdict,
    findings: allFindings,
    summary: llmSummary || (verdict === 'pass' ? '审查通过' : `${allFindings.length} 个问题`),
    llmInvoked,
  };
}

export function summarizeFailFindings(findings: ReviewFinding[]): string {
  return findings
    .filter((f) => f.severity === 'fail')
    .map((f, i) => `${i + 1}. [${f.category}] ${f.message}`)
    .join('\n');
}

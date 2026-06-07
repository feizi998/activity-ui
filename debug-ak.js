#!/usr/bin/env node
/**
 * AK 调试脚本 - 直接调用 ai-llm-gateway，绕过前端和 oneday-proxy
 *
 * 使用方法:
 *   AK=Wuga65KXBm91ss3XuEwnTVgJ node debug-ak.js
 *   AK=xxx MODEL=claude-opus-4-7 node debug-ak.js
 *
 * Node >= 18 自带 fetch，无需 npm install
 */

const AK = process.env.AK || 'Wuga65KXBm91ss3XuEwnTVgJ';
const MODEL = process.env.MODEL || 'claude-opus-4-7';
const HOST = process.env.HOST || 'https://ai-llm-gateway.amap.com';

function genTraceId() {
  return Date.now().toString(16) + Math.random().toString(16).slice(2, 10);
}

function maskAk(ak) {
  if (!ak || ak.length < 8) return '***';
  return ak.slice(0, 6) + '...' + ak.slice(-4);
}

async function callOnce(label, url, headers, body) {
  const traceId = genTraceId();
  const allHeaders = { ...headers, 'EagleEye-TraceId': traceId };

  console.log('\n' + '='.repeat(70));
  console.log(`[${label}]`);
  console.log('='.repeat(70));
  console.log('URL    :', url);
  console.log('Method : POST');
  console.log('Headers:');
  for (const [k, v] of Object.entries(allHeaders)) {
    if (k.toLowerCase() === 'authorization') {
      console.log(`  ${k}: Bearer ${maskAk(v.replace(/^Bearer\s+/i, ''))}`);
    } else if (k.toLowerCase() === 'x-api-key') {
      console.log(`  ${k}: ${maskAk(v)}`);
    } else {
      console.log(`  ${k}: ${v}`);
    }
  }
  console.log('Body   :', JSON.stringify(body, null, 2));
  console.log('TraceId:', traceId);

  const t0 = Date.now();
  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: allHeaders,
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.log('\n网络错误:', e.message);
    return;
  }
  const dt = Date.now() - t0;

  const text = await resp.text();
  console.log('\n--- Response ---');
  console.log('Status :', resp.status, resp.statusText, `(${dt}ms)`);
  console.log('Body   :', text.length > 800 ? text.slice(0, 800) + '...(truncated)' : text);

  try {
    const json = JSON.parse(text);
    if (json.error || json.code === 'CE-003' || json.success === false) {
      console.log('\n  -> 业务失败:', json.error?.message || json.message || json.detailMessage);
    } else if (json.choices) {
      console.log('\n  -> 调用成功，模型回复:', JSON.stringify(json.choices[0]?.message?.content).slice(0, 200));
    } else if (json.content) {
      console.log('\n  -> Anthropic 调用成功:', JSON.stringify(json.content).slice(0, 200));
    }
  } catch {}
}

async function main() {
  console.log('AI Hub Gateway 调试');
  console.log('Host  :', HOST);
  console.log('AK    :', maskAk(AK), `(长度 ${AK.length})`);
  console.log('Model :', MODEL);

  const userMsg = { role: 'user', content: 'ping, reply with one word' };
  const systemMsg = { role: 'system', content: 'You are a helpful assistant.' };

  // 1. Chat API - OpenAI 兼容 - Bearer
  await callOnce(
    '1. Chat API /open_api/v1/chat/completions (Bearer)',
    `${HOST}/open_api/v1/chat/completions`,
    {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AK}`,
    },
    {
      model: MODEL,
      max_tokens: 64,
      messages: [systemMsg, userMsg],
    },
  );

  // 2. Chat API - 简短路径 - Bearer
  await callOnce(
    '2. Chat API /open_api/v1/chat (Bearer)',
    `${HOST}/open_api/v1/chat`,
    {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AK}`,
    },
    {
      model: MODEL,
      max_tokens: 64,
      messages: [systemMsg, userMsg],
    },
  );

  // 3. Anthropic Messages - x-api-key
  await callOnce(
    '3. Anthropic Messages (x-api-key)',
    `${HOST}/open_api/anthropic/v1/messages`,
    {
      'Content-Type': 'application/json',
      'x-api-key': AK,
      'anthropic-version': '2023-06-01',
    },
    {
      model: MODEL,
      max_tokens: 64,
      messages: [{ role: 'user', content: 'ping, reply with one word' }],
    },
  );

  // 4. Anthropic Messages - Bearer
  await callOnce(
    '4. Anthropic Messages (Bearer)',
    `${HOST}/open_api/anthropic/v1/messages`,
    {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AK}`,
      'anthropic-version': '2023-06-01',
    },
    {
      model: MODEL,
      max_tokens: 64,
      messages: [{ role: 'user', content: 'ping, reply with one word' }],
    },
  );

  // 5. Deprecated 老路径
  await callOnce(
    '5. Deprecated /v1/chat/completions (Bearer)',
    `${HOST}/v1/chat/completions`,
    {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AK}`,
    },
    {
      model: MODEL,
      max_tokens: 64,
      messages: [systemMsg, userMsg],
    },
  );

  console.log('\n' + '='.repeat(70));
  console.log('诊断结论:');
  console.log('='.repeat(70));
  console.log('如果 5 个请求全部 CE-003 → AK 在网关注册表里完全无效，需 portal 重发');
  console.log('如果 [10401] 无模型权限 → AK 有效，但没绑定 ' + MODEL + ' 模型，去 portal 加权限');
  console.log('如果某些请求成功，某些失败 → 端点适用范围问题，把成功的端点告诉我');
  console.log('如果出现 QPS 超限错误 → AK 有效，只是被限流，等待后重试');
}

main().catch((e) => {
  console.error('\n脚本异常:', e);
  process.exit(1);
});

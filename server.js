// 「心之所向」本地服务：静态文件 + 大模型代理（OpenAI 兼容接口，默认 DeepSeek）
// 零依赖，node server.js [端口]
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const PORT = Number(process.argv[2] || process.env.PORT || 5228);

// 读 .env（简单 KEY=VALUE）
function loadEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

// AI_PROVIDER=openai：标准 OpenAI 兼容接口（需 key）
// AI_PROVIDER=fc：自建函数计算网关，POST {model,messages,...} → {reply}，无需 key
const AI = {
  provider: process.env.AI_PROVIDER || 'openai',
  key: process.env.AI_API_KEY || process.env.DEEPSEEK_API_KEY || '',
  base: (process.env.AI_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''),
  model: process.env.AI_MODEL || 'deepseek-chat',
  fast: process.env.AI_MODEL_FAST || process.env.AI_MODEL || 'deepseek-chat',
  deep: process.env.AI_MODEL_DEEP || process.env.AI_MODEL || 'deepseek-chat', // 使命卡、周复盘：低频高价值，可换更强的模型
};
const aiReady = () => AI.provider === 'fc' ? !!process.env.AI_BASE_URL : (!!AI.key && !/^sk-x+$|填|your/i.test(AI.key));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 2e6) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

async function chat({ messages, json = false, temperature = 0.8, max_tokens = 1200, tier }) {
  const model = tier === 'fast' ? AI.fast : tier === 'deep' ? AI.deep : AI.model;
  if (AI.provider === 'fc') {
    const t0 = Date.now();
    const r = await fetch(AI.base + '/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, temperature, max_tokens }),
      signal: AbortSignal.timeout(90000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.reply !== 'string') throw new Error(`上游 ${r.status}: ${j.err || j.Message || '无 reply'}`);
    console.log(`[ai] ${j.usedModel} ${Date.now() - t0}ms ${j.usage?.total_tokens ?? '?'}tok`);
    return json ? { content: j.reply, data: parseJsonLoose(j.reply) } : { content: j.reply };
  }
  const r = await fetch(AI.base + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + AI.key },
    body: JSON.stringify({
      model, messages, temperature, max_tokens,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
    signal: AbortSignal.timeout(90000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`上游 ${r.status}: ${text.slice(0, 300)}`);
  const content = JSON.parse(text).choices?.[0]?.message?.content || '';
  if (!json) return { content };
  return { content, data: parseJsonLoose(content) };
}

// 容错解析：去掉 ```json 包裹，截取第一个 { 到最后一个 }
function parseJsonLoose(s) {
  const t = s.replace(/```(?:json)?/g, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('模型没有返回 JSON');
  return JSON.parse(t.slice(a, b + 1));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/status') {
      return send(res, 200, { ai: aiReady(), model: aiReady() ? AI.model : null });
    }
    if (url.pathname === '/api/chat' && req.method === 'POST') {
      if (!aiReady()) return send(res, 503, { error: 'AI 未配置：在 .env 里填 AI_API_KEY' });
      const body = await readBody(req);
      if (!Array.isArray(body.messages)) return send(res, 400, { error: 'messages 缺失' });
      const out = await chat(body);
      return send(res, 200, out);
    }
    // 静态文件
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const file = path.normalize(path.join(PUB, p));
    if (!file.startsWith(PUB)) return send(res, 403, 'forbidden', 'text/plain');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'not found', 'text/plain');
      send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
    });
  } catch (e) {
    console.error('[error]', e.message);
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`心之所向 已启动: http://localhost:${PORT}`);
  console.log(aiReady() ? `AI 已连接: ${AI.model} @ ${AI.base}` : 'AI 未配置，使用离线模板模式（在 .env 填 AI_API_KEY 后重启）');
});

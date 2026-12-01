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
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/\s+#.*$/, '').trim().replace(/^["']|["']$/g, '');
  }
}
loadEnv();

// 部署（Render 等）：只需设置环境变量 API_URL = 函数计算网关地址，其余全用默认值
// AI_PROVIDER=fc：自建函数计算网关，POST {model,messages,...} → {reply}，无需 key（设置了 API_URL 时的默认）
// AI_PROVIDER=openai：标准 OpenAI 兼容接口（需 AI_API_KEY）
// 容错：允许不带 https://、带引号或首尾空格
const GATEWAY = (() => {
  let u = String(process.env.API_URL || '').trim().replace(/^["']|["']$/g, '').trim();
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u;
})();
const PROVIDER = process.env.AI_PROVIDER || (GATEWAY ? 'fc' : 'openai');
const DEF = PROVIDER === 'fc'
  ? { model: 'qwen4-max', fast: 'qwen-plus', deep: 'qwen4-max' }
  : { model: 'deepseek-chat', fast: 'deepseek-chat', deep: 'deepseek-chat' };
const AI = {
  provider: PROVIDER,
  key: process.env.AI_API_KEY || process.env.DEEPSEEK_API_KEY || '',
  base: (GATEWAY || process.env.AI_BASE_URL || (PROVIDER === 'fc' ? '' : 'https://api.deepseek.com')).replace(/\/$/, ''),
  model: process.env.AI_MODEL || DEF.model,                         // 拆解、每日任务、教练对话
  fast: process.env.AI_MODEL_FAST || DEF.fast,                       // 判断要不要追问：要快
  deep: process.env.AI_MODEL_DEEP || process.env.AI_MODEL || DEF.deep, // 使命卡、周复盘：要准
};
const aiReady = () => AI.provider === 'fc' ? /^https?:\/\/[^/\s]+\.[^/\s]+/.test(AI.base) : (!!AI.key && !/^sk-x+$|填|your/i.test(AI.key));
// 没连上时给出原因（不暴露地址），方便在部署平台上排查
function aiReason() {
  if (aiReady()) return null;
  if (AI.provider === 'fc') return process.env.API_URL ? 'API_URL 格式不对（应为网关地址，如 https://xxx.fcapp.run）' : '没有设置环境变量 API_URL';
  return '没有设置 API_URL，也没有配置 AI_API_KEY';
}

// 简单限流：部署到公网后防止有人通过本服务刷网关额度（按 IP，内存计数）
const RATE = { windowMs: 10 * 60 * 1000, max: Number(process.env.RATE_LIMIT || 80) };
const hits = new Map();
// Render 前面有 Cloudflare：优先用它给的真实客户端 IP，否则所有人可能被当成同一个代理 IP
const IP_HEADERS = ['cf-connecting-ip', 'true-client-ip', 'x-forwarded-for'];
function clientIp(req) {
  for (const h of IP_HEADERS) if (req.headers[h]) return { ip: String(req.headers[h]).split(',')[0].trim(), from: h };
  return { ip: req.socket.remoteAddress || '', from: 'socket' };
}
function rateLimited(req) {
  const { ip } = clientIp(req);
  const now = Date.now(), h = hits.get(ip);
  if (!h || now - h.t > RATE.windowMs) { hits.set(ip, { t: now, n: 1 }); return false; }
  return ++h.n > RATE.max;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.t > RATE.windowMs) hits.delete(k); }, 60000).unref();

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
    req.on('data', c => { data += c; if (data.length > 3e5) req.destroy(); }); // 300KB 足够（对话只带最近 16 条）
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
      const { ip, from } = clientIp(req);
      const privateIp = /^(10\.|127\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1|::ffff:(10|127|192\.168)\.|fc|fd)/i.test(ip);
      return send(res, 200, {
        ai: aiReady(), model: aiReady() ? AI.model : null, ...(aiReady() ? {} : { reason: aiReason() }),
        limit: { per10min: RATE.max, ipFrom: from, ipIsPrivate: privateIp }, // 排查限流是否按真实用户计数（不返回 IP 本身）
      });
    }
    if (url.pathname === '/api/chat' && req.method === 'POST') {
      if (!aiReady()) return send(res, 503, { error: 'AI 未配置：设置环境变量 API_URL（或在 .env 里配置）' });
      if (rateLimited(req)) return send(res, 429, { error: '请求太频繁了，休息几分钟再来' });
      const body = await readBody(req);
      if (!Array.isArray(body.messages) || body.messages.length > 40) return send(res, 400, { error: 'messages 不合法' });
      // 客户端只能选档位，不能指定模型；参数夹在合理范围内
      const out = await chat({
        messages: body.messages.map(m => ({ role: ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user', content: String(m.content ?? '').slice(0, 20000) })),
        json: !!body.json,
        temperature: Math.min(1.2, Math.max(0, Number(body.temperature) || 0.8)),
        max_tokens: 1500,
        tier: ['fast', 'deep'].includes(body.tier) ? body.tier : undefined,
      });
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
  // 不打印网关完整地址（日志可能被别人看到）
  console.log(aiReady()
    ? `AI 已连接 [${AI.provider}] ${new URL(AI.base).host.replace(/^(.{6}).*(.{12})$/, '$1…$2')}  日常=${AI.model} 快速=${AI.fast} 深度=${AI.deep}`
    : `AI 未连接（${aiReason()}），使用离线模板模式`);
});

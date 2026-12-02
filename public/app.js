// 心之所向 —— 主程序（纯前端，数据存 localStorage）
(() => {
const C = window.CONTENT;
const KEY = 'xinzhi.v1';
const $ = s => document.querySelector(s);
const app = $('#app');

/* ---------- 数据 ---------- */
const defaults = () => ({
  answers: {}, qi: 0, profile: null, plan: null, days: {}, reviews: {}, chat: [], notified: {},
  settings: { style: 'gentle', morning: '08:00', evening: '21:30', notify: false, fullscreen: true },
});
let S = load();
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY) || '{}'); const s = Object.assign(defaults(), d); s.settings = Object.assign(defaults().settings, d.settings); return s; }
  catch { return defaults(); }
}
let saveT;
function save(now) { clearTimeout(saveT); const w = () => localStorage.setItem(KEY, JSON.stringify(S)); now ? w() : (saveT = setTimeout(w, 250)); }

/* ---------- 工具 ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dkey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = (d = new Date()) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); };
const weekKey = d => dkey(monday(d));
const weekDays = wk => Array.from({ length: 7 }, (_, i) => dkey(addDays(parseKey(wk), i)));
const WD = ['一', '二', '三', '四', '五', '六', '日'];
const clauses = s => String(s || '').split(/[，。；！？,.;!?\n、]+/).map(x => x.trim()).filter(Boolean);
const short = (s, n = 14) => { const c = clauses(s)[0] || ''; return c.length > n ? c.slice(0, n) + '…' : c; };
const ans = id => (S.answers[id] ||= { a: '', f: '', fa: '', judged: false });

function toast(msg, ms = 2400) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), ms); }
function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="sheet">${html}</div>`; m.hidden = false; }
function closeModal() { $('#modal').hidden = true; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.dataset.act === 'close') closeModal(); });

/* ---------- AI ---------- */
let AI_ON = false, AI_REASON = '';
fetch('/api/status').then(r => r.json()).then(j => { AI_ON = !!j.ai; AI_REASON = j.reason || ''; if (location.hash === '#me') render(); }).catch(() => {});
async function ai(messages, { json = true, temperature = 0.8, tier } = {}) {
  if (!AI_ON) throw new Error('offline');
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, json, temperature, tier }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'AI 请求失败');
  return json ? j.data : j.content;
}
const stylePrompt = () => C.coachStyles[S.settings.style].prompt;
const offlineNote = e => { if (e && e.message !== 'offline') { console.warn(e); toast(/频繁/.test(e.message) ? e.message + '，先用离线模板' : 'AI 暂时连不上，先用离线模板', 3000); } };

/* ---------- 语音输入 ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const inWeChat = /MicroMessenger/i.test(navigator.userAgent);
let rec = null;
function stopVoice() { if (rec) { try { rec.stop(); } catch {} rec = null; } document.querySelectorAll('.mic.on').forEach(b => b.classList.remove('on')); }
function toggleVoice(btn) {
  if (rec) { stopVoice(); return; }
  const ta = document.getElementById(btn.dataset.voice);
  if (!SR || inWeChat) return voiceHelp(inWeChat ? 'wechat' : 'unsupported');
  const r = new SR(); rec = r;
  r.lang = 'zh-CN'; r.continuous = true; r.interimResults = true;
  const base = ta.value ? ta.value.replace(/\s*$/, '') + (/[。！？\n]$/.test(ta.value.trim()) ? '' : '，') : '';
  let finalText = '';
  r.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const x = e.results[i]; x.isFinal ? (finalText += x[0].transcript) : (interim += x[0].transcript);
    }
    ta.value = base + finalText + interim;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  r.onerror = e => { if (e.error !== 'aborted') voiceHelp(e.error); };
  r.onend = () => { if (rec === r) rec = null; btn.classList.remove('on'); };
  try { r.start(); btn.classList.add('on'); toast('在听…再点一次停止', 1600); } catch (e) { rec = null; voiceHelp('unsupported'); }
}
function voiceHelp(kind) {
  stopVoice();
  const why = {
    wechat: '微信内置浏览器不支持网页语音识别。',
    unsupported: '这个浏览器不支持网页语音识别。',
    network: '浏览器的语音识别服务连不上（Chrome 的识别走谷歌服务器，国内网络通常用不了）。',
    'not-allowed': '麦克风权限被拒绝了，可以在浏览器地址栏左侧重新允许。',
    'service-not-allowed': '麦克风权限被拒绝了，可以在浏览器地址栏左侧重新允许。',
    'no-speech': '没有听到声音，靠近一点再试试。',
    'audio-capture': '没有检测到麦克风。',
  }[kind] || '语音识别出了点问题。';
  modal(`<h3>语音输入</h3><p class="muted">${why}</p>
    <p><b>最稳的办法：用手机输入法自带的语音键</b></p>
    <ol class="small muted"><li>点一下输入框，弹出键盘</li><li>点键盘上的麦克风（微信输入法、搜狗、讯飞、iOS 键盘都有）</li><li>说完自动转成文字，识别效果通常比网页还好</li></ol>
    <button class="btn primary block" data-act="close">知道了</button>`);
}
const AVA = '<span class="ava" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 15a5 5 0 0 1 10 0M12 5v2M5.2 8.2l1.4 1.4M18.8 8.2l-1.4 1.4M3 15h2M19 15h2M4 19h16"/></svg></span>';
const coachSays = (html, who = '') => `<div class="coach-line">${AVA}<div style="flex:1">${who ? `<span class="who">${who}</span>` : ''}${html}</div></div>`;
const micBtn = id => `<button class="mic" data-voice="${id}" title="语音输入" aria-label="语音输入"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>`;

/* ---------- 全屏（竖屏） ----------
 * 经验：全屏只能在用户点击里触发；安卓 Chrome/Edge/微信安卓(XWeb) 支持，iPhone 不支持元素全屏
 * （iPhone 上改为提示"添加到主屏幕"，manifest 里 display=fullscreen）。
 * 能锁方向的浏览器顺手锁竖屏；锁不了无所谓，本页面竖屏布局在横屏下也能正常用。 */
const docEl = document.documentElement;
const canFS = !!(docEl.requestFullscreen || docEl.webkitRequestFullscreen);
const isTouch = matchMedia('(pointer: coarse)').matches; // 主指针是手指 → 手机/平板（触屏笔记本不算）
const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone;
const isFS = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function enterFS() {
  if (!canFS || isFS() || isStandalone) return;
  try {
    const p = (docEl.requestFullscreen || docEl.webkitRequestFullscreen).call(docEl, { navigationUI: 'hide' });
    Promise.resolve(p).then(() => screen.orientation?.lock?.('portrait').catch(() => {})).catch(() => {});
  } catch {}
}
function fsHint() {
  if (isStandalone) return '已从主屏幕打开，本身就是全屏';
  if (isIOS) return 'iPhone 不支持网页全屏：用 Safari「分享 → 添加到主屏幕」，从桌面图标打开即全屏';
  if (!canFS) return '这个浏览器不支持全屏';
  return '手机上点任意按钮自动全屏，被返回手势退出后再点一下就回来';
}
function exitFS() { if (isFS()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); }
// 手机上开启"全屏模式"时：点任何按钮（不含输入框）都会进入/恢复全屏——被返回手势退出后，下一次点击自动回来
document.addEventListener('click', e => {
  if (!S.settings.fullscreen || !isTouch || isFS()) return;
  if (e.target.closest('[data-act="fullscreen"]')) return;
  if (e.target.closest('button, a, [data-go], [data-act], .banner')) enterFS();
}, true);

/* ---------- 路由 ---------- */
const TABS = ['today', 'coach', 'review', 'me'];
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; // 刷新后从顶部开始
function go(v) { if (location.hash === '#' + v) render(); else location.hash = v; }
window.addEventListener('hashchange', render);
let timerI;
function render() {
  stopVoice(); clearInterval(timerI);
  let v = location.hash.slice(1);
  if (!views[v]) v = S.profile ? 'today' : 'home';
  if (TABS.includes(v) && !S.profile) v = 'home';
  const tab = TABS.includes(v) || v === 'plan';
  $('#tabbar').hidden = !tab;
  app.classList.toggle('no-tab', !tab);
  document.querySelectorAll('#tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === v));
  views[v]();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#tabbar a').forEach(a => a.onclick = () => go(a.dataset.tab));

/* ---------- 视图 ---------- */
const views = {};

// 首页
views.home = () => {
  const n = Object.values(S.answers).filter(x => x.a.trim()).length;
  app.innerHTML = `<div class="hero">
    <svg class="sun" viewBox="0 0 120 72" aria-hidden="true">
      <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6b48f"/><stop offset="1" stop-color="#e98a62"/></linearGradient>
        <clipPath id="above"><rect width="120" height="52"/></clipPath></defs>
      <circle cx="60" cy="52" r="24" fill="url(#sg)" clip-path="url(#above)"/>
      <g stroke="#ecaa86" stroke-width="2.5" stroke-linecap="round"><path d="M60 8v9M28 20l6 6M92 20l-6 6M14 44h9M97 44h9"/></g>
      <path d="M8 52h104" stroke="#e7d8c6" stroke-width="2" stroke-linecap="round"/>
      <path d="M30 60h60M46 67h28" stroke="#efe4d6" stroke-width="2" stroke-linecap="round"/>
    </svg>
    <div class="eyebrow">心之所向 · 自我探索与成长</div>
    <h1>你是谁？<br>你为何而来？</h1>
    <p class="muted">先用 10 个问题认识自己，再由 AI 教练陪你，把使命拆成每一天能做的小事。</p>
  </div>
  <ul class="steps">
    <li><b class="n">一</b><div><div class="t">了解自己</div><div class="muted small">10 个问题，生成你的使命卡</div></div></li>
    <li><b class="n">二</b><div><div class="t">拆解使命</div><div class="muted small">年度方向 → 季度里程碑 → 本周重点</div></div></li>
    <li><b class="n">三</b><div><div class="t">每日同行</div><div class="muted small">每天 1~3 件小事，晚上一句话，每周日复盘</div></div></li>
  </ul>
  <div class="tips">建议拿出纸和笔，或者直接用语音。<br>不要用理性分析太久，第一反应往往更有价值。大约需要 20 分钟，可以随时离开，进度会自动保存。</div>
  ${isIOS && !isStandalone ? '<p class="faint">iPhone 想全屏：Safari 底部「分享 → 添加到主屏幕」，从桌面图标打开。</p>' : ''}
  ${S.profile ? `<button class="btn primary block" data-go="today">回到今天</button>`
    : `<button class="btn primary block" data-act="start">${n ? `继续第 ${Math.min(S.qi + 1, 10)} 题` : '开始探索'}</button>`}
  ${n && !S.profile ? `<button class="btn ghost block" data-act="restart" style="margin-top:8px">从头再来</button>` : ''}`;
};

// 测评
views.quiz = () => {
  if (S.qi >= C.questions.length) return go('synth');
  const q = C.questions[S.qi], A = ans(q.id), dim = C.dims[q.dim];
  const seg = C.questions.map((x, i) => `<i class="${i < S.qi ? 'done' : i === S.qi ? 'cur' : ''}" style="--c:${C.dims[x.dim].color}"></i>`).join('');
  app.innerHTML = `
  <div class="row between"><button class="btn ghost sm" data-go="home">← 首页</button><span class="faint">自动保存</span></div>
  <div class="progress">${seg}</div>
  <div class="qhead"><div class="qnum">${pad(q.id)}<small>/ 10</small></div><span class="dimtag" style="--c:${dim.color}">${dim.name}</span></div>
  <h2 class="qtext">${esc(q.q)}</h2>
  <p class="hint">${esc(q.hint)}</p>
  <div class="field"><textarea id="ans" placeholder="写下你的第一反应…">${esc(A.a)}</textarea>${micBtn('ans')}</div>
  <div class="timer" id="timer"></div>
  ${A.f ? `<div class="follow">${coachSays(`<div class="bubble">${esc(A.f)}</div>`, '教练想多听一点')}
    <div class="field short"><textarea id="fans" placeholder="再多说一点（可以不答）">${esc(A.fa)}</textarea>${micBtn('fans')}</div></div>` : ''}
  <div class="qnav">
    ${S.qi > 0 ? '<button class="btn" data-act="prev">上一题</button>' : ''}
    <button class="btn ghost" data-act="skip">跳过</button>
    <button class="btn primary" data-act="next">${S.qi === 9 && (A.f || A.judged) ? '完成，生成使命卡' : A.f ? '继续' : '下一题'}</button>
  </div>`;
  $('#ans').oninput = e => { A.a = e.target.value; save(); };
  if ($('#fans')) { $('#fans').oninput = e => { A.fa = e.target.value; save(); }; $('#fans').focus(); }
  const t0 = Date.now();
  timerI = setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000), el = $('#timer'); if (!el) return;
    if (s >= 180) { el.textContent = '第一反应已经足够了，可以继续了 ✓'; el.className = 'timer enough'; }
    else if (s >= 5) el.textContent = `已思考 ${Math.floor(s / 60)}:${pad(s % 60)}`;
  }, 1000);
};

async function quizNext(btn) {
  const q = C.questions[S.qi], A = ans(q.id);
  if (!A.a.trim()) { btn.classList.add('shake'); setTimeout(() => btn.classList.remove('shake'), 400); return toast('写一点点也好，或者点"跳过"'); }
  if (!A.judged) {
    btn.disabled = true; btn.textContent = '教练在读你的回答…';
    let f = '';
    try { const d = await ai(C.prompts.followUpJudge(q.q, A.a), { temperature: 0.5, tier: 'fast' }); f = d && d.need && d.question ? d.question : ''; }
    catch (e) { offlineNote(e); f = A.a.trim().length < 30 ? q.followUp : ''; }
    A.judged = true; A.f = f; save(true);
    if (f) return render();
  }
  S.qi++; save(true); render();
}

// 生成使命卡
views.synth = async () => {
  app.innerHTML = `<div class="synth"><div class="orbit"></div><h2>正在读你的十个回答</h2><div class="line" id="sline">找你反复提到的词…</div></div>`;
  const lines = ['找你反复提到的词…', '看你的成就感从哪里来…', '看什么让你愤怒，什么让你羡慕…', '把线索连起来…', '写下你的使命…'];
  let i = 0; timerI = setInterval(() => { const el = $('#sline'); if (el) el.textContent = lines[++i % lines.length]; }, 1800);
  const qa = C.questions.map(q => { const A = ans(q.id); return `【${q.id}. ${q.q}】\n${A.a || '（跳过）'}${A.f && A.fa ? `\n追问：${A.f}\n${A.fa}` : ''}`; }).join('\n\n');
  let p;
  try { p = await ai(C.prompts.synthesize(qa), { temperature: 0.7, tier: 'deep' }); if (!p || !p.mission) throw new Error('结果不完整'); p.offline = false; }
  catch (e) { offlineNote(e); p = offlineProfile(); await new Promise(r => setTimeout(r, 2200)); }
  p.generatedAt = dkey();
  S.profile = p; S.dirtyAnswers = []; save(true);
  go('card');
};
function offlineProfile() {
  const a = id => { const A = ans(id); return [A.a, A.fa].filter(Boolean).join('，'); };
  return {
    offline: true,
    mission: `把「${short(a(5), 16) || '一件事'}」做到极致，帮助${short(a(9).replace(/^\s*(我想|我希望|希望)?(帮助|帮)/, ''), 18) || '身边的人'}`,
    talents: clauses(a(1)).slice(0, 3).map(s => s.length > 10 ? s.slice(0, 10) + '…' : s),
    talentNotes: [],
    values: [],
    serve: short(a(9), 40),
    keywords: [],
    quotes: [
      ['热爱', short(a(2), 40)], ['在意', short(a(3), 40)], ['羡慕', short(a(4), 40)],
      ['想被记住', short(a(6), 40)], ['不愿遗憾', short(a(10), 40)],
    ].filter(x => x[1]),
    insight: '这是离线模板整理的版本：把你自己的原话放在了一起。接入 AI 后，可以重新生成提炼后的使命宣言、天赋与价值观。',
    blindSpot: '',
  };
}

function cardHTML(p) {
  const talents = (p.talents || []).map((t, i) => `<div class="talent"><b>${esc(t)}</b>${p.talentNotes?.[i] ? `<span>${esc(p.talentNotes[i])}</span>` : ''}</div>`).join('');
  return `<div class="mcard">
    <div class="mc-label">我 的 使 命</div>
    <div class="mc-mission">${esc(p.mission)}</div>
    ${talents ? `<div class="mc-sec"><h4>天赋</h4>${talents}</div>` : ''}
    ${p.values?.length ? `<div class="mc-sec"><h4>价值观</h4><div class="chips">${p.values.map(v => `<span class="chip solid">${esc(v)}</span>`).join('')}</div></div>` : ''}
    ${p.serve ? `<div class="mc-sec"><h4>我想帮助</h4><p style="margin:0">${esc(p.serve)}</p></div>` : ''}
    ${p.quotes?.length ? `<div class="mc-sec"><h4>你说过</h4>${p.quotes.map(([k, v]) => `<div class="quote"><b>${k}</b>　${esc(v)}</div>`).join('')}</div>` : ''}
    ${p.keywords?.length ? `<div class="mc-sec"><div class="chips">${p.keywords.map(k => `<span class="chip">#${esc(k)}</span>`).join('')}</div></div>` : ''}
    <div class="mc-sec"><h4>教练的解读</h4><p class="insight">${esc(p.insight)}</p>
    ${p.blindSpot ? `<div class="blind"><b>温和的提醒</b>　${esc(p.blindSpot)}</div>` : ''}</div>
  </div>`;
}

views.card = () => {
  if (!S.profile) return go('home');
  app.innerHTML = `<div class="eyebrow" style="margin-top:10px">第一步完成</div><h2>这是你的使命卡</h2>
  <p class="muted small">它不是标准答案，是一个起点。哪里不像你，都可以改。</p>
  ${cardHTML(S.profile)}
  <div class="stack">
    <button class="btn primary block" data-go="plan">下一步：让教练帮我拆解使命 →</button>
    <div class="row"><button class="btn" style="flex:1" data-act="saveimg">保存为图片</button><button class="btn" style="flex:1" data-go="answers">查看 / 修改回答</button></div>
    ${S.profile.offline && AI_ON ? '<button class="btn accent block" data-act="regen">用 AI 重新生成</button>' : ''}
    <button class="btn ghost block small" data-act="editcard">只改卡片上的文字</button>
  </div>`;
};

// 我的回答：查看全部 10 题，逐题修改，改完重新生成使命卡
let editingQ = null;
views.answers = () => {
  const dirty = S.dirtyAnswers || [];
  const list = C.questions.map(q => {
    const A = ans(q.id), dim = C.dims[q.dim], editing = editingQ === q.id, changed = dirty.includes(q.id);
    const body = editing ? `
      <div class="field short"><textarea id="ea" placeholder="写下你的回答…">${esc(A.a)}</textarea>${micBtn('ea')}</div>
      ${A.f ? `<div style="margin-top:12px">${coachSays(`<div class="bubble">${esc(A.f)}</div>`, '当时的追问')}</div>
        <div class="field short" style="margin-top:10px"><textarea id="efa" placeholder="可以不答">${esc(A.fa)}</textarea>${micBtn('efa')}</div>` : ''}
      <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn sm ghost" data-act="cancelq">取消</button><button class="btn sm primary" data-act="saveq" data-q="${q.id}">保存</button></div>`
      : `<p class="ans-text ${A.a.trim() ? '' : 'empty'}">${A.a.trim() ? esc(A.a) : '（这题跳过了，点「修改」补上）'}</p>
      ${A.f && A.fa ? `<div class="ans-follow"><span>追问 · ${esc(A.f)}</span>${esc(A.fa)}</div>` : ''}`;
    return `<div class="card qa ${editing ? 'editing' : ''}" id="qa${q.id}">
      <div class="row between" style="margin-bottom:8px"><div class="row" style="gap:8px"><span class="qa-num">${pad(q.id)}</span><span class="dimtag" style="--c:${dim.color}">${dim.name}</span>${changed ? '<span class="qa-changed">已修改</span>' : ''}</div>
        ${editing ? '' : `<button class="btn sm" data-act="editq" data-q="${q.id}">修改</button>`}</div>
      <div class="qa-q">${esc(q.q)}</div>${body}</div>`;
  }).join('');
  app.innerHTML = `<div class="row between" style="margin:4px 0 6px"><button class="btn ghost sm" data-act="back">← 返回</button></div>
  <h2>我的回答</h2>
  <p class="muted small">想改哪题就改哪题。改完点最下面，教练会根据新的回答重新写你的使命卡。</p>
  ${dirty.length ? `<div class="banner" data-act="regenfromanswers" style="margin-top:14px"><div><b>你改了 ${dirty.length} 题</b><div class="small">点这里，用新的回答重新生成使命卡</div></div><span>→</span></div>` : ''}
  <div style="margin-top:16px">${list}</div>
  <button class="btn ${dirty.length ? 'primary' : ''} block" data-act="regenfromanswers" style="margin-top:8px">根据回答重新生成使命卡</button>
  <p class="faint" style="text-align:center;margin-top:10px">会替换当前的使命卡（手动改过的文字也会被替换），任务和复盘记录都保留</p>`;
  if (editingQ) setTimeout(() => { // 等 render 的"回到顶部"之后再定位
    const ta = $('#ea'); if (!ta) return;
    $('#qa' + editingQ).scrollIntoView({ block: 'center' });
    ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length);
  }, 0);
};
function saveAnswer(id) {
  const A = ans(id), a = $('#ea').value.trim(), fa = $('#efa') ? $('#efa').value.trim() : A.fa;
  if (a !== A.a.trim() || fa !== (A.fa || '').trim()) {
    A.a = a; A.fa = fa; A.judged = true;
    S.dirtyAnswers = [...new Set([...(S.dirtyAnswers || []), id])];
    toast('改好了');
  }
  editingQ = null; save(true);
  const keepY = scrollY; render(); scrollTo(0, keepY);
}

// 编辑使命卡
function editCard() {
  const p = S.profile;
  modal(`<h3>改一改使命卡</h3>
    <p class="faint">使命宣言</p><textarea class="inp" id="e-m" rows="3">${esc(p.mission)}</textarea>
    <p class="faint" style="margin-top:10px">天赋（一行一个）</p><textarea class="inp" id="e-t" rows="3">${esc((p.talents || []).join('\n'))}</textarea>
    <p class="faint" style="margin-top:10px">价值观（一行一个）</p><textarea class="inp" id="e-v" rows="3">${esc((p.values || []).join('\n'))}</textarea>
    <p class="faint" style="margin-top:10px">我想帮助</p><textarea class="inp" id="e-s" rows="2">${esc(p.serve)}</textarea>
    <div class="row" style="margin-top:16px"><button class="btn" style="flex:1" data-act="close">取消</button><button class="btn primary" style="flex:1" data-act="savecard">保存</button></div>`);
}
const lines = v => v.split('\n').map(s => s.trim()).filter(Boolean);

// 使命卡导出图片（纯 canvas，不依赖第三方库）
// 层次：暖色背景 + 柔光 → 两层"叠纸" → 带阴影的主卡片 → 卡内分区（天赋三格、价值观标签、想帮助的人、教练的话）
function renderCardCanvas(p) {
  const W = 1080, cv = document.createElement('canvas'), ctx = cv.getContext('2d');
  const serif = '"Noto Serif SC","Noto Serif CJK SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif';
  const sans = '"PingFang SC","HarmonyOS Sans SC","MiSans","Microsoft YaHei","Noto Sans SC",sans-serif';
  const K = { ink: '#3d332c', ink2: '#7d7166', ink3: '#b3a798', accent: '#d0704b', accentSoft: '#fbeae0', sage: '#5f7f52', sageSoft: '#e8f0e1', cream: '#faf3ea', line: '#efe4d6' };
  const font = (w, s, f = sans) => { ctx.font = `${w} ${s}px ${f}`; };
  const lines = (text, maxW, max = 99) => {
    const out = []; let line = '';
    for (const ch of String(text || '')) {
      if (ch === '\n') { out.push(line); line = ''; continue; }
      if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ch; } else line += ch;
    }
    if (line) out.push(line);
    if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].slice(0, -1) + '…'; }
    return out;
  };
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
  const CX = 60, CW = W - 120, PX = CX + 64, PW = CW - 128;
  let cardTop = 0, cardBottom = 0;

  // 一次排版函数：draw=false 只量高度，draw=true 真正绘制
  const layout = draw => {
    ctx.textBaseline = 'top';
    let y = 64;
    // 顶部：小日出 + 品牌 + 日期
    if (draw) {
      const sx = CX + 34, sy = y + 40;
      const sg = ctx.createLinearGradient(0, sy - 22, 0, sy); sg.addColorStop(0, '#f6b48f'); sg.addColorStop(1, '#e98a62');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, 22, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = '#eba783'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      [[0, -34, 0, -44], [-26, -24, -33, -31], [26, -24, 33, -31]].forEach(([a, b, c, d]) => { ctx.beginPath(); ctx.moveTo(sx + a, sy + b); ctx.lineTo(sx + c, sy + d); ctx.stroke(); });
      ctx.beginPath(); ctx.moveTo(sx - 36, sy + 2); ctx.lineTo(sx + 36, sy + 2); ctx.strokeStyle = '#e2cdb8'; ctx.stroke();
      font(700, 34, serif); ctx.fillStyle = K.ink; ctx.fillText('心之所向', CX + 84, y + 16);
      font(400, 26); ctx.fillStyle = K.ink3; ctx.textAlign = 'right'; ctx.fillText(p.generatedAt || dkey(), CX + CW - 8, y + 22); ctx.textAlign = 'left';
    }
    y += 110;
    cardTop = y; y += 72;

    // 标签
    font(600, 28); const tag = '我 的 使 命', tw = ctx.measureText(tag).width + 48;
    if (draw) { rr(PX, y, tw, 54, 27); ctx.fillStyle = K.accentSoft; ctx.fill(); ctx.fillStyle = K.accent; ctx.fillText(tag, PX + 24, y + 13); }
    y += 54 + 40;

    // 使命宣言（大号衬线 + 淡色引号 + 色条）
    if (draw) { font(700, 220, serif); ctx.fillStyle = 'rgba(208,112,75,.12)'; ctx.textAlign = 'right'; ctx.fillText('”', PX + PW + 10, cardTop + 10); ctx.textAlign = 'left'; }
    font(700, 62, serif); ctx.fillStyle = K.ink;
    const ml = lines(p.mission, PW); ml.forEach((l, i) => draw && ctx.fillText(l, PX, y + i * 92)); y += ml.length * 92 + 22;
    if (draw) { const bg = ctx.createLinearGradient(PX, 0, PX + 110, 0); bg.addColorStop(0, K.accent); bg.addColorStop(1, '#f0b08f'); rr(PX, y, 110, 8, 4); ctx.fillStyle = bg; ctx.fill(); }
    y += 8 + 60;

    const title = t => { if (draw) { ctx.fillStyle = K.accent; ctx.beginPath(); ctx.arc(PX + 6, y + 16, 6, 0, Math.PI * 2); ctx.fill(); font(600, 27); ctx.fillStyle = K.ink2; ctx.fillText(t, PX + 24, y + 1); } y += 56; };

    // 天赋：三格卡片
    const ts = (p.talents || []).slice(0, 3);
    if (ts.length) {
      title('我的天赋');
      const gap = 20, n = ts.length, w = (PW - gap * (n - 1)) / n, ip = 24;
      const cells = ts.map((t, i) => { font(700, 34, serif); const nl = lines(t, w - ip * 2, 3); font(400, 23); const nt = lines(p.talentNotes?.[i] || '', w - ip * 2, 5); return { nl, nt }; });
      const h = Math.max(...cells.map(c => ip + 44 + 18 + c.nl.length * 46 + (c.nt.length ? 12 + c.nt.length * 35 : 0) + ip));
      cells.forEach((c, i) => {
        if (!draw) return;
        const x = PX + i * (w + gap);
        const cg = ctx.createLinearGradient(0, y, 0, y + h); cg.addColorStop(0, '#fdf6ee'); cg.addColorStop(1, '#f8ece0');
        rr(x, y, w, h, 24); ctx.fillStyle = cg; ctx.fill();
        ctx.fillStyle = K.accentSoft; ctx.beginPath(); ctx.arc(x + ip + 22, y + ip + 22, 22, 0, Math.PI * 2); ctx.fill();
        font(700, 22, serif); ctx.fillStyle = K.accent; ctx.textAlign = 'center'; ctx.fillText(pad(i + 1), x + ip + 22, y + ip + 10); ctx.textAlign = 'left';
        let yy = y + ip + 44 + 18;
        font(700, 34, serif); ctx.fillStyle = K.ink; c.nl.forEach(l => { ctx.fillText(l, x + ip, yy); yy += 46; });
        if (c.nt.length) { yy += 12; font(400, 23); ctx.fillStyle = K.ink2; c.nt.forEach(l => { ctx.fillText(l, x + ip, yy); yy += 35; }); }
      });
      y += h + 52;
    }

    // 价值观：绿色标签
    const chipsRow = (items, style) => {
      font(600, 30); let x = PX, rowH = 60;
      items.forEach(t => {
        const w = ctx.measureText(t).width + 52;
        if (x + w > PX + PW) { x = PX; y += rowH + 14; }
        if (draw) {
          rr(x, y, w, rowH, 30);
          if (style === 'solid') { ctx.fillStyle = K.sageSoft; ctx.fill(); ctx.fillStyle = K.sage; }
          else { ctx.strokeStyle = '#e6d6c4'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = K.ink2; }
          ctx.fillText(t, x + 26, y + 14);
        }
        x += w + 14;
      });
      y += rowH + 52;
    };
    if (p.values?.length) { title('我在乎'); chipsRow(p.values, 'solid'); }

    // 我想帮助：暖色底框 + 左侧色条
    if (p.serve) {
      title('我想帮助');
      font(500, 34, serif); const sl = lines(p.serve, PW - 80);
      const h = 36 * 2 + sl.length * 54;
      if (draw) {
        const g = ctx.createLinearGradient(PX, 0, PX + PW, 0); g.addColorStop(0, '#fcebe0'); g.addColorStop(1, '#fdf5ee');
        rr(PX, y, PW, h, 24); ctx.fillStyle = g; ctx.fill();
        rr(PX, y + 22, 7, h - 44, 4); ctx.fillStyle = K.accent; ctx.fill();
        ctx.fillStyle = K.ink; sl.forEach((l, i) => ctx.fillText(l, PX + 44, y + 36 + i * 54));
      }
      y += h + 52;
    }

    // 离线版：你说过
    if (p.quotes?.length) {
      title('你说过');
      p.quotes.slice(0, 4).forEach(([k, v]) => { font(400, 28); const ql = lines(`${k}｜${v}`, PW, 2); ql.forEach(l => { draw && (ctx.fillStyle = K.ink2, ctx.fillText(l, PX, y)); y += 44; }); y += 8; });
      y += 36;
    }

    // 关键词
    if (p.keywords?.length) { title('关键词'); chipsRow(p.keywords.map(k => '#' + k), 'line'); }

    // 教练的话
    if (p.insight && !p.offline) {
      title('教练的话');
      font(400, 28); const il = lines(p.insight, PW, 6);
      il.forEach((l, i) => { if (draw) { ctx.fillStyle = K.ink2; ctx.fillText(l, PX, y + i * 48); } }); y += il.length * 48 + 40;
    }

    // 卡片底部
    if (draw) { ctx.setLineDash([6, 10]); ctx.strokeStyle = K.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(PX, y); ctx.lineTo(PX + PW, y); ctx.stroke(); ctx.setLineDash([]); }
    y += 32;
    if (draw) { font(400, 24); ctx.fillStyle = K.ink3; ctx.fillText('10 个问题 · 认识自己', PX, y); ctx.textAlign = 'right'; ctx.fillText('心之所向 · 自我探索与成长', PX + PW, y); ctx.textAlign = 'left'; }
    y += 30 + 64;
    cardBottom = y;

    // 卡片下方的一句话
    y += 70;
    if (draw) { font(400, 28, serif); ctx.fillStyle = '#b39c86'; ctx.textAlign = 'center'; ctx.fillText('愿你走在心之所向的路上', W / 2, y); ctx.textAlign = 'left'; }
    y += 40 + 60;
    return y;
  };

  cv.width = W; cv.height = 10;
  const H = Math.ceil(layout(false));
  cv.height = H;
  const cardH = cardBottom - cardTop;

  // 背景：暖色渐变 + 两团柔光
  const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#fbefe4'); bg.addColorStop(1, '#f3e1d1');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = (x, y, r, c) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, c); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); };
  glow(W * 0.88, 120, 480, 'rgba(247,182,145,.45)');
  glow(W * 0.06, H * 0.78, 560, 'rgba(176,201,156,.22)');

  // 叠纸：两层错开的卡片，营造厚度
  ctx.save(); ctx.shadowColor = 'rgba(150,90,50,.10)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
  rr(CX + 44, cardTop + 40, CW - 88, cardH, 40); ctx.fillStyle = '#efd5c2'; ctx.fill();
  rr(CX + 22, cardTop + 20, CW - 44, cardH, 44); ctx.fillStyle = '#f7e4d6'; ctx.fill();
  ctx.restore();
  // 主卡片
  ctx.save(); ctx.shadowColor = 'rgba(150,90,50,.18)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24;
  rr(CX, cardTop, CW, cardH, 48); ctx.fillStyle = '#fffdf9'; ctx.fill();
  ctx.restore();
  // 卡片顶部一抹暖光
  ctx.save(); rr(CX, cardTop, CW, cardH, 48); ctx.clip();
  const tg = ctx.createRadialGradient(CX + CW - 120, cardTop + 40, 0, CX + CW - 120, cardTop + 40, 420); tg.addColorStop(0, 'rgba(251,222,203,.55)'); tg.addColorStop(1, 'rgba(255,253,249,0)');
  ctx.fillStyle = tg; ctx.fillRect(CX, cardTop, CW, 500);
  ctx.restore();

  layout(true);
  return cv;
}
function saveCardImage() {
  const url = renderCardCanvas(S.profile).toDataURL('image/png');
  const name = `我的使命卡_${dkey()}.png`;
  modal(`<h3>你的使命卡</h3>
    <img class="img-preview" src="${url}" alt="使命卡图片">
    <p class="faint" style="text-align:center;margin:-4px 0 14px">${isTouch ? '长按图片可以保存或发给朋友' : '右键图片也可以另存为'}</p>
    <div class="row"><button class="btn" style="flex:1" data-act="close">关闭</button><a class="btn primary" style="flex:1;text-decoration:none" href="${url}" download="${name}">下载图片</a></div>`);
}

// 拆解使命
views.plan = () => {
  if (!S.profile) return go('home');
  const p = S.plan || { directions: [], quarter: '', weekFocus: ['', '', ''] };
  const wf = [...(p.weekFocus || []), '', '', ''].slice(0, 3);
  app.innerHTML = `<div class="eyebrow" style="margin-top:10px">第二步</div><h2>把使命拆成脚下的路</h2>
  <div class="mission-strip">「${esc(S.profile.mission)}」</div>
  ${p.why ? `<div class="card tint small">${esc(p.why)}</div>` : ''}
  <div class="card">
    <h3>年度方向 <span class="faint">1~3 个，一行一个</span></h3>
    <textarea class="inp" id="p-d" rows="3" placeholder="例如：做出第一个作品">${esc((p.directions || []).join('\n'))}</textarea>
  </div>
  <div class="card">
    <h3>本季度里程碑 <span class="faint">可衡量</span></h3>
    <input class="inp" id="p-q" value="${esc(p.quarter)}" placeholder="例如：3 月底前完成 10 次用户访谈">
  </div>
  <div class="card">
    <h3>本周重点 <span class="faint">3 件，一周内能完成</span></h3>
    <div class="stack">${wf.map((f, i) => `<input class="inp" id="p-w${i}" value="${esc(f)}" placeholder="重点 ${i + 1}">`).join('')}</div>
  </div>
  <div class="stack">
    <button class="btn block" data-act="genplan">${S.plan ? '让教练重新建议' : '让教练给我建议'}</button>
    <button class="btn primary block" data-act="saveplan">保存，开始每日同行</button>
  </div>`;
};
async function genPlan(btn) {
  btn.disabled = true; btn.textContent = '教练在思考…';
  let p;
  try { p = await ai(C.prompts.plan({ mission: S.profile.mission, talents: S.profile.talents, values: S.profile.values, serve: S.profile.serve, insight: S.profile.insight })); if (!p?.weekFocus) throw new Error('结果不完整'); }
  catch (e) { offlineNote(e); p = offlinePlan(); }
  S.plan = { ...p, week: weekKey() }; save(true); render();
}
function offlinePlan() {
  const a = id => ans(id).a;
  return {
    directions: [short(a(5), 20) || '找到并开始我的那一件事'].filter(Boolean),
    quarter: `在「${short(a(5), 12) || '我的方向'}」上做出一个能给别人看的小成果`,
    weekFocus: [
      '把使命宣言写在每天能看到的地方，并讲给一个信任的人听',
      `花 3 小时深入「${short(a(2).replace(/^\s*(研究|学习|琢磨)/, ''), 12) || '我热爱的领域'}」，记下 3 个发现`,
      `找一位正在做「${short(a(8), 12) || '我想解决的问题'}」的人，读他的作品或约聊 20 分钟`,
    ],
    why: '离线模板：先让使命被看见、再靠近热爱、再连接同路人。接入 AI 后会更贴合你。',
  };
}
function savePlan() {
  const wf = [0, 1, 2].map(i => $('#p-w' + i).value.trim()).filter(Boolean);
  if (!wf.length) return toast('至少写一件本周重点');
  const old = S.plan || {};
  S.plan = { ...old, directions: lines($('#p-d').value), quarter: $('#p-q').value.trim(), weekFocus: wf, week: old.week || weekKey() };
  const d = S.days[dkey()]; if (d && !d.tasks.some(t => t.done)) d.generated = false; // 重点改了，今天的任务重排
  save(true); go('today');
}

// 今日
const dayOf = k => (S.days[k] ||= { tasks: [], reflection: '', energy: 0, note: '', generated: false });
let generating = false;
views.today = () => {
  if (!S.plan) return go('plan');
  const k = dkey(), d = dayOf(k), now = new Date(), wk = weekKey();
  const wdays = weekDays(wk);
  const strip = wdays.map((x, i) => {
    const dd = S.days[x], t = dd?.tasks || [], done = t.filter(z => z.done).length;
    const cls = !t.length ? '' : done === t.length ? 'full' : done ? 'half' : '';
    return `<div class="${x === k ? 'today' : ''}">${WD[i]}<i class="${cls}"></i></div>`;
  }).join('');
  const rvWk = reviewWeek();
  const showReview = !S.reviews[rvWk]?.summary && (now.getDay() === 0 || rvWk !== wk) && hasData(rvWk);
  const hour = now.getHours();
  const [hi, sub] = hour < 5 ? ['夜深了', '早点休息，明天再继续也没关系'] : hour < 11 ? ['早上好', '新的一天，慢慢来'] : hour < 14 ? ['中午好', '记得好好吃饭'] : hour < 18 ? ['下午好', '累了就歇一会儿'] : ['晚上好', '今天辛苦了'];
  app.innerHTML = `
  <div class="top"><div><div class="date">${now.getMonth() + 1}月${now.getDate()}日 · 周${WD[(now.getDay() + 6) % 7]}</div><h2 style="margin:4px 0 0">${hi}</h2><div class="greet-sub">${sub}</div></div>
    <button class="btn sm" data-go="plan">本周重点</button></div>
  <div class="mission-strip"><small>我的使命</small>${esc(S.profile.mission)}</div>
  ${showReview ? `<div class="banner" data-go="review"><div><b>该做周复盘了</b><div class="small" style="opacity:.75">10 分钟，看看这周离使命近了多少</div></div><span>→</span></div>` : ''}
  <div class="week">${strip}</div>
  <div class="card">
    ${d.note ? `<div class="note-line">${coachSays(`<p class="note">${esc(d.note)}</p>`)}</div>` : ''}
    <div class="row between"><h3 style="margin:0">今日任务</h3>${d.generated ? '<button class="btn ghost sm" data-act="regentasks">换一批</button>' : ''}</div>
    <div id="tasks">${d.generated ? tasksHTML(d) : '<div class="skeleton"></div><div class="skeleton" style="width:70%"></div>'}</div>
    <div class="addtask"><input id="newtask" placeholder="自己加一件…"><button class="btn sm" data-act="addtask">添加</button></div>
  </div>
  <div class="card">
    <h3>今晚一句话</h3>
    <p class="faint" style="margin:-4px 0 8px">今天哪个瞬间让你有能量？或者，哪里卡住了？</p>
    <div class="field short"><textarea id="refl" placeholder="写一句就好">${esc(d.reflection)}</textarea>${micBtn('refl')}</div>
    <p class="faint" style="margin:12px 0 0">今天的能量</p>
    <div class="energy">${[1, 2, 3, 4, 5].map(n => `<button data-energy="${n}" class="${d.energy === n ? 'on' : ''}">${['很低', '偏低', '一般', '不错', '满格'][n - 1]}</button>`).join('')}</div>
    <button class="btn primary block" data-act="savereflection">记下来</button>
  </div>
  <div class="focus-foot">本周重点<br>${(S.plan.weekFocus || []).map(esc).join('　·　')}</div>`;
  $('#refl').oninput = e => { d.reflection = e.target.value; save(); };
  $('#newtask').onkeydown = e => { if (e.key === 'Enter') addTask(); };
  if (!d.generated) genTasks();
};
const tasksHTML = d => d.tasks.length ? d.tasks.map((t, i) => `<div class="task ${t.done ? 'done' : ''}">
  <button class="check" data-toggle="${i}" aria-label="完成"><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></button>
  <div class="t-text">${esc(t.text)}</div><button class="t-del" data-del="${i}" aria-label="删除">×</button></div>`).join('')
  : '<p class="faint" style="margin:10px 0">今天还没有任务，自己加一件吧。</p>';
function recentDays(n = 5) {
  const out = [];
  for (let i = 1; i <= n; i++) { const k = dkey(addDays(new Date(), -i)), d = S.days[k]; if (d && (d.tasks.length || d.reflection)) out.push({ date: k, tasks: d.tasks.map(t => (t.done ? '✓ ' : '✗ ') + t.text), reflection: d.reflection, energy: d.energy || null }); }
  return out;
}
async function genTasks(force) {
  const k = dkey(), d = dayOf(k);
  if (generating) return; generating = true;
  let r;
  try {
    r = await ai(C.prompts.daily({ stylePrompt: stylePrompt(), data: { today: k, weekday: '周' + WD[(new Date().getDay() + 6) % 7], mission: S.profile.mission, quarter: S.plan.quarter, weekFocus: S.plan.weekFocus, recent: recentDays(), previousTasks: force ? d.tasks.map(t => t.text) : undefined } }));
    if (!r?.tasks?.length) throw new Error('结果不完整');
  } catch (e) { offlineNote(e); r = offlineTasks(force); }
  generating = false;
  const kept = force ? d.tasks.filter(t => t.done || t.custom) : [];
  d.tasks = [...kept, ...r.tasks.slice(0, 3).map(text => ({ text, done: false }))];
  d.note = r.note || ''; d.generated = true; save(true);
  if (location.hash === '#today' || location.hash === '') render();
}
function offlineTasks(shift) {
  const f = S.plan.weekFocus || [], day = (new Date().getDay() + 6) % 7 + (shift ? 1 : 0);
  const focus = f.length ? f[day % f.length] : '我的使命';
  const verbs = ['专注 25 分钟推进本周重点：%', '把这件事拆成 3 个更小的动作写在纸上，并做完第一个：%', '为这件事做一个让自己有点紧张的动作：%', '花 20 分钟整理这件事目前的进展：%'];
  const notes = ['走得慢没关系，别停下就好。', '今天只需要比昨天多一步。', `记得你写下的：「${short(ans(10).a, 20) || '不想留下遗憾'}」`, '先完成，再完美。'];
  return { tasks: [verbs[day % verbs.length].replace('%', focus), '睡前写下今天让你有能量的一个瞬间'], note: notes[day % notes.length] };
}
function addTask() {
  const el = $('#newtask'), v = el.value.trim(); if (!v) return;
  const d = dayOf(dkey()); d.tasks.push({ text: v, done: false, custom: true }); d.generated = true; save(true); render();
}

// 教练对话
views.coach = () => {
  const starters = ['我今天有点没动力', '帮我把本周重点再拆小一点', '我怀疑这个使命是不是真的适合我', '我有个新想法想聊聊'];
  const msgs = S.chat.length ? S.chat : [{ role: 'assistant', content: `我在。关于你的使命——「${S.profile.mission}」——今天想聊点什么？` }];
  app.innerHTML = `<div class="top"><div><div class="date">你的教练 · ${C.coachStyles[S.settings.style].name}</div><h2 style="margin:4px 0 0">聊聊吧</h2></div>${S.chat.length ? '<button class="btn ghost sm" data-act="clearchat">清空</button>' : ''}</div>
  ${S.chat.length ? '' : `<div class="starters">${starters.map(s => `<button data-starter="${esc(s)}">${esc(s)}</button>`).join('')}</div>`}
  <div class="chat" id="chat">${msgs.map(m => m.role === 'assistant' ? coachSays(`<div class="msg assistant">${esc(m.content)}</div>`) : `<div class="msg user">${esc(m.content)}</div>`).join('')}</div>
  <div class="composer"><textarea id="cin" rows="1" placeholder="说点什么…"></textarea>${micBtn('cin')}<button class="btn primary sm" data-act="send">发送</button></div>`;
  const cin = $('#cin');
  cin.oninput = () => { cin.style.height = 'auto'; cin.style.height = Math.min(cin.scrollHeight, 120) + 'px'; };
  cin.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendChat(); } };
  requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
};
function coachMemory() {
  const p = S.profile, pl = S.plan || {}, rv = Object.entries(S.reviews).filter(([, v]) => v.summary).sort().pop();
  return [`使命：${p.mission}`, p.talents?.length && `天赋：${p.talents.join('、')}`, p.values?.length && `价值观：${p.values.join('、')}`, p.serve && `想帮助：${p.serve}`,
    p.insight && `测评解读：${p.insight}`, `季度里程碑：${pl.quarter || '未定'}`, `本周重点：${(pl.weekFocus || []).join('；')}`,
    `今天的任务：${(S.days[dkey()]?.tasks || []).map(t => (t.done ? '✓' : '○') + t.text).join('；') || '无'}`,
    `最近几天：${JSON.stringify(recentDays(7))}`, rv && `上次周复盘：${rv[1].summary}`].filter(Boolean).join('\n');
}
async function sendChat(text) {
  const cin = $('#cin'); const v = (text || cin.value).trim(); if (!v) return;
  stopVoice();
  if (!S.chat.length) S.chat.push({ role: 'assistant', content: `我在。关于你的使命——「${S.profile.mission}」——今天想聊点什么？` });
  S.chat.push({ role: 'user', content: v }); save(true); render();
  const box = $('#chat'); box.insertAdjacentHTML('beforeend', coachSays('<div class="msg assistant typing" id="typing">正在想…</div>')); window.scrollTo(0, document.body.scrollHeight);
  let reply;
  try { reply = await ai([C.prompts.coachChat({ stylePrompt: stylePrompt(), memory: coachMemory() }), ...S.chat.slice(-16)], { json: false, temperature: 0.85 }); }
  catch (e) { offlineNote(e); reply = '（离线模式）我现在还没接上大模型，没法真正回应你。你可以先把想法写在今天的反思里；在 .env 填好 AI_API_KEY 并重启后，我就能陪你聊了。'; }
  S.chat.push({ role: 'assistant', content: reply }); S.chat = S.chat.slice(-60); save(true);
  if (location.hash === '#coach') render();
}

// 周复盘
function hasData(wk) { return weekDays(wk).some(k => S.days[k]?.tasks?.length || S.days[k]?.reflection); }
function reviewWeek() { // 周一、周二还没复盘上周 → 复盘上周
  const now = new Date(), cur = weekKey(), last = weekKey(addDays(now, -7));
  return ((now.getDay() + 6) % 7 <= 1 && !S.reviews[last]?.summary && hasData(last)) ? last : cur;
}
function weekStats(wk) {
  const ds = weekDays(wk).map(k => [k, S.days[k]]).filter(([, d]) => d);
  const tasks = ds.flatMap(([, d]) => d.tasks), done = tasks.filter(t => t.done).length;
  const en = ds.map(([, d]) => d.energy).filter(Boolean);
  return {
    days: ds.filter(([, d]) => d.tasks.some(t => t.done) || d.reflection).length, total: tasks.length, done,
    rate: tasks.length ? Math.round(done / tasks.length * 100) : 0,
    energy: en.length ? (en.reduce((a, b) => a + b, 0) / en.length).toFixed(1) : '–',
    refl: ds.filter(([, d]) => d.reflection).map(([k, d]) => ({ date: k, text: d.reflection, energy: d.energy })),
    log: ds.map(([k, d]) => ({ date: k, tasks: d.tasks.map(t => (t.done ? '✓ ' : '✗ ') + t.text), reflection: d.reflection, energy: d.energy || null })),
  };
}
views.review = () => {
  const wk = reviewWeek(), st = weekStats(wk), R = (S.reviews[wk] ||= { answers: ['', '', ''] });
  const end = addDays(parseKey(wk), 6);
  app.innerHTML = `<div class="top"><div><div class="date">${parseKey(wk).getMonth() + 1}/${parseKey(wk).getDate()} – ${end.getMonth() + 1}/${end.getDate()}${wk !== weekKey() ? ' · 上周' : ''}</div><h2 style="margin:4px 0 0">周复盘</h2></div></div>
  <div class="stats"><div class="stat"><b>${st.done}/${st.total}</b><span>任务完成</span></div><div class="stat"><b>${st.days}</b><span>行动天数</span></div><div class="stat"><b>${st.energy}</b><span>平均能量</span></div></div>
  ${st.refl.length ? `<div class="card"><h3>这周你写下的</h3>${st.refl.map(r => `<div class="refl"><em>周${WD[(parseKey(r.date).getDay() + 6) % 7]}</em>${esc(r.text)}</div>`).join('')}</div>` : ''}
  ${R.summary ? `<div class="card tint"><div class="eyebrow">教练的复盘</div><p>${esc(R.summary)}</p>${R.pattern ? `<p class="small"><b>发现的模式：</b>${esc(R.pattern)}</p>` : ''}</div>
    <div class="card"><h3>下周重点</h3>${(R.nextFocus || []).map((f, i) => `<div class="task"><span class="num">${i + 1}</span><div class="t-text">${esc(f)}</div></div>`).join('')}
    ${R.adopted ? '<p class="faint" style="margin:10px 0 0">✓ 已设为本周重点</p>' : '<button class="btn primary block" style="margin-top:12px" data-act="adopt">设为接下来一周的重点</button>'}</div>
    <button class="btn ghost block" data-act="redoreview">重新复盘</button>`
  : `<div class="card"><h3>三个问题</h3>${C.weeklyQuestions.map((q, i) => `<p class="small" style="margin:${i ? 16 : 0}px 0 6px"><b>${i + 1}.</b> ${esc(q)}</p>
      <div class="field short"><textarea id="rq${i}" placeholder="写下来，或者用语音">${esc(R.answers[i])}</textarea>${micBtn('rq' + i)}</div>`).join('')}</div>
    <button class="btn primary block" data-act="genreview">生成复盘</button>`}`;
  C.weeklyQuestions.forEach((_, i) => { const el = $('#rq' + i); if (el) el.oninput = e => { R.answers[i] = e.target.value; save(); }; });
};
async function genReview(btn) {
  const wk = reviewWeek(), R = S.reviews[wk], st = weekStats(wk);
  if (!R.answers.some(a => a.trim())) return toast('至少回答一个问题');
  btn.disabled = true; btn.textContent = '教练在看你这一周…';
  let r;
  try {
    r = await ai(C.prompts.weekly({ stylePrompt: stylePrompt(), data: { mission: S.profile.mission, quarter: S.plan?.quarter, weekFocus: S.plan?.weekFocus, stats: { done: st.done, total: st.total, activeDays: st.days, avgEnergy: st.energy }, log: st.log, answers: C.weeklyQuestions.map((q, i) => ({ q, a: R.answers[i] })) } }), { tier: 'deep' });
    if (!r?.summary) throw new Error('结果不完整');
  } catch (e) {
    offlineNote(e);
    const undone = (S.plan?.weekFocus || []).slice(0, 2);
    r = { summary: `这周你完成了 ${st.done} 件任务（共 ${st.total} 件），有 ${st.days} 天在行动，平均能量 ${st.energy}。${R.answers[0] ? `最让你有能量的是：「${short(R.answers[0], 30)}」——这条线索值得放大。` : ''}${R.answers[2] ? `你想调整的是：「${short(R.answers[2], 30)}」，下周就从这里开始。` : ''}`,
      pattern: '', nextFocus: [R.answers[2] ? short(R.answers[2], 30) : '保持每天至少完成一件小任务', ...undone].slice(0, 3) };
  }
  Object.assign(R, r, { adopted: false }); save(true); render();
}

// 我的 / 使命 & 设置
views.me = () => {
  const s = S.settings;
  app.innerHTML = `<div class="top"><div><div class="date">${S.profile.generatedAt || ''} 生成</div><h2 style="margin:4px 0 0">我的使命</h2></div></div>
  ${cardHTML(S.profile)}
  <div class="row" style="margin-bottom:8px"><button class="btn" style="flex:1;padding:12px 8px" data-act="saveimg">保存为图片</button><button class="btn" style="flex:1;padding:12px 8px" data-go="answers">查看 / 修改回答</button></div>
  <button class="btn ghost block small" data-act="editcard" style="margin-bottom:14px">只改卡片上的文字</button>
  <div class="card">
    <h3>教练与提醒</h3>
    <div class="set"><span>教练风格</span><div class="seg">${Object.entries(C.coachStyles).map(([k, v]) => `<button data-style="${k}" class="${s.style === k ? 'on' : ''}">${v.name}</button>`).join('')}</div></div>
    <div class="set"><span>早上发任务</span><input type="time" id="s-m" value="${s.morning}"></div>
    <div class="set"><span>晚上写反思</span><input type="time" id="s-e" value="${s.evening}"></div>
    <div class="set"><div><div>加到手机日历</div><div class="faint">每天两次 + 周日复盘，关掉网页也会响</div></div><button class="btn sm" data-act="ics">下载</button></div>
    <div class="set"><div><div>全屏模式</div><div class="faint">${fsHint()}</div></div><button class="switch ${s.fullscreen ? 'on' : ''}" data-act="fullscreen" aria-label="全屏模式" aria-pressed="${!!s.fullscreen}"></button></div>
    <div class="set"><div><div>网页通知</div><div class="faint">仅在网页开着时有效</div></div><button class="switch ${s.notify ? 'on' : ''}" data-act="notify" aria-label="网页通知" aria-pressed="${!!s.notify}"></button></div>
  </div>
  <div class="card">
    <h3>数据</h3>
    <div class="set"><span><span class="dot ${AI_ON ? 'on' : ''}"></span>AI ${AI_ON ? '已连接' : '未连接（离线模板）'}${AI_REASON ? `<div class="faint">${esc(AI_REASON)}</div>` : ''}</span></div>
    <div class="set"><span>导出 / 导入备份</span><div class="row"><button class="btn sm" data-act="export">导出</button><label class="btn sm">导入<input type="file" accept=".json" id="imp" hidden></label></div></div>
    <div class="set"><span>重新做测评</span><button class="btn sm" data-act="retake">重新开始</button></div>
    <div class="set"><span>清空所有数据</span><button class="btn sm danger" data-act="wipe">清空</button></div>
  </div>
  <p class="faint" style="text-align:center">数据只保存在这台设备的浏览器里</p>`;
  $('#s-m').onchange = e => { s.morning = e.target.value; save(true); };
  $('#s-e').onchange = e => { s.evening = e.target.value; save(true); };
  $('#imp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); if (!d.answers) throw 0; S = Object.assign(defaults(), d); save(true); toast('已导入'); render(); } catch { toast('文件格式不对'); }
  };
};

function downloadICS() {
  const s = S.settings, start = addDays(new Date(), 1), ds = dkey(start).replace(/-/g, '');
  const t = v => v.replace(':', '') + '00', url = location.origin;
  const ev = (uid, time, rule, title, desc, dayStr = ds) => ['BEGIN:VEVENT', `UID:${uid}-${ds}@xinzhi`, `DTSTAMP:${ds}T000000`, `DTSTART:${dayStr}T${t(time)}`, 'DURATION:PT15M', `RRULE:${rule}`, `SUMMARY:${title}`, `DESCRIPTION:${desc} ${url}`, 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'END:VALARM', 'END:VEVENT'];
  let sun = start; while (sun.getDay() !== 0) sun = addDays(sun, 1);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//xinzhi//CN', 'CALSCALE:GREGORIAN',
    ...ev('am', s.morning, 'FREQ=DAILY', '心之所向 · 看看今天的任务', '打开心之所向，看看教练给你的今日任务'),
    ...ev('pm', s.evening, 'FREQ=DAILY', '心之所向 · 今晚一句话', '打卡今天的任务，写一句话反思'),
    ...ev('wk', '20:00', 'FREQ=WEEKLY;BYDAY=SU', '心之所向 · 周复盘', '花 10 分钟，看看这周离使命近了多少', dkey(sun).replace(/-/g, '')),
    'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = '心之所向提醒.ics'; a.click();
  toast('下载后打开它，添加到日历');
}
async function toggleNotify() {
  const s = S.settings;
  if (s.notify) { s.notify = false; save(true); return render(); }
  if (!('Notification' in window)) return toast('这个浏览器不支持通知');
  const p = await Notification.requestPermission();
  if (p !== 'granted') return toast('没有获得通知权限');
  s.notify = true; save(true); render(); new Notification('心之所向', { body: '通知已开启，到点会提醒你' });
}
setInterval(() => {
  const s = S.settings; if (!s.notify || !S.profile || Notification.permission !== 'granted') return;
  const now = new Date(), hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`, k = dkey();
  const fire = (type, body) => { if (S.notified[k + type]) return; S.notified[k + type] = 1; save(true); new Notification('心之所向', { body }); };
  if (hm === s.morning) fire('am', '早上好，今天的任务准备好了');
  if (hm === s.evening) fire('pm', '今天怎么样？写一句话吧');
}, 30000);

/* ---------- 事件委托 ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act],[data-go],[data-voice],[data-toggle],[data-del],[data-energy],[data-style],[data-starter]');
  if (!el || el.closest('#modal') && !el.dataset.act) return;
  if (el.dataset.go) return go(el.dataset.go);
  if (el.dataset.voice) return toggleVoice(el);
  const d = S.days[dkey()];
  if (el.dataset.toggle) { const t = d.tasks[+el.dataset.toggle]; t.done = !t.done; save(true); $('#tasks').innerHTML = tasksHTML(d); if (t.done && d.tasks.every(x => x.done)) toast('今天的任务全部完成 ✓'); return; }
  if (el.dataset.del) { d.tasks.splice(+el.dataset.del, 1); save(true); $('#tasks').innerHTML = tasksHTML(d); return; }
  if (el.dataset.energy) { d.energy = +el.dataset.energy; save(true); document.querySelectorAll('[data-energy]').forEach(b => b.classList.toggle('on', b === el)); return; }
  if (el.dataset.style) { S.settings.style = el.dataset.style; save(true); return render(); }
  if (el.dataset.starter) return sendChat(el.dataset.starter);
  switch (el.dataset.act) {
    case 'start': return go('quiz');
    case 'restart': if (confirm('清空已写的回答，从第 1 题开始？')) { S.answers = {}; S.qi = 0; save(true); go('quiz'); } return;
    case 'next': return quizNext(el);
    case 'prev': S.qi = Math.max(0, S.qi - 1); save(true); return render();
    case 'skip': { const A = ans(C.questions[S.qi].id); A.judged = true; S.qi++; save(true); return render(); }
    case 'saveimg': return saveCardImage();
    case 'editcard': return editCard();
    case 'savecard': {
      Object.assign(S.profile, { mission: $('#e-m').value.trim() || S.profile.mission, talents: lines($('#e-t').value), values: lines($('#e-v').value), serve: $('#e-s').value.trim() });
      save(true); closeModal(); return render();
    }
    case 'regen': if (confirm('根据你的十个回答重新生成使命卡？')) go('synth'); return;
    case 'editq': editingQ = +el.dataset.q; return render();
    case 'cancelq': { const y = scrollY; editingQ = null; render(); scrollTo(0, y); return; }
    case 'saveq': return saveAnswer(+el.dataset.q);
    case 'regenfromanswers':
      if (editingQ) return toast('先保存正在修改的那一题');
      if (!AI_ON && !confirm('AI 现在没连上，只能用离线模板生成，要继续吗？')) return;
      if (confirm('用现在的回答重新生成使命卡？当前的使命卡会被替换。')) { editingQ = null; go('synth'); } return;
    case 'back': return history.length > 1 ? history.back() : go(S.profile ? 'me' : 'home');
    case 'genplan': return genPlan(el);
    case 'saveplan': return savePlan();
    case 'regentasks': { const dd = dayOf(dkey()); dd.generated = false; render(); return genTasks(true); }
    case 'addtask': return addTask();
    case 'savereflection': save(true); toast(d.reflection.trim() ? '记下了。明天见。' : '已保存'); return;
    case 'send': return sendChat();
    case 'clearchat': if (confirm('清空对话记录？')) { S.chat = []; save(true); render(); } return;
    case 'genreview': return genReview(el);
    case 'redoreview': { const R = S.reviews[reviewWeek()]; delete R.summary; delete R.nextFocus; delete R.pattern; save(true); return render(); }
    case 'adopt': {
      const R = S.reviews[reviewWeek()];
      S.plan.weekFocus = R.nextFocus.slice(0, 3); S.plan.week = weekKey(); R.adopted = true;
      const td = S.days[dkey()]; if (td && !td.tasks.some(t => t.done)) td.generated = false;
      save(true); toast('已设为本周重点'); return render();
    }
    case 'ics': return downloadICS();
    case 'notify': return toggleNotify();
    case 'fullscreen': {
      S.settings.fullscreen = !S.settings.fullscreen; save(true);
      S.settings.fullscreen ? enterFS() : exitFS();
      return render();
    }
    case 'export': { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' })); a.download = `心之所向备份_${dkey()}.json`; a.click(); return; }
    case 'retake': if (confirm('重新做 10 题测评？现在的使命卡会在新结果生成后被替换，任务记录保留。')) { S.answers = {}; S.qi = 0; save(true); go('quiz'); } return;
    case 'wipe': if (confirm('清空所有数据？这一步不能撤销，建议先导出备份。')) { localStorage.removeItem(KEY); S = defaults(); go('home'); } return;
  }
});

// 开发调试入口
window.__xz = { get state() { return S; }, set(s) { S = Object.assign(defaults(), s); save(true); render(); }, render };

render();
})();

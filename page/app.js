/* 页面只通过官方 bridge 保存设置；业务数据来自声明的本机 page.service。 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icons = {
    refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 11.5-1L20 9M4 15l2.5 3A7 7 0 0 0 18 17"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h6"/>',
    computer: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
    handoff: '<path d="M4 7h14m-4-4 4 4-4 4M20 17H6m4-4-4 4 4 4"/>',
    theme: '<path d="M20.5 13a8.5 8.5 0 0 1-9.5-9.5A8.5 8.5 0 1 0 20.5 13Z"/>',
    chart: '<path d="M4 4v16h16M7 14l4-5 4 3 5-7"/>',
  };
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.handoff}</svg>`;
  const levels = { low: '正常', watch: '留意', recommended: '建议交接', urgent: '立即交接' };
  const colors = { low: 'var(--green)', watch: 'var(--accent)', recommended: 'var(--amber)', urgent: 'var(--red)' };
  const views = [['overview', '总览'], ['sessions', '会话'], ['summaries', '汇总'], ['documents', '文档'], ['settings', '设置']];
  const names = { codex: 'Codex', claude: 'Claude Code', 'claude-code': 'Claude Code', dsh: 'DSH', orca: 'Orca', zcode: 'ZCode', opencode: 'OpenCode' };
  const client = name => names[String(name).toLowerCase()] || name || '未知客户端';
  const badge = level => `<span class="badge level-${esc(level)}"><i></i>${esc(levels[level] || level)}</span>`;
  const fmt = n => Number(n || 0).toLocaleString('zh-CN');
  const clock = t => new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const date = t => new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const ago = t => { const mins = Math.floor(Math.max(0, Date.now() - t) / 60000); return mins < 1 ? '刚刚' : mins < 60 ? `${mins} 分钟前` : mins < 1440 ? `${Math.floor(mins / 60)} 小时前` : `${Math.floor(mins / 1440)} 天前`; };
  const size = n => n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
  const empty = (title, text, glyph = 'handoff') => `<div class="empty">${icon(glyph)}<b>${esc(title)}</b><p>${esc(text)}</p></div>`;
  const app = { view: location.hash.slice(1) || 'overview', generation: 0, options: {}, catalog: null, host: parent !== window, overview: null,
    observers: [], level: '', query: '', busy: false, dirty: false, theme: 'light', sessionFeed: null };

  function showError(message = '') { $('error').hidden = !message; $('error').textContent = message; }
  function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(app.toastTimer); app.toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500); }
  async function api(path, body) {
    const response = await fetch(`api/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${window.__HANDOFF__.token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '连接暂时中断，请刷新重试');
    return result;
  }

  function setTheme(theme) {
    app.theme = theme.dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = app.theme;
    document.documentElement.style.colorScheme = theme.dark ? 'dark' : 'light only';
  }

  function bindLinks(root = $('content')) {
    root.querySelectorAll('[data-session]').forEach(button => { button.onclick = () => showSession(button.dataset.session); });
    root.querySelectorAll('[data-document]').forEach(button => { button.onclick = () => showDocument(button.dataset.document); });
    root.querySelectorAll('[data-goto]').forEach(button => { button.onclick = () => navigate(button.dataset.goto); });
  }

  function observe(sentinel, callback) {
    const ob = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) callback(); }, { root: sentinel.closest('dialog'), rootMargin: '120px' });
    ob.observe(sentinel); app.observers.push(ob); return ob;
  }

  // 每个列表保留已加载数量，实时刷新不会把读者弹回首批。
  function feed(container, loader, render, after = () => {}) {
    const generation = app.generation;
    let cursor = '', running = false, done = false, count = 0;
    const current = () => generation === app.generation && container.isConnected;
    const sentinel = document.createElement('div'); sentinel.className = 'sentinel'; sentinel.textContent = '正在读取…'; container.after(sentinel);
    const scrollRoot = sentinel.closest('dialog') || window;
    let checkTimer;
    const continueVisible = () => {
      clearTimeout(checkTimer);
      // 等布局和浏览器滚动锚定稳定后再读位置，弹窗与页面滚动共用这一条路径。
      checkTimer = setTimeout(() => {
        const rect = sentinel.getBoundingClientRect(), dialog = sentinel.closest('dialog');
        const bottom = dialog ? dialog.getBoundingClientRect().bottom : innerHeight;
        if (!done && current() && rect.height && rect.top < bottom + 120 && rect.bottom > 0) next();
      }, 80);
    };
    const status = total => {
      container.dataset.loaded = String(count);
      sentinel.textContent = done ? (count ? `已显示全部 ${fmt(count)} 项` : '') : `已显示 ${fmt(count)} / ${fmt(total)}，继续向下查看`;
    };
    const next = async () => {
      if (running || done || !current()) return;
      running = true;
      let completed = false;
      try {
        const result = await loader(cursor);
        if (!current()) return;
        container.insertAdjacentHTML('beforeend', result.items.map(render).join(''));
        count += result.items.length;
        cursor = result.nextCursor; done = cursor === null;
        status(result.total);
        after(result); bindLinks(container);
        completed = true;
      } catch (error) { if (current()) { sentinel.innerHTML = ''; sentinel.append(document.createTextNode(error.message + ' ')); const retry = document.createElement('button'); retry.textContent = '重试'; retry.onclick = next; sentinel.append(retry); } }
      finally { running = false; if (completed) continueVisible(); }
    };
    scrollRoot.addEventListener('scroll', continueVisible, { passive: true });
    app.observers.push({ disconnect: () => { clearTimeout(checkTimer); scrollRoot.removeEventListener('scroll', continueVisible); } });
    observe(sentinel, next); next();
    return { refresh: async () => {
      if (running || !current()) return;
      running = true;
      let completed = false;
      try {
        // 已展开多批后，从头读取同样数量并更新游标，避免旧游标重复或漏行。
        const target = Math.max(30, count), rows = [];
        let freshCursor = '', total = 0;
        do {
          const result = await loader(freshCursor);
          if (!current()) return;
          rows.push(...result.items); total = result.total; freshCursor = result.nextCursor;
        } while (freshCursor !== null && rows.length < target);
        cursor = freshCursor; done = cursor === null; count = rows.length;
        container.innerHTML = rows.map(render).join(''); status(total);
        after({ items: rows, total, nextCursor: cursor }); bindLinks(container);
        completed = true;
      } finally { running = false; if (completed) continueVisible(); }
    } };
  }

  function flow(data) {
    const agents = [...data.agents].sort((a, b) => b.count - a.count);
    const sources = agents.length > 5 ? [...agents.slice(0, 4), { name: `另外 ${agents.length - 4} 个客户端`, count: agents.slice(4).reduce((n, a) => n + a.count, 0) }] : agents;
    if (!sources.length) return `<div class="flow">${empty('等待会话接入', '带工具的受监测模型请求经过 Magpie 后，会出现在这里。', 'chart')}</div>`;
    const sourceMax = Math.max(1, ...sources.map(a => a.count));
    const outputMax = Math.max(1, ...Object.values(data.distribution));
    const wireWidth = (count, max) => count ? 2 + count / max * 16 : 1;
    const diagram = compact => {
      const cx = compact ? 180 : 317, cy = compact ? 132 : 104;
      const pathIn = y => compact ? `M98 ${y} C126 ${y},134 ${cy},156 ${cy}` : `M124 ${y} C212 ${y},226 ${cy},304 ${cy}`;
      const pathOut = y => compact ? `M204 ${cy} C226 ${cy},234 ${y},260 ${y}` : `M330 ${cy} C414 ${cy},435 ${y},510 ${y}`;
      const entries = sources.map((a, i) => {
        const y = 28 + i * ((compact ? 200 : 150) / Math.max(1, sources.length - 1));
        return `<text x="5" y="${y}">${esc(client(a.name))}</text><text class="sub" x="5" y="${y + 15}">${a.count} 个会话</text><path class="wire" stroke-width="${wireWidth(a.count, sourceMax)}" d="${pathIn(y + 2)}"/><path class="running" d="${pathIn(y + 2)}"/>`;
      }).join('');
      const exits = Object.keys(levels).map((l, i) => {
        const y = 26 + i * (compact ? 66 : 50), n = data.distribution[l];
        return `<g style="--flow-color:${colors[l]}"><path class="wire output" stroke-width="${wireWidth(n, outputMax)}" d="${pathOut(y)}"/>${n ? `<path class="running output" d="${pathOut(y)}"/>` : ''}<circle cx="${compact ? 274 : 528}" cy="${y}" r="3" style="fill:${colors[l]}"/><text x="${compact ? 284 : 540}" y="${y + 4}">${levels[l]}</text><text class="sub" x="${compact ? 284 : 540}" y="${y + 19}">${n} 个会话</text></g>`;
      }).join('');
      return `<svg class="flow-${compact ? 'narrow' : 'wide'}" viewBox="0 0 ${compact ? '360 260' : '640 210'}" role="img" aria-label="${esc(sources.map(a => client(a.name) + ' ' + a.count).join('，'))}，经 Magpie 流向四档压力">${entries}${exits}<circle cx="${cx}" cy="${cy}" r="24" fill="var(--card)" stroke="var(--line)"/><circle cx="${cx}" cy="${cy}" r="18" fill="var(--accent-soft)"/><g transform="translate(${cx - 11} ${cy - 11})" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${icons.handoff}</g><text x="${cx}" y="${cy + 41}" text-anchor="middle">Magpie</text></svg>`;
    };
    return `<div class="flow">${diagram(false)}${diagram(true)}<div class="flow-caption">客户端 → 本机网关 → 会话压力</div></div>`;
  }

  function distribution(data) {
    const sum = Object.values(data.distribution).reduce((a, b) => a + b, 0);
    return `<div class="distribution"><div class="distribution-bar" role="img" aria-label="活跃会话压力分布">${Object.keys(levels).map(l => `<i style="flex:${sum ? data.distribution[l] : 1};background:${sum ? colors[l] : 'var(--line)'}"></i>`).join('')}</div><div class="legend">${Object.keys(levels).map(l => `<span><i style="color:${colors[l]}"></i>${levels[l]} <b>${data.distribution[l]}</b></span>`).join('')}</div></div>`;
  }

  function numberUpdate(root) {
    root.querySelectorAll('[data-number]').forEach(el => {
      const target = Number(el.dataset.number), from = Number(el.dataset.previous ?? target);
      if (matchMedia('(prefers-reduced-motion:reduce)').matches || from === target) { el.textContent = fmt(target); return; }
      const start = performance.now(); const frame = now => { const f = Math.min(1, (now - start) / 350); el.textContent = fmt(Math.round(from + (target - from) * (1 - (1 - f) ** 3))); if (f < 1) requestAnimationFrame(frame); }; requestAnimationFrame(frame);
    });
  }

  async function overview(generation = app.generation) {
    const data = await api('overview'); const previous = app.overview; app.overview = data;
    if (generation !== app.generation || app.view !== 'overview') return;
    $('content').innerHTML = `<section class="card"><div class="card-head"><div><h2>本机会话</h2><p>持续观察请求数、轮数和上下文，为下一次接续留好交接。</p></div><span class="badge ${data.enabled ? 'level-low' : ''}"><i></i>${data.enabled ? '监测已开启' : '监测已暂停'}</span></div>
      <div class="hero-band"><div class="hero-stats"><div><div class="big-number" data-number="${data.stats.active}" data-previous="${previous?.stats.active ?? 0}">${fmt(data.stats.active)}</div><div class="number-unit">活跃会话</div></div><div class="secondary-stats"><div><b data-number="${data.stats.reminders}" data-previous="${previous?.stats.reminders ?? 0}">${fmt(data.stats.reminders)}</b><span>今日提醒</span></div><div><b data-number="${data.stats.handoffs}" data-previous="${previous?.stats.handoffs ?? 0}">${fmt(data.stats.handoffs)}</b><span>今日交接</span></div></div></div>${flow(data)}</div>${distribution(data)}</section>
      <div class="lower-grid"><section class="card"><div class="section-label"><h3>最近一次交接</h3><button class="link small" data-goto="documents">全部文档</button></div>${data.latestDocument ? `<div class="document-summary"><div class="document-mark">${icon('file')}</div><div class="meta"><button class="link" data-document="${esc(data.latestDocument.id)}">${esc(data.latestDocument.name)}</button><p>${date(data.latestDocument.updatedAt)} · ${size(data.latestDocument.size)}</p></div></div><p class="note">交接文档保留在原工作目录，打开即可查看全文。</p>` : empty('还没有交接文档', '模型写入交接目录后，这里会显示最新一份。', 'file')}</section>
      <section class="card"><div class="section-label"><h3>压力最高的会话</h3><button class="link small" data-goto="sessions">查看会话</button></div>${data.highest.length ? data.highest.map(s => `<div class="compact-row"><div><button class="link" data-session="${esc(s.key)}">${esc(s.title)}</button><p class="meta">${esc(client(s.agent))} · ${esc(s.model)} · ${fmt(s.steps)} 次请求</p></div>${badge(s.level)}</div>`).join('') : empty('会话状态良好', '受监测的会话开始后，这里会优先列出压力最高的几项。')}</section></div><p class="footer-note">活跃：最近 24 小时内有活动，且未忽略或标记接手的会话。</p>`;
    bindLinks(); numberUpdate($('content'));
  }

  function sessionRow(s) {
    const status = s.forcePending ? '待提醒' : ({ active: '监测中', muted: '已忽略', handled: '已接手' })[s.status] || '监测中';
    const pct = Math.round(s.ratio * 100);
    return `<div class="session-row" data-key="${esc(s.key)}"><div class="client" title="${esc(client(s.agent))}">${esc(client(s.agent))}</div><div class="session-info"><button class="name link" data-session="${esc(s.key)}" title="${esc(s.title)}">${esc(s.title)}</button><div class="model" title="${esc(s.modelId || s.model)}">${esc(s.model)}</div><div class="cwd" title="${esc(s.cwd)}">${esc(s.cwd || '未提供目录')}</div></div><div class="metric">${fmt(s.turns)}</div><div class="metric">${fmt(s.steps)}</div><div class="context-meter ${pct >= 85 ? 'high' : ''}"><span>${s.window ? `${pct}%` : '窗口未知'}</span><div class="bar"><i style="width:${Math.min(100, pct)}%"></i></div></div><div class="level-cell">${badge(s.level)}</div><div class="session-time" title="${date(s.updatedAt)}">${ago(s.updatedAt)}</div><div class="status ${esc(s.status)}">${status}</div><div class="actions"><button data-command="force" data-key="${esc(s.key)}">立即提醒</button>${s.status === 'active' ? `<button data-command="mute" data-key="${esc(s.key)}">忽略</button><button data-command="handled" data-key="${esc(s.key)}">已接手</button>` : `<button data-command="resume" data-key="${esc(s.key)}">恢复监测</button>`}</div></div>`;
  }

  function bindCommands(root) {
    root.querySelectorAll('[data-command]').forEach(button => { button.onclick = async () => {
      button.disabled = true;
      try {
        await api('command', { key: button.dataset.key, action: button.dataset.command });
        toast({ force: '已排队，下一次请求将收到一次紧急交接提醒', mute: '已忽略此会话，停止计数和提醒', handled: '已标记接手，停止计数和提醒', resume: '已恢复监测' }[button.dataset.command]);
        await refreshSessions();
      } catch (error) { toast(error.message); } finally { button.disabled = false; }
    }; });
  }

  function sessionsView() {
    $('content').innerHTML = `<div class="view-head"><div><h2>会话</h2><p>压力较高的会话排在前面，点标题查看曲线和交接记录。</p></div><input id="session-search" class="search" type="search" aria-label="查找会话" placeholder="查找标题、客户端或目录" value="${esc(app.query)}"></div><div class="filters" id="session-filters">${[['', '全部'], ...Object.entries(levels)].map(([l, text]) => `<button class="filter-chip" data-level="${l}" aria-pressed="${app.level === l}">${text}</button>`).join('')}</div><div class="list" style="margin-top:10px"><div class="session-header"><span>客户端</span><span>会话 / 模型 / 目录</span><span>轮数</span><span>请求</span><span>上下文</span><span>压力</span><span>最近活动</span><span>状态</span><span class="action-label"></span></div><div id="session-rows"></div></div>`;
    const query = app.query, level = app.level;
    const loader = cursor => api(`sessions?cursor=${cursor}&limit=30&q=${encodeURIComponent(query)}&level=${level}`);
    app.sessionFeed = feed($('session-rows'), loader, sessionRow, result => { bindCommands($('session-rows')); if (!result.total) $('session-rows').innerHTML = empty('没有符合条件的会话', app.query || app.level ? '试试其他筛选条件。' : '开启监测后，带工具的模型请求会自动出现在这里。'); });
    $('session-filters').querySelectorAll('button').forEach(button => { button.onclick = () => { app.level = button.dataset.level; render(); }; });
    $('session-search').oninput = event => { app.query = event.target.value; clearTimeout(app.searchTimer); app.searchTimer = setTimeout(() => { if (app.view === 'sessions') sessionsViewReload(); }, 300); };
  }

  function sessionsViewReload() {
    const focused = document.activeElement?.id === 'session-search', pos = $('session-search')?.selectionStart;
    app.generation++; app.observers.forEach(o => o.disconnect()); app.observers = []; sessionsView();
    if (focused) { $('session-search').focus({ preventScroll: true }); try { $('session-search').setSelectionRange(pos, pos); } catch { /* search 输入的光标由浏览器处理。 */ } }
  }

  async function refreshSessions() {
    if (app.view !== 'sessions' || !$('session-rows')) return;
    await app.sessionFeed?.refresh();
    $('live-text').textContent = '实时';
  }

  async function summariesView(generation = app.generation) {
    const result = await api('summaries');
    if (generation !== app.generation || app.view !== 'summaries') return;
    $('content').innerHTML = `<div class="view-head"><div><h2>汇总</h2><p>本机实时状态与其他机器的摘要，放在一起看。</p></div><button id="sync" ${result.configured ? '' : 'disabled'}>${icon('refresh')}<span>立即同步</span></button></div><div class="machine-list" id="machines"></div>${!result.configured ? `<p class="footer-note">尚未配置汇总传输。<button class="link" data-goto="settings">前往设置</button>，连接后可看到其他机器的只读摘要。</p>` : `<p class="footer-note">${result.lastSyncAt ? '最近同步于 ' + date(result.lastSyncAt) : '等待首次同步'} · 每分钟更新一次 · 只传计数摘要</p>`}`;
    const cards = result.machines;
    feed($('machines'), cursor => Promise.resolve({ items: cards.slice(Number(cursor), Number(cursor) + 12), total: cards.length, nextCursor: Number(cursor) + 12 < cards.length ? String(Number(cursor) + 12) : null }), machineCard);
    $('sync').style.display = 'inline-flex'; $('sync').style.alignItems = 'center'; $('sync').style.gap = '6px'; $('sync').querySelector('svg').style.width = '13px'; $('sync').querySelector('svg').style.height = '13px';
    $('sync').onclick = async () => { $('sync').disabled = true; try { await api('summaries/sync', {}); toast('摘要已同步'); await summariesView(); } catch (e) { toast(e.message); $('sync').disabled = false; } };
    bindLinks();
  }

  function machineCard(m) {
    const fresh = Date.now() - m.updatedAt < 5 * 60e3;
    return `<section class="card"><div class="card-head"><div class="machine-top">${icon('computer')}<h3>${esc(m.machine)}</h3><span class="badge ${m.local ? 'level-watch' : ''}">${m.local ? '本机' : '远程 · 只读'}</span></div><span class="small ${fresh ? 'fresh' : 'stale'}">${m.local ? '实时' : ago(m.updatedAt) + (fresh ? ' · 新鲜' : ' · 摘要已过期')}</span></div><div class="machine-stats">${[['active', '活跃会话'], ['reminders', '今日提醒'], ['handoffs', '今日交接']].map(([key, label]) => `<div><b>${fmt(m.stats[key])}</b><span>${label}</span></div>`).join('')}</div><div class="machine-bottom"><div class="highest">${m.highest.length ? `压力最高：${esc(client(m.highest[0].agent))} · ${esc(m.highest[0].model)} · ${fmt(m.highest[0].steps)} 次请求 ${badge(m.highest[0].level)}` : '暂无活跃会话'}</div><span>${date(m.updatedAt)}</span></div></section>`;
  }

  async function documentsView() {
    $('content').innerHTML = `<div class="view-head"><div><h2>交接文档</h2><p>来自本机会话工作目录的交接记录，点开查看全文。</p></div></div><div class="list" id="documents"></div>`;
    feed($('documents'), cursor => api(`documents?cursor=${cursor}&limit=30`), docRow, result => { if (!result.total) $('documents').innerHTML = empty('还没有交接文档', '模型在交接目录写入 Markdown 或文本文档后，会自动收录。', 'file'); });
  }

  const docRow = d => `<button class="doc-row" data-document="${esc(d.id)}">${icon('file')}<span><span class="title">${esc(d.name)}</span><span class="path" title="${esc(d.root)}">${esc(d.root)} · ${size(d.size)}</span></span><span class="when">${date(d.updatedAt)}</span>${icon('chevron')}</button>`;

  function chart(samples) {
    if (!samples.length) return empty('还没有压力采样', '下一次模型请求后，这里会开始绘制压力变化。', 'chart');
    const w = 700, h = 158, left = 30, top = 12, right = 18;
    const maxSteps = app.options.stepsUrgent || 92, maxTurns = app.options.turnsUrgent || 70;
    const point = (s, i, type) => { const value = type === 'context' ? s.ratio : type === 'steps' ? s.steps / maxSteps : s.turns / maxTurns;
      return `${(left + (w - left - right) * i / Math.max(1, samples.length - 1)).toFixed(2)},${(top + h * (1 - Math.min(1, Math.max(0, value)))).toFixed(2)}`; };
    return `<div class="chart-wrap"><svg viewBox="0 0 700 200" class="pressure-chart" role="img" aria-label="压力曲线：请求数与轮数按紧急阈值归一化，上下文按实际占用比例">${[0, .5, 1].map(r => `<line class="chart-grid" x1="30" x2="682" y1="${top + h * (1 - r)}" y2="${top + h * (1 - r)}"/><text x="0" y="${top + h * (1 - r) + 4}">${r * 100}%</text>`).join('')}${[['steps', 'var(--accent)'], ['turns', 'var(--amber)'], ['context', 'var(--green)']].map(([type, color]) => `<polyline class="chart-line" stroke="${color}" points="${samples.map((s, i) => point(s, i, type)).join(' ')}"/>${samples.length === 1 ? `<circle cx="30" cy="${point(samples[0], 0, type).split(',')[1]}" r="2.5" fill="${color}"/>` : ''}`).join('')}<text x="30" y="195">${clock(samples[0].at)}</text><text x="682" y="195" text-anchor="end">${clock(samples.at(-1).at)}</text></svg><div class="legend"><span><i style="color:var(--accent)"></i>请求 / 紧急阈值</span><span><i style="color:var(--amber)"></i>轮数 / 紧急阈值</span><span><i style="color:var(--green)"></i>上下文占用</span></div></div>`;
  }

  async function showSession(key) {
    try {
      const data = await api(`session?key=${encodeURIComponent(key)}`), s = data.session;
      $('detail-title').textContent = s.title; $('detail-subtitle').textContent = `${client(s.agent)} · ${s.model} · ${s.cwd || '未提供目录'}`;
      $('detail-content').innerHTML = `<div class="detail-stats"><div><b>${s.steps}</b><span>次请求</span></div><div><b>${s.turns}</b><span>轮对话</span></div><div><b>${s.window ? Math.round(s.ratio * 100) + '%' : '—'}</b><span>上下文占用</span></div><div>${badge(s.level)}</div></div><h3>压力变化</h3>${chart(data.samples)}<div class="section-label"><h3>提醒记录</h3><span>${data.eventCount} 次提醒</span></div><div class="timeline" id="events"></div><h3>交接文档</h3><div id="detail-documents" style="margin-top:10px"></div>`;
      feed($('events'), cursor => api(`events?key=${encodeURIComponent(key)}&cursor=${cursor}&limit=30`), e => `<div class="event-row"><time>${date(e.at)}</time>${e.type === 'injection' ? `${badge(e.level)}<span>${e.forced ? '手动提醒' : '自动提醒'} · 第 ${e.steps} 次请求</span>` : `<span>${({ force: '已排队提醒', mute: '已忽略', handled: '已标记接手', resume: '已恢复监测' })[e.action] || '状态更新'}</span>`}</div>`, result => { if (!result.total) $('events').innerHTML = '<p class="muted small">此会话还没有触发提醒。</p>'; });
      feed($('detail-documents'), cursor => api(`documents?session=${encodeURIComponent(key)}&cursor=${cursor}&limit=30`), docRow, result => {
        if (!result.total) $('detail-documents').innerHTML = empty('暂无交接文档', '此工作目录还没有可用的交接记录。', 'file');
        // feed 的默认绑定之后，再保留回到当前会话的入口。
        queueMicrotask(() => $('detail-documents')?.querySelectorAll('[data-document]').forEach(button => { button.onclick = () => showDocument(button.dataset.document, key); }));
      });
      if (!$('detail').open) $('detail').showModal(); $('detail').scrollTop = 0;
    } catch (e) { toast(e.message); }
  }

  async function showDocument(id, sessionKey) {
    try {
      const doc = await api(`document?id=${encodeURIComponent(id)}`);
      $('detail-title').textContent = doc.name; $('detail-subtitle').textContent = `${date(doc.updatedAt)} · ${size(doc.size)}`;
      $('detail-content').innerHTML = `${sessionKey ? '<button class="quiet detail-back" id="back-session">返回会话详情</button>' : ''}<pre class="document-text"></pre>`;
      $('detail-content').querySelector('pre').textContent = doc.content;
      if (sessionKey) $('back-session').onclick = () => showSession(sessionKey);
      if (!$('detail').open) $('detail').showModal(); $('detail').scrollTop = 0;
    } catch (e) { toast(e.message); }
  }

  function picker(value, choices, onChange, label) {
    const button = document.createElement('button'); button.className = 'picker'; button.type = 'button'; button.setAttribute('aria-label', label); button.setAttribute('aria-haspopup', 'listbox');
    const display = () => { button.innerHTML = `<span>${esc(choices.find(c => c[0] === value)?.[1] ?? value)}</span>${icon('down')}`; }; display();
    button.onclick = () => {
      const menu = document.createElement('div'); menu.className = 'menu-pop'; menu.setAttribute('popover', 'auto'); menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', label);
      menu.innerHTML = choices.map(([v, text]) => `<button type="button" role="option" aria-selected="${v === value}">${esc(text)}</button>`).join('');
      document.body.append(menu); const rect = button.getBoundingClientRect(); menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - 170))}px`; menu.style.top = `${Math.max(8, Math.min(rect.bottom + 4, innerHeight - 270))}px`; menu.style.minWidth = `${Math.max(120, rect.width)}px`;
      menu.addEventListener('toggle', e => { if (e.newState === 'closed') { menu.remove(); button.setAttribute('aria-expanded', 'false'); } });
      menu.querySelectorAll('button').forEach((option, i) => { option.onclick = () => { value = choices[i][0]; display(); onChange(value); menu.hidePopover(); button.focus(); }; });
      menu.onkeydown = e => { const buttons = [...menu.querySelectorAll('button')], i = buttons.indexOf(document.activeElement); if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus(); } };
      menu.showPopover(); button.setAttribute('aria-expanded', 'true'); menu.querySelector('[aria-selected=true]')?.focus();
    };
    return button;
  }

  function markDirty() { app.dirty = true; if ($('save-settings')) $('save-settings').disabled = !app.host; if ($('save-note')) $('save-note').textContent = app.host ? '有未保存的更改' : '在 Magpie 中打开此页后可保存设置'; }

  async function settingsView(generation = app.generation) {
    if (!app.catalog) { try { app.catalog = await api('models'); } catch (e) { app.catalog = { models: [], providers: [], error: e.message }; } }
    if (generation !== app.generation || app.view !== 'settings') return;
    const config = app.editing || structuredClone(app.options), catalog = app.catalog;
    config.models ||= []; config.summary ||= {}; app.editing = config;
    // 旧版裸模型名在目录内展开为完整 ID，才能只取消某一家供应商。
    config.models = [...new Set(config.models.flatMap(id => {
      if (id.includes('/')) return [id];
      const matches = catalog.models.filter(m => id.endsWith('*') ? m.id.split('/').slice(1).join('/').startsWith(id.slice(0, -1)) : m.id.split('/').slice(1).join('/') === id);
      return matches.length ? matches.map(m => m.id) : [id];
    }))];
    $('content').innerHTML = `<div class="settings"><section><h2>监测设置</h2><p class="section-description">决定关注哪些会话，以及何时提醒写交接。</p><div class="list"><div class="pref-row"><div><label id="enabled-label">开启会话监测</label><p>关闭后，请求会原样通过。</p></div><button class="switch" role="switch" aria-labelledby="enabled-label" aria-checked="${config.enabled !== false}" id="enabled"></button></div><div class="pref-row"><div><span class="pref-label">提醒语言</span><p>用于发给模型的交接提示。</p></div><span id="language-picker"></span></div></div></section>
      <section><h3>监测范围</h3><p class="section-description">选择整个供应商，或展开选择模型。上下文窗口自动取自 Magpie 目录。</p><div class="list" id="model-providers"></div><p class="footer-note" id="scope-note"></p></section>
      <section><h3>提醒阈值</h3><p class="section-description">任意一项达到阈值，就按其中最高的等级提醒。</p><div class="list"><div class="threshold-head"><span></span><span>留意</span><span>建议交接</span><span>立即交接</span></div><div id="thresholds"></div></div><p class="footer-note" id="threshold-error"></p></section>
      <section><h3>汇总传输</h3><p class="section-description">填写自己的 R2 / S3 配置。每分钟只传会话计数摘要，写入 summaries/。</p><div class="list"><div class="field-grid">${[['endpoint', 'Endpoint', 'https://storage.example.com', 'url'], ['bucket', '桶名', '输入桶名', 'text'], ['accessKey', 'Access Key', config.summary.accessKey ? '已设置，留空保留' : '输入 Access Key', 'password'], ['secretKey', 'Secret Key', config.summary.secretKey ? '已设置，留空保留' : '输入 Secret Key', 'password']].map(([key, label, placeholder, type]) => `<label>${label}<input id="r2-${key}" type="${type}" autocomplete="off" spellcheck="false" placeholder="${placeholder}" value="${type === 'password' ? '' : esc(config.summary[key] || '')}"></label>`).join('')}</div></div><p class="footer-note">机器名使用系统主机名。远程摘要只读，不包含标题、目录或文档全文。 <button class="link" id="clear-summary">清空传输配置</button></p></section>
      <div class="save-row"><span id="save-note">${!app.host ? '在 Magpie 中打开此页后可保存设置' : app.dirty ? '有未保存的更改，切换视图会保留草稿。' : '设置由 Magpie 保存，保存后服务会重新连接。'}</span><button class="primary" id="save-settings" ${app.host && app.dirty ? '' : 'disabled'}>保存设置</button></div></div>`;
    $('enabled').onclick = () => { config.enabled = $('enabled').getAttribute('aria-checked') !== 'true'; $('enabled').setAttribute('aria-checked', String(config.enabled)); markDirty(); };
    $('language-picker').append(picker(config.language || 'zh', [['zh', '中文'], ['en', 'English']], value => { config.language = value; markDirty(); }, '提醒语言'));
    if (!catalog.models.length) $('model-providers').innerHTML = empty('模型目录暂不可用', catalog.error || '请确认本机 Magpie 网关正在运行。', 'chart');
    const isSelected = m => config.models.includes(m.id) || config.models.includes(`${m.scope || m.provider}/*`);
    const scopeNote = () => { const count = catalog.models.filter(isSelected).length;
      $('scope-note').textContent = `已选择 ${count} / ${catalog.models.length} 个目录模型${config.models.some(m => m.endsWith('*')) ? ' · 供应商新增模型将自动纳入' : ''}`; };
    for (const provider of catalog.providers) {
      const models = catalog.models.filter(m => m.provider === provider), details = document.createElement('details'); details.className = 'provider';
      const scope = models.every(m => m.scope === models[0].scope) ? models[0].scope : '';
      const selected = () => scope && config.models.includes(`${scope}/*`);
      const matches = isSelected;
      const providerLabel = ['auto', 'group'].includes(provider) ? `路由组（${provider}）` : provider;
      details.innerHTML = `<summary>${icon('chevron')}<input class="check provider-check" type="checkbox" aria-label="监测 ${esc(providerLabel)} 的全部模型" ${selected() ? 'checked' : ''}><span>${esc(providerLabel)}</span><span class="provider-count">${models.length} 个模型</span></summary><div class="model-list"></div>`;
      const parentCheck = details.querySelector('.provider-check');
      const updateParent = () => { const count = models.filter(matches).length; parentCheck.checked = count === models.length; parentCheck.indeterminate = count > 0 && count < models.length; };
      updateParent();
      parentCheck.onchange = () => {
        const checked = parentCheck.checked;
        config.models = config.models.filter(id => id !== `${scope}/*` && !models.some(m => m.id === id));
        if (checked) config.models.push(...(scope ? [`${scope}/*`] : models.map(m => m.id)));
        details.querySelectorAll('.model-row input').forEach(input => { input.checked = checked; }); updateParent(); scopeNote(); markDirty();
      };
      parentCheck.onclick = e => e.stopPropagation();
      let drawn = false;
      details.ontoggle = () => {
        if (!details.open || drawn) return; drawn = true;
        feed(details.querySelector('.model-list'), cursor => Promise.resolve({ items: models.slice(Number(cursor), Number(cursor) + 30), total: models.length, nextCursor: Number(cursor) + 30 < models.length ? String(Number(cursor) + 30) : null }), m => `<label class="model-row"><input class="check" type="checkbox" data-model="${esc(m.id)}" ${matches(m) ? 'checked' : ''}><span>${esc(m.name)}</span><small>${m.contextWindow ? fmt(m.contextWindow) + ' tokens' : '窗口未知'}</small></label>`, () => {
          details.querySelectorAll('[data-model]').forEach(input => { input.onchange = () => {
            if (selected()) { config.models = config.models.filter(m => m !== `${scope}/*`); config.models.push(...models.map(m => m.id)); }
            config.models = config.models.filter(m => m !== input.dataset.model);
            if (input.checked) config.models.push(input.dataset.model); updateParent(); scopeNote(); markDirty();
          }; });
        });
      };
      $('model-providers').append(details);
    }
    scopeNote();
    const integerSteps = [5, 10, 15, 20, 30, 40, 50, 60, 65, 70, 75, 80, 85, 90, 92, 95, 100, 120, 150, 200, 300];
    const integerTurns = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 150];
    for (const [prefix, label, base] of [['steps', '请求数', integerSteps], ['turns', '用户轮数', integerTurns], ['context', '上下文占用', [0.1, .2, .25, .3, .35, .4, .45, .5, .55, .6, .65, .7, .75, .8, .85, .9, .95]]]) {
      const row = document.createElement('div'); row.className = 'threshold-row'; row.innerHTML = `<span class="small">${label}</span>`;
      for (const suffix of ['Watch', 'Soft', 'Urgent']) {
        const key = prefix + suffix, choices = [...new Set([...base, config[key]])].filter(Number.isFinite).sort((a, b) => a - b).map(n => [n, prefix === 'context' ? Math.round(n * 100) + '%' : String(n)]);
        row.append(picker(config[key], choices, value => { config[key] = value; markDirty(); validateThresholds(config); }, `${label}：${{ Watch: '留意', Soft: '建议交接', Urgent: '立即交接' }[suffix]}`));
      }
      $('thresholds').append(row);
    }
    for (const key of ['endpoint', 'bucket', 'accessKey', 'secretKey']) $('r2-' + key).oninput = () => { if (['accessKey', 'secretKey'].includes(key) && !$('r2-' + key).value) return; config.summary[key] = $('r2-' + key).value.trim(); markDirty(); };
    $('clear-summary').onclick = () => { config.summary = { endpoint: '', bucket: '', accessKey: '', secretKey: '' }; for (const key of Object.keys(config.summary)) { $('r2-' + key).value = ''; } markDirty(); toast('已清空草稿中的传输配置，保存后生效'); };
    $('save-settings').onclick = async () => {
      if (!validateThresholds(config)) { toast('三档阈值需要依次递增'); return; }
      if (Object.values(config.summary).some(Boolean) && !['endpoint', 'bucket', 'accessKey', 'secretKey'].every(k => Boolean(config.summary[k]))) { toast('请填完整汇总传输配置，或保持全部为空'); return; }
      if (config.summary.endpoint) { try { const url = new URL(config.summary.endpoint); if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error(); } catch { toast('Endpoint 应是无路径的 HTTPS 地址'); return; } }
      const windows = {};
      for (const model of catalog.models) if (model.contextWindow) windows[model.id] = model.contextWindow;
      config.modelWindows = { ...config.modelWindows, ...windows };
      $('save-settings').disabled = true; $('save-settings').textContent = '正在保存…';
      try {
        app.options = await magpie.options.set(config); app.dirty = false; app.editing = null; toast('设置已保存'); $('save-note').textContent = '已通过 Magpie 保存，服务正在重新连接。';
        setTimeout(() => location.reload(), 1800);
      } catch { toast('设置未保存，请稍后重试'); $('save-settings').disabled = false; $('save-settings').textContent = '保存设置'; }
    };
  }

  function validateThresholds(config) {
    const valid = ['steps', 'turns', 'context'].every(k => config[k + 'Watch'] < config[k + 'Soft'] && config[k + 'Soft'] < config[k + 'Urgent']);
    if ($('threshold-error')) { $('threshold-error').textContent = valid ? '' : '留意、建议交接、立即交接三个阈值需要依次递增。'; $('threshold-error').style.color = 'var(--red)'; }
    return valid;
  }

  function navigate(view) {
    if (!views.some(v => v[0] === view)) view = 'overview';
    app.view = view; history.replaceState(null, '', '#' + view); render();
  }

  async function render() {
    app.generation++; const generation = app.generation; app.observers.forEach(o => o.disconnect()); app.observers = []; app.sessionFeed = null;
    $('views').querySelectorAll('button').forEach(button => button.setAttribute('aria-selected', String(button.dataset.view === app.view)));
    showError(); $('content').innerHTML = '<div class="skeleton"></div>';
    try {
      await ({ overview, sessions: sessionsView, summaries: summariesView, documents: documentsView, settings: settingsView }[app.view] || overview)(generation);
      if (generation === app.generation) $('live-text').textContent = '实时';
    } catch (e) { if (generation === app.generation) { showError(e.message); $('content').innerHTML = empty('暂时未能读取数据', '点击右上角刷新，重新连接本机服务。'); $('live-text').textContent = '连接中断'; } }
  }

  async function refresh() {
    $('refresh').classList.add('spin');
    try { if (app.view === 'sessions') await refreshSessions(); else if (app.view === 'settings') toast(app.dirty ? '有未保存的更改，请先保存设置' : '设置已是当前版本'); else await render(); } catch (e) { showError(e.message); }
    finally { $('refresh').classList.remove('spin'); }
  }

  async function init() {
    const initial = new URLSearchParams(location.search).get('theme'); setTheme({ dark: initial === 'dark' || (!initial && matchMedia('(prefers-color-scheme:dark)').matches) });
    $('views').innerHTML = views.map(([id, label]) => `<button role="tab" type="button" data-view="${id}" aria-selected="false">${label}</button>`).join(''); $('views').setAttribute('role', 'tablist');
    $('views').querySelectorAll('button').forEach(button => { button.onclick = () => navigate(button.dataset.view); });
    $('views').onkeydown = event => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const buttons = [...$('views').querySelectorAll('button')], index = buttons.indexOf(document.activeElement), next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length; buttons[next].focus(); buttons[next].click(); };
    $('refresh').innerHTML = icon('refresh'); $('theme-toggle').innerHTML = icon('theme'); $('close-detail').innerHTML = icon('close');
    $('close-detail').onclick = () => $('detail').close(); $('detail').addEventListener('click', e => { if (e.target === $('detail')) { const rect = $('detail').getBoundingClientRect(); if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) $('detail').close(); } });
    $('refresh').onclick = refresh; $('theme-toggle').onclick = () => setTheme({ dark: app.theme !== 'dark' });
    if (app.host) {
      $('theme-toggle').hidden = true;
      try {
        setTheme(await magpie.ready); magpie.onTheme(setTheme);
        const defaults = await api('options'), saved = await magpie.options.get();
        app.options = { ...defaults, ...saved, modelWindows: { ...defaults.modelWindows, ...saved.modelWindows }, summary: { ...defaults.summary, ...saved.summary } };
        delete app.options.summary.configured;
      } catch { showError('宿主连接未完成，请重新打开此页。'); }
    } else { app.options = await api('options'); }
    await render();
    setInterval(async () => {
      if (document.hidden || (app.host && magpie.visible === false) || $('detail').open) return;
      try { if (app.view === 'overview') await overview(); else if (app.view === 'sessions' && !document.activeElement?.closest('.session-row')) await refreshSessions(); } catch { $('live-text').textContent = '连接中断'; }
    }, 4000);
    if (app.host) magpie.onVisibility(visible => { if (visible) refresh(); });
  }
  init().catch(e => { showError(e.message); });
})();

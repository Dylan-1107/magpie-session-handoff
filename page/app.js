(() => {
  "use strict";
  const $ = (selector) => document.querySelector(selector);
  const escape = (value = "") => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmt = new Intl.NumberFormat("zh-CN");
  const dateFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const timeFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const when = (value) => value ? dateFormat.format(new Date(value)) : "—";
  const ago = (value) => { const ms = Math.max(0, Date.now() - (typeof value === "number" ? value : Date.parse(value) || 0)); return ms < 60000 ? "刚刚" : ms < 3600000 ? `${Math.floor(ms / 60000)} 分钟前` : ms < 86400000 ? `${Math.floor(ms / 3600000)} 小时前` : `${Math.floor(ms / 86400000)} 天前`; };
  const pct = (ratio) => `${Math.round((Number(ratio) || 0) * 100)}%`;
  const number = (value) => fmt.format(Number(value) || 0);
  const levels = { low: "平稳", watch: "留意", recommended: "准备交接", urgent: "立即交接" };
  const statusNames = { active: "监测中", muted: "已忽略", handled: "已接手" };
  const agents = { codex: "Codex", claude: "Claude Code", "claude-code": "Claude Code", dsh: "DeepSeek Harness", deepseek: "DeepSeek Harness", zcode: "Z Code", "z-code": "Z Code", opencode: "OpenCode", gemini: "Gemini CLI", copilot: "Copilot CLI" };
  const client = (s) => agents[String(s.agent).toLowerCase()] || s.agent || "未记录客户端";
  const icons = {
    refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.5-2L20 8M4 16l2.4 3A7 7 0 0 0 18 17"/>',
    moon: '<path d="M20.3 13A8.5 8.5 0 0 1 11 3.7 8.5 8.5 0 1 0 20.3 13Z"/>',
    file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8m-8 4h5"/>',
    sessions: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m-5-12h3m-3 3h7"/>',
    back: '<path d="m14 6-6 6 6 6"/>',
    chart: '<path d="M4 4v16h16M7 15l4-5 4 3 4-7"/>',
  };
  const icon = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.file}</svg>`;
  const badge = (level) => `<span class="badge ${escape(level)}"><i class="dot ${escape(level)}"></i>${levels[level] || "平稳"}</span>`;
  const empty = (title, body = "", type = "sessions", compact = false) => `<div class="empty${compact ? " compact" : ""}">${icon(type, 26)}<strong>${escape(title)}</strong>${body ? `<p>${escape(body)}</p>` : ""}</div>`;
  const state = { view: "overview", overview: null, sessions: [], handoffs: [], settings: null, summary: null, detailKey: "", detail: null, machine: "", query: "", doc: null, docPath: "", dirty: false, loading: true };
  let generation = 0;
  let toastTimer;
  let pending = false;

  async function api(path, body) {
    const response = await fetch(`api/${path}`, {
      headers: { Authorization: `Bearer ${window.__HANDOFF__.token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { method: "POST", body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000),
    });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || `服务返回 HTTP ${response.status}`);
    return value;
  }
  function toast(text) { clearTimeout(toastTimer); $("#toast").textContent = text; $("#toast").hidden = false; toastTimer = setTimeout(() => { $("#toast").hidden = true; }, 3000); }
  function error(text) { $("#error-banner").innerHTML = `${escape(text)}<button data-retry>重试</button>`; $("#error-banner").hidden = false; }
  function heading(title, subtitle = "", actions = "") { return `<div class="view-heading"><div><h1>${escape(title)}</h1>${subtitle ? `<p class="secondary">${escape(subtitle)}</p>` : ""}</div>${actions ? `<div class="view-actions">${actions}</div>` : ""}</div>`; }
  function rowActions(s, readonly = false) {
    const disabled = readonly ? ' disabled title="远程会话只读"' : "";
    return `<div class="row-actions"><button class="force" data-command="force" data-command-key="${escape(s.key)}"${disabled}>立即提醒</button><button data-command="${s.status === "active" ? "mute" : "unmute"}" data-command-key="${escape(s.key)}"${disabled}>${s.status === "active" ? "忽略" : "恢复"}</button><button data-command="handled" data-command-key="${escape(s.key)}"${disabled || (s.status === "handled" ? " disabled" : "")}>标记已接手</button></div>`;
  }
  function searchBox() { return `<input id="session-search" type="search" placeholder="搜索标题、模型或目录" aria-label="搜索会话" value="${escape(state.query)}">`; }
  function preview(s) {
    return `<div class="session-preview" data-key="${escape(s.key)}" tabindex="0" role="button" aria-label="查看会话 ${escape(s.title || s.model)}"><div class="session-main"><div class="session-title">${escape(s.title || "未命名会话")}</div><div class="session-meta"><span>${escape(client(s))}</span><span>·</span><span class="ellipsis">${escape(s.model)}</span><span>·</span><span class="counts">${number(s.steps)} 次请求</span></div></div>${badge(s.level)}</div>`;
  }
  function overviewView() {
    const o = state.overview;
    const count = Object.values(o.levels).reduce((a, b) => a + b, 0);
    const latest = o.latestHandoff;
    return heading("总览", `${o.machineName} · ${number(o.totalSessions)} 个已记录会话`) + `
      <div class="metrics">
        <section class="metric"><p class="metric-label">今日提醒</p><div class="metric-value">${number(o.todayReminders)}</div><p class="metric-foot">已注入的压力提醒</p></section>
        <section class="metric"><p class="metric-label">今日交接</p><div class="metric-value">${number(o.todayHandoffs)}</div><p class="metric-foot">按文档更新时间计</p></section>
        <section class="metric"><p class="metric-label">活跃会话</p><div class="metric-value">${number(o.activeSessions)}</div><p class="metric-foot">近 30 分钟内有活动</p></section>
      </div>
      <section class="distribution"><div class="section-heading"><h2>会话压力</h2><span class="secondary">${number(count)} 个会话</span></div>
        <div class="level-bar" aria-label="四档等级分布">${Object.keys(levels).map((level) => `<span class="${level}" style="width:${count ? o.levels[level] / count * 100 : 0}%" title="${levels[level]} ${o.levels[level]}"></span>`).join("")}</div>
        <div class="level-legend">${Object.keys(levels).map((level) => `<div><span class="level-count">${number(o.levels[level])}</span>${badge(level)}</div>`).join("")}</div>
      </section>
      <div class="overview-grid"><section class="panel"><div class="section-heading"><h2>优先关注</h2><button data-go="sessions">全部会话</button></div>${o.topSessions.length ? o.topSessions.map(preview).join("") : empty("暂无活跃会话", "带工具的模型请求经过网关后会出现在这里。", "sessions", true)}</section>
      <section class="panel"><div class="section-heading"><h2>最近一次交接</h2><span class="secondary">本机文档</span></div>${latest ? `<div class="latest"><h3>${escape(latest.session || "未命名会话")}</h3><time>${when(latest.mtime)}</time><p class="path">${escape(latest.path)}</p><button data-open-doc="${escape(latest.path)}">查看交接文档</button></div>` : `<div class="latest">${empty("还没有交接文档", "会话目录中的 handoff-*.md 会自动收录。", "file", true)}</div>`}</section></div>`;
  }
  function sessionTable(rows, readonly = false) {
    const q = state.query.trim().toLowerCase();
    const filtered = rows.filter((s) => !q || [s.title, s.model, s.cwd, client(s)].join(" ").toLowerCase().includes(q));
    if (!filtered.length) return empty(q ? "没有匹配的会话" : "暂无会话", q ? "试试其他标题、模型或目录。" : "带工具的模型请求经过网关后会出现在这里。");
    return `<div class="table-wrap"><table class="sessions-table"><thead><tr><th>会话 / 目录</th><th>客户端 / 模型</th><th>轮数 / 请求</th><th>上下文</th><th>压力</th><th>最后活动 / 状态</th><th>操作</th></tr></thead><tbody>${filtered.map((s) => `<tr ${readonly ? "" : `data-key="${escape(s.key)}" tabindex="0" role="button" aria-label="查看会话 ${escape(s.title || s.model)}"`}>
      <td class="session-cell"><div class="session-title" title="${escape(s.title)}">${escape(s.title || "未命名会话")}</div><div class="secondary ellipsis" title="${escape(s.cwd)}">${escape(s.cwd || "未记录目录")}</div></td>
      <td class="client-cell"><div>${escape(client(s))}</div><div class="secondary ellipsis" title="${escape(s.model)}">${escape(s.model)}</div></td>
      <td class="counts"><b>${number(s.turns)}</b><span>/</span><b>${number(s.steps)}</b></td>
      <td class="context-cell"><div class="context-top"><span class="number">${pct(s.ratio)}</span></div><div class="progress" role="progressbar" aria-label="上下文占用" aria-valuenow="${Math.round((Number(s.ratio) || 0) * 100)}" aria-valuemin="0" aria-valuemax="100"><span class="${escape(s.contextLevel || s.level)}" style="width:${Math.min(100, Math.max(0, Number(s.ratio) || 0) * 100)}%"></span></div></td>
      <td>${badge(s.level)}</td><td><time class="secondary" title="${when(s.updatedAt)}">${s.updatedAt ? ago(s.updatedAt) : "—"}</time><div class="status">${statusNames[s.status] || "监测中"}</div></td><td>${rowActions(s, readonly)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function sessionsView() { return heading("会话", `${number(state.sessions.length)} 个会话 · 按压力从高到低`, searchBox()) + sessionTable(state.sessions); }
  function pressureChart(samples) {
    if (!samples.length) return empty("还没有压力采样", "服务每 30 秒采样一次。", "chart", true);
    const points = samples.slice(-180);
    const o = state.settings?.options || {};
    const w = 800, h = 175, left = 38, right = 12, top = 10, bottom = 26;
    const start = Number(points[0].ts), end = Number(points.at(-1).ts);
    const x = (s, i) => end === start ? left + (w - left - right) / 2 : left + (Number(s.ts) - start) / (end - start) * (w - left - right);
    const y = (v) => top + (1 - Math.min(1, Math.max(0, v))) * (h - top - bottom);
    const series = [ { name: "请求压力", color: "var(--accent)", value: (s) => s.steps / (o.stepsUrgent || 92) }, { name: "轮数压力", color: "var(--recommended)", value: (s) => s.turns / (o.turnsUrgent || 70) }, { name: "上下文", color: "var(--low)", value: (s) => s.ratio || 0 } ];
    return `<div class="chart-header"><span class="secondary">请求与轮数按紧急阈值折算</span><div class="chart-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join("")}</div></div>
      <svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="会话压力随时间变化，共 ${points.length} 个采样点" preserveAspectRatio="none">
      ${[0, .5, 1].map((v) => `<line class="grid" x1="${left}" x2="${w - right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join("")}
      ${series.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${points.map((p, i) => `${x(p, i).toFixed(1)},${y(s.value(p)).toFixed(1)}`).join(" ")}"/>${points.filter((_, i) => i === points.length - 1 || points.length < 12).map((p) => `<circle cx="${x(p).toFixed(1)}" cy="${y(s.value(p)).toFixed(1)}" r="2.5" fill="${s.color}"><title>${escape(s.name)} ${pct(s.value(p))} · ${when(p.ts)}</title></circle>`).join("")}`).join("")}
      <text x="${left}" y="${h - 3}">${timeFormat.format(new Date(start))}</text>${end !== start ? `<text x="${w - right}" y="${h - 3}" text-anchor="end">${timeFormat.format(new Date(end))}</text>` : ""}</svg>`;
  }
  function docViewer() {
    if (!state.doc || state.doc.path !== state.docPath) return `<div class="doc-viewer">${empty(state.docPath ? "正在读取文档…" : "选择一份交接文档", "", "file")}</div>`;
    return `<section class="doc-viewer"><div class="doc-toolbar"><strong title="${escape(state.doc.name)}">${escape(state.doc.name)}</strong><button data-copy-doc>复制全文</button></div><pre class="doc-content" tabindex="0">${escape(state.doc.content)}</pre><div class="document-path">${escape(state.doc.path)}</div></section>`;
  }
  function docList(docs) {
    if (!docs.length) return empty("还没有交接文档", "会话目录中的 handoff-*.md 会自动收录。", "file", true);
    return `<div class="doc-list">${docs.map((d) => `<button class="doc-item${d.path === state.docPath ? " selected" : ""}" data-doc="${escape(d.path)}"><div class="doc-name">${escape(d.name)}</div><div class="secondary">${escape(d.session || "未命名会话")}</div><div class="secondary">${when(d.mtime)} · ${d.size < 1024 ? `${d.size} B` : `${(d.size / 1024).toFixed(1)} KB`}</div></button>`).join("")}</div>`;
  }
  function detailView() {
    if (!state.detail) return '<div class="loading">正在读取会话详情…</div>';
    const { session: s, events, samples } = state.detail;
    return `<div class="subnav"><button data-back-sessions>${icon("back", 12)} 返回会话</button><span>/</span><span>${escape(client(s))}</span></div>` + heading(s.title || "未命名会话", `${s.model} · ${s.cwd || "未记录目录"}`, rowActions(s)) + `
      <div class="detail-metrics"><div><span class="secondary">用户轮数</span><strong>${number(s.turns)}</strong></div><div><span class="secondary">请求数</span><strong>${number(s.steps)}</strong></div><div><span class="secondary">上下文占用</span><strong>${pct(s.ratio)}</strong></div><div><span class="secondary">当前压力</span><div>${badge(s.level)}</div></div><div><span class="secondary">状态</span><div class="status">${statusNames[s.status]}</div></div></div>
      <section class="chart-box"><div class="section-heading"><h2>压力曲线</h2><span class="secondary">${number(samples.length)} 个采样点</span></div>${pressureChart(samples)}</section>
      <div class="detail-columns"><section><div class="section-heading"><h2>提醒记录</h2><span class="secondary">${number(events.length)} 次</span></div>${events.length ? `<div class="table-wrap events-scroll"><table class="events-table"><thead><tr><th>时间</th><th>等级</th><th>请求 / 轮数</th><th>上下文</th></tr></thead><tbody>${events.slice().reverse().map((e) => `<tr><td><time>${when(e.ts)}</time></td><td>${badge(e.level)}</td><td class="number">${number(e.steps)} / ${number(e.turns)}</td><td>${pct(e.ratio)}</td></tr>`).join("")}</tbody></table></div>` : empty("暂无提醒", "会话到达阈值后，注入记录会出现在这里。", "chart", true)}</section>
      <section><div class="section-heading"><h2>交接文档</h2><span class="secondary">${number(s.handoffs.length)} 份</span></div>${docList(s.handoffs)}${s.handoffs.length && state.docPath ? `<div style="margin-top:14px">${docViewer()}</div>` : ""}</section></div>`;
  }
  function documentsView() {
    return heading("文档", `${number(state.handoffs.length)} 份交接文档 · 按更新时间排序`) + (state.handoffs.length ? `<div class="documents-grid"><section>${docList(state.handoffs)}</section>${docViewer()}</div>` : empty("还没有交接文档", "会话目录中的 handoff-*.md 会自动收录。", "file"));
  }
  function summaryView() {
    if (!state.summary) return '<div class="loading">正在读取机器摘要…</div>';
    const { machines, localOnly } = state.summary;
    if (state.machine) {
      const machine = machines.find((m) => m.machineName === state.machine);
      if (machine) return `<div class="subnav"><button data-back-summary>${icon("back", 12)} 返回汇总</button></div>` + heading(machine.machineName, `${machine.local ? "本机" : "远程只读"} · ${machine.stale ? "数据已过期" : "更新于 " + ago(machine.generatedAt)}`, searchBox()) + (!machine.local ? '<div class="notice">远程会话只读。请在对应机器上操作。</div>' : "") + sessionTable(machine.sessions, !machine.local);
    }
    return heading("汇总", `${number(machines.length)} 台机器 · 本机优先`) + (localOnly ? '<div class="notice">仅显示本机。设置摘要凭据路径后可同步其他机器。</div>' : "") + (state.summary.error ? `<div class="notice error">${escape(state.summary.error)}</div>` : "") + `<div class="machine-grid">${machines.map((m) => {
      const top = m.overview.topSessions?.[0] || m.sessions[0];
      return `<button class="machine-card" data-machine="${escape(m.machineName)}"><div class="machine-header"><h2>${escape(m.machineName)}</h2><span class="machine-tag">${m.local ? "本机" : "只读"}</span></div><div class="machine-numbers"><div><strong>${number(m.overview.todayReminders)}</strong><span class="secondary">今日提醒</span></div><div><strong>${number(m.overview.todayHandoffs)}</strong><span class="secondary">今日交接</span></div><div><strong>${number(m.overview.activeSessions)}</strong><span class="secondary">活跃会话</span></div></div><div class="machine-top">${top ? `${badge(top.level)}<div class="session-title">${escape(top.title || top.model || "未命名会话")}</div>` : '<span class="secondary">暂无会话</span>'}</div><div class="freshness"><i class="dot ${m.stale ? "urgent" : "low"}"></i>${m.stale ? "已过期 · " : ""}${ago(m.generatedAt)}更新<span>· ${number(m.sessions.length)} 个会话</span></div></button>`;
    }).join("")}</div>`;
  }
  function settingsView() {
    if (!state.settings) return '<div class="loading">正在读取设置…</div>';
    const o = state.settings.options;
    return heading("设置", "保存后立即生效") + `<form id="settings-form" class="settings-form">
      <section class="settings-section"><label class="enable-row"><input name="enabled" type="checkbox"${o.enabled ? " checked" : ""}>启用会话压力提醒</label><h2>提醒阈值</h2>
      <div class="threshold-grid"><span></span><span class="column-label">留意</span><span class="column-label">准备交接</span><span class="column-label">立即交接</span>
      ${[["steps", "请求数"], ["turns", "用户轮数"], ["context", "上下文（%）"]].map(([key, title]) => `<label>${title}</label>${["Watch", "Soft", "Urgent"].map((suffix) => `<input type="number" name="${key + suffix}" aria-label="${title} · ${{ Watch: "留意", Soft: "准备交接", Urgent: "立即交接" }[suffix]}" value="${key === "context" ? Math.round(o[key + suffix] * 100) : o[key + suffix]}" min="0" ${key === "context" ? 'max="100" step="0.1"' : 'step="1"'} required>`).join("")}`).join("")}</div></section>
      <section class="settings-section"><h2>模型</h2><div class="form-grid"><label class="field">模型名单<span class="secondary">一行一个；末尾 * 表示前缀匹配</span><textarea name="models" spellcheck="false">${escape(o.models.join("\n"))}</textarea></label><label class="field">上下文窗口<span class="secondary">一行一个：模型名=窗口大小；0 表示移除</span><textarea name="modelWindows" spellcheck="false">${escape(Object.entries(o.modelWindows).map(([key, value]) => `${key}=${value}`).join("\n"))}</textarea></label></div></section>
      <section class="settings-section"><h2>本机与交接</h2><div class="form-grid"><label class="field">机器名<input name="machineName" value="${escape(o.machineName)}" placeholder="默认使用系统机器名" maxlength="128"></label><label class="field">提醒语言<select name="language"><option value="zh"${o.language === "zh" ? " selected" : ""}>中文</option><option value="en"${o.language === "en" ? " selected" : ""}>English</option></select></label><label class="field wide">交接文档目录<input name="handoffDir" value="${escape(o.handoffDir)}" required><span class="secondary">相对于每个会话的工作目录</span></label></div></section>
      <section class="settings-section"><h2>汇总同步</h2><label class="field">摘要凭据文件路径<input name="summaryCredPath" value="${escape(o.summaryCredPath)}" spellcheck="false" autocomplete="off" placeholder="未设置时仅显示本机"><span class="secondary">仅在本机读取凭据，页面不显示密钥</span></label></section>
      <div class="settings-actions"><button class="primary" type="submit">保存设置</button><span id="save-status">${state.dirty ? "有未保存的修改" : "改完即生效"}</span></div>
      </form>`;
  }
  function render() {
    if (!state.overview) return;
    // 刷新数据时保留读全文的位置与搜索框光标。
    const focused = document.activeElement;
    const focusedId = focused?.id;
    const cursor = focused?.selectionStart;
    const docScroll = $(".doc-content")?.scrollTop || 0;
    const eventsScroll = $(".events-scroll")?.scrollTop || 0;
    const tableScroll = $(".table-wrap")?.scrollLeft || 0;
    const views = { overview: overviewView, sessions: state.detailKey ? detailView : sessionsView, summary: summaryView, documents: documentsView, settings: settingsView };
    $("#content").innerHTML = views[state.view]();
    document.querySelectorAll("nav [data-view]").forEach((button) => { if (button.dataset.view === state.view) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current"); });
    if (focusedId === "session-search") { const input = $("#session-search"); input?.focus({ preventScroll: true }); try { input?.setSelectionRange(cursor, cursor); } catch {} }
    if ($(".doc-content")) $(".doc-content").scrollTop = docScroll;
    if ($(".events-scroll")) $(".events-scroll").scrollTop = eventsScroll;
    if ($(".table-wrap")) $(".table-wrap").scrollLeft = tableScroll;
  }
  async function refresh(force = false) {
    if (pending) return;
    pending = true;
    const current = generation;
    try {
      const result = await Promise.all([api("overview"), api("sessions"), api("handoffs"), !state.settings || state.view === "settings" && !state.dirty ? api("settings") : Promise.resolve(state.settings), state.view === "summary" ? api("summary-all") : Promise.resolve(state.summary), state.view === "sessions" && state.detailKey ? api(`session?key=${encodeURIComponent(state.detailKey)}`) : Promise.resolve(null)]);
      if (current !== generation) return;
      const old = JSON.stringify([state.overview, state.sessions, state.handoffs, state.detail, state.summary]);
      const [overview, sessions, handoffs, settings, summary, detail] = result;
      state.overview = overview; state.sessions = sessions.sessions; state.handoffs = handoffs.handoffs; state.settings = settings; state.summary = summary; state.detail = detail; state.loading = false;
      // fetchedAt 不参与视图比较，阅读时不因每五秒轮询重置 DOM。
      const next = JSON.stringify([state.overview, state.sessions, state.handoffs, state.detail, state.summary]);
      const stable = (value) => value.replace(/"fetchedAt":\d+/g, '"fetchedAt":0');
      if (force || stable(old) !== stable(next)) { if (!(state.view === "settings" && state.dirty)) render(); }
      $("#machine-label").textContent = `${overview.machineName} · v0.3.0`;
      $("#updated-label").textContent = `${timeFormat.format(new Date())} 更新`;
      $("#connection").classList.remove("offline"); $("#connection span").textContent = "实时更新";
      $("#error-banner").hidden = true;
    } catch (e) {
      error(e.name === "TimeoutError" ? "读取超时，请重试" : e.message);
      $("#connection").classList.add("offline"); $("#connection span").textContent = "连接中断";
    } finally { pending = false; if (current !== generation) void refresh(true); }
  }
  function go(view) { generation++; state.view = view; state.detailKey = ""; state.detail = null; state.machine = ""; state.query = ""; state.dirty = false; render(); void refresh(true); }
  async function openDoc(path) {
    state.docPath = path; state.doc = null; render();
    try { const doc = await api(`handoff?path=${encodeURIComponent(path)}`); if (state.docPath === path) { state.doc = doc; render(); } } catch (e) { error(e.message); }
  }
  async function command(key, action, button) {
    button.disabled = true;
    try { await api("command", { key, action }); toast({ force: "已安排，下次计数请求立即提醒", mute: "已忽略该会话", unmute: "已恢复监测", handled: "已标记接手" }[action]); await refresh(true); } catch (e) { error(e.message); } finally { if (button.isConnected) button.disabled = false; }
  }
  async function save(form) {
    const data = new FormData(form);
    const options = { enabled: data.has("enabled"), models: String(data.get("models")).split(/\r?\n/).map((s) => s.trim()).filter(Boolean), modelWindows: {}, language: data.get("language"), machineName: String(data.get("machineName")).trim(), summaryCredPath: String(data.get("summaryCredPath")).trim(), handoffDir: String(data.get("handoffDir")).trim() };
    for (const prefix of ["steps", "turns", "context"]) for (const suffix of ["Watch", "Soft", "Urgent"]) options[prefix + suffix] = Number(data.get(prefix + suffix)) / (prefix === "context" ? 100 : 1);
    try {
      for (const line of String(data.get("modelWindows")).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
        const match = line.match(/^([^=]+)=(\d+)$/);
        if (!match) throw new Error("上下文窗口格式应为：模型名=整数");
        options.modelWindows[match[1].trim()] = Number(match[2]);
      }
      // 让从文本框删掉的默认模型也能关闭其窗口判断。
      for (const name of Object.keys(state.settings.options.modelWindows)) if (!(name in options.modelWindows)) options.modelWindows[name] = 0;
      form.querySelector('button[type="submit"]').disabled = true;
      await api("settings", options); state.dirty = false; state.settings = await api("settings"); render(); toast("设置已保存，立即生效");
    } catch (e) { error(e.message); } finally { const button = $('button[type="submit"]'); if (button) button.disabled = false; }
  }
  document.addEventListener("click", (event) => {
    const el = event.target.closest("button,[data-key]");
    if (!el || el.disabled) return;
    if (el.hasAttribute("data-view")) { go(el.dataset.view); return; }
    if (el.hasAttribute("data-command")) { event.stopPropagation(); void command(el.dataset.commandKey, el.dataset.command, el); return; }
    if (el.hasAttribute("data-retry") || el.id === "refresh") { void refresh(true); return; }
    if (el.hasAttribute("data-go")) { go(el.dataset.go); return; }
    if (el.hasAttribute("data-back-sessions")) { go("sessions"); return; }
    if (el.hasAttribute("data-back-summary")) { state.machine = ""; state.query = ""; render(); return; }
    if (el.hasAttribute("data-machine")) { state.machine = el.dataset.machine; state.query = ""; render(); return; }
    if (el.hasAttribute("data-open-doc")) { go("documents"); void openDoc(el.dataset.openDoc); return; }
    if (el.hasAttribute("data-doc")) { void openDoc(el.dataset.doc); return; }
    if (el.hasAttribute("data-copy-doc")) { Promise.resolve().then(() => { if (!navigator.clipboard?.writeText) throw new Error("剪贴板不可用"); return navigator.clipboard.writeText(state.doc.content); }).then(() => toast("全文已复制")).catch(() => { const range = document.createRange(); range.selectNodeContents($(".doc-content")); getSelection().removeAllRanges(); getSelection().addRange(range); toast("已选中全文，可直接复制"); }); return; }
    if (el.hasAttribute("data-key")) { generation++; state.view = "sessions"; state.detailKey = el.dataset.key; state.detail = null; state.docPath = ""; state.doc = null; render(); void refresh(true); }
  });
  $("#content").addEventListener("keydown", (event) => { if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-key]")) { event.preventDefault(); event.target.click(); } });
  $("#content").addEventListener("input", (event) => {
    if (event.target.id === "session-search") { state.query = event.target.value; render(); }
    if (event.target.closest("#settings-form")) { state.dirty = true; $("#save-status").textContent = "有未保存的修改"; }
  });
  $("#content").addEventListener("submit", (event) => { if (event.target.id === "settings-form") { event.preventDefault(); void save(event.target); } });
  $("#refresh").innerHTML = icon("refresh");
  $("#theme-toggle").innerHTML = icon("moon");
  const initialTheme = window.__HANDOFF__.theme;
  if (initialTheme) document.documentElement.dataset.theme = initialTheme;
  if (parent === window) {
    $("#theme-toggle").hidden = false;
    $("#theme-toggle").addEventListener("click", () => { document.documentElement.dataset.theme = getComputedStyle(document.documentElement).colorScheme === "dark" ? "light" : "dark"; });
  }
  void refresh(true);
  setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
})();

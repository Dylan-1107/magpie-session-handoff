// 会话交接's page code. No framework: five views, SVG charts and the
// stream diagram are drawn from the service's JSON. Everything the user
// typed (titles, paths, handoff documents) is inserted as text nodes, not
// HTML; the only innerHTML is this file's own static markup.

(() => {
  "use strict";

  // ---- words ---------------------------------------------------------------
  const WORDS = {
    zh: {
      overview: "总览",
      sessions: "会话",
      summary: "汇总",
      docs: "文档",
      settings: "设置",
      live: "实时",
      offline: "连接中断",
      refresh: "刷新",
      activeSessions: "活跃会话",
      todayReminders: "今日压缩与交接",
      todayHandoffs: "今日交接",
      totalSessions: "会话总数",
      pressureTop: "压力最高",
      pressureTopSub: "按回复和输出项距阈值的压力排序",
      viewAll: "查看全部",
      recentHandoff: "最近一次交接",
      recentHandoffSub: "最新落盘的交接文档",
      allDocs: "全部文档",
      noRecent: "插件生成交接文档后，这里显示最新一份。",
      noSessions: "暂无活跃会话",
      flowCap: "客户端 → 本机 Magpie → 回复状态",
      noteTitle: "默认 85 条触发，优先让客户端原生压缩",
      noteBody: "回复与输出项任一达到阈值即触发。已验证的客户端优先原生压缩，其余用网关摘要；失败、信号打不动或压缩次数用尽时自动兜底或交接。失败与重试也计入尝试。",
      searchSessions: "搜索标题、客户端、模型或目录",
      all: "全部",
      active: "监测中",
      muted: "永不交接",
      handled: "已交接",
      noMatch: "没有符合筛选的会话",
      noSessionsEmpty: "还没有监测中的会话",
      noSessionsHint: "四个受监测模型的会话发起请求后，就会出现在这里。",
      listEnd: "没有更多会话了",
      turn: "轮",
      steps: "请求",
      context: "上下文",
      now: "现在",
      force: "立即交接",
      mute: "永不交接",
      handledAction: "标记已交接",
      resume: "恢复监测",
      forceTag: "永不交接",
      replies: "模型回复",
      outputs: "输出项",
      outputItemThreshold: "输出项副阈值",
      outputFollow: "跟随回复阈值",
      outputCustom: "独立阈值",
      outputOff: "关闭副触发",
      compressionStrategy: "压缩策略",
      nativeFirst: "原生优先",
      gatewayOnly: "始终用网关摘要",
      clientAuto: "自动选择",
      clientGateway: "使用网关摘要",
      strategyHint: "自动选择：Codex Responses、ZCode CLI Anthropic 已实测信号可用；DSH、Claude Code 未查明，自动使用网关摘要。ZCode 桌面版未覆盖。",
      outputHint: "推理项、文本消息和工具调用逐项计数，任一阈值到点即可提前压缩。",
      nativeStrategy: "客户端原生压缩",
      gatewayStrategy: "网关摘要",
      nativePending: "等待客户端原生压缩",
      nativeFallback: "信号未生效，已回退网关摘要",
      nativeSignals: "原生信号次数",
      recentError: "最近错误",
      autoCompactHint: "关闭后停止自动压缩；立即交接和已达次数上限的交接仍可用。",
      compactions: "累计压缩",
      autoCompact: "自动压缩",
      replyThreshold: "回复阈值",
      maxCompactions: "单会话压缩上限",
      compactModel: "摘要模型",
      allowHandoff: "允许自动交接",
      detailPressure: "压力曲线",
      detailPressureSub: "回复与输出项各按自己的阈值显示，虚线为触发位置",
      noCurve: "还没有采样点；下一次请求后会开始画曲线。",
      facts: "会话信息",
      client: "客户端",
      model: "模型",
      folder: "目录",
      window: "上下文窗口",
      tokens: "已用上下文",
      created: "开始于",
      updated: "最后活动",
      reminders: "压缩与交接次数",
      events: "压缩与交接记录",
      noEvents: "还没有压缩或交接记录。",
      handoffDoc: "交接文档",
      noDoc: "这个目录下还没有交接文档。",
      noDocs: "还没有交接文档",
      openDoc: "在文档中打开",
      summaryTitle: "汇总",
      summarySub: "本机置顶，其余机器通过 summaries/ 读取，只读展示。",
      publish: "发布本机摘要",
      notConfigured: "还没有配置汇总传输",
      notConfiguredHint: "在设置里填写 S3 / R2 的 endpoint、桶名和访问密钥后，各机器的摘要会汇到这里。",
      goSettings: "去设置",
      local: "本机",
      remote: "远程",
      machineSessions: "活跃会话",
      machineReminders: "今日压缩与交接",
      machineHandoffs: "今日交接",
      topSession: "压力最高",
      stale: "数据较旧",
      fresh: "刚刚更新",
      docsSearch: "搜索文档或目录",
      pickDoc: "选择一份交接文档",
      pickDocHint: "左侧列出本机各工作目录下 .magpie/handoffs/ 的全部 Markdown 文件。",
      docsBack: "返回列表",
      docNotFound: "文档读不到了",
      settingsModels: "监测范围",
      settingsModelsSub: "只监测 gpt-6.1-sol、gpt-6.2-sol、gpt-6.2-astra、gpt-6.1-astra。",
      reloadCatalog: "重新读取目录",
      filterCatalog: "筛选供应商或模型",
      allModels: "全部",
      modelsN: "{n} 个模型",
      providerAll: "整家供应商",
      settingsThresholds: "压缩与交接",
      settingsThresholdsSub: "回复或输出项到点即压缩；保留重试、压缩次数上限和自动交接。",
      watch: "留意",
      soft: "待压缩",
      urgent: "立即交接",
      metricSteps: "请求数",
      metricTurns: "轮数",
      metricContext: "上下文比例",
      thSteps: "请求数",
      thTurns: "用户轮数",
      thContext: "上下文占用",
      general: "通用",
      generalSub: "总开关与页面语言。",
      enabled: "总开关",
      enabledHint: "关闭后停止自动监测，已有状态仍可查看。",
      language: "语言",
      languageHint: "页面文字的语言。",
      transfer: "汇总传输",
      transferSub: "三台机器通过同一个 S3 / R2 桶的 summaries/ 前缀交换摘要。凭据只保存在本机插件设置里，页面不会回显密钥。",
      endpoint: "Endpoint",
      bucket: "桶名",
      access: "Access Key",
      secret: "Secret Key",
      secretKeep: "留空表示不修改",
      secretPlaceholder: "输入 Secret Key",
      autoPublish: "自动发布",
      autoPublishHint: "按间隔把本机摘要写到 summaries/。",
      manual: "手动",
      every5: "每 5 分钟",
      every15: "每 15 分钟",
      test: "测试连接",
      publishNow: "立刻发布",
      save: "保存设置",
      saved: "已保存",
      saving: "保存中…",
      unsaved: "改动尚未保存",
      saveFailed: "保存失败",
      invalidThreshold: "回复阈值需为 2–99 的整数；独立输出项阈值为 1–100000；压缩上限为 1–100，摘要模型不能为空。",
      toastForce: "交接文档已落盘",
      toastMute: "已开启永不交接，自动压缩照常",
      toastHandled: "已交接",
      toastResume: "已恢复监测",
      toastPublished: "本机摘要已发布到 summaries/",
      toastTested: "连接正常，summaries/ 下已有 {n} 个对象",
      toastTestFailed: "连接失败",
      catalogFailed: "读不到模型目录",
      catalogFailedHint: "确认 Magpie 网关在本机运行，然后点「重新读取目录」。",
      configMissing: "先填写 endpoint、桶名、Access Key 和 Secret Key",
      loadFailed: "读取失败",
      reload: "重试",
      justNow: "刚刚",
      minutesAgo: "{n} 分钟前",
      hoursAgo: "{n} 小时前",
      yesterday: "昨天",
      daysAgo: "{n} 天前",
      kindInject: "提醒注入",
      kindForce: "强制提醒",
      kindMute: "永不交接",
      kindHandled: "已交接",
      kindResume: "恢复",
      kindConsumed: "已消费",
      levelLow: "正常",
      levelWatch: "留意",
      levelRecommended: "待压缩",
      levelUrgent: "立即交接",
      settingsSaved: "设置已保存",
      standalone: "独立服务",
      localSummary: "本机摘要",
      allProviders: "全部供应商",
      selected: "已选",
      noneSelected: "还没有选择要监测的模型",
      unknown: "未知",
      bytes: "B",
      kb: "KB",
      mb: "MB",
    },
    en: {
      overview: "Overview",
      sessions: "Sessions",
      summary: "Summary",
      docs: "Documents",
      settings: "Settings",
      live: "Live",
      offline: "Disconnected",
      refresh: "Refresh",
      activeSessions: "Active sessions",
      todayReminders: "Compactions / handoffs today",
      todayHandoffs: "Handoffs today",
      totalSessions: "All sessions",
      pressureTop: "Highest pressure",
      pressureTopSub: "By reply and output-item pressure against their thresholds",
      viewAll: "View all",
      recentHandoff: "Latest handoff",
      recentHandoffSub: "The newest document on this computer",
      allDocs: "All documents",
      noRecent: "The newest document appears here after the plugin writes a handoff.",
      noSessions: "No active sessions",
      flowCap: "Clients → this Magpie → pressure",
      noteTitle: "Trigger at 85 by default; prefer native client compaction",
      noteBody: "Either replies or output items can trigger compaction. Verified clients compact natively; other clients use gateway summaries. Failed requests and retries also count toward attempts.",
      searchSessions: "Search title, client, model or folder",
      all: "All",
      active: "Watching",
      muted: "Never hand off",
      handled: "Handed off",
      noMatch: "No session matches these filters",
      noSessionsEmpty: "No watched sessions yet",
      noSessionsHint: "Send a request using one of the four watched models to see it here.",
      listEnd: "No more sessions",
      turn: "turns",
      steps: "requests",
      context: "context",
      now: "now",
      force: "Hand off now",
      mute: "Never hand off",
      handledAction: "Mark handled",
      resume: "Resume watching",
      forceTag: "Never hand off",
      replies: "Assistant replies",
      outputs: "Output items",
      outputItemThreshold: "Output-item threshold",
      outputFollow: "Follow reply threshold",
      outputCustom: "Independent threshold",
      outputOff: "Disable output trigger",
      compressionStrategy: "Compaction strategy",
      nativeFirst: "Prefer native compaction",
      gatewayOnly: "Always use gateway summaries",
      clientAuto: "Choose automatically",
      clientGateway: "Use gateway summaries",
      strategyHint: "Automatic: usage signals were verified for Codex Responses and ZCode CLI Anthropic. DSH and Claude Code remain undetermined and use gateway summaries. ZCode desktop was not tested.",
      outputHint: "Reasoning, messages and tool calls count separately; either threshold can trigger compaction.",
      nativeStrategy: "Native client compaction",
      gatewayStrategy: "Gateway summary",
      nativePending: "Waiting for native client compaction",
      nativeFallback: "Signal did not take effect; using gateway summaries",
      nativeSignals: "Native signals sent",
      recentError: "Latest error",
      autoCompactHint: "Off stops automatic compaction. Immediate handoff and handoff at the compaction limit remain available.",
      compactions: "Compactions",
      autoCompact: "Auto compact",
      replyThreshold: "Reply threshold",
      maxCompactions: "Compaction limit",
      compactModel: "Summary model",
      allowHandoff: "Allow auto handoff",
      detailPressure: "Pressure curve",
      detailPressureSub: "Replies and output items use their own thresholds; the dashed line marks the trigger",
      noCurve: "No samples yet. The curve starts after the next request.",
      facts: "Session",
      client: "Client",
      model: "Model",
      folder: "Folder",
      window: "Context window",
      tokens: "Context used",
      created: "Started",
      updated: "Last activity",
      reminders: "Reminders",
      events: "Reminder log",
      noEvents: "No compactions or handoffs yet.",
      handoffDoc: "Handoff document",
      noDoc: "No handoff document in this folder yet.",
      noDocs: "No handoff documents yet",
      openDoc: "Open in Documents",
      summaryTitle: "Summary",
      summarySub: "This computer first; the others are read from summaries/ and shown read-only.",
      publish: "Publish this computer's summary",
      notConfigured: "Summary transfer is not configured",
      notConfiguredHint: "Fill in the S3 / R2 endpoint, bucket and keys in Settings; each computer's summary then arrives here.",
      goSettings: "Open Settings",
      local: "This computer",
      remote: "Remote",
      machineSessions: "Active sessions",
      machineReminders: "Compactions / handoffs today",
      machineHandoffs: "Handoffs today",
      topSession: "Highest pressure",
      stale: "Older data",
      fresh: "Just updated",
      docsSearch: "Search documents or folders",
      pickDoc: "Choose a handoff document",
      pickDocHint: "The list shows every Markdown file under .magpie/handoffs/ in this computer's watched folders.",
      docsBack: "Back to list",
      docNotFound: "This document can no longer be read",
      settingsModels: "Watch scope",
      settingsModelsSub: "Pick from this gateway's /v1/models catalog: a whole provider or single models.",
      reloadCatalog: "Reload catalog",
      filterCatalog: "Filter providers or models",
      allModels: "All",
      modelsN: "{n} models",
      providerAll: "Whole provider",
      settingsThresholds: "Compaction and handoff",
      settingsThresholdsSub: "Compact at either threshold. Retain retries, the compaction limit and automatic handoff.",
      watch: "Watch",
      soft: "Handoff soon",
      urgent: "Handoff now",
      metricSteps: "Requests",
      metricTurns: "Turns",
      metricContext: "Context ratio",
      thSteps: "Requests",
      thTurns: "User turns",
      thContext: "Context usage",
      general: "General",
      generalSub: "Master switch and page language.",
      enabled: "Master switch",
      enabledHint: "Off: stop automatic monitoring; existing state stays visible.",
      language: "Language",
      languageHint: "The language of the pressure block and the page.",
      transfer: "Summary transfer",
      transferSub: "Computers exchange summaries under the summaries/ prefix of one S3 / R2 bucket. Credentials stay in this machine's plugin options and are never echoed back.",
      endpoint: "Endpoint",
      bucket: "Bucket",
      access: "Access Key",
      secret: "Secret Key",
      secretKeep: "Leave blank to keep",
      secretPlaceholder: "Enter Secret Key",
      autoPublish: "Auto publish",
      autoPublishHint: "Write this computer's summary to summaries/ on a schedule.",
      manual: "Manual",
      every5: "Every 5 min",
      every15: "Every 15 min",
      test: "Test connection",
      publishNow: "Publish now",
      save: "Save settings",
      saved: "Saved",
      saving: "Saving…",
      unsaved: "Unsaved changes",
      saveFailed: "Save failed",
      invalidThreshold: "Reply threshold must be an integer from 2–99; independent output threshold 1–100000; compaction limit 1–100; summary model is required.",
      toastForce: "The next eligible request will carry an urgent reminder",
      toastMute: "Automatic handoff disabled; compaction continues",
      toastHandled: "Handled: no more counting or reminders",
      toastResume: "Watching again",
      toastPublished: "This computer's summary is published under summaries/",
      toastTested: "Connected; summaries/ holds {n} objects",
      toastTestFailed: "Connection failed",
      catalogFailed: "The model catalog is unavailable",
      catalogFailedHint: "Check that Magpie's gateway runs on this computer, then press Reload catalog.",
      configMissing: "Fill in the endpoint, bucket, Access Key and Secret Key first",
      loadFailed: "Could not load",
      reload: "Retry",
      justNow: "just now",
      minutesAgo: "{n} min ago",
      hoursAgo: "{n} h ago",
      yesterday: "yesterday",
      daysAgo: "{n} d ago",
      kindInject: "Reminder",
      kindForce: "Forced",
      kindMute: "Muted",
      kindHandled: "Handled",
      kindResume: "Resumed",
      kindConsumed: "Consumed",
      levelLow: "Normal",
      levelWatch: "Watch",
      levelRecommended: "Handoff soon",
      levelUrgent: "Handoff now",
      settingsSaved: "Settings saved",
      standalone: "Standalone",
      localSummary: "Local summary",
      allProviders: "All providers",
      selected: "Selected",
      noneSelected: "No models selected yet",
      unknown: "Unknown",
      bytes: "B",
      kb: "KB",
      mb: "MB",
    },
  };

  const LEVELS = ["low", "watch", "recommended", "urgent"];
  const LEVEL_COLORS = {
    low: "var(--green)",
    watch: "var(--c1)",
    recommended: "var(--amber)",
    urgent: "var(--red)",
  };
  const LEVEL_SOFT = {
    low: "var(--green-soft)",
    watch: "var(--c1-soft)",
    recommended: "var(--amber-soft)",
    urgent: "var(--red-soft)",
  };

  const S = {
    lang: "zh",
    view: "overview",
    bridge: false,
    official: false,
    options: null,
    overview: null,
    sessions: { items: [], total: 0, nextOffset: 0, q: "", status: "", loading: false, detail: null, detailKey: "", error: "" },
    docs: { items: [], total: 0, nextOffset: 0, q: "", loading: false, selected: "", text: "", error: "" },
    summary: { local: null, remote: [], configured: false, errors: [], loading: false, fetchedAt: 0 },
    catalog: null,
    catalogAt: 0,
    catalogError: "",
    settings: { draft: null, dirty: false, open: new Set(), q: "", busy: false },
    flowObserver: null,
    poll: null,
    lastOverviewAt: 0,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const t = (key, vars = {}) => {
    const raw = (WORDS[S.lang] && WORDS[S.lang][key]) || WORDS.zh[key] || key;
    return String(raw).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ""));
  };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  };
  const btn = (cls, label, title) => {
    const b = document.createElement("button");
    b.type = "button";
    if (cls) b.className = cls;
    if (label != null) b.textContent = label;
    if (title) b.title = title;
    return b;
  };
  const icon = (name, cls = "") => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    if (cls) svg.setAttribute("class", cls);
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#i-" + name);
    svg.append(use);
    return svg;
  };
  const svgEl = (tag, attrs = {}) => {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  // ---- theme and language --------------------------------------------------
  const hasBridge = typeof window.magpie === "object" && window.parent !== window;
  const query = new URLSearchParams(location.search);

  function setTheme(dark, explicit) {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    if (explicit) document.documentElement.dataset.forced = "1";
  }

  function applyStaticText() {
    const set = (sel, key) => {
      for (const n of $$(sel)) n.textContent = t(key);
    };
    set('#tabs [data-view="overview"]', "overview");
    set('#tabs [data-view="sessions"]', "sessions");
    set('#tabs [data-view="summary"]', "summary");
    set('#tabs [data-view="docs"]', "docs");
    set('#tabs [data-view="settings"]', "settings");
    set("#liveText", "live");
    $("#refreshBtn").title = t("refresh");
    set(".flow-cap", "flowCap");
    set(".bignum-unit", "activeSessions");
    set(".panel-head h2", "pressureTop");
    set(".panel-head p", "pressureTopSub");
    set('.panel-head [data-go="sessions"]', "viewAll");
    set('.panel-head [data-go="docs"]', "allDocs");
    // the second panel's heading and its subtitle are the recent handoff
    const panels = $$(".panel-head");
    if (panels[1]) {
      panels[1].querySelector("h2").textContent = t("recentHandoff");
      panels[1].querySelector("p").textContent = t("recentHandoffSub");
    }
    set(".overview-note h2", "noteTitle");
    $(".overview-note p").innerHTML = t("noteBody");
    $("#sessSearch").placeholder = t("searchSessions");
    const filters = $$("#sessFilter [data-status]");
    if (filters[0]) filters[0].textContent = t("all");
    if (filters[1]) filters[1].textContent = t("active");
    if (filters[2]) filters[2].textContent = t("muted");
    if (filters[3]) filters[3].textContent = t("handled");
    set("#sessEnd", "listEnd");
    const sessEmpty = $("#sessEmpty");
    sessEmpty.querySelector("b").textContent = t("noSessionsEmpty");
    sessEmpty.querySelector("span").textContent = t("noSessionsHint");
    set("#view-summary .page-intro h2", "summaryTitle");
    set("#view-summary .page-intro p", "summarySub");
    set("#publishBtn", "publish");
    const sumEmpty = $("#summaryEmpty");
    sumEmpty.querySelector("b").textContent = t("notConfigured");
    sumEmpty.querySelector("span").textContent = t("notConfiguredHint");
    sumEmpty.querySelector("button").textContent = t("goSettings");
    $("#machinesRefresh").title = t("refresh");
    $("#docSearch").placeholder = t("docsSearch");
    const docEmpty = $("#docReader .empty-state");
    if (docEmpty) {
      docEmpty.querySelector("b").textContent = t("pickDoc");
      docEmpty.querySelector("span").textContent = t("pickDocHint");
    }
    // settings
    const head = (id, key, subKey) => {
      const h = $(id + " .set-head");
      if (!h) return;
      h.querySelector("h2").textContent = t(key);
      h.querySelector("p").textContent = t(subKey);
    };
    head("#setScope", "settingsModels", "settingsModelsSub");
    $("#setScope .set-head button").textContent = t("reloadCatalog");
    head("#setTransfer", "transfer", "transferSub");
    head("#setThresholds", "settingsThresholds", "settingsThresholdsSub");
    head("#setGeneral", "general", "generalSub");
    $("#catalogSearch").placeholder = t("filterCatalog");
    const prefs = $$("#setGeneral .pref-row");
    if (prefs[0]) {
      prefs[0].querySelector("b").textContent = t("enabled");
      prefs[0].querySelector("span").textContent = t("enabledHint");
    }
    if (prefs[1]) {
      prefs[1].querySelector("b").textContent = t("language");
      prefs[1].querySelector("span").textContent = t("languageHint");
    }
    const langs = $$("#langSeg [data-lang]");
    if (langs[0]) langs[0].textContent = "中文";
    if (langs[1]) langs[1].textContent = "English";
    const sums = $$("#publishSeg [data-min]");
    if (sums[0]) sums[0].textContent = t("manual");
    if (sums[1]) sums[1].textContent = t("every5");
    if (sums[2]) sums[2].textContent = t("every15");
    const formRows = $$("#setTransfer .form-row > span");
    if (formRows[0]) formRows[0].textContent = t("endpoint");
    if (formRows[1]) formRows[1].textContent = t("bucket");
    if (formRows[2]) formRows[2].textContent = t("access");
    if (formRows[3]) formRows[3].textContent = t("secret");
    const autoRow = $("#setTransfer .pref-row .who");
    if (autoRow) {
      autoRow.querySelector("b").textContent = t("autoPublish");
      autoRow.querySelector("span").textContent = t("autoPublishHint");
    }
    $("#sumSecret").placeholder = t("secretKeep");
    $("#testSummary").textContent = t("test");
    $("#publishNow").textContent = t("publishNow");
    $("#saveBtn").textContent = t("save");
    $("#saveState").textContent = S.settings.dirty ? t("unsaved") : t("saved");
    document.title = t("overview") === "Overview" ? "Session handoff" : "会话交接";
  }

  function applyLang(lang) {
    S.lang = lang === "en" ? "en" : "zh";
    document.documentElement.lang = S.lang === "en" ? "en" : "zh";
    applyStaticText();
    renderOverview();
    renderSessions();
    renderSummary();
    renderDocs();
    renderSettings();
    renderTabs();
  }

  function renderTabs() {
    const tabs = $$("#tabs [data-view]");
    for (const b of tabs) {
      const on = b.dataset.view === S.view;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    }
    moveThumb();
  }

  function moveThumb() {
    moveSegThumb($("#tabs"));
    moveSegThumb($("#sessFilter"));
    moveSegThumb($("#langSeg"));
    moveSegThumb($("#publishSeg"));
  }

  function moveSegThumb(seg) {
    if (!seg) return;
    const on = seg.querySelector("button.on");
    const thumb = seg.querySelector(".thumb");
    if (!on || !thumb) return;
    thumb.style.width = on.offsetWidth + "px";
    thumb.style.transform = `translateX(${on.offsetLeft - 2}px)`;
  }

  // ---- API -----------------------------------------------------------------
  async function api(path, options = {}) {
    const res = await fetch(path, {
      cache: "no-store",
      ...options,
      headers: { accept: "application/json", ...(options.body ? { "content-type": "application/json" } : {}), ...(options.headers || {}) },
    });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { error: text.slice(0, 200) };
    }
    if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
    return body;
  }

  function setLive(ok) {
    const live = $("#live");
    live.classList.toggle("off", !ok);
    $("#liveText").textContent = ok ? t("live") : t("offline");
  }

  function toast(text, isError = false) {
    const node = $("#toast");
    node.textContent = text;
    node.classList.toggle("err", isError);
    node.classList.add("on");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => node.classList.remove("on"), 2600);
  }

  // ---- formatting ----------------------------------------------------------
  const nf = () => new Intl.NumberFormat(S.lang === "zh" ? "zh-CN" : "en-US");
  const fmtN = (n) => nf().format(Number(n) || 0);
  function fmtCompact(n) {
    const v = Number(n) || 0;
    if (S.lang === "zh") {
      if (v >= 1e8) return (v / 1e8).toFixed(v >= 1e9 ? 0 : 1) + " 亿";
      if (v >= 1e4) return (v / 1e4).toFixed(v >= 1e5 ? 0 : 1) + " 万";
    } else {
      if (v >= 1e9) return (v / 1e9).toFixed(1) + "B";
      if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
      if (v >= 1e3) return (v / 1e3).toFixed(1) + "k";
    }
    return fmtN(v);
  }
  function fmtPct(p) {
    const v = Number(p) || 0;
    return `${v >= 10 ? v.toFixed(0) : v.toFixed(1)}%`;
  }
  function relTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return "—";
    const d = Date.now() - n;
    if (d < 45_000) return t("justNow");
    if (d < 3_600_000) return t("minutesAgo", { n: Math.max(1, Math.floor(d / 60_000)) });
    if (d < 86_400_000) return t("hoursAgo", { n: Math.floor(d / 3_600_000) });
    if (d < 172_800_000) return t("yesterday");
    if (d < 7 * 86_400_000) return t("daysAgo", { n: Math.floor(d / 86_400_000) });
    return new Date(n).toLocaleDateString(S.lang === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric" });
  }
  function fmtDate(ts) {
    if (!ts) return "—";
    return new Date(Number(ts)).toLocaleString(S.lang === "zh" ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  function fmtSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} ${t("bytes")}`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} ${t("kb")}`;
    return `${(n / 1024 / 1024).toFixed(1)} ${t("mb")}`;
  }
  const levelName = (lv) => t("level" + lv.charAt(0).toUpperCase() + lv.slice(1));
  const statusName = (s) => (s === "handedoff" ? t("handled") : t("active"));
  const strategyName = (s) => s.nativeDisabled ? t("nativeFallback") : s.nativePending ? t("nativePending") : t(s.strategy === "native" ? "nativeStrategy" : "gatewayStrategy");
  const outputCount = (s) => `${fmtN(s.outputs)} / ${s.outputItemThreshold === 0 ? t("outputOff") : s.outputItemThreshold ?? s.replyThreshold}`;

  function addClock(ts) {
    return new Date(Number(ts)).toLocaleTimeString(S.lang === "zh" ? "zh-CN" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  // ---- overview ------------------------------------------------------------
  let overviewRequest = 0;
  async function loadOverview() {
    const id = ++overviewRequest;
    try {
      const data = await api("api/overview");
      if (id !== overviewRequest) return;
      S.overview = data;
      setLive(true);
      renderOverview();
    } catch (e) {
      setLive(false);
      if (!S.overview) renderOverviewError(e);
    }
  }

  function renderOverviewError(e) {
    const list = $("#topList");
    list.replaceChildren(el("div", "recent-empty", `${t("loadFailed")}: ${e?.message || e}`));
  }

  function setNumber(node, value) {
    const to = Number(value) || 0;
    const from = Number(node.dataset.value || 0);
    node.dataset.value = to;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      node.textContent = fmtN(to);
      return;
    }
    const start = performance.now();
    const dur = 460;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      node.textContent = fmtN(Math.round(from + (to - from) * eased));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function renderOverview() {
    const d = S.overview;
    if (!d) return;
    $("#machineName").textContent = d.machine ? `${t("local")} · ${d.machine}` : t("local");
    setNumber($("#statActive"), d.activeSessions);
    const stats = $("#heroStats");
    stats.replaceChildren(
      statNode(d.todayReminders, t("todayReminders")),
      statNode(d.todayHandoffs, t("todayHandoffs")),
      statNode(d.totalSessions, t("totalSessions")),
    );
    const bar = $("#levelbar");
    bar.replaceChildren();
    const total = LEVELS.reduce((s, k) => s + (d.levels?.[k] || 0), 0);
    for (const lv of LEVELS) {
      const n = d.levels?.[lv] || 0;
      const seg = el("span", n ? "lv-" + lv : "zero");
      seg.style.width = total ? `${(n / total) * 100}%` : lv === "low" ? "100%" : "0%";
      if (!n) seg.style.width = "0%";
      bar.append(seg);
    }
    const legend = $("#levelLegend");
    legend.replaceChildren();
    for (const lv of LEVELS) {
      const s = el("span");
      const dot = el("i");
      dot.style.background = LEVEL_COLORS[lv];
      s.append(dot, el("b", null, fmtN(d.levels?.[lv] || 0)), document.createTextNode(" " + levelName(lv)));
      legend.append(s);
    }
    renderTop(d.top || []);
    renderRecent(d.recentHandoff);
    renderFlow(d);
    setLive(true);
  }

  function statNode(n, label) {
    const s = el("span");
    s.append(el("b", null, fmtN(n)), document.createTextNode(label));
    return s;
  }

  function renderTop(items) {
    const list = $("#topList");
    list.replaceChildren();
    if (!items.length) {
      list.append(el("div", "recent-empty", t("noSessions")));
      return;
    }
    for (const s of items) {
      const row = el("div", "mini");
      const dot = el("i", "dot");
      dot.style.background = LEVEL_COLORS[s.level] || LEVEL_COLORS.low;
      const avatar = el("span", "avatar", s.monogram || "??");
      const who = el("div", "who");
      who.append(el("div", "title", s.title));
      const sub = el("div", "sub");
      sub.append(
        document.createTextNode(s.client),
        document.createTextNode(" · " + (s.modelName || s.model || "—")),
        document.createTextNode(` · ${fmtN(s.replies)} ${t("replies")} · ${fmtN(s.outputs)} ${t("outputs")}`),
      );
      who.append(sub);
      const pill = el("span", "lvpill " + s.level, levelName(s.level));
      row.append(dot, avatar, who, pill);
      row.title = `${s.title}\n${s.cwd || ""}`;
      row.addEventListener("click", () => openSessionFromOverview(s.key));
      list.append(row);
    }
  }

  function openSessionFromOverview(key) {
    switchView("sessions");
    loadSessions(true).then(() => {
      S.sessions.detailKey = key;
      S.sessions.detail = null;
      renderSessions();
      openDetail(key);
    });
  }

  async function renderRecent(doc) {
    const box = $("#recentDoc");
    box.replaceChildren();
    if (!doc) {
      box.append(el("div", "recent-empty", t("noRecent")));
      return;
    }
    const wrap = el("div", "recent-doc");
    wrap.append(el("div", "docname", doc.name));
    wrap.append(el("div", "docpath", doc.displayPath || doc.path));
    const snippet = el("div", "snippet", "…");
    wrap.append(snippet);
    const meta = el("div", "meta");
    meta.append(el("span", null, relTime(doc.mtime)), el("span", null, fmtSize(doc.size)));
    const grow = el("span", "grow");
    const open = btn("text", t("openDoc"));
    open.addEventListener("click", () => {
      switchView("docs");
      openDoc(doc.path);
    });
    meta.append(grow, open);
    wrap.append(meta);
    box.append(wrap);
    try {
      const got = await api(`api/doc?path=${encodeURIComponent(doc.path)}`);
      snippet.textContent = plainSnippet(got.text);
    } catch {
      snippet.textContent = "";
    }
  }

  function plainSnippet(md) {
    return String(md || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_`\-\[\]()]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 220);
  }

  // ---- flow diagram --------------------------------------------------------
  function renderFlow(d) {
    const host = $("#flow");
    if (S.flowObserver) {
      S.flowObserver.disconnect();
      S.flowObserver = null;
    }
    host.replaceChildren();
    const clients = [...(d.clients || [])];
    const shown = clients.slice(0, 3);
    if (clients.length > 3) {
      shown.push({ name: `+${clients.length - 3}`, count: clients.slice(3).reduce((s, c) => s + c.count, 0), more: true });
    }
    const left = el("div", "flow-col left");
    for (const c of shown) {
      const node = el("div", "flow-node");
      const dot = el("span", "dot");
      dot.style.background = "var(--fg)";
      dot.style.opacity = c.more ? "0.25" : "0.55";
      const tx = el("span", "tx");
      tx.append(el("span", "nm", c.name), el("span", "ct", `${fmtN(c.count)} ${t("sessions")}`));
      node.append(dot, tx);
      left.append(node);
    }
    const right = el("div", "flow-col right");
    for (const lv of LEVELS) {
      const n = d.levels?.[lv] || 0;
      const node = el("div", "flow-node");
      const dot = el("span", "dot");
      dot.style.background = LEVEL_COLORS[lv];
      const tx = el("span", "tx");
      tx.append(el("span", "nm", levelName(lv)), el("span", "ct", `${fmtN(n)} ${t("sessions")}`));
      node.append(dot, tx);
      right.append(node);
    }
    const mid = el("div", "flow-mid");
    const svg = svgEl("svg", { "aria-hidden": "true" });
    mid.append(svg);
    const hub = el("div", "flow-hub");
    hub.append(icon("handoff"));
    const hubTx = el("div", "flow-hub-tx", "Magpie");
    mid.append(hub, hubTx);
    if (!clients.length) {
      hub.hidden = true;
      hubTx.hidden = true;
      mid.append(el("div", "flow-empty", t("noSessions")));
    }
    host.append(left, mid, right);

    const clientsForDraw = shown.filter((c) => !c.more);
    const draw = () => {
      const W = Math.round(mid.clientWidth);
      const H = Math.round(mid.clientHeight);
      if (!W || !H) return;
      if (svg.dataset.w === String(W) && svg.dataset.h === String(H)) return;
      svg.dataset.w = W;
      svg.dataset.h = H;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.replaceChildren();
      if (!clientsForDraw.length) return;
      const hubX = W / 2;
      const hubY = H / 2;
      const rowH = 34;
      const yOf = (i, n) => (H - n * rowH) / 2 + (i + 0.5) * rowH;
      const curve = (x0, y0, x1, y1) => {
        const mx = (x0 + x1) / 2;
        return `M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
      };
      const maxClient = Math.max(1, ...clientsForDraw.map((c) => c.count));
      const maxLevel = Math.max(1, ...LEVELS.map((lv) => d.levels?.[lv] || 0));
      const addLine = (path, out, color) => {
        const p = svgEl("path", {
          d: path,
          class: "flow-line" + (out ? " out" : " in"),
        });
        if (out) {
          p.style.stroke = color;
          p.style.strokeOpacity = "0.55";
        }
        svg.append(p);
        return p;
      };
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const addDot = (path, color, dur) => {
        if (still) return;
        const dot = svgEl("circle", { r: 1.8, class: "flow-dot" });
        dot.style.fill = color;
        dot.append(svgEl("animateMotion", { path, dur: `${dur}s`, begin: "0s", repeatCount: "indefinite" }));
        svg.append(dot);
      };
      // clients into the hub
      clientsForDraw.forEach((c, i) => {
        const y = yOf(i, clientsForDraw.length);
        const k = Math.max(1, Math.round(9 * c.count / maxClient));
        for (let q = 0; q < k; q++) {
          const yy = y + (q - (k - 1) / 2) * 1.5;
          addLine(curve(0, yy, hubX, hubY), false);
        }
        addDot(curve(0, y, hubX, hubY), "var(--fg-2)", 3.6 + i * 0.4);
      });
      // the hub out to the four levels, coloured by level
      LEVELS.forEach((lv, i) => {
        const y = yOf(i, LEVELS.length);
        const n = d.levels?.[lv] || 0;
        const k = Math.max(n ? 1 : 0, Math.round(9 * n / maxLevel));
        for (let q = 0; q < k; q++) {
          const yy = y + (q - (k - 1) / 2) * 1.5;
          addLine(curve(hubX, hubY, W, yy), true, LEVEL_COLORS[lv]);
        }
        if (n) addDot(curve(hubX, hubY, W, y), LEVEL_COLORS[lv], 2.8 + i * 0.35);
      });
    };
    requestAnimationFrame(draw);
    S.flowObserver = new ResizeObserver(draw);
    S.flowObserver.observe(mid);
  }

  // ---- sessions ------------------------------------------------------------
  let sessionsTimer = 0;
  async function loadSessions(reset = false, quiet = false) {
    const L = S.sessions;
    if (L.loading) return;
    if (reset) {
      L.nextOffset = 0;
      L.items = [];
      L.detail = null;
      L.detailKey = "";
    }
    if (L.nextOffset === null && !reset) return;
    L.loading = true;
    if (!quiet) L.error = "";
    try {
      const offset = reset ? 0 : L.nextOffset;
      const params = new URLSearchParams({
        offset: String(offset),
        limit: "20",
        q: L.q,
        status: L.status,
      });
      const data = await api("api/sessions?" + params.toString());
      if (reset) L.items = data.sessions;
      else L.items = L.items.concat(data.sessions);
      L.total = data.total;
      L.nextOffset = data.nextOffset;
      L.error = "";
      renderSessions();
      setLive(true);
    } catch (e) {
      L.error = String(e?.message || e);
      if (!quiet) toast(`${t("loadFailed")}: ${L.error}`, true);
      setLive(false);
    } finally {
      L.loading = false;
    }
  }

  function renderSessions() {
    const L = S.sessions;
    const list = $("#sessList");
    const frag = document.createDocumentFragment();
    for (const s of L.items) frag.append(sessionRow(s, L.detailKey === s.key));
    list.replaceChildren(frag);
    $("#sessCount").textContent = `${fmtN(L.total)} ${t("sessions")}`;
    const empty = !L.items.length;
    $("#sessList").hidden = empty;
    $("#sessEmpty").hidden = !empty || Boolean(L.q || L.status);
    if (empty && (L.q || L.status)) {
      $("#sessEmpty").hidden = false;
      const b = $("#sessEmpty b");
      b.textContent = t("noMatch");
    } else if (empty) {
      $("#sessEmpty b").textContent = t("noSessionsEmpty");
    }
    $("#sessEnd").hidden = L.nextOffset !== null || empty;
    // an open detail is redrawn from the new row data: keep it open
    if (L.detailKey && L.items.some((x) => x.key === L.detailKey) && L.detail) {
      const holder = list.querySelector(`[data-key="${cssEscape(L.detailKey)}"] .sess-detail`);
      if (holder) holder.replaceChildren(detailBody(L.detail));
    }
  }

  function sessionRow(s, open) {
    const row = el("article", "sess");
    row.dataset.key = s.key;
    const head = el("div", "sess-head");
    head.tabIndex = 0;
    head.setAttribute("role", "button");
    head.setAttribute("aria-expanded", open ? "true" : "false");
    const dot = el("i", "dot " + (s.level === "urgent" ? "urgent" : ""));
    dot.style.background = LEVEL_COLORS[s.level] || LEVEL_COLORS.low;
    const avatar = el("span", "avatar", s.monogram || "??");
    const who = el("div", "who");
    const title = el("div", "title");
    title.append(document.createTextNode(s.title));
    if (s.neverHandoff) title.append(el("span", "force-tag", t("forceTag")));
    if (s.status !== "active") title.append(el("span", "status-tag", statusName(s.status)));
    who.append(title);
    const sub = el("div", "sub");
    sub.append(document.createTextNode(s.client));
    sub.append(el("span", "sep", "·"), document.createTextNode(s.modelName || s.model || t("unknown")));
    if (s.cwdShort) sub.append(el("span", "sep", "·"), document.createTextNode(s.cwdShort));
    sub.append(el("span", "sep", "·"), document.createTextNode(`${fmtN(s.compactions)} ${t("compactions")} · ${fmtN(s.steps)} ${t("steps")}`));
    who.append(sub);
    const strategy = el("div", "sub strategy", strategyName(s));
    strategy.title = s.lastError ? `${strategyName(s)} · ${s.lastError}` : strategyName(s);
    who.append(strategy);
    const mctx = el("span", "mctx");
    const mbar = el("span", "mbar");
    const mfill = el("i", s.level);
    mfill.style.width = `${Math.max(2, Math.min(100, s.replies / s.replyThreshold * 100))}%`;
    mbar.append(mfill);
    mctx.append(mbar, el("b", null, `${t("replies")} ${fmtN(s.replies)}/${s.replyThreshold} · ${t("outputs")} ${outputCount(s)}`));
    who.append(mctx);
    const ctx = el("div", "ctx");
    const bar = el("div", "ctxbar");
    const fill = el("i", s.level);
    fill.style.width = `${Math.max(1.5, Math.min(100, s.replies / s.replyThreshold * 100))}%`;
    bar.append(fill);
    const ctxnum = el("div", "ctxnum");
    ctxnum.append(el("span", null, t("replies")), el("b", null, `${fmtN(s.replies)}/${s.replyThreshold}`));
    const outputnum = el("div", "ctxnum");
    outputnum.append(el("span", null, t("outputs")), el("b", null, outputCount(s)));
    ctx.append(bar, ctxnum, outputnum);
    const pill = el("span", "lvpill " + s.level, s.status === "handedoff" ? t("handled") : levelName(s.level));
    const when = el("div", "when", relTime(s.updatedAt));
    const actions = el("div", "actions");
    if (s.status === "active") {
      const handoff = btn("", "", t("force"));
      handoff.dataset.act = "handoff";
      handoff.append(icon("handoff"));
      const never = btn(s.neverHandoff ? "on" : "", "", s.neverHandoff ? t("allowHandoff") : t("mute"));
      never.dataset.act = s.neverHandoff ? "allow" : "never";
      never.setAttribute("aria-pressed", String(s.neverHandoff));
      never.append(icon("mute"));
      actions.append(handoff, never);
    } else {
      const resume = btn("", "", t("resume"));
      resume.dataset.act = "resume";
      resume.append(icon("refresh"));
      actions.append(resume);
    }
    head.append(dot, avatar, who, ctx, pill, when, actions);
    head.addEventListener("keydown", (e) => {
      if (e.target.closest("[data-act]")) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleDetail(s.key);
      }
    });
    row.append(head);
    const detail = el("div", "sess-detail");
    detail.hidden = !open;
    row.append(detail);
    return row;
  }

  function cssEscape(s) {
    if (window.CSS?.escape) return CSS.escape(s);
    return String(s).replace(/["\\]/g, "\\$&");
  }

  async function toggleDetail(key) {
    const L = S.sessions;
    if (L.detailKey === key) {
      L.detailKey = "";
      L.detail = null;
      renderSessions();
      return;
    }
    L.detailKey = key;
    L.detail = null;
    renderSessions();
    await openDetail(key);
  }

  async function openDetail(key) {
    const L = S.sessions;
    try {
      const data = await api(`api/session?key=${encodeURIComponent(key)}`);
      if (L.detailKey !== key) return;
      L.detail = data;
      renderSessions();
    } catch (e) {
      toast(`${t("loadFailed")}: ${e?.message || e}`, true);
    }
  }

  function detailBody(d) {
    const wrap = el("div");
    const grid = el("div", "detail-grid");
    const left = el("div", "detail-left");
    const chartCard = el("div", "chart-card");
    const ch = el("div", "chart-head");
    ch.append(el("h3", null, t("detailPressure")), el("span", null, t("detailPressureSub")));
    chartCard.append(ch);
    chartCard.append(pressureChart(d));
    chartCard.append(chartLegend(d.session));
    left.append(chartCard);

    const ev = el("div", "detail-section");
    const eh = el("h3");
    eh.append(document.createTextNode(t("events")), el("span", null, `${fmtN(d.events.length)}`));
    ev.append(eh);
    ev.append(eventList(d.events));
    left.append(ev);

    grid.append(left);
    grid.append(factsPanel(d.session));
    wrap.append(grid);

    const doc = el("div", "detail-section");
    const dh = el("h3");
    dh.append(document.createTextNode(t("handoffDoc")), el("span", null, d.docs?.length ? `${d.docs.length}` : ""));
    doc.append(dh);
    if (!d.docs?.length) {
      doc.append(el("div", "detail-muted", t("noDoc")));
    } else {
      const box = el("div", "detail-doc");
      const head = el("div", "doc-head");
      head.append(el("span", "docname", d.docs[0].name));
      const open = btn("text", t("openDoc"));
      open.addEventListener("click", () => {
        switchView("docs");
        openDoc(d.docs[0].path);
      });
      head.append(open);
      box.append(head);
      const body = el("div", "md");
      box.append(body);
      api(`api/doc?path=${encodeURIComponent(d.docs[0].path)}`)
        .then((got) => body.replaceChildren(renderMarkdown(got.text)))
        .catch(() => body.append(el("div", "detail-muted", t("docNotFound"))));
      doc.append(box);
    }
    wrap.append(doc);
    return wrap;
  }

  function factsPanel(s) {
    const box = el("div", "facts");
    const fact = (k, v) => {
      const row = el("div", "fact");
      row.append(el("span", "k", k), el("span", "v", v));
      box.append(row);
    };
    fact(t("client"), s.client);
    fact(t("model"), s.modelName || s.model || "—");
    fact(t("folder"), s.cwdDisplay || s.cwd || "—");
    fact(t("window"), s.window ? fmtCompact(s.window) + " tokens" : "—");
    fact(t("tokens"), s.lastInputTokens ? `${fmtCompact(s.lastInputTokens)} (${fmtPct(s.ratio)})` : "—");
    fact(t("replies"), `${s.replies} / ${s.replyThreshold}`);
    fact(t("outputs"), outputCount(s));
    fact(t("compressionStrategy"), strategyName(s));
    fact(t("nativeSignals"), fmtN(s.signalAttempts));
    fact(t("compactions"), fmtN(s.compactions));
    if (s.lastError) fact(t("recentError"), s.lastError);
    fact(t("turn"), fmtN(s.turns));
    fact(t("steps"), fmtN(s.steps));
    fact(t("reminders"), fmtN(s.reminders));
    fact(t("created"), fmtDate(s.createdAt));
    fact(t("updated"), relTime(s.updatedAt));
    return box;
  }

  function eventList(events) {
    if (!events.length) return el("div", "detail-muted", t("noEvents"));
    const box = el("div", "event-list");
    const names = {
      compact: "自动压缩",
      "compact-failed": "压缩失败",
      handoff: "已交接",
      never: "永不交接",
      allow: "允许交接",
      error: "处理失败",
      "history-reset": "客户端历史已变更",
      "native-signal": "已发送原生压缩信号",
      "native-compact": "原生压缩已完成",
      "native-fallback": "已回退网关摘要",
      force: t("kindForce"),
      mute: t("kindMute"),
      handled: t("kindHandled"),
      resume: t("kindResume"),
      unmute: t("kindResume"),
      unhandle: t("kindResume"),
      "force-consumed": t("kindConsumed"),
    };
    for (const e of events) {
      const row = el("div", "event");
      const when = el("span", "when", fmtDate(e.ts));
      const kind = el("span", "kind " + (e.kind || ""), names[e.kind] || e.kind || "—");
      const what = el("span", "what", e.kind === "compact" ? `${e.before} → ${e.after} 条回复 · 累计 ${e.compactions} 次` : e.error || e.reason || `${fmtN(e.replies)} 条回复`);
      row.append(when, kind, what);
      box.append(row);
    }
    return box;
  }

  function chartLegend(session) {
    const box = el("div", "chart-legend");
    const item = (color, label) => {
      const s = el("span");
      const i = el("i");
      i.style.background = color;
      s.append(i, document.createTextNode(label));
      return s;
    };
    box.append(item("var(--accent)", t("replies")));
    if (currentThresholds(session).outputItemThreshold > 0) box.append(item("var(--c1)", t("outputs")));
    return box;
  }

  // ---- pressure chart ------------------------------------------------------
  function pressureChart(d) {
    const samples = (d.samples || []).filter((s) => Number(s.ts) > 0);
    const thresholds = currentThresholds(d.session);
    if (!samples.length) return el("div", "chart-empty", t("noCurve"));
    const wrap = el("div", "chart-wrap");
    const box = el("div", "chart");
    const tip = el("div", "chart-tip");
    tip.hidden = true;
    wrap.append(box, tip);
    let geom = null;
    let drawnW = 0;

    const draw = () => {
      const W = Math.max(300, Math.round(box.clientWidth || 0));
      if (W === drawnW) return;
      drawnW = W;
      const H = 176;
      const pad = { l: 34, r: 12, t: 12, b: 22 };
      const innerW = W - pad.l - pad.r;
      const innerH = H - pad.t - pad.b;
      const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" });
      box.replaceChildren(svg);
      const y = (v) => pad.t + innerH * (1 - Math.min(1.25, Math.max(0, v)) / 1.25);
      for (const p of [0, 0.5, 1]) {
        svg.append(svgEl("line", { x1: pad.l, x2: W - pad.r, y1: y(p), y2: y(p), class: "grid" + (p === 1 ? " urgent" : "") }));
        const label = svgEl("text", { x: pad.l - 6, y: y(p) + 3.4, class: "axis", "text-anchor": "end" });
        label.textContent = p === 1 ? "100%" : p === 0.5 ? "50%" : "0";
        svg.append(label);
      }
      const t0 = Number(samples[0].ts);
      const t1 = Number(samples[samples.length - 1].ts);
      const span = Math.max(1, t1 - t0);
      const x = (ts) => pad.l + innerW * ((ts - t0) / span);
      const series = [{ key: "replies", cls: "ctx", denom: thresholds.replyThreshold, area: true }];
      if (thresholds.outputItemThreshold > 0) series.push({ key: "outputs", cls: "steps", denom: thresholds.outputItemThreshold });
      const points = {};
      for (const s of samples) {
        for (const ser of series) {
          if (!points[ser.key]) points[ser.key] = [];
          const v = ser.key === "ratio" ? Number(s.ratio) || 0 : Number(s[ser.key]) || 0;
          points[ser.key].push([x(Number(s.ts)), y(v / Math.max(1, ser.denom))]);
        }
      }
      for (const ser of series) {
        const pts = points[ser.key];
        if (!pts?.length) continue;
        const dPath = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
        if (ser.area) {
          svg.append(svgEl("path", {
            d: `${dPath} L${pts[pts.length - 1][0].toFixed(1)},${(pad.t + innerH).toFixed(1)} L${pts[0][0].toFixed(1)},${(pad.t + innerH).toFixed(1)} Z`,
            class: "area",
          }));
        }
        svg.append(svgEl("path", { d: dPath, class: "line " + ser.cls }));
      }
      const l1 = svgEl("text", { x: pad.l, y: H - 5, class: "axis" });
      l1.textContent = addClock(t0);
      const l2 = svgEl("text", { x: W - pad.r, y: H - 5, class: "axis", "text-anchor": "end" });
      l2.textContent = addClock(t1);
      svg.append(l1, l2);
      const hline = svgEl("line", { x1: 0, x2: 0, y1: pad.t, y2: pad.t + innerH, class: "hoverline" });
      const hdot = svgEl("circle", { cx: 0, cy: 0, r: 3.2, class: "hoverdot" });
      svg.append(hline, hdot);
      geom = { W, H, pad, innerW, t0, t1, span, x, y, hline, hdot, svg };
    };

    const move = (event) => {
      if (!geom) return;
      const rect = box.getBoundingClientRect();
      if (!rect.width) return;
      const px = ((event.clientX - rect.left) / rect.width) * geom.W;
      const rel = Math.min(1, Math.max(0, (px - geom.pad.l) / geom.innerW));
      const ts = geom.t0 + rel * geom.span;
      let best = samples[0];
      let dist = Infinity;
      for (const s of samples) {
        const dd = Math.abs(Number(s.ts) - ts);
        if (dd < dist) {
          dist = dd;
          best = s;
        }
      }
      const bx = geom.x(Number(best.ts));
      const by = geom.y(Number(best.replies) / thresholds.replyThreshold);
      geom.hline.setAttribute("x1", bx);
      geom.hline.setAttribute("x2", bx);
      geom.hline.style.opacity = "1";
      geom.hdot.setAttribute("cx", bx);
      geom.hdot.setAttribute("cy", by);
      geom.hdot.style.opacity = "1";
      tip.hidden = false;
      tip.textContent = `${addClock(best.ts)} · ${fmtN(best.replies)} ${t("replies")}`;
      if (thresholds.outputItemThreshold > 0) tip.textContent += ` · ${fmtN(best.outputs)} ${t("outputs")}`;
      const left = (bx / geom.W) * rect.width;
      tip.style.left = Math.max(4, Math.min(rect.width - 150, left + 8)) + "px";
      tip.style.top = "4px";
    };
    box.addEventListener("mousemove", move);
    box.addEventListener("mouseleave", () => {
      if (geom) {
        geom.hline.style.opacity = "0";
        geom.hdot.style.opacity = "0";
      }
      tip.hidden = true;
    });
    requestAnimationFrame(draw);
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(draw).observe(box);
    return wrap;
  }

  function currentThresholds(session) {
    const o = S.options || {};
    const replyThreshold = Number(o.replyThreshold || session?.replyThreshold || 85);
    return { replyThreshold, outputItemThreshold: Number(o.outputItemThreshold ?? session?.outputItemThreshold ?? replyThreshold) };
  }

  async function act(key, action) {
    try {
      const res = await api("api/action", { method: "POST", body: JSON.stringify({ key, action }) });
      if (!res?.ok) throw new Error(res?.error || "action failed");
      const item = S.sessions.items.find((s) => s.key === key);
      if (item) {
        item.status = res.status || item.status;
        item.neverHandoff = res.neverHandoff ?? item.neverHandoff;
      }
      renderSessions();
      if (S.sessions.detailKey === key && S.sessions.detail) {
        S.sessions.detail.session.status = item?.status || S.sessions.detail.session.status;
      }
      toast(action === "handoff" ? t("toastForce") : action === "never" ? "已开启永不交接，自动压缩照常" : action === "allow" ? "已允许自动交接" : t("toastResume"));
      loadSessions(true);
      loadOverview();
    } catch (e) {
      toast(`${t("saveFailed")}: ${e?.message || e}`, true);
    }
  }

  // ---- summary -------------------------------------------------------------
  let summaryRequest = 0;
  async function loadMachines(force = false) {
    const id = ++summaryRequest;
    S.summary.loading = true;
    renderSummary();
    try {
      const data = await api("api/machines" + (force ? "?force=1" : ""));
      if (id !== summaryRequest) return;
      S.summary = { ...S.summary, ...data, loading: false, fetchedAt: Date.now() };
      renderSummary();
      setLive(true);
    } catch (e) {
      if (id !== summaryRequest) return;
      S.summary = { ...S.summary, loading: false, errors: [String(e?.message || e)] };
      renderSummary();
      setLive(false);
    }
  }

  function renderSummary() {
    const grid = $("#machineGrid");
    if (S.summary.loading && !S.summary.local) {
      grid.replaceChildren(skeletonCard(), skeletonCard(), skeletonCard());
      $("#summaryEmpty").hidden = true;
      $("#summaryErrors").hidden = true;
      return;
    }
    const cards = [];
    if (S.summary.local) cards.push(machineCard(S.summary.local, true));
    for (const m of S.summary.remote || []) cards.push(machineCard(m, false));
    grid.replaceChildren(...cards);
    const empty = !S.summary.configured;
    $("#summaryEmpty").hidden = !empty;
    const errs = S.summary.errors || [];
    $("#summaryErrors").hidden = !errs.length;
    $("#summaryErrors").textContent = errs.join(" · ");
    const pub = $("#publishBtn");
    pub.disabled = !S.summary.configured;
    pub.title = S.summary.configured ? "" : t("notConfigured");
  }

  function skeletonCard() {
    return el("div", "machine-skeleton");
  }

  function machineCard(m, local) {
    const card = el("section", "card machine" + (local ? " local" : ""));
    const head = el("div", "machine-head");
    head.append(el("div", "mname", m.machine || t("unknown")), el("span", "chip", local ? t("local") : t("remote")));
    card.append(head);
    const fresh = el("div", "machine-fresh" + (Date.now() - (m.updatedAt || 0) > 30 * 60_000 ? " stale" : ""));
    fresh.append(el("i"), document.createTextNode(m.updatedAt ? relTime(m.updatedAt) : "—"));
    card.append(fresh);

    const big = el("div", "machine-big");
    big.append(el("b", null, fmtN(m.activeSessions)), el("span", null, t("machineSessions")));
    card.append(big);
    const levels = el("div", "machine-levels");
    const total = LEVELS.reduce((s, k) => s + (m.levels?.[k] || 0), 0);
    for (const lv of LEVELS) {
      const n = m.levels?.[lv] || 0;
      if (!n) continue;
      const seg = el("span");
      seg.style.width = `${(n / Math.max(1, total)) * 100}%`;
      seg.style.background = LEVEL_COLORS[lv];
      levels.append(seg);
    }
    if (!total) levels.append(el("span"));
    card.append(levels);
    const stats = el("div", "machine-stats");
    const st = (label, n) => {
      const s = el("span");
      s.append(el("b", null, fmtN(n)), document.createTextNode(label));
      return s;
    };
    stats.append(st(t("machineReminders"), m.todayReminders), st(t("machineHandoffs"), m.todayHandoffs), st(t("totalSessions"), m.totalSessions));
    card.append(stats);
    if (m.top?.length) {
      const top = el("div", "machine-top");
      top.append(el("div", "top-label", t("topSession")));
      const first = m.top[0];
      top.append(el("div", "top-title", first.title || t("noSessions")));
      const sub = el("div", "top-sub");
      sub.append(el("span", "lvpill " + (first.level || "low"), levelName(first.level || "low")));
      sub.append(el("span", null, `${first.client || ""} · ${first.model || ""} · ${fmtN(first.replies)} ${t("replies")}` + (Number.isFinite(first.outputs) ? ` · ${fmtN(first.outputs)} ${t("outputs")}` : "")));
      top.append(sub);
      card.append(top);
    }
    const foot = el("div", "machine-foot");
    foot.append(el("span", null, local ? t("localSummary") : "summaries/"));
    foot.append(el("span", null, m.updatedAt ? fmtDate(m.updatedAt) : "—"));
    card.append(foot);
    return card;
  }

  async function publishSummary() {
    try {
      const res = await api("api/summary/publish", { method: "POST", body: "{}" });
      toast(t("toastPublished"), false);
      return res;
    } catch (e) {
      toast(`${t("saveFailed")}: ${e?.message || e}`, true);
      return null;
    }
  }

  // ---- documents -----------------------------------------------------------
  let docsRequest = 0;
  async function loadDocs(reset = false) {
    const D = S.docs;
    if (D.loading) return;
    if (reset) {
      D.items = [];
      D.nextOffset = 0;
    }
    if (D.nextOffset === null && !reset) return;
    D.loading = true;
    try {
      const params = new URLSearchParams({ offset: String(reset ? 0 : D.nextOffset), limit: "20", q: D.q });
      const data = await api("api/docs?" + params.toString());
      D.items = reset ? data.docs : D.items.concat(data.docs);
      D.total = data.total;
      D.nextOffset = data.nextOffset;
      renderDocs();
      if (!D.selected && D.items.length && window.innerWidth > 900) openDoc(D.items[0].path, true);
      setLive(true);
    } catch (e) {
      toast(`${t("loadFailed")}: ${e?.message || e}`, true);
      setLive(false);
    } finally {
      D.loading = false;
    }
  }

  function renderDocs() {
    const D = S.docs;
    const box = $("#docItems");
    box.replaceChildren();
    for (const d of D.items) {
      const item = el("button", "doc-item" + (D.selected === d.path ? " on" : ""));
      item.type = "button";
      item.dataset.path = d.path;
      item.append(el("div", "dname", d.name));
      item.append(el("div", "dsub", d.cwdDisplay || d.cwd || ""));
      const meta = el("div", "dmeta");
      meta.append(el("span", null, relTime(d.mtime)), el("span", null, fmtSize(d.size)));
      item.append(meta);
      item.addEventListener("click", () => openDoc(d.path));
      box.append(item);
    }
    if (!D.items.length) {
      box.append(el("div", "empty-state", D.q ? t("noMatch") : t("noDocs")));
    }
    $("#docCount").textContent = `${fmtN(D.total)} ${t("docs")}`;
    if (D.selected && !D.items.some((d) => d.path === D.selected)) {
      // the open document is outside the current filter; keep its text
    }
  }

  async function openDoc(path, quiet = false) {
    const D = S.docs;
    D.selected = path;
    renderDocs();
    const layout = $("#docsLayout");
    if (window.innerWidth <= 900) layout.classList.add("reading");
    try {
      const doc = await api(`api/doc?path=${encodeURIComponent(path)}`);
      D.text = doc.text;
      renderReader(doc);
      setLive(true);
    } catch (e) {
      renderReader({ name: basename(path), path, text: "", error: String(e?.message || e) });
      if (!quiet) toast(`${t("docNotFound")}`, true);
    }
  }

  function basename(p) {
    return String(p || "").split(/[\\/]/).pop() || "";
  }

  function renderReader(doc) {
    const box = $("#docReader");
    box.replaceChildren();
    box.scrollTop = 0;
    const head = el("div", "reader-head");
    const back = btn("btn reader-back", t("docsBack"));
    back.addEventListener("click", () => $("#docsLayout").classList.remove("reading"));
    const who = el("div", "who");
    who.append(el("h2", null, doc.name || basename(doc.path)));
    who.append(el("div", "path", doc.displayPath || doc.path || ""));
    const meta = el("div", "meta");
    if (doc.mtime) meta.append(el("span", null, fmtDate(doc.mtime)));
    if (doc.size) meta.append(el("span", null, fmtSize(doc.size)));
    who.append(meta);
    head.append(back, who);
    box.append(head);
    if (doc.error || !doc.text) {
      box.append(el("div", "empty-state", doc.error || t("docNotFound")));
      return;
    }
    const body = el("div", "md");
    body.append(renderMarkdown(doc.text));
    box.append(body);
  }

  // ---- markdown ------------------------------------------------------------
  function renderMarkdown(text) {
    const frag = document.createDocumentFragment();
    const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    let i = 0;
    let para = [];
    const flush = () => {
      if (!para.length) return;
      const p = document.createElement("p");
      appendInline(p, para.join(" "));
      frag.append(p);
      para = [];
    };
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line)) {
        flush();
        const lang = line.slice(3).trim();
        const code = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
        i++;
        const pre = document.createElement("pre");
        const c = document.createElement("code");
        if (lang) c.dataset.lang = lang;
        c.textContent = code.join("\n");
        pre.append(c);
        frag.append(pre);
        continue;
      }
      if (!line.trim()) {
        flush();
        i++;
        continue;
      }
      const h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) {
        flush();
        const level = Math.min(6, h[1].length);
        const node = document.createElement("h" + level);
        appendInline(node, h[2].trim());
        frag.append(node);
        i++;
        continue;
      }
      if (/^([-*_])\1{2,}\s*$/.test(line.trim())) {
        flush();
        frag.append(document.createElement("hr"));
        i++;
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        flush();
        const list = document.createElement("ul");
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInline(li, lines[i].replace(/^\s*[-*+]\s+/, ""));
          list.append(li);
          i++;
        }
        frag.append(list);
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        flush();
        const list = document.createElement("ol");
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInline(li, lines[i].replace(/^\s*\d+[.)]\s+/, ""));
          list.append(li);
          i++;
        }
        frag.append(list);
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        flush();
        const quote = document.createElement("blockquote");
        const inner = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) inner.push(lines[i++].replace(/^\s*>\s?/, ""));
        appendInline(quote, inner.join(" "));
        frag.append(quote);
        continue;
      }
      // a table row: keep the raw line readable rather than pretending
      if (/^\s*\|.*\|\s*$/.test(line)) {
        flush();
        const pre = document.createElement("pre");
        const c = document.createElement("code");
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
        c.textContent = rows.join("\n");
        pre.append(c);
        frag.append(pre);
        continue;
      }
      para.push(line.trim());
      i++;
    }
    flush();
    return frag;
  }

  function appendInline(root, text) {
    // **bold**, `code`, [text](http(s)://...), and the rest as text.
    const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g;
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) root.append(document.createTextNode(text.slice(last, m.index)));
      const raw = m[0];
      if (raw.startsWith("**")) {
        const b = document.createElement("strong");
        b.textContent = raw.slice(2, -2);
        root.append(b);
      } else if (raw.startsWith("`")) {
        const c = document.createElement("code");
        c.textContent = raw.slice(1, -1);
        root.append(c);
      } else {
        const mm = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(raw);
        const a = document.createElement("a");
        a.textContent = mm[1];
        a.href = mm[2];
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        root.append(a);
      }
      last = m.index + raw.length;
    }
    if (last < text.length) root.append(document.createTextNode(text.slice(last)));
  }

  // ---- settings ------------------------------------------------------------
  let settingsRequest = 0;
  async function loadSettings(forceCatalog = false) {
    const id = ++settingsRequest;
    try {
      if (!S.options) {
        const apiOptions = await api("api/options");
        S.options = { ...apiOptions };
        S.settings.draft = JSON.parse(JSON.stringify(apiOptions));
      }
      if (!S.catalog || forceCatalog) {
        try {
          S.catalog = await api("api/catalog" + (forceCatalog ? "?force=1" : ""));
          const allowed = new Set(["gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-astra"]);
          S.catalog.providers = (S.catalog.providers || []).map(p => ({ ...p, models: p.models.filter(m => allowed.has(m.bare)) })).filter(p => p.models.length);
          S.catalogAt = Date.now();
          S.catalogError = S.catalog?.error ? String(S.catalog.error) : "";
          S.catalog.providers?.forEach((p) => {
            const on = providerHasSelection(p);
            if (on) S.settings.open.add(p.id);
          });
        } catch (e) {
          S.catalogError = String(e?.message || e);
        }
      }
      if (id !== settingsRequest) return;
      renderSettings();
    } catch (e) {
      S.catalogError = String(e?.message || e);
      renderSettings();
    }
  }

  function selectedPatterns() {
    return new Set((S.settings.draft?.models || S.options?.models || []).map(String));
  }

  function providerHasSelection(p) {
    const pats = selectedPatterns();
    return pats.has(p.id + "/*") || p.models.some((m) => pats.has(m.id) || pats.has(m.bare));
  }

  function providerState(p) {
    const pats = selectedPatterns();
    const wildcard = pats.has(p.id + "/*");
    const selected = p.models.filter((m) => wildcard || pats.has(m.id) || pats.has(m.bare)).length;
    return { wildcard, selected, all: p.models.length > 0 && selected === p.models.length, some: selected > 0 && selected < p.models.length };
  }

  function renderSettings() {
    renderChips();
    renderProviders();
    renderThresholds();
    renderPrefs();
    renderForm();
    renderSaveBar();
  }

  function renderChips() {
    const box = $("#modelChips");
    box.replaceChildren();
    const pats = selectedPatterns();
    const catalog = S.catalog;
    if (!catalog?.providers) return;
    const chips = [];
    for (const p of catalog.providers) {
      const st = providerState(p);
      if (st.wildcard) chips.push({ label: p.id, note: t("all") });
      else if (st.selected) chips.push({ label: p.id, note: `${st.selected}/${p.models.length}` });
    }
    if (!chips.length) {
      box.append(el("span", "chip more", t("noneSelected")));
      return;
    }
    for (const c of chips.slice(0, 12)) {
      const chip = el("span", "chip");
      chip.append(el("b", null, c.label), document.createTextNode(c.note));
      box.append(chip);
    }
    if (chips.length > 12) box.append(el("span", "chip more", `+${chips.length - 12}`));
  }

  function renderProviders() {
    const box = $("#providerList");
    const catalog = S.catalog;
    if (!catalog?.providers?.length) {
      box.replaceChildren();
      const note = $("#catalogNote");
      note.hidden = false;
      note.className = "set-note err";
      note.textContent = `${t("catalogFailed")}: ${S.catalogError || ""}. ${t("catalogFailedHint")}`;
      return;
    }
    const note = $("#catalogNote");
    note.hidden = !S.catalogError;
    if (S.catalogError) {
      note.className = "set-note err";
      note.textContent = `${t("catalogFailed")}: ${S.catalogError}. ${t("catalogFailedHint")}`;
    }
    const q = S.settings.q.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    let shown = 0;
    for (const p of catalog.providers) {
      const matchProvider = !q || p.id.toLowerCase().includes(q);
      const models = p.models.filter((m) => !q || matchProvider || m.display.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
      if (q && !matchProvider && models.length === 0) continue;
      shown++;
      const st = providerState(p);
      const prov = el("div", "provider" + (S.settings.open.has(p.id) ? " open" : ""));
      prov.dataset.provider = p.id;
      const head = el("div", "provider-head");
      const caret = btn("prov-caret");
      caret.append(icon("chev"));
      caret.addEventListener("click", () => {
        if (S.settings.open.has(p.id)) S.settings.open.delete(p.id);
        else S.settings.open.add(p.id);
        renderProviders();
      });
      const name = el("button", "prov-name");
      name.type = "button";
      name.append(document.createTextNode(p.id), el("span", "n", `${p.models.length}`));
      name.addEventListener("click", () => {
        if (S.settings.open.has(p.id)) S.settings.open.delete(p.id);
        else S.settings.open.add(p.id);
        renderProviders();
      });
      const state = el("span", "prov-state" + (st.all ? " on" : ""), st.wildcard ? t("all") : st.all ? t("all") : st.some ? `${st.selected}/${p.models.length}` : "");
      const cb = btn("prov-check" + (st.all ? " on" : "") + (st.some ? " mixed" : ""));
      cb.setAttribute("role", "checkbox");
      cb.setAttribute("aria-checked", st.all ? "true" : st.some ? "mixed" : "false");
      cb.title = t("providerAll");
      if (st.all) cb.append(icon("check"));
      else if (st.some) cb.textContent = "−";
      cb.addEventListener("click", () => toggleProvider(p, !st.all));
      head.append(caret, name, state, cb);
      prov.append(head);
      const body = el("div", "provider-body");
      const modelsBox = el("div", "models");
      for (const m of models) {
        const on = st.wildcard || selectedPatterns().has(m.id) || selectedPatterns().has(m.bare);
        const row = el("label", "model-row");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = on;
        box.addEventListener("change", () => toggleModel(p, m, box.checked));
        const display = el("span", "mdisplay", m.display || m.id);
        const ctx = el("span", "mctx", m.context ? fmtCompact(m.context) : "");
        row.append(box, display, ctx);
        row.title = m.id;
        modelsBox.append(row);
      }
      body.append(modelsBox);
      prov.append(body);
      frag.append(prov);
    }
    if (!shown) {
      frag.append(el("div", "set-note", t("noMatch")));
    }
    box.replaceChildren(frag);
  }

  function toggleProvider(p, on) {
    const pats = selectedPatterns();
    const wildcard = p.id + "/*";
    for (const m of p.models) {
      pats.delete(m.id);
      pats.delete(m.bare);
    }
    pats.delete(wildcard);
    if (on) pats.add(wildcard);
    S.settings.draft.models = [...pats];
    markDirty();
    renderChips();
    renderProviders();
  }

  function toggleModel(p, m, on) {
    const pats = selectedPatterns();
    const wildcard = p.id + "/*";
    if (pats.has(wildcard)) {
      pats.delete(wildcard);
      for (const mm of p.models) if (mm.id !== m.id) pats.add(mm.id);
    }
    pats.delete(m.id);
    pats.delete(m.bare);
    if (on) pats.add(m.id);
    S.settings.draft.models = [...pats];
    markDirty();
    renderChips();
    renderProviders();
  }

  // 回复和输出项独立触发，原生策略只启用已实测通过的组合。
  function renderThresholds() {
    const box = $("#thresholdTable"), d = S.settings.draft;
    if (!box || !d) return;
    box.replaceChildren();
    for (const [key, type, min, max] of [["replyThreshold", "number", 2, 99], ["maxCompactions", "number", 1, 100], ["compactModel", "text"]]) {
      const row = el("label", "form-row" + (key === "compactModel" ? " wide" : ""));
      const field = document.createElement("input");
      field.type = type;
      field.id = key;
      field.value = d[key] ?? (key === "replyThreshold" ? 85 : key === "maxCompactions" ? 3 : "");
      if (min) { field.min = min; field.max = max; field.step = "1"; }
      field.addEventListener("input", () => { d[key] = type === "number" ? Number(field.value) : field.value; markDirty(); validateThresholds(); });
      row.append(el("span", null, t(key)), field);
      box.append(row);
    }
    const selectRow = (key, label, value, choices, change, wide = false) => {
      const row = el("label", "form-row" + (wide ? " wide" : ""));
      const field = el("select", "select");
      field.id = key;
      for (const [v, text] of choices) {
        const option = el("option", null, text);
        option.value = v;
        field.append(option);
      }
      field.value = value;
      field.addEventListener("change", () => { change(field.value); markDirty(); validateThresholds(); });
      row.append(el("span", null, label), field);
      box.append(row);
      return field;
    };
    selectRow("compressionStrategy", t("compressionStrategy"), d.compressionStrategy || "native-first",
      [["native-first", t("nativeFirst")], ["gateway", t("gatewayOnly")]],
      (value) => { d.compressionStrategy = value; }, true);
    const outputMode = d.outputItemThreshold == null ? "follow" : Number(d.outputItemThreshold) === 0 ? "off" : "custom";
    selectRow("outputItemMode", t("outputItemThreshold"), outputMode,
      [["follow", t("outputFollow")], ["custom", t("outputCustom")], ["off", t("outputOff")]],
      (value) => {
        d.outputItemThreshold = value === "follow" ? null : value === "off" ? 0 : Number(d.replyThreshold || 85);
        renderThresholds();
      });
    const outputRow = el("label", "form-row");
    const output = el("input");
    output.id = "outputItemThreshold";
    output.type = "number";
    output.min = "1"; output.max = "100000"; output.step = "1";
    output.value = outputMode === "custom" ? d.outputItemThreshold : d.replyThreshold;
    output.disabled = outputMode !== "custom";
    output.addEventListener("input", () => { d.outputItemThreshold = Number(output.value); markDirty(); validateThresholds(); });
    outputRow.append(el("span", null, t("outputCustom")), output);
    box.append(outputRow, el("p", "form-help wide", t("outputHint")));
    d.clientStrategies = { ...(d.clientStrategies || {}) };
    for (const [key, label] of [["codex", "Codex"], ["zcode", "ZCode CLI"], ["dsh", "DSH"], ["claude", "Claude Code"]]) {
      selectRow(`clientStrategy-${key}`, label, d.clientStrategies[key] || "auto",
        [["auto", t("clientAuto")], ["gateway", t("clientGateway")]],
        (value) => { d.clientStrategies[key] = value; });
    }
    box.append(el("p", "form-help wide", t("strategyHint")));
    const row = el("div", "pref-row");
    const label = el("div", "who");
    label.append(el("b", null, t("autoCompact")), el("span", null, t("autoCompactHint")));
    const toggle = btn("lib-switch" + (d.autoCompact ? " on" : ""), "", t("autoCompact"));
    toggle.id = "autoCompactSwitch";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-label", t("autoCompact"));
    toggle.setAttribute("aria-checked", String(Boolean(d.autoCompact)));
    toggle.addEventListener("click", () => { d.autoCompact = !d.autoCompact; markDirty(); renderThresholds(); });
    row.append(label, toggle);
    box.append(row);
    validateThresholds();
  }
  function thresholdsValid(d) {
    const output = $("#outputItemThreshold");
    return Number.isInteger(Number(d.replyThreshold)) && d.replyThreshold >= 2 && d.replyThreshold <= 99 &&
      (d.outputItemThreshold == null || Number.isInteger(Number(d.outputItemThreshold)) && d.outputItemThreshold >= 0 && d.outputItemThreshold <= 100000) &&
      (!output || output.disabled || output.checkValidity()) &&
      ["native-first", "gateway"].includes(d.compressionStrategy || "native-first") &&
      Object.values(d.clientStrategies || {}).every((v) => ["auto", "gateway"].includes(v)) &&
      Number.isInteger(Number(d.maxCompactions)) && d.maxCompactions >= 1 && d.maxCompactions <= 100 && Boolean(d.compactModel?.trim());
  }
  function validateThresholds() {
    const note = $("#thresholdNote"), d = S.settings.draft;
    if (!note || !d) return true;
    const ok = thresholdsValid(d);
    note.hidden = ok;
    note.textContent = ok ? "" : t("invalidThreshold");
    return ok;
  }

  function renderPrefs() {
    const d = S.settings.draft;
    if (!d) return;
    const sw = $("#enabledSwitch");
    sw.classList.toggle("on", Boolean(d.enabled));
    sw.setAttribute("aria-checked", d.enabled ? "true" : "false");
    for (const b of $$("#langSeg [data-lang]")) b.classList.toggle("on", (b.dataset.lang || "zh") === (d.language || "zh"));
    for (const b of $$("#publishSeg [data-min]")) b.classList.toggle("on", Number(b.dataset.min) === Number(d.publishMinutes || 0));
    requestAnimationFrame(moveThumb);
  }

  function renderForm() {
    const d = S.settings.draft;
    if (!d) return;
    const set = (id, v) => {
      const n = $(id);
      if (document.activeElement !== n) n.value = v ?? "";
    };
    set("#sumEndpoint", d.summaryEndpoint);
    set("#sumBucket", d.summaryBucket);
    set("#sumAccess", d.summaryAccessKey);
    if (document.activeElement !== $("#sumSecret")) $("#sumSecret").value = "";
    $("#sumSecret").placeholder = d.summarySecretKeySet ? t("secretKeep") : t("secretPlaceholder");
    $("#summaryStatus").textContent = "";
  }

  function renderSaveBar() {
    const dirty = Boolean(S.settings.dirty);
    $("#saveBtn").disabled = !dirty || S.settings.busy;
    const state = $("#saveState");
    state.textContent = S.settings.busy ? t("saving") : dirty ? t("unsaved") : t("saved");
    state.classList.toggle("err", false);
  }

  function markDirty() {
    S.settings.dirty = true;
    renderSaveBar();
  }

  async function saveSettings(quiet = false) {
    const d = S.settings.draft;
    if (!d) return false;
    if (!thresholdsValid(d)) {
      validateThresholds();
      toast(t("invalidThreshold"), true);
      return false;
    }
    S.settings.busy = true;
    renderSaveBar();
    try {
      const models = [...new Set(d.models)].filter(Boolean);
      const windows = { ...(d.modelWindows || {}) };
      const catalog = S.catalog;
      if (catalog?.providers) {
        for (const p of catalog.providers) {
          const wildcard = models.includes(p.id + "/*");
          for (const m of p.models) {
            if (wildcard || models.includes(m.id) || models.includes(m.bare)) {
              if (m.context > 0) windows[m.bare] = m.context;
            }
          }
        }
      }
      const payload = {
        enabled: Boolean(d.enabled),
        models,
        replyThreshold: Number(d.replyThreshold),
        outputItemThreshold: d.outputItemThreshold == null ? null : Number(d.outputItemThreshold),
        compressionStrategy: d.compressionStrategy || "native-first",
        clientStrategies: { ...(d.clientStrategies || {}) },
        autoCompact: Boolean(d.autoCompact),
        maxCompactions: Number(d.maxCompactions),
        compactModel: d.compactModel.trim(),
        keepRecent: Number(d.keepRecent || 6),
        compactTimeoutMs: Number(d.compactTimeoutMs || 12000),
        gatewayTimeoutMs: 30000,
        modelWindows: windows,
        handoffDir: d.handoffDir,
        language: d.language,
        port: Number(d.port),
        summaryEndpoint: String(d.summaryEndpoint || "").trim(),
        summaryBucket: String(d.summaryBucket || "").trim(),
        summaryAccessKey: String(d.summaryAccessKey || "").trim(),
        summarySecretKey: String(d.summarySecretKeyInput || ""),
        publishMinutes: Number(d.publishMinutes || 0),
      };
      // The secret typed now is kept only for this save; a blank one
      // means "keep what is already there".
      let official = null;
      if (hasBridge) {
        try {
          official = await window.magpie.options.get();
        } catch {}
      }
      let secret = payload.summarySecretKey;
      if (!secret) {
        secret = official?.summarySecretKey || (d.summarySecretKeySet ? undefined : "");
        if (secret === undefined) delete payload.summarySecretKey;
        else payload.summarySecretKey = secret;
      }
      // Local service first, so a host restart after options.set leaves
      // the service with the same values.
      const saved = await api("api/options", { method: "POST", body: JSON.stringify(payload) });
      if (hasBridge && typeof window.magpie.options.set === "function") {
        const next = { ...(official || {}), ...payload };
        for (const field of Object.keys(next)) if (/^(steps|turns|context)(Watch|Soft|Urgent)$/.test(field)) delete next[field];
        if (!payload.summarySecretKey) next.summarySecretKey = official?.summarySecretKey || "";
        await window.magpie.options.set(next);
      }
      S.options = { ...saved };
      S.settings.draft = { ...saved, summarySecretKeyInput: "" };
      S.settings.dirty = false;
      // 保存后草稿对象已更换，控件与闭包也必须一同重建。
      renderSettings();
      if (!quiet) toast(t("settingsSaved"));
      return true;
    } catch (e) {
      const state = $("#saveState");
      state.textContent = `${t("saveFailed")}: ${e?.message || e}`;
      state.classList.add("err");
      if (!quiet) toast(`${t("saveFailed")}: ${e?.message || e}`, true);
      return false;
    } finally {
      S.settings.busy = false;
      renderSaveBar();
    }
  }

  async function testSummary() {
    if (S.settings.dirty && !(await saveSettings(true))) return;
    const status = $("#summaryStatus");
    status.className = "set-status";
    status.textContent = "…";
    try {
      const res = await api("api/summary/test", { method: "POST", body: "{}" });
      status.className = "set-status ok";
      status.textContent = t("toastTested", { n: res.objects ?? 0 });
      toast(t("toastTested", { n: res.objects ?? 0 }));
    } catch (e) {
      status.className = "set-status err";
      status.textContent = `${t("toastTestFailed")}: ${e?.message || e}`;
      toast(`${t("toastTestFailed")}: ${e?.message || e}`, true);
    }
  }

  async function publishNow() {
    if (S.settings.dirty && !(await saveSettings(true))) return;
    const status = $("#summaryStatus");
    status.className = "set-status";
    status.textContent = "…";
    try {
      await publishSummary();
      status.className = "set-status ok";
      status.textContent = t("toastPublished");
    } catch (e) {
      status.className = "set-status err";
      status.textContent = String(e?.message || e);
    }
  }

  // ---- view switching and events ------------------------------------------
  function switchView(view, push = true) {
    if (!["overview", "sessions", "summary", "docs", "settings"].includes(view)) view = "overview";
    S.view = view;
    for (const v of $$(".view")) v.classList.toggle("on", v.dataset.view === view);
    renderTabs();
    if (push) {
      try {
        history.replaceState(null, "", "#" + view);
      } catch {}
    }
    if (view === "overview") loadOverview();
    if (view === "sessions") loadSessions(true);
    if (view === "summary") loadMachines();
    if (view === "docs") loadDocs(true);
    if (view === "settings") loadSettings();
  }

  function bind() {
    $("#tabs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-view]");
      if (b) switchView(b.dataset.view);
    });
    window.addEventListener("resize", () => {
      moveThumb();
      if (S.overview) renderFlow(S.overview);
    });
    $("#refreshBtn").addEventListener("click", async () => {
      const b = $("#refreshBtn");
      b.classList.add("busy");
      try {
        if (S.view === "overview") await loadOverview();
        else if (S.view === "sessions") await loadSessions(true);
        else if (S.view === "summary") await loadMachines(true);
        else if (S.view === "docs") await loadDocs(true);
        else if (S.view === "settings") await loadSettings(true);
      } finally {
        b.classList.remove("busy");
      }
    });
    $$(".text[data-go], .empty-state [data-go]").forEach((b) => {
      b.addEventListener("click", () => switchView(b.dataset.go));
    });
    // sessions
    let searchTimer = 0;
    $("#sessSearch").addEventListener("input", (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        S.sessions.q = e.target.value;
        loadSessions(true);
      }, 260);
    });
    $("#sessFilter").addEventListener("click", (e) => {
      const b = e.target.closest("[data-status]");
      if (!b) return;
      S.sessions.status = b.dataset.status;
      for (const x of $$("#sessFilter [data-status]")) x.classList.toggle("on", x === b);
      moveSegThumb($("#sessFilter"));
      loadSessions(true);
    });
    $("#sessList").addEventListener("click", (e) => {
      const actBtn = e.target.closest("[data-act]");
      if (actBtn) {
        e.stopPropagation();
        const row = actBtn.closest(".sess");
        if (row) { actBtn.disabled = true; act(row.dataset.key, actBtn.dataset.act).finally(() => { actBtn.disabled = false; }); }
        return;
      }
      const head = e.target.closest(".sess-head");
      if (head) {
        const row = head.closest(".sess");
        if (row) toggleDetail(row.dataset.key);
      }
    });
    $("#view-sessions").addEventListener("scroll", () => {
      const v = $("#view-sessions");
      if (v.scrollTop + v.clientHeight > v.scrollHeight - 220) loadSessions(false);
    });
    // summary
    $("#publishBtn").addEventListener("click", async () => {
      const b = $("#publishBtn");
      b.disabled = true;
      await publishSummary();
      b.disabled = false;
      loadMachines(true);
    });
    $("#machinesRefresh").addEventListener("click", () => loadMachines(true));
    // docs
    let docTimer = 0;
    $("#docSearch").addEventListener("input", (e) => {
      clearTimeout(docTimer);
      docTimer = setTimeout(() => {
        S.docs.q = e.target.value;
        S.docs.selected = "";
        $("#docReader").replaceChildren(el("div", "empty-state", t("pickDoc")));
        loadDocs(true);
      }, 260);
    });
    $("#view-docs").addEventListener("scroll", () => {
      const v = $("#view-docs");
      if (S.docs.nextOffset !== null && v.scrollTop + v.clientHeight > v.scrollHeight - 220) loadDocs(false);
    });
    $("#docItems").addEventListener("scroll", () => {
      const v = $("#docItems");
      if (S.docs.nextOffset !== null && v.scrollTop + v.clientHeight > v.scrollHeight - 160) loadDocs(false);
    });
    // settings: event delegation
    const settingsView = $("#view-settings");
    settingsView.addEventListener("input", (e) => {
      const id = e.target.id;
      const d = S.settings.draft;
      if (!d) return;
      if (id === "catalogSearch") {
        S.settings.q = e.target.value;
        renderProviders();
        return;
      }
      if (id === "sumEndpoint") d.summaryEndpoint = e.target.value;
      else if (id === "sumBucket") d.summaryBucket = e.target.value;
      else if (id === "sumAccess") d.summaryAccessKey = e.target.value;
      else if (id === "sumSecret") d.summarySecretKeyInput = e.target.value;
      else return;
      markDirty();
    });
    $("#catalogReload").addEventListener("click", () => loadSettings(true));
    $("#enabledSwitch").addEventListener("click", () => {
      if (!S.settings.draft) return;
      S.settings.draft.enabled = !S.settings.draft.enabled;
      markDirty();
      renderPrefs();
    });
    $("#langSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lang]");
      if (!b || !S.settings.draft) return;
      S.settings.draft.language = b.dataset.lang;
      markDirty();
      applyLang(b.dataset.lang);
      renderPrefs();
    });
    $("#publishSeg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-min]");
      if (!b || !S.settings.draft) return;
      S.settings.draft.publishMinutes = Number(b.dataset.min);
      markDirty();
      renderPrefs();
    });
    $("#testSummary").addEventListener("click", testSummary);
    $("#publishNow").addEventListener("click", publishNow);
    $("#saveBtn").addEventListener("click", () => saveSettings());
    window.addEventListener("hashchange", () => switchView(location.hash.slice(1) || "overview", false));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) loadOverview();
    });
  }

  function startPolling() {
    if (S.poll) clearInterval(S.poll);
    S.poll = setInterval(() => {
      if (document.hidden) return;
      const atTop = (id) => {
        const v = document.getElementById(id);
        return v && v.scrollTop < 80;
      };
      if (S.view === "overview") loadOverview();
      else if (S.view === "sessions" && !S.sessions.detail && !S.sessions.loading && atTop("view-sessions")) loadSessions(true, true);
      else if (S.view === "summary" && Date.now() - S.summary.fetchedAt > 60_000) loadMachines();
      else if (S.view === "docs" && !S.docs.loading && atTop("view-docs")) loadDocs(true);
    }, 9000);
  }

  async function init() {
    // Theme and bridge: the service page runs inside Magpie's frame, so
    // the vendored bridge's hello gives the live tokens and language.
    const theme = query.get("theme");
    if (theme === "dark" || theme === "light") setTheme(theme === "dark", true);
    else {
      const media = matchMedia("(prefers-color-scheme: dark)");
      setTheme(media.matches, false);
      media.addEventListener?.("change", (e) => setTheme(Boolean(e.matches), false));
    }
    if (hasBridge) {
      window.magpie.onTheme?.((th) => setTheme(Boolean(th.dark), true));
      try {
        const ready = await Promise.race([
          window.magpie.ready,
          new Promise((resolve) => setTimeout(() => resolve(null), 2500)),
        ]);
        if (ready) setTheme(Boolean(ready.dark), true);
      } catch {}
    }
    // Options: Magpie's own options in the window, the service's copy
    // when opened directly.
    let opts = null;
    if (hasBridge) {
      try {
        opts = await Promise.race([
          window.magpie.options.get(),
          new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
        ]);
        S.official = true;
      } catch {}
    }
    try {
      const apiOpts = await api("api/options");
      opts = { ...(apiOpts || {}), ...(opts || {}) };
    } catch {}
    if (!opts) {
      setLive(false);
      return;
    }
    if (opts.summarySecretKey) {
      opts.summarySecretKeySet = true;
      delete opts.summarySecretKey;
    }
    S.options = opts;
    S.settings.draft = JSON.parse(JSON.stringify(opts));
    S.settings.draft.summarySecretKeyInput = "";
    const qlang = query.get("lang");
    S.lang = qlang === "en" || qlang === "zh" ? qlang : opts.language === "en" ? "en" : "zh";
    document.documentElement.lang = S.lang === "en" ? "en" : "zh";
    applyStaticText();
    bind();
    renderTabs();
    const hash = location.hash.slice(1);
    switchView(["overview", "sessions", "summary", "docs", "settings"].includes(hash) ? hash : "overview", false);
    startPolling();
  }

  init().catch((e) => {
    setLive(false);
    console.error(e);
  });
})();

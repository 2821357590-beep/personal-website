(() => {
  "use strict";

  const $ = (id) => document.getElementById(`aql-${id}`);
  const element = Lab.element;
  const storageKey = "av-quality-reports:v1";
  const dimensionLabels = ["基础音质", "音频清晰度", "底噪控制", "动态范围", "音量稳定性", "音频连续性"];
  const types = { clipping: "连续削波", silence: "静音区间", dropout: "疑似中断 / 恢复", recovery: "长静音后恢复", transient: "疑似爆音 / 脉冲", low: "音量过低", high: "音量过高", noise: "疑似底噪", hiss: "高频嘶声线索", "low-frequency": "低频持续成分", hum: "疑似工频干扰", "level-jump": "疑似音量突变" };
  const validFileTypes = ["video/mp4", "video/quicktime", "video/x-quicktime", "video/mov", "video/webm", "application/mp4", "application/octet-stream"];
  const fileInput = $("file"), video = $("video"), listen = $("listen"), form = $("range"), reviewForm = $("review"), scoreForm = $("scoring");
  const navigationCanvases = [$("wave"), $("levels"), $("spectrum")];
  let history = Lab.readLocal(storageKey, [], (value) => Array.isArray(value) && value.every((item) =>
    Lab.isObject(item) && typeof item.id === "string" && typeof item.when === "string" && Lab.isObject(item.media?.video) &&
    Lab.isObject(item.selection) && Array.isArray(item.result?.events) && Lab.isObject(item.manual?.reviews) && Array.isArray(item.manual?.scores)));
  let current = history[0] ?? null, draft = null;
  let picked = null, info = null, playerUrl = "", listeningUrl = "";
  let worker = null, workerFile = null, running = null, retry = null, waiting = null, seq = 0;
  let selectedEvent = null, page = 0, view = { start: 0, end: 1000 }, range = null;
  let videoStopMs = null, animation = 0;
  const pageSize = 12;
  const readable = (time) => Lab.timecode(time / 1000);
  const annotations = AnnotationWorkbench.mount($("annotations"), {
    kind: "sound-check",
    player: (run) => picked && AnnotationData.identity(picked).key === run.media.key && nativeReady() ? video : null,
    canAudition: (run) => picked && AnnotationData.identity(picked).key === run.media.key && Boolean(info?.audio),
    audition: (selection, loop) => audition({ ...selection, endMs: Math.min(info.video.durationMs, selection.endMs) }, loop),
    updated: syncStructuredReview,
    scores: () => current ? { ...Lab.weighted(current.manual.scores), scores: current.manual.scores } : null
  });
  let annotationRun = null;
  const fixed = (ms) => (ms / 1000).toFixed(3);
  const db = (value, suffix = " dBFS") => Number.isFinite(value) ? `${value.toFixed(1)}${suffix}` : "—";
  const number = (value) => (value ?? 0).toLocaleString("zh-CN");
  const percentage = (value) => Number.isFinite(value) ? `${(100 * value).toFixed(2)}%` : "—";

  function status(node, message, error = false) {
    node.classList.toggle("error", error);
    node.textContent = message;
  }

  function setProgress(phase, percent) {
    status($("status"), phase);
    $("progress-box").hidden = false;
    if (Number.isFinite(percent)) $("progress").value = percent;
    else $("progress").removeAttribute("value");
  }

  function selectedRange() {
    if (!info || $("start").value === "" || $("end").value === "") return null;
    const startMs = Math.round($("start").valueAsNumber * 1000);
    const endMs = Math.round($("end").valueAsNumber * 1000);
    return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs >= 0 && endMs > startMs && endMs <= info.video.durationMs ? { startMs, endMs } : null;
  }

  function enable() {
    const busy = Boolean(running);
    const valid = Boolean(info?.audio) && !busy;
    $("cancel").hidden = !busy;
    $("retry").hidden = !retry || busy;
    $("clear-file").disabled = !picked;
    $("full").disabled = !valid;
    $("start").disabled = $("end").disabled = !valid;
    $("mark-start").disabled = $("mark-end").disabled = !valid;
    $("clear-range").disabled = !valid || ($("start").value === "" && $("end").value === "");
    $("segment").disabled = $("play-range").disabled = !range || !valid;
    $("focus-range").disabled = !range && current?.selection.mode !== "segment";
    $("context-play").disabled = $("use-event").disabled = !sameMedia() || !valid;
  }

  function setRange(start, end) {
    $("start").value = start === null ? "" : fixed(start);
    $("end").value = end === null ? "" : fixed(end);
    renderSelection();
  }

  function renderSelection() {
    range = selectedRange();
    const duration = info?.video.durationMs ?? 0;
    const start = Number.isFinite($("start").valueAsNumber) ? Math.round($("start").valueAsNumber * 1000) : 0;
    const end = Number.isFinite($("end").valueAsNumber) ? Math.round($("end").valueAsNumber * 1000) : duration;
    const left = Math.max(0, Math.min(duration, start));
    const right = Math.max(0, Math.min(duration, end));
    $("mark-start").value = left;
    $("mark-end").value = right;
    $("mark-start").setAttribute("aria-valuetext", readable(left));
    $("mark-end").setAttribute("aria-valuetext", readable(right));
    $("selected").style.left = `${range ? range.startMs * 100 / duration : 0}%`;
    $("selected").style.width = `${range ? (range.endMs - range.startMs) * 100 / duration : 0}%`;
    $("range-length").value = range ? `${fixed(range.endMs - range.startMs)} 秒 · ${readable(range.startMs)} 至 ${readable(range.endMs)}` :
      $("start").value !== "" || $("end").value !== "" ? "请填写有效的起止时间，结束须大于开始且在视频时长内。" : "尚未选择时间段。";
    enable();
    draw();
  }

  function timelineDuration() {
    return Math.max(1000, info?.video.durationMs ?? 0, current?.media.video.durationMs ?? 0,
      current ? Math.ceil(current.result.endFrame * 1000 / current.result.sampleRate) : 0);
  }

  function resizeView(reset = false, center = null) {
    const max = timelineDuration();
    $("zoom").disabled = !info && !current;
    const width = max / Number($("zoom").value);
    const midpoint = center ?? (view.start + view.end) / 2;
    const origin = reset ? 0 : Math.max(0, Math.min(max - width, Math.round(midpoint - width / 2)));
    $("pan").max = Math.floor(max - width);
    $("pan").value = Math.floor(origin);
    $("pan").disabled = Number($("pan").max) === 0;
    view = { start: Number($("pan").value), end: Number($("pan").value) + width };
    draw();
  }

  function focusRange(selection) {
    const length = Math.max(100, selection.endMs - selection.startMs);
    const zoom = [...$("zoom").options].map(({ value }) => Number(value)).filter((value) => timelineDuration() / value >= length * 1.18).at(-1) ?? 1;
    $("zoom").value = String(zoom);
    resizeView(false, (selection.startMs + selection.endMs) / 2);
  }

  function draw() {
    const result = current?.result;
    const cursor = picked && Number.isFinite(video.currentTime) && (!current || sameMedia()) ? video.currentTime * 1000 : null;
    QualityCharts.wave($("wave"), view, result, range, cursor, selectedEvent?.id);
    if (result) {
      QualityCharts.levels($("levels"), view, result);
      QualityCharts.frequency($("spectrum"), result.spectrum, result.noise.spectrum);
    }
    $("viewport").value = info || current ? `原视频时间 · ${readable(view.start)} 至 ${readable(view.end)}` : "";
  }

  function makeWorker() {
    if (location.protocol === "file:") throw new Error("请通过 HTTPS 或本地静态服务器打开工作台，直接双击 HTML 无法启动媒体 Worker。");
    const created = new Worker(new URL("./av-quality-worker.js", location.href));
    created.addEventListener("message", ({ data }) => { if (worker === created && data.job === running?.id) receive(data); });
    created.addEventListener("error", () => {
      if (worker === created && running) fail("解码 Worker 退出。可重试，或换用较小的视频和桌面浏览器。");
    });
    created.addEventListener("messageerror", () => {
      if (worker === created && running) fail("无法读取 Worker 结果，请重新执行检测。");
    });
    return created;
  }

  function dispatch(task) {
    if (!picked || running) return;
    retry = null;
    const logical = task;
    waiting = task.type !== "open" && workerFile !== picked ? task : null;
    const next = waiting ? { type: "open" } : task;
    running = { id: ++seq, logical, started: performance.now() };
    try {
      if (!worker) worker = makeWorker();
      setProgress(next.type === "open" ? "正在准备媒体探测" : "正在准备离线处理", null);
      worker.postMessage({ ...next, job: running.id, ...(next.type === "open" ? { file: picked } : {}) });
      enable();
    } catch (error) { fail(error.message); }
  }

  function stopWorker() {
    worker?.terminate();
    worker = null; workerFile = null; waiting = null; running = null;
    $("progress-box").hidden = true;
  }

  function fail(message) {
    retry = running?.logical ?? null;
    stopWorker();
    status($("status"), message, true);
    enable();
  }

  function receive(data) {
    if (data.type === "progress") { setProgress(data.phase, data.percent); return; }
    if (data.type === "error") { fail(data.message); return; }
    const continuation = waiting;
    const elapsedMs = Math.round(performance.now() - running.started);
    const annotationTemplate = running.logical.template;
    waiting = running = null;
    $("progress-box").hidden = true;
    if (data.type === "media") {
      workerFile = picked;
      info = data.info;
      showMedia();
      status($("status"), info.audio ? "已识别音轨，可以选择完整检测或指定片段。" : "视频不包含音频轨道，可以预览视频。", !info.audio);
      if (continuation && info.audio) dispatch(continuation);
    }
    if (data.type === "result") {
      const record = { id: crypto.randomUUID?.() ?? `${Date.now()}-${performance.now()}`, when: new Date().toISOString(), ...data.report,
        annotationTemplate: annotationTemplate ?? annotations.template(), annotationElapsedMs: elapsedMs,
        manual: { reviews: {}, scores: dimensionLabels.map(() => ({ score: null, weight: 1 })), notes: "" } };
      if (history.length === 8) {
        current = draft = record;
        status($("history-state"), "本机历史已满，当前结果暂存于本页。请先导出，或删除一份旧报告后保存。下次检测会替换此暂存结果。", true);
      } else {
        history = [record, ...history];
        current = record;
        storeHistory("已保存检测结果到本机。");
      }
      showReport();
      status($("status"), `检测已完成，分析了 ${fixed(current.result.durationMs)} 秒 PCM。`);
    }
    if (data.type === "preview") {
      replaceAudio(data.wav);
      status($("status"), "本地试听音频已就绪。");
    }
    enable();
  }

  function pick(file) {
    if (!file) return;
    const error = Lab.checkFile(file, ["mp4", "mov", "webm"], validFileTypes, 220);
    if (error) { status($("status"), error, true); return; }
    clearPlayer();
    stopWorker();
    picked = file;
    info = null;
    playerUrl = URL.createObjectURL(file);
    video.src = playerUrl;
    video.hidden = false;
    if (!sameMedia()) { current = null; showReport(); }
    setRange(null, null);
    showMedia();
    dispatch({ type: "open" });
  }

  function showMedia() {
    const list = $("media");
    list.hidden = !info;
    list.replaceChildren();
    $("selection").hidden = !info?.audio;
    if (info) {
      const a = info.audio;
      for (const [label, value] of [
        ["文件", info.name], ["大小", `${(info.bytes / 1024 ** 2).toFixed(2)} MiB`], ["视频时长", readable(info.video.durationMs)],
        ["分辨率 / 编码", `${info.video.width} × ${info.video.height} · ${info.video.codec}`],
        ["音轨", a ? `流 ${a.index} · ${a.codec} · 共 ${a.trackCount} 条，使用默认或首条` : "无音轨"],
        ["原始解码参数", a ? `${a.sampleRate ?? "—"} Hz · ${a.channels ?? "—"} 声道${a.layout ? ` · ${a.layout}` : ""}` : "—"],
        ["源音频时长", a?.durationMs == null ? "容器未提供" : readable(a.durationMs)],
        ["源音轨起点", a?.startMs == null ? "容器未提供" : `${a.startMs} ms（容器时间线）`]
      ]) {
        const item = element("div"); item.append(element("dt", label), element("dd", value)); list.append(item);
      }
      $("start").max = $("end").max = fixed(info.video.durationMs);
      $("mark-start").max = $("mark-end").max = info.video.durationMs;
    }
    resizeView(true);
    renderSelection();
  }

  function sameMedia() {
    const media = current?.media;
    return Boolean(picked && media && picked.name === media.name && picked.size === media.bytes && picked.lastModified === media.lastModified);
  }

  function clearPlayer() {
    stopVideo();
    listen.pause();
    video.removeAttribute("src"); video.load(); video.hidden = true;
    listen.removeAttribute("src"); listen.load(); listen.hidden = true;
    if (playerUrl) URL.revokeObjectURL(playerUrl);
    if (listeningUrl) URL.revokeObjectURL(listeningUrl);
    playerUrl = listeningUrl = "";
    status($("preview-state"), "");
  }

  function replaceAudio(data) {
    stopVideo();
    listen.pause();
    if (listeningUrl) URL.revokeObjectURL(listeningUrl);
    listeningUrl = URL.createObjectURL(new Blob([data], { type: "audio/wav" }));
    listen.src = listeningUrl;
    listen.hidden = false;
    listen.play().then(() => status($("preview-state"), "正在试听本机提取的片段。"), () => status($("preview-state"), "试听片段已就绪，请点击音频播放器播放。"));
  }

  function stopVideo() {
    videoStopMs = null;
    cancelAnimationFrame(animation);
    video.pause();
  }

  function monitorVideo() {
    if (videoStopMs === null) return;
    if (!video.seeking && video.currentTime * 1000 >= videoStopMs) {
      const end = videoStopMs;
      stopVideo();
      video.currentTime = end / 1000;
      draw();
      return;
    }
    if (!video.paused) animation = requestAnimationFrame(monitorVideo);
  }

  function nativeReady() { return picked && video.readyState >= 1 && !video.error; }

  function seek(ms) {
    try { if (nativeReady()) video.currentTime = ms / 1000; }
    catch { status($("preview-state"), "视频无法跳转，可使用本地音频试听。", true); }
  }

  function audition(selection, loop = false) {
    if (!selection || running || !info?.audio) return;
    stopVideo(); listen.pause(); listen.loop = loop;
    if (!nativeReady()) { dispatch({ type: "preview", range: selection }); return; }
    seek(selection.startMs);
    videoStopMs = selection.endMs;
    video.play().then(monitorVideo, () => {
      stopVideo();
      dispatch({ type: "preview", range: selection });
    });
  }

  function contextRange(event) {
    const startMs = Math.max(0, event.absoluteStartMs - 1500);
    return { startMs, endMs: Math.min(info.video.durationMs, Math.max(event.absoluteStartMs + 1500, Math.min(event.absoluteEndMs + 1500, startMs + 40000))) };
  }

  function showMetrics() {
    const report = current;
    const panels = [$("stats"), $("details"), $("result-charts")];
    for (const panel of panels) panel.hidden = !report;
    $("report-scope").textContent = "尚未生成检测结果。";
    if (!report) return;
    const { result, selection, media } = report;
    const measuredFrom = Math.round(1000 * result.startFrame / result.sampleRate);
    const measuredTo = Math.round(1000 * result.endFrame / result.sampleRate);
    $("report-scope").textContent = `${media.name} · ${selection.mode === "full" ? "完整音轨" : "指定片段"} · 请求 ${readable(selection.startMs)} 至 ${readable(selection.endMs)} · 实测 ${readable(measuredFrom)} 至 ${readable(measuredTo)} · ${number(result.samples)} 个样本（各声道合计）`;
    const metrics = [
      ["样本 Peak", result.peak ? `${result.peak.toFixed(4)} · ${db(result.peakDb)}` : "0 · 数字静音"],
      ["整体 RMS", result.rmsDb === null ? "数字静音" : db(result.rmsDb)],
      ["近满刻度样本", `${number(result.clipping)} · ${percentage(result.clippingRatio)}`],
      ["底噪参考 RMS", result.noise.rmsDb === null ? "无可信参考" : db(result.noise.rmsDb)]
    ];
    $("stats").replaceChildren(...metrics.map(([label, value]) => {
      const card = element("div", undefined, "card stat-card"); card.append(element("dt", label), element("dd", value)); return card;
    }));
    const summary = (type) => number(result.counts[type]);
    const noise = result.noise;
    const bands = result.spectrum?.bands.map(({ ratio }) => percentage(ratio)) ?? ["—", "—", "—"];
    const details = [
      ["削波线索", `${number(result.clippedRuns)} 段连续近满刻度样本（同一声道至少 3 个）；阈值为满刻度的 99.9%。`],
      ["低能量与底噪", `低能量约 ${result.levels.lowEnergySeconds.toFixed(2)} 秒。${noise.rmsDb === null ? noise.reason : `参考采样 ${noise.seconds.toFixed(2)} 秒，${noise.highHiss ? "有高频嘶声线索" : "未触发嘶声规则"}，${noise.lowInterference ? "有低频持续线索" : "未触发低频规则"}；工频线索：${noise.hum.map((item) => `${item.hz} Hz`).join("、") || "未触发"}。`}`],
      ["短时瞬态", `${summary("transient")} 条。使用短时能量、样本峰值和相邻样本差分定位疑似脉冲。`],
      ["动态与电平", `活跃帧 P95−P10：${db(result.levels.dynamicSpanDb, " dB")}；${summary("low")} 段低电平，${summary("high")} 段高电平风险。`],
      ["静音与中断", `低于静音阈值的帧约 ${result.levels.silenceSeconds.toFixed(2)} 秒；${summary("silence")} 段静音、${summary("dropout")} 条疑似中断、${summary("recovery")} 条长静音后突然恢复。`],
      ["FFT 频带能量", `低 / 中 / 高频 ${bands.join(" / ")}；主峰 ${result.spectrum?.peakHz?.toFixed(1) ?? "—"} Hz · ${db(result.spectrum?.peakDb)}。`]
    ];
    $("details").replaceChildren(...details.map(([label, value]) => {
      const node = element("div", undefined, "aql-detail"); node.append(element("h3", label), element("p", value, "help")); return node;
    }));
  }

  function reviews(event) { return current?.manual.reviews[event.id] ?? { status: "待复核", type: "", severity: "未设定", notes: "" }; }

  function showEvent() {
    const event = selectedEvent;
    reviewForm.hidden = !event;
    if (!event) return;
    $("event-title").textContent = `${event.id} · ${types[event.type]}`;
    $("event-basis").textContent = `${event.metric}。${event.basis}`;
    $("event-confidence").textContent = `风险：${event.risk}。规则可信度：${event.confidence}`;
    for (const [key, value] of Object.entries(reviews(event))) if (reviewForm.elements.namedItem(key)) reviewForm.elements[key].value = value;
    status($("review-state"), sameMedia() ? "" : "选择原视频后可跳转和试听此历史事件。");
    enable();
  }

  function chooseEvent(event) {
    selectedEvent = event;
    if (sameMedia()) { stopVideo(); seek(event.absoluteStartMs); }
    if (event.absoluteStartMs < view.start || event.absoluteStartMs > view.end) resizeView(false, event.absoluteStartMs);
    showEvent();
    showEvents();
    draw();
  }

  function showEvents() {
    const result = current?.result;
    const type = $("event-type").value, state = $("event-state").value;
    const visible = (result?.events ?? []).filter((event) => (!type || event.type === type) && (!state || reviews(event).status === state));
    const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
    page = Math.max(0, Math.min(page, totalPages - 1));
    const body = $("event-rows");
    body.replaceChildren();
    for (const event of visible.slice(page * pageSize, (page + 1) * pageSize)) {
      const row = element("tr");
      const action = element("td");
      const button = element("button", "打开复核", "button button-secondary");
      button.type = "button";
      button.setAttribute("aria-label", `打开 ${event.id} ${types[event.type]} 的复核`);
      button.setAttribute("aria-pressed", String(event.id === selectedEvent?.id));
      button.addEventListener("click", () => { chooseEvent(event); $("event-title").tabIndex = -1; $("event-title").focus(); });
      action.append(button);
      row.append(element("td", `${event.id} · ${types[event.type]}`), element("td", `${readable(event.absoluteStartMs)}–${readable(event.absoluteEndMs)}`, "aql-time"),
        element("td", `${readable(event.relativeStartMs)}–${readable(event.relativeEndMs)}`, "aql-time"), element("td", `${event.risk} · ${reviews(event).status}`), action);
      body.append(row);
    }
    if (!visible.length) {
      const row = element("tr"); const cell = element("td", result ? "当前筛选范围没有规则异常。" : "检测后将在此列出异常时间戳。");
      cell.colSpan = 5; row.append(cell); body.append(row);
    }
    $("event-page").textContent = `${visible.length} 条 · 第 ${page + 1} / ${totalPages} 页`;
    $("prev").disabled = page === 0;
    $("next").disabled = page + 1 >= totalPages;
    $("event-help").textContent = result?.omittedEvents ? `按时间保留 ${result.events.length} 条事件，另 ${result.omittedEvents} 条计入统计。人工结论单独保存。` : "规则检测提供复核线索，人工结论单独保存。";
  }

  function scoreRows() {
    return dimensionLabels.map((label, i) => {
      const score = scoreForm.elements[`score-${i}`].valueAsNumber;
      const weight = scoreForm.elements[`weight-${i}`].valueAsNumber;
      return { label, score: Number.isFinite(score) ? score : null, weight: Number.isFinite(weight) ? weight : null };
    });
  }

  function showScoreResult() {
    const { value, count } = Lab.weighted(scoreRows());
    $("score-result").value = value === null ? "待评分" : `${value.toFixed(2)} / 5 · ${count} 项`;
  }

  function setupScores() {
    const heading = element("div", undefined, "rating-row help");
    for (const label of ["维度", "人工分数", "权重"]) heading.append(element("span", label));
    $("score-rows").append(heading);
    dimensionLabels.forEach((label, i) => {
      const row = element("div", undefined, "rating-row");
      row.append(element("span", label));
      for (const [kind, min, max, title] of [["score", 1, 5, `${label}人工评分`], ["weight", 0, 100, `${label}权重`]]) {
        const input = element("input");
        Object.assign(input, { type: "number", name: `${kind}-${i}`, min, max, step: 1, value: kind === "weight" ? "1" : "", required: kind === "weight" });
        input.setAttribute("aria-label", title);
        row.append(input);
      }
      $("score-rows").append(row);
    });
  }

  function storeHistory(message) {
    const saved = Lab.writeLocal(storageKey, history);
    status($("history-state"), saved ? message : "无法写入本机历史。当前报告仍可导出。", !saved);
    return saved;
  }

  function saveCurrent() {
    if (!current) return false;
    if (!history.some(({ id }) => id === current.id)) {
      if (history.length >= 8) { status($("history-state"), "历史已满，请先删除一份旧报告，或立即导出当前报告。", true); return false; }
      history = [current, ...history];
      if (draft?.id === current.id) draft = null;
    }
    const saved = storeHistory("报告及人工记录已保存到本机。");
    showHistory();
    return saved;
  }

  function showHistory() {
    const selector = $("history");
    selector.replaceChildren(new Option(history.length || draft ? "选择历史报告" : "暂无报告", ""));
    if (draft) selector.append(new Option(`暂存 · ${draft.media.name}`, draft.id));
    for (const entry of history) selector.append(new Option(`${new Date(entry.when).toLocaleString("zh-CN")} · ${entry.selection.mode === "full" ? "全轨" : "选区"} · ${entry.media.name}`, entry.id));
    selector.value = current?.id ?? "";
    $("delete").disabled = !current || !history.some(({ id }) => id === current.id);
    $("save-history").disabled = !current;
    $("json").disabled = $("csv").disabled = !current;
  }

  function showReport() {
    selectedEvent = null; page = 0;
    $("event-type").replaceChildren(new Option("全部类型", ""));
    for (const type of new Set((current?.result.events ?? []).map((event) => event.type))) $("event-type").append(new Option(types[type], type));
    $("event-state").value = "";
    scoreForm.hidden = !current;
    status($("review-state"), "");
    status($("score-state"), current ? "请独立试听后填写评分。" : "生成报告后可独立填写人工评分。");
    if (current) {
      dimensionLabels.forEach((_label, i) => {
        const entry = current.manual.scores[i];
        scoreForm.elements[`score-${i}`].value = entry?.score ?? "";
        scoreForm.elements[`weight-${i}`].value = entry?.weight ?? 1;
      });
      scoreForm.elements.notes.value = current.manual.notes ?? "";
      showScoreResult();
    }
    showMetrics(); showEvent(); showEvents(); showHistory(); showAnnotations();
    if (current?.selection.mode === "segment") focusRange(current.selection);
    else { $("zoom").value = "1"; resizeView(true); }
    enable();
  }

  function showAnnotations() {
    if (!current) { annotationRun = null; annotations.register(null); return; }
    const existing = AnnotationWorkbench.read().find(({ id }) => id === current.id);
    if (existing) { annotationRun = existing; annotations.register(existing, { silent: true }); return; }
    const { name, bytes: size, lastModified } = current.media;
    const selection = { ...current.selection, endMs: Math.max(current.selection.endMs, Math.round(current.result.endFrame * 1000 / current.result.sampleRate)) };
    const run = AnnotationData.create({ media: AnnotationData.identity({ name, size, lastModified }), side: "A", kind: "sound-check", scope: selection,
      template: current.annotationTemplate ?? AnnotationData.defaults("sound-check"), records: AnnotationData.issueRows(current.result),
      metrics: AnnotationWorkbench.audioMetrics(current.result), elapsedMs: current.annotationElapsedMs ?? 0 });
    annotationRun = { ...run, id: current.id, createdAt: current.when };
    for (const [eventId, legacy] of Object.entries(current.manual.reviews)) applyLegacyReview(annotationRun, eventId, legacy);
    annotations.register(annotationRun);
  }

  function applyLegacyReview(run, eventId, legacy) {
    const row = AnnotationData.effective(run, true).find(({ originalEventId }) => originalEventId === eventId);
    if (!row) return;
    const status = { "确认问题": legacy.type ? AnnotationData.states[2] : AnnotationData.states[1], "驳回误报": AnnotationData.states[3], "暂无法判断": AnnotationData.states[4] }[legacy.status] ?? AnnotationData.states[0];
    const risk = { "轻微": "低", "中等": "中", "严重": "高" }[legacy.severity] ?? row.risk;
    const path = [...row.path.slice(0, 2), legacy.type ? legacy.type.slice(0, 80) : row.path[2]];
    AnnotationData.edit(run, row.id, { ...row, status, risk, path, note: legacy.notes });
  }

  function syncStructuredReview(run) {
    if (run.id !== current?.id) return;
    annotationRun = run;
    for (const original of run.original) {
      const edited = run.edits[original.id];
      const eventId = original.originalEventId;
      if (!edited?.status) { delete current.manual.reviews[eventId]; continue; }
      const status = { "确认正确": "确认问题", "修改后通过": "确认问题", "驳回误报": "驳回误报", "无法判断": "暂无法判断" }[edited.status] ?? "待复核";
      const risk = { "低": "轻微", "中": "中等", "高": "严重" }[edited.risk] ?? "未设定";
      current.manual.reviews[eventId] = { status, type: edited.path.at(-1) === original.path.at(-1) ? "" : edited.path.at(-1), severity: risk, notes: edited.note };
    }
    saveCurrent();
    showEvent(); showEvents();
  }

  function reportForExport() {
    const scores = current.manual.scores.map((entry, i) => ({ ...entry, label: dimensionLabels[i] }));
    return { schema: "audio-video-quality-lab/report-v1", basics: { timestamp: current.when, ...current.media, selection: current.selection },
      automatic: { ...current.result, events: current.result.events.map((event) => ({ ...event, displayType: types[event.type] })) },
      manual: { reviews: current.manual.reviews, unsavedReviewDefault: "待复核", scoring: { criteria: scores, ...Lab.weighted(scores), notes: current.manual.notes } },
      structuredAnnotations: AnnotationWorkbench.read().find(({ id }) => id === current.id) ?? annotationRun };
  }

  function exportCsv() {
    const { basics, automatic, manual } = reportForExport();
    const row = (section, field, value, memo) => [section, field, value, "", "", "", "", "", "", "", memo];
    const rows = [["区块", "指标或事件编号", "值或类型", "原视频开始（ms）", "原视频结束（ms）", "片段开始（ms）", "片段结束（ms）", "风险", "复核状态", "人工严重程度", "说明"]];
    rows.push(row("基本信息", "视频文件", basics.name), row("基本信息", "文件大小（字节）", basics.bytes), row("基本信息", "分析日期", basics.timestamp),
      row("基本信息", "分析模式", basics.selection.mode), row("基本信息", "视频编码及分辨率", `${basics.video.codec} · ${basics.video.width}x${basics.video.height}`),
      row("基本信息", "视频时长（毫秒）", basics.video.durationMs), row("基本信息", "音频编码 / 流索引", `${basics.audio.codec} / ${basics.audio.index}`),
      row("基本信息", "源音频时长（毫秒）", basics.audio.durationMs), row("基本信息", "采样率（Hz）", automatic.sampleRate), row("基本信息", "声道", automatic.channels),
      ["基本信息", "请求范围", "", basics.selection.startMs, basics.selection.endMs, 0, basics.selection.endMs - basics.selection.startMs],
      ["基本信息", "实测范围", "", Math.round(automatic.startFrame * 1000 / automatic.sampleRate), Math.round(automatic.endFrame * 1000 / automatic.sampleRate), 0, automatic.durationMs]);
    for (const [label, value] of Object.entries({ algorithm: automatic.rules.version, thresholds: JSON.stringify(automatic.rules),
      inputSamples: automatic.samples, invalidSamples: automatic.invalidSamples, peak: automatic.peak, peakDbFS: automatic.peakDb, rmsDbFS: automatic.rmsDb,
      clippedSamples: automatic.clipping, clippedRatio: automatic.clippingRatio, continuousClipRuns: automatic.clippedRuns, ...automatic.levels,
      noiseEstimateDbFS: automatic.noise.rmsDb, noiseExplanation: automatic.noise.reason, humEvidence: JSON.stringify(automatic.noise.hum ?? []),
      spectrumPeakHz: automatic.spectrum?.peakHz, spectrumPeakDbFS: automatic.spectrum?.peakDb, spectrumBinsHz: automatic.spectrum?.binHz, frequencyBands: JSON.stringify(automatic.spectrum?.bands ?? []), perChannel: JSON.stringify(automatic.perChannel),
      totalEvents: JSON.stringify(automatic.counts), omittedEvents: automatic.omittedEvents })) rows.push(row("自动检测", label, value));
    for (const event of automatic.events) {
      const saved = manual.reviews[event.id];
      const times = [event.absoluteStartMs, event.absoluteEndMs, event.relativeStartMs, event.relativeEndMs];
      rows.push(["自动异常", event.id, event.displayType, ...times, event.risk, saved?.status ?? "待复核", "", `${event.metric} ${event.basis} ${event.confidence}`]);
      if (saved) rows.push(["人工复核", event.id, saved.type, ...times, "", saved.status, saved.severity, saved.notes]);
    }
    for (const item of manual.scoring.criteria) rows.push(row("人工评分", item.label, item.score, `权重 ${item.weight}`));
    rows.push(row("人工评分", "加权综合分（1–5）", manual.scoring.value, manual.scoring.notes));
    Lab.downloadCsv(`av-quality-${basics.selection.mode}.csv`, rows);
  }

  fileInput.addEventListener("change", () => { const file = fileInput.files[0]; fileInput.value = ""; pick(file); });
  const drop = $("drop");
  drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.dataset.drag = ""; });
  drop.addEventListener("dragleave", () => { delete drop.dataset.drag; });
  drop.addEventListener("drop", (event) => {
    event.preventDefault(); delete drop.dataset.drag;
    if (event.dataTransfer.files.length !== 1) { status($("status"), "每次请选择一个视频。", true); return; }
    pick(event.dataTransfer.files[0]);
  });
  video.addEventListener("error", () => { if (playerUrl) status($("preview-state"), "浏览器无法直接预览这个视频编码。可以继续分析音轨，并使用本地音频片段试听。", true); });
  video.addEventListener("timeupdate", draw);
  video.addEventListener("pause", () => { cancelAnimationFrame(animation); draw(); });
  video.addEventListener("ended", () => { videoStopMs = null; cancelAnimationFrame(animation); });
  $("clear-file").addEventListener("click", () => {
    stopWorker(); clearPlayer(); picked = info = retry = null; setRange(null, null); showMedia();
    status($("status"), "已清空视频。历史报告仍可查看和导出。"); showEvent();
  });
  $("cancel").addEventListener("click", () => { retry = running?.logical ?? null; stopWorker(); status($("status"), "已取消处理。可重试或选择其他视频。"); enable(); });
  $("retry").addEventListener("click", () => { if (retry) dispatch(retry); });
  function analyzeWithRules(scope) {
    const template = AnnotationData.clone(annotations.template());
    dispatch({ type: "analyze", ...scope, settings: template.thresholds, template });
  }
  $("full").addEventListener("click", () => analyzeWithRules({ full: true }));
  form.addEventListener("submit", (event) => { event.preventDefault(); if (range) analyzeWithRules({ range }); });
  $("start").addEventListener("input", renderSelection);
  $("end").addEventListener("input", renderSelection);
  $("clear-range").addEventListener("click", () => setRange(null, null));
  $("play-range").addEventListener("click", () => audition(range));
  $("mark-start").addEventListener("input", () => { if (info) { const end = $("mark-end").valueAsNumber || info.video.durationMs; setRange(Math.min($("mark-start").valueAsNumber, end - 1), end); } });
  $("mark-end").addEventListener("input", () => { if (info) { const start = Math.min(info.video.durationMs - 1, $("mark-start").valueAsNumber); setRange(start, Math.max(start + 1, $("mark-end").valueAsNumber)); } });
  $("zoom").addEventListener("change", () => resizeView());
  $("focus-range").addEventListener("click", () => { if (range || current?.selection.mode === "segment") focusRange(range ?? current.selection); });
  $("pan").addEventListener("input", () => { const start = $("pan").valueAsNumber; view = { start, end: start + timelineDuration() / Number($("zoom").value) }; draw(); });
  $("wave").addEventListener("click", (event) => {
    const time = QualityCharts.timeAt($("wave"), view, event.clientX);
    const tolerance = 9 * (view.end - view.start) / Math.max(1, $("wave").clientWidth - 61);
    let nearest;
    for (const candidate of current?.result.events ?? []) {
      const difference = Math.abs(candidate.absoluteStartMs - time);
      if (difference <= tolerance && (!nearest || difference < nearest.difference)) nearest = { candidate, difference };
    }
    if (nearest) chooseEvent(nearest.candidate);
    else if (info && (!current || sameMedia())) seek(Math.min(info.video.durationMs, time));
  });
  for (const id of ["event-type", "event-state"]) $(id).addEventListener("change", () => { page = 0; showEvents(); });
  $("prev").addEventListener("click", () => { page -= 1; showEvents(); });
  $("next").addEventListener("click", () => { page += 1; showEvents(); });
  $("context-play").addEventListener("click", () => { if (selectedEvent && sameMedia() && info) audition(contextRange(selectedEvent)); });
  $("use-event").addEventListener("click", () => {
    if (!selectedEvent || !sameMedia() || !info) return;
    const context = contextRange(selectedEvent);
    setRange(context.startMs, context.endMs);
    $("start").focus();
  });
  reviewForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!current || !selectedEvent) return;
    const eventId = selectedEvent.id;
    const review = Object.fromEntries([...new FormData(reviewForm)].map(([key, value]) => [key, value.trim()]));
    if (annotations.current()?.id !== current.id) showAnnotations();
    annotations.change(() => applyLegacyReview(annotations.current(), eventId, review));
    current.manual.reviews[eventId] = review;
    status($("review-state"), saveCurrent() ? "人工复核已保存。" : "复核已更新。请导出当前报告以留档。", false);
    showEvents();
  });
  scoreForm.addEventListener("input", showScoreResult);
  scoreForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!current) return;
    current.manual.scores = scoreRows();
    current.manual.notes = scoreForm.elements.notes.value.trim();
    status($("score-state"), saveCurrent() ? "人工评分已保存。" : "评分已更新。请导出当前报告以留档。");
  });
  $("history").addEventListener("change", () => {
    const id = $("history").value;
    if (!id) return;
    current = draft?.id === id ? draft : history.find((report) => report.id === id) ?? current;
    showReport();
  });
  $("save-history").addEventListener("click", saveCurrent);
  $("delete").addEventListener("click", () => {
    if (!current || !window.confirm("删除这份本机报告及对应的人工复核？")) return;
    history = history.filter(({ id }) => id !== current.id);
    current = draft ?? history[0] ?? null;
    storeHistory("已删除历史记录。");
    showReport();
  });
  $("json").addEventListener("click", () => { if (current) Lab.download(`av-quality-${current.selection.mode}.json`, JSON.stringify(reportForExport(), null, 2), "application/json;charset=utf-8"); });
  $("csv").addEventListener("click", () => { if (current) exportCsv(); });
  const resize = new ResizeObserver(draw);
  navigationCanvases.forEach((canvas) => resize.observe(canvas));
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) { stopWorker(); clearPlayer(); }
  });

  setupScores();
  showReport();
  enable();
})();

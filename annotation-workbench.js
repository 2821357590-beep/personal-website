(() => {
  "use strict";
  const data = AnnotationData;
  const storage = "annotation-sessions:v1";
  const $ = (root, name) => root.querySelector(`[data-ann="${name}"]`);
  const seconds = (ms) => (ms / 1000).toFixed(3);
  const read = () => Lab.readLocal(storage, [], (runs) => Array.isArray(runs) && runs.every((run) =>
    run?.id && run.media?.key && run.scope && Array.isArray(run.original) && Array.isArray(run.additions) && Lab.isObject(run.edits)));

  function localWorker(script, onProgress, signal, type = "classic") {
    if (location.protocol === "file:") throw Error("请从 HTTPS 网站或本地静态服务器打开，才能启动分析 Worker。");
    const worker = new Worker(new URL(script, location.href), { type });
    let job = 0;
    let pending;
    const closed = () => signal?.removeEventListener("abort", close);
    function reject(error) { pending?.reject(error); pending = null; }
    function close() { worker.terminate(); closed(); reject(new DOMException("已取消分析", "AbortError")); }
    signal?.addEventListener("abort", close, { once: true });
    worker.onmessage = ({ data: message }) => {
      if (message.job !== job || !pending) return;
      if (message.type === "progress") { onProgress(message.phase, message.percent); return; }
      if (message.type === "error") { reject(Error(message.message)); return; }
      pending.resolve(message); pending = null;
    };
    worker.onerror = () => reject(Error("分析 Worker 未能启动，请检查网络和运行环境后重试。"));
    return {
      call(values, transfer = []) {
        return new Promise((resolve, reject) => {
          if (signal?.aborted) { reject(signal.reason); return; }
          pending = { resolve, reject };
          worker.postMessage({ ...values, job: ++job }, transfer);
        });
      },
      close
    };
  }

  async function audio({ sample, scope, template, progress, signal, modelMode }) {
    const task = localWorker("./av-quality-worker.js", progress, signal);
    try {
      const { info } = await task.call({ type: "open", file: sample.file, audioOnly: true });
      const selection = scope ?? { startMs: 0, endMs: info.video.durationMs, mode: "full" };
      if (modelMode) {
        const input = await task.call({ type: "model-input", range: selection });
        return { selection, samples: input.samples };
      }
      const { report } = await task.call({ type: "analyze", full: selection.mode === "full", range: selection, settings: template.thresholds });
      return { scope: { ...report.selection, endMs: Math.max(report.selection.endMs, Math.round(report.result.endFrame * 1000 / report.result.sampleRate)) },
        records: data.issueRows(report.result), metrics: audioMetrics(report.result) };
    } finally { task.close(); }
  }

  function audioMetrics(result) {
    return { rate: result.sampleRate, channels: result.channels, analyzedMs: result.durationMs, clippingSamples: result.clipping,
      clippingRatio: result.clippingRatio, peakDb: result.peakDb, rmsDb: result.rmsDb, noiseDb: result.noise.rmsDb, dynamicSpanDb: result.levels.dynamicSpanDb,
      silenceMs: Math.round(result.levels.silenceSeconds * 1000), spectrumPeakHz: result.spectrum?.peakHz, counts: result.counts, omitted: result.omittedEvents };
  }

  function mount(root, options) {
    if (!root) return null;
    const { kind } = options;
    const scoped = (name) => $(root, name);
    const controls = options.analyze ? `<div class="filter-row">
        <label>${options.sideLabel || "样本"}<select data-ann="side"><option value="A">A</option><option value="B">B</option></select></label>
        <label>范围开始（秒）<input data-ann="from" type="number" min="0" step=".001" inputmode="decimal"></label>
        <label>范围结束（秒）<input data-ann="to" type="number" min="0" step=".001" inputmode="decimal"></label>
      </div><div class="lab-actions"><button type="button" class="button button-primary" data-ann="full">完整媒体自动标注</button>
      <button type="button" class="button button-secondary" data-ann="range">指定片段自动标注</button>
      <button type="button" class="button button-secondary" data-ann="cancel" hidden>取消分析</button></div>` : "";
    root.innerHTML = `<h2>自动标注与人工复核</h2>
      ${controls}
      <div data-ann="extensions"></div>
      <p class="status" data-ann="status" role="status">完成分析后，可定位、修订和导出标注。</p>
      <progress data-ann="progress" max="100" hidden></progress>
      <details class="ann-settings"><summary>标注模板与规则设置</summary>
        <div class="filter-row"><label>模板<select data-ann="preset"><option value="default">通用检测</option><option value="strict">严格复核</option><option value="custom">本机自定义</option></select></label></div>
        <label>规则 JSON<textarea data-ann="rule-form" rows="6" spellcheck="false" maxlength="25000"></textarea></label>
        <p class="help">labels 管理三级标签、定义、严重度、正反例和权重，thresholds 管理检测阈值。prompt 为标注任务参考，固定本地模型不接收自由指令。</p>
        <button type="button" class="button button-secondary" data-ann="save-template">保存并应用模板</button>
      </details>
      <div class="filter-row ann-history"><label>标注记录<select data-ann="history"></select></label>
      <label>筛选复核状态<select data-ann="filter"><option value="">全部</option>${data.states.map((s) => `<option>${s}</option>`).join("")}</select></label></div>
      <p class="help" data-ann="scope"></p><p class="help" data-ann="metrics"></p>
      <div data-ann="active" hidden>
        <div data-ann="rail" class="ann-rail" role="group" aria-label="标注时间轨"></div>
        <div class="scroll-table" role="region" tabindex="0" aria-label="标注列表"><table class="lab-table ann-table"><thead><tr><th scope="col">选择</th><th scope="col">标注与来源</th><th scope="col">绝对时间</th><th scope="col">状态</th><th scope="col">操作</th></tr></thead><tbody data-ann="rows"></tbody></table></div>
        <div class="lab-actions" data-ann="actions"></div>
        <form class="form-stack ann-edit" data-ann="editor" hidden>
          <h3 data-ann="edit-title"></h3><p class="help" data-ann="basis"></p>
          <div class="filter-row">
            <label>一级标签<input name="first" maxlength="80" required></label><label>二级标签<input name="second" maxlength="80" required></label><label>三级标签<input name="third" maxlength="80" required></label>
            <label>开始秒数<input name="start" type="number" step=".001" required></label><label>结束秒数<input name="end" type="number" step=".001" required></label>
            <label>复核状态<select name="status">${data.states.map((s) => `<option>${s}</option>`).join("")}</select></label>
            <label>严重度<select name="risk">${data.risks.map((s) => `<option>${s}</option>`).join("")}</select></label>
          </div>
          <label data-ann="text-label" hidden>复核文本<textarea name="text" rows="2" maxlength="2000"></textarea></label>
          <label>人工备注<textarea name="note" rows="2" maxlength="1600"></textarea></label>
          <div class="lab-actions"><button class="button button-primary" type="submit">保存复核</button>
            <button class="button button-secondary" type="button" data-ann="listen">播放区间</button>
            <label class="ann-check"><input data-ann="loop" type="checkbox"> 循环</label>
            <button class="button button-secondary" type="button" data-ann="split">按输入起点拆分</button>
            <button class="button button-secondary" type="button" data-ann="remove">删除标注</button></div>
        </form>
        <div class="lab-actions ann-exports" data-ann="exports"></div>
      </div>`;

    let session, template, activeRun, selected, routeFilter, audition, history = [], redo = [], page = 0;
    const chosen = new Set();
    const pageSize = 18;
    const pref = `annotation-rules:${kind}:v1`;
    const editor = scoped("editor");
    const status = (message, error = false) => {
      scoped("status").textContent = message;
      scoped("status").classList.toggle("error", error);
    };
    const progress = (phase, percent) => {
      status(phase);
      scoped("progress").hidden = false;
      if (Number.isFinite(percent)) scoped("progress").value = percent;
      else scoped("progress").removeAttribute("value");
    };
    function button(text, listener, parent) {
      const node = Lab.element("button", text, "button button-secondary");
      node.type = "button";
      node.addEventListener("click", listener);
      parent.append(node);
      return node;
    }
    const actions = scoped("actions");
    const add = button("新增人工标注", () => {
      const [from, to] = [scoped("from")?.valueAsNumber, scoped("to")?.valueAsNumber];
      const scope = session.scope;
      const startMs = Number.isFinite(from) && from * 1000 >= scope.startMs && from * 1000 < scope.endMs ? Math.round(from * 1000) : scope.startMs;
      const endMs = Number.isFinite(to) && to * 1000 >= startMs && to * 1000 <= scope.endMs ? Math.round(to * 1000) : Math.min(startMs + 1000, scope.endMs);
      choose({ id: "new", startMs, endMs, path: ["人工", "补充", "待分类"], risk: "低", status: data.states[2] }, false);
    }, actions);
    const accept = button("批量确认所选", () => change(() => {
      for (const row of data.effective(session).filter(({ id }) => chosen.has(id))) {
        if (row.status === data.states[0]) data.edit(session, row.id, { ...row, status: data.states[1] });
      }
    }), actions);
    const merge = button("合并所选", () => change(() => data.merge(session, data.effective(session).filter(({ id }) => chosen.has(id)))), actions);
    const undo = button("撤销", () => restore(history, redo), actions);
    const forward = button("重做", () => restore(redo, history), actions);
    const prev = button("上一页", () => { page -= 1; render(); }, actions);
    const next = button("下一页", () => { page += 1; render(); }, actions);
    const exportActions = scoped("exports");
    for (const format of ["CSV", "JSON", "JSONL", "SRT", "WebVTT"]) button(`导出 ${format}`, () => saveFile(format), exportActions);
    const subtitles = Array.from(exportActions.children).slice(3);

    function setTemplate(name) {
      template = data.defaults(kind);
      if (name === "strict") {
        template.version = kind + "-strict-1";
        Object.assign(template.thresholds, { highLevelDb: -15, lowLevelDb: -32, levelJumpDb: 10, blurVariance: 60, repeatMae: 2, flashDelta: 18 });
      }
      if (name === "custom") template = Lab.readLocal(pref, template, (candidate) => {
        try { data.rules(candidate, kind); return true; } catch { return false; }
      });
      scoped("rule-form").value = JSON.stringify(template, null, 2);
    }
    scoped("preset").addEventListener("change", () => setTemplate(scoped("preset").value));
    scoped("save-template").addEventListener("click", () => {
      try {
        template = data.rules(JSON.parse(scoped("rule-form").value), kind);
        scoped("preset").value = "custom";
        const saved = Lab.writeLocal(pref, template);
        status(saved ? "已保存并启用该版本，下次分析生效。" : "本机存储不可用，此模板仅在当前页面使用。", !saved);
      } catch (error) { status(error.message, true); }
    });
    const hasSavedRules = Boolean(Lab.readLocal(pref, null, Lab.isObject));
    if (hasSavedRules) scoped("preset").value = "custom";
    setTemplate(scoped("preset").value);

    function persist(message) {
      const all = read().filter((item) => item.id !== session.id);
      const saved = Lab.writeLocal(storage, [session, ...all].slice(0, 24));
      status(saved ? message : "本机存储写入失败。当前结果仍可导出，请先导出以免丢失。", !saved);
      return saved;
    }

    function register(item, { silent = false } = {}) {
      if (!item) { session = null; render(); return; }
      stopPreview();
      session = item;
      history = []; redo = []; chosen.clear(); selected = null; page = 0; editor.hidden = true;
      if (!silent) persist("标注已生成并保存。重新分析会建立独立记录。");
      render();
    }

    function begin(report, details) {
      const run = data.create({ ...report, ...details, kind, template: details.template ?? template });
      register(run);
      return run;
    }

    function change(operation) {
      const previous = data.clone(session);
      try { operation(); }
      catch (error) { session = previous; status(error.message, true); return false; }
      history.push(previous);
      if (history.length > 16) history.shift();
      redo = []; chosen.clear();
      persist("已保存人工复核。原始自动标注保留。");
      render();
      options.updated?.(session);
      return true;
    }

    function restore(from, to) {
      if (!from.length) return;
      to.push(data.clone(session));
      session = from.pop(); selected = null; editor.hidden = true; chosen.clear();
      persist(from === history ? "已撤销。" : "已重做。");
      render();
      options.updated?.(session);
    }

    function stopPreview() {
      if (!audition) return;
      audition.player.removeEventListener("timeupdate", audition.tick);
      audition = null;
    }

    function sourcePlayer(row) {
      if (!session) return null;
      return options.player?.(session, row) ?? null;
    }

    function choose(row, seek = true) {
      selected = row;
      if (seek) {
        stopPreview();
        const player = sourcePlayer(row);
        if (player && Number.isFinite(player.duration)) {
          options.beforeSeek?.();
          player.currentTime = Math.min(player.duration, row.startMs / 1000);
        }
      }
      editor.hidden = false;
      const disabled = row.id === "new";
      scoped("edit-title").textContent = disabled ? "新增人工标注" : row.path.join(" / ");
      scoped("basis").textContent = [row.source, row.version, row.indicator, row.basis, row.confidence == null ? "" : `分类模型输出 ${(row.confidence * 100).toFixed(1)}%`].filter(Boolean).join(" · ");
      scoped("text-label").hidden = row.text == null;
      for (const [name, value] of Object.entries({ first: row.path[0], second: row.path[1], third: row.path[2], risk: row.risk, status: row.status,
        start: seconds(row.startMs), end: seconds(row.endMs), note: row.note ?? "", text: row.text ?? "" })) editor.elements[name].value = value;
      scoped("listen").disabled = !sourcePlayer(row) && !options.canAudition?.(session);
      scoped("split").disabled = disabled || row.endMs <= row.startMs;
      scoped("remove").disabled = disabled;
    }

    function inputRange() {
      return { startMs: Math.round(editor.elements.start.valueAsNumber * 1000), endMs: Math.round(editor.elements.end.valueAsNumber * 1000) };
    }

    editor.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!selected) return;
      let target = selected.id;
      const values = { ...inputRange(), path: ["first", "second", "third"].map((name) => editor.elements[name].value.trim()),
        risk: editor.elements.risk.value, status: editor.elements.status.value, note: editor.elements.note.value,
        ...(selected.text != null ? { text: editor.elements.text.value } : {}) };
      if (target !== "new" && values.status === data.states[1] &&
        ([...values.path].join() !== selected.path.join() || values.startMs !== selected.startMs || values.endMs !== selected.endMs || values.text !== selected.text)) values.status = data.states[2];
      if (change(() => { if (target === "new") target = data.add(session, values); else data.edit(session, target, values); })) {
        choose(data.effective(session).find(({ id }) => id === target), false);
      }
    });
    scoped("remove").addEventListener("click", () => {
      if (selected && change(() => data.remove(session, selected.id))) { editor.hidden = true; selected = null; }
    });
    scoped("split").addEventListener("click", () => {
      if (!selected) return;
      let added;
      if (change(() => { added = data.split(session, selected, inputRange().startMs); })) choose(data.effective(session).find(({ id }) => id === added), false);
    });
    scoped("listen").addEventListener("click", async () => {
      if (!selected) return;
      const player = sourcePlayer(selected);
      let range;
      try { range = data.interval(session, inputRange().startMs, inputRange().endMs); } catch (error) { status(error.message, true); return; }
      if (!player) {
        if (options.canAudition?.(session)) options.audition?.({ ...range, endMs: Math.min(session.scope.endMs, Math.max(range.endMs, range.startMs + 120)) }, scoped("loop").checked);
        return;
      }
      stopPreview();
      const start = Math.max(0, Math.min(range.startMs / 1000, player.duration - .01));
      const end = Math.min(Math.max(start + .12, range.endMs / 1000), player.duration);
      options.beforeSeek?.();
      const tick = () => {
        if (player.currentTime < end && !player.ended) return;
        if (scoped("loop").checked) { player.currentTime = start; if (player.ended) player.play().catch(() => stopPreview()); }
        else { player.pause(); stopPreview(); }
      };
      audition = { player, tick };
      player.addEventListener("timeupdate", tick);
      player.currentTime = start;
      try { await player.play(); } catch { stopPreview(); status("浏览器无法播放当前媒体。请重新选择原文件。", true); }
    });

    function render() {
      const selector = scoped("history");
      const cases = read().filter((item) => item.kind === kind);
      if (session && !cases.some((item) => item.id === session.id)) cases.unshift(session);
      selector.replaceChildren(new Option("选择标注记录", ""), ...cases.map((item) => new Option(
        `${item.side} · ${item.media.name} · ${item.scope.mode === "full" ? "全段" : "片段"} · ${new Date(item.createdAt).toLocaleString("zh-CN")}`, item.id)));
      selector.value = session?.id ?? "";
      scoped("active").hidden = !session;
      scoped("scope").textContent = session ? `${session.media.name} · 原媒体 ${seconds(session.scope.startMs)}–${seconds(session.scope.endMs)} 秒 · 规则 ${session.template.version}` : "";
      if (!session) { scoped("metrics").textContent = ""; return; }
      const { metrics } = session;
      const summary = Number.isFinite(metrics.analyzedMs) ?
        `自动信号指标 · 实测 ${seconds(metrics.analyzedMs)} 秒 · Peak ${metrics.peakDb?.toFixed(2) ?? "—"} dBFS · RMS ${metrics.rmsDb?.toFixed(2) ?? "—"} dBFS · 近满幅样本 ${metrics.clippingSamples}${metrics.omitted ? ` · 另有 ${metrics.omitted} 条规则事件计数未列出` : ""}` :
        Number.isFinite(metrics.frameCount) ? `自动画质指标 · ${metrics.frameCount} 个采样帧 · ${metrics.sampleFps} fps · 平均亮度 ${metrics.meanLuma.toFixed(1)}/255` : metrics.description ?? "";
      const burden = data.riskIndex(session);
      scoped("metrics").textContent = summary + (burden === null ? "" : ` · 自动辅助指标 ${burden.toFixed(2)} 规则风险点/分钟（越低代表触发的规则负担越小）`);
      const rows = data.effective(session);
      const filtered = rows.filter((row) => !routeFilter || row.status === routeFilter);
      page = Math.max(0, Math.min(page, Math.ceil(filtered.length / pageSize) - 1));
      prev.disabled = page === 0;
      next.disabled = (page + 1) * pageSize >= filtered.length;
      accept.disabled = !filtered.some((row) => chosen.has(row.id) && row.status === data.states[0]);
      merge.disabled = chosen.size < 2;
      undo.disabled = !history.length;
      forward.disabled = !redo.length;
      add.disabled = !session;
      subtitles.forEach((node) => { node.hidden = !rows.some((row) => row.code === "transcript" && row.text && row.status !== data.states[3]); });
      const rail = scoped("rail");
      rail.replaceChildren();
      const width = Math.max(1, session.scope.endMs - session.scope.startMs);
      rows.slice(0, 240).forEach((row) => {
        const mark = button("", () => choose(row), rail);
        mark.className = "ann-marker";
        mark.dataset.risk = row.risk;
        mark.style.left = `${100 * (row.startMs - session.scope.startMs) / width}%`;
        mark.style.width = `${100 * (row.endMs - row.startMs) / width}%`;
        mark.setAttribute("aria-label", `${row.path.at(-1)} ${seconds(row.startMs)} 秒`);
        mark.title = mark.getAttribute("aria-label");
      });
      const list = scoped("rows");
      list.replaceChildren();
      if (!filtered.length) {
        const row = Lab.element("tr"), cell = Lab.element("td", "当前范围没有匹配的标注。");
        cell.colSpan = 5; row.append(cell); list.append(row);
      }
      for (const row of filtered.slice(page * pageSize, (page + 1) * pageSize)) {
        const line = Lab.element("tr"), selection = Lab.element("td"), tool = Lab.element("td");
        const check = document.createElement("input");
        check.type = "checkbox"; check.checked = chosen.has(row.id);
        check.setAttribute("aria-label", `选中 ${row.path.at(-1)} ${seconds(row.startMs)} 秒`);
        check.addEventListener("change", () => { if (check.checked) chosen.add(row.id); else chosen.delete(row.id); render(); });
        selection.append(check);
        button("定位 / 复核", () => choose(row), tool);
        line.append(selection, Lab.element("td", [row.path.join(" / "), row.text, row.source].filter(Boolean).join(" · ")),
          Lab.element("td", `${seconds(row.startMs)}–${seconds(row.endMs)} 秒`), Lab.element("td", row.status), tool);
        list.append(line);
      }
    }

    function saveFile(format) {
      if (!session) return;
      const payload = { schema: data.schema, runs: [session], automaticRiskPointsPerMinute: data.riskIndex(session),
        comparison: options.comparison?.() ?? null, manualScores: options.scores?.() ?? null };
      const prefix = "media-annotations";
      const download = (extension, content, type) => Lab.download(`${prefix}.${extension}`, content, type + ";charset=utf-8");
      if (format === "JSON") download("json", JSON.stringify(payload, null, 2), "application/json");
      else if (format === "JSONL") download("jsonl", JSON.stringify(payload) + "\n", "application/x-ndjson");
      else if (format === "CSV") {
        const rows = data.effective(session, true);
        Lab.downloadCsv(prefix + ".csv", [["row_type", "run_json", "media", "media_key", "side", "scope", "rule_version", "source_version", "level_1", "level_2", "level_3", "start_ms", "end_ms",
          "source", "basis", "metric", "risk", "status", "note", "text", "removed", "original_json", "manual_scores", "gsb"],
          ["report", JSON.stringify(payload), session.media.name],
          ...rows.map((row) => ["annotation", "", session.media.name, session.media.key, session.side, session.scope.mode, session.template.version, row.version,
            ...row.path, row.startMs, row.endMs, row.source, row.basis, row.indicator, row.risk, row.status, row.note, row.text, !!row.removed,
            JSON.stringify(session.original.find(({ id }) => id === row.id) ?? null), JSON.stringify(payload.manualScores), JSON.stringify(payload.comparison)])]);
      } else download(format === "SRT" ? "srt" : "vtt", data.captions(session, format === "WebVTT"), format === "SRT" ? "application/x-subrip" : "text/vtt");
    }

    function scopeFromInputs(sample, mode) {
      if (mode === "full") return null;
      const startMs = Math.round(scoped("from").valueAsNumber * 1000), endMs = Math.round(scoped("to").valueAsNumber * 1000);
      if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || startMs < 0 || endMs <= startMs ||
        (Number.isFinite(sample.player?.duration) && endMs > Math.round(sample.player.duration * 1000))) throw Error("请填写有效选区。结束须大于开始，且在媒体时长内。");
      return { startMs, endMs, mode: "segment" };
    }

    async function run(mode, analyze = options.analyze, sideOverride) {
      if (activeRun) return;
      const side = sideOverride ?? scoped("side")?.value ?? "A";
      const sample = options.sample?.(side);
      if (!sample?.file) { status(`请先选择样本 ${side}。`, true); return; }
      let scope;
      try { scope = scopeFromInputs(sample, mode); } catch (error) { status(error.message, true); return; }
      const controller = activeRun = new AbortController();
      stopPreview();
      scoped("cancel").hidden = false; scoped("full").disabled = scoped("range").disabled = true;
      const started = performance.now(), version = data.clone(template);
      try {
        progress("正在准备本机分析", null);
        const result = await analyze({ sample, scope, template: version, progress, signal: controller.signal });
        controller.signal.throwIfAborted();
        if (sample.file !== options.sample?.(side)?.file) throw Error("分析期间更换了文件，请重新执行标注。");
        return begin(result, { media: data.identity(sample.file), side, elapsedMs: Math.round(performance.now() - started), template: version });
      } catch (error) { status(controller.signal.aborted ? "已取消分析。" : error.message, !controller.signal.aborted); }
      finally { activeRun = null; scoped("progress").hidden = true; scoped("cancel").hidden = true; scoped("full").disabled = scoped("range").disabled = false; }
    }

    if (options.analyze) {
      scoped("full").addEventListener("click", () => run("full"));
      scoped("range").addEventListener("click", () => run("segment"));
      scoped("cancel").addEventListener("click", () => activeRun?.abort());
    }
    scoped("history").addEventListener("change", () => {
      const selected = read().find(({ id }) => id === scoped("history").value);
      if (selected) register(selected, { silent: true });
    });
    scoped("filter").addEventListener("change", () => { routeFilter = scoped("filter").value; chosen.clear(); page = 0; render(); });
    window.addEventListener("pagehide", () => { activeRun?.abort(); stopPreview(); });
    render();
    return { run, register, begin, render, status, change, extensions: scoped("extensions"), template: () => template, current: () => session,
      selection: () => scoped("from")?.value !== "" || scoped("to")?.value !== "" ? "segment" : "full",
      comparisonScope: () => scoped("from")?.value !== "" || scoped("to")?.value !== "" ?
        { mode: "segment", startMs: Math.round(scoped("from").valueAsNumber * 1000), endMs: Math.round(scoped("to").valueAsNumber * 1000) } : { mode: "full" } };
  }

  globalThis.AnnotationWorkbench = { mount, read, localWorker, audio, audioMetrics };
})();

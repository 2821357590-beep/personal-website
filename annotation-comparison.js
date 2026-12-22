(() => {
  "use strict";
  const data = AnnotationData;
  const severity = data.riskPoints;
  const scores = ["", "Good", "Same", "Bad", "无法判断"];

  function tokens(text) {
    const spaced = text.normalize("NFKC").toLowerCase().replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, " $& ");
    return spaced.match(/[\p{L}\p{N}]+/gu) ?? [];
  }

  function distance(reference, hypothesis) {
    const a = tokens(reference).slice(0, 1000), b = tokens(hypothesis).slice(0, 1400);
    if (!a.length || !b.length) return null;
    let prev = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (const [i, term] of a.entries()) {
      const next = new Uint16Array(b.length + 1);
      next[0] = i + 1;
      for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (term !== b[j - 1] ? 1 : 0));
      prev = next;
    }
    return { referenceTokens: a.length, observedTokens: b.length, edits: prev[b.length], errorRate: prev[b.length] / a.length };
  }

  function scopeEqual(a, b) {
    return a.mode === b.mode && a.startMs === b.startMs && (a.mode === "segment" ? a.endMs === b.endMs :
      Math.abs(a.endMs - b.endMs) <= Math.max(a.endMs, b.endMs) * .15);
  }

  function penalty(run) {
    const rows = run.original.filter((row) => severity[row.risk] > 0 && (run.template.labels[row.code]?.weight ?? 1) > 0);
    const minutes = (run.metrics.analyzedMs ?? (run.scope.endMs - run.scope.startMs)) / 60000;
    const top = rows.toSorted((a, b) => severity[b.risk] - severity[a.risk] || a.startMs - b.startMs).slice(0, 5);
    return { durationMs: Math.round(minutes * 60000), impactPerMinute: data.riskIndex(run),
      events: top.map(({ path, startMs, endMs, basis, indicator, source }) => ({ path, startMs, endMs, basis, indicator, source })) };
  }

  function comparison({ first, second, analyses = [], reference = "", terms = [], prompt = "", same = 2, sameText = .05 }) {
    const measures = [null, null], observed = [null, null], visual = [null, null];
    const notes = [];
    const runs = [first, second];
    let decision = null;
    if (first && second && scopeEqual(first.scope, second.scope) &&
      JSON.stringify(first.template) === JSON.stringify(second.template) &&
      !first.metrics.omitted && !second.metrics.omitted) {
      const bothVideo = [first, second].every(({ metrics }) => Number.isFinite(metrics.frameCount));
      const coverageValid = bothVideo ?
        [first, second].every(({ metrics }) => metrics.frameCount >= 4) && first.metrics.sampleFps === second.metrics.sampleFps :
        [first, second].every(({ metrics }) => metrics.analyzedMs >= 1000) &&
        scopeEqual({ ...first.scope, endMs: first.scope.startMs + first.metrics.analyzedMs }, { ...second.scope, endMs: second.scope.startMs + second.metrics.analyzedMs });
      if (coverageValid) {
        [measures[0], measures[1]] = runs.map(penalty);
        const diff = measures[0].impactPerMinute - measures[1].impactPerMinute;
        decision = Math.abs(diff) <= same ? "Same" : (diff < 0 ? "Good" : "Bad");
        notes.push(`本地规则加权事件负担：A ${measures[0].impactPerMinute.toFixed(2)}、B ${measures[1].impactPerMinute.toFixed(2)} 点/分钟。高/中/低为 3/2/1 点，乘标签权重。`);
      }
    }
    if (!measures[0]) notes.push("本地问题对比缺少双侧同口径覆盖、规则版本不一致、数据过短或事件被截断。");
    for (const [i, run] of runs.entries()) {
      if (!run) continue;
      const sourceRuns = analyses.filter((item) => item.media.key === run.media.key && item.side === run.side && scopeEqual(run.scope, item.scope));
      const speech = sourceRuns.find((item) => item.original.some(({ code }) => code === "transcript"));
      const image = sourceRuns.find((item) => item.original.some(({ code }) => code === "caption"));
      const objects = sourceRuns.find((item) => item.original.some(({ code }) => code === "object"));
      const audioEvents = sourceRuns.find((item) => item.original.some(({ code }) => code === "audio-event"));
      const alignment = sourceRuns.find((item) => item.original.some(({ code }) => code === "visual-match"));
      const textRows = speech?.original.filter((row) => row.code === "transcript") ?? [];
      if (reference && textRows.length) {
        const transcript = textRows.map(({ text }) => text).join(" ");
        const metric = distance(reference, transcript);
        if (metric) observed[i] = { ...metric, transcript, events: textRows.map(({ startMs, endMs, text, version }) => ({ startMs, endMs, text, version })) };
      }
      const evidence = [image, alignment, objects, audioEvents, speech].flatMap((item) => item?.original ?? []).filter((row) => row.code !== "visual-match" || row.rank === 1).slice(0, 55).map((row) => ({
        startMs: row.startMs, endMs: row.endMs, label: row.path.at(-1), text: row.text, source: row.source, version: row.version, indicator: row.indicator
      }));
      if (evidence.length) {
        const hits = terms.map((term) => {
          const word = tokens(term).join(" ");
          const occurrences = word ? evidence.filter(({ text, label }) => ` ${tokens(text ?? label).join(" ")} `.includes(` ${word} `)).slice(0, 3) : [];
          return { term, occurrences };
        });
        visual[i] = { hits, evidence };
      }
    }
    if (reference) {
      if (observed.every(Boolean)) {
        const delta = observed[0].errorRate - observed[1].errorRate;
        const transcriptDecision = Math.abs(delta) <= sameText ? "Same" : delta < 0 ? "Good" : "Bad";
        notes.push(`ASR 与参考文本编辑错误率：A ${(observed[0].errorRate * 100).toFixed(1)}%，B ${(observed[1].errorRate * 100).toFixed(1)}%。该指标也受 ASR 误识别影响。`);
        if (decision && decision !== "Same" && transcriptDecision !== "Same" && decision !== transcriptDecision) {
          decision = null; notes.push("信号规则与转写依据方向冲突，需人工判定。");
        } else if (!decision || decision === "Same") decision = transcriptDecision;
      } else notes.push("文本准确性需提交参考文本，并先取得 A/B 对应范围的 Whisper 转写。");
    } else if (runs.some((run) => run?.kind === "audio")) notes.push("未填写 TTS 参考文本，无法判断文本准确性。");
    if (terms.length) notes.push(`模型文字证据命中：A ${visual[0]?.hits.filter((hit) => hit.occurrences.length).length ?? "未生成"} / ${terms.length}，B ${visual[1]?.hits.filter((hit) => hit.occurrences.length).length ?? "未生成"} / ${terms.length}。未命中可能是采样或转写遗漏。`);
    return { direction: "A relative to B", runIds: runs.map((run) => run?.id ?? null), prompt, reference, same, sameText,
      measures, observed, contentEvidence: visual, terms, suggestion: decision, notes };
  }

  function mount(panel, options) {
    const section = document.createElement("section");
    section.className = "ann-tools";
    const audio = options.kind === "audio";
    section.innerHTML = `<h3>A/B 自动辅助评测</h3>
      <p class="help">方向为 A 相对 B。两侧用同一范围与模板分析后，可汇总异常证据、内容标签和建议。</p>
      <div class="lab-actions"><button type="button" class="button button-secondary" data-gsb="pair">顺序分析 A 与 B</button></div>
      <div class="form-stack">
        <label>原始 Prompt<textarea rows="2" data-gsb="prompt" maxlength="2000" placeholder="留档，也可把明确要求拆成下一栏的关键词"></textarea></label>
        <label>要核对的内容词<input data-gsb="terms" maxlength="250" placeholder="用逗号分隔，例如 cat, sofa；按模型实际输出语言填写"></label>
        ${audio ? '<label>TTS 参考文本<textarea rows="2" data-gsb="reference" maxlength="3500"></textarea></label>' : ""}
        <div class="filter-row"><label>Same 问题负担容差（点/分钟）<input type="number" min="0" max="1000" step=".1" value="2" data-gsb="same"></label>
        ${audio ? '<label>Same 转写误差容差（百分点）<input type="number" min="0" max="100" step=".1" value="5" data-gsb="same-text"></label>' : ""}</div>
        <div class="lab-actions"><button type="button" class="button button-primary" data-gsb="compare">汇总依据与 GSB 建议</button></div>
        <output data-gsb="output" aria-live="polite">尚未汇总当前样本证据。</output><ul class="ann-summary" data-gsb="details"></ul>
        <label>人工最终判定<select data-gsb="final">${scores.map((value) => `<option>${value}</option>`).join("").replace("<option></option>", '<option value="">待定</option>')}</select></label>
        <label>人工综合评价<textarea rows="3" data-gsb="note" maxlength="3000"></textarea></label>
        <div class="lab-actions"><button class="button button-secondary" type="button" data-gsb="take">复制自动依据到综合评价</button>
          <button class="button button-secondary" type="button" data-gsb="save">保存 A/B 结论</button></div>
        <p class="help">${audio ? "B 可直接使用原有参考播放器。文本准确性需要参考文本和双侧转写。独立语种判定、发音自然度、音色克隆、音乐与音效质量未启用自动评分。" :
          "画质与切换用采样规则，内容用关键帧模型。高级指令推理、服化道美感、表演生动性、配乐与音画一致性由人工评审。"}</p>
      </div>`;
    panel.extensions.append(section);
    const $ = (name) => section.querySelector(`[data-gsb="${name}"]`);
    const storeKey = `annotation-gsb:${options.kind}:v1`;
    const pairKeys = () => ["A", "B"].map((side) => {
      const file = options.sample(side)?.file;
      return file ? data.identity(file).key : null;
    });
    const key = () => JSON.stringify(pairKeys());
    let savedKey = key(), automatic = null;
    const settings = () => ({
      prompt: $("prompt").value.trim() || panel.template().prompt,
      reference: $("reference")?.value.trim() ?? "",
      terms: $("terms").value.split(/[,，\n]/).map((term) => term.trim()).filter(Boolean).slice(0, 12),
      same: $("same").valueAsNumber, sameText: ($("same-text")?.valueAsNumber ?? 5) / 100
    });

    function paint(result) {
      $("output").value = result ? [`A 相对 B 的建议：${result.suggestion ?? "无法判断"}`, ...result.notes].join("\n") : "尚未汇总当前样本证据。";
      $("details").replaceChildren();
      if (result) {
        for (const [index, side] of ["A", "B"].entries()) {
          const evidences = [
            ...(result.measures[index]?.events ?? []).map((event) => `${(event.startMs / 1000).toFixed(3)} s · ${event.path.at(-1)} · ${event.indicator} · ${event.basis}`),
            ...(result.contentEvidence[index]?.evidence ?? []).slice(0, 5).map((event) => `${(event.startMs / 1000).toFixed(3)} s · ${event.text ?? event.label} · ${event.source}`)
          ];
          for (const text of evidences) $("details").append(Lab.element("li", `${side} · ${text}`));
        }
      }
    }

    function refresh() {
      if (savedKey === key()) return;
      savedKey = key();
      const history = Lab.readLocal(storeKey, [], Array.isArray);
      const prior = history.find((item) => item.key === savedKey);
      automatic = prior?.automatic ?? null;
      $("final").value = prior?.final ?? "";
      $("note").value = prior?.note ?? "";
      paint(automatic);
    }

    function evaluate() {
      refresh();
      const keys = pairKeys();
      if (keys.some((item) => !item)) { panel.status("请先选择 A 和 B 两个样本。", true); return null; }
      const input = settings();
      if (!Number.isFinite(input.same) || input.same < 0 || input.same > 1000 || !Number.isFinite(input.sameText) || input.sameText < 0 || input.sameText > 1) {
        panel.status("请填写有效的 Same 容差。", true);
        return null;
      }
      const runs = AnnotationWorkbench.read().filter((run) => run.kind === options.kind);
      const selection = panel.comparisonScope();
      const [first, second] = keys.map((media, i) => runs.find((run) => run.media.key === media && run.side === ["A", "B"][i] &&
        run.scope.mode === selection.mode && (selection.mode === "full" || run.scope.startMs === selection.startMs && run.scope.endMs === selection.endMs) &&
        (Number.isFinite(run.metrics.analyzedMs) || Number.isFinite(run.metrics.frameCount))));
      automatic = comparison({ first, second, analyses: runs, ...input });
      paint(automatic);
      return automatic;
    }
    $("pair").addEventListener("click", async () => {
      if (pairKeys().some((item) => !item)) { panel.status("请先选择 A 和 B 两个样本。", true); return; }
      $("pair").disabled = true;
      try {
        const mode = panel.selection();
        if (await panel.run(mode, undefined, "A") && await panel.run(mode, undefined, "B")) evaluate();
      } finally { $("pair").disabled = false; }
    });
    $("compare").addEventListener("click", evaluate);
    for (const name of ["prompt", "terms", "reference", "same", "same-text"]) $(name)?.addEventListener("input", () => { automatic = null; paint(null); });
    $("take").addEventListener("click", () => {
      if (!automatic) { panel.status("请先生成自动辅助依据。", true); return; }
      const lines = [...automatic.notes, ...[...$("details").children].map((row) => row.textContent)].join("\n");
      $("note").value = [$("note").value.trim(), lines].filter(Boolean).join("\n\n").slice(0, 3000);
    });
    const output = () => pairKeys().some((item) => !item) || savedKey !== key() ? null :
      ({ automatic, final: $("final").value || null, note: $("note").value.trim(), prompt: settings().prompt, media: pairKeys() });
    $("save").addEventListener("click", () => {
      refresh();
      const result = output();
      if (!result) { panel.status("请先选择 A 和 B 两个样本。", true); return; }
      const all = Lab.readLocal(storeKey, [], Array.isArray).filter((item) => item.key !== savedKey);
      const saved = Lab.writeLocal(storeKey, [{ ...result, key: savedKey }, ...all].slice(0, 10));
      panel.status(saved ? "人工 GSB 判定已保存，可随标注导出。" : "本机无法保存，请直接导出当前标注。", !saved);
    });
    return { output, refresh };
  }

  globalThis.AnnotationComparison = { mount, comparison, distance };
})();

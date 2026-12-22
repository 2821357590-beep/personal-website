(() => {
  "use strict";
  const data = AnnotationData;
  const importKey = "annotation-report-imports:v1";
  const maximumRuns = 60;
  const num = (n) => n.toLocaleString("zh-CN");
  const string = (value, max, allowEmpty = false) => typeof value === "string" && value.length <= max && (allowEmpty || value.length > 0);

  function validateRun(input) {
    const scope = input?.scope;
    const media = input?.media;
    if (!string(input?.id, 100) || !["audio", "video", "sound-check"].includes(input.kind) || !["A", "B"].includes(input.side) ||
      !string(media?.name, 280) || !string(media.key, 800) || !Number.isFinite(Date.parse(input.createdAt)) ||
      !["full", "segment"].includes(scope?.mode) || !Number.isInteger(scope.startMs) || scope.startMs < 0 ||
      !Number.isInteger(scope.endMs) || scope.endMs < scope.startMs || scope.endMs > 86_400_000 ||
      !Array.isArray(input.original) || input.original.length > 800 || !Array.isArray(input.additions) || input.additions.length > 800 ||
      !Lab.isObject(input.edits) || !string(input.template?.version, 64)) throw Error("报告中的样本、时间范围或标注结构无效。");
    const run = { id: input.id, kind: input.kind, side: input.side, media, createdAt: input.createdAt, template: input.template,
      scope, elapsedMs: Number.isFinite(input.elapsedMs) && input.elapsedMs >= 0 ? input.elapsedMs : 0, original: [], additions: [], edits: {} };
    const ids = new Set();
    const pathOK = (path) => Array.isArray(path) && path.length === 3 && path.every((item) => string(item, 100));
    function row(raw) {
      if (!string(raw?.id, 100) || !/^[a-zA-Z0-9-]+$/.test(raw.id) || Object.hasOwn(Object.prototype, raw.id) || ids.has(raw.id) ||
        !pathOK(raw.path) || !string(raw.code, 64) || !string(raw.source, 100) || !string(raw.version, 180) || !data.risks.includes(raw.risk)) throw Error("报告含无效的标签或重复标注编号。");
      data.interval(run, raw.startMs, raw.endMs);
      ids.add(raw.id);
      return raw;
    }
    run.original = input.original.map(row);
    run.additions = input.additions.map(row);
    for (const [id, values] of Object.entries(input.edits)) {
      if (!ids.has(id) || !Lab.isObject(values) || values.note != null && !string(values.note, 1600, true)) throw Error("报告含无效的人工复核记录。");
      if (values.path) data.edit(run, id, values);
      else if (values.removed !== true) throw Error("无法读取人工修改字段。");
      if (values.removed) data.remove(run, id);
    }
    return run;
  }

  function parse(text, extension) {
    const source = text.replace(/^\uFEFF/, "");
    let reports;
    if (extension === "csv") {
      const [header, ...rows] = Lab.parseCsv(source);
      const type = header?.indexOf("row_type") ?? -1, column = header?.indexOf("run_json") ?? -1;
      if (type < 0 || column < 0) throw Error("请选择工作台导出的标注 CSV。");
      reports = rows.filter((row) => row[type] === "report").map((row) => JSON.parse(row[column]));
    } else if (extension === "jsonl") {
      reports = source.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line));
    } else {
      const report = JSON.parse(source);
      reports = report.structuredAnnotations ? [{ schema: data.schema, runs: [report.structuredAnnotations] }] : [report];
    }
    if (!reports.length || reports.length > maximumRuns) throw Error("每次导入须包含 1–60 份标注报告。");
    const items = [];
    for (const report of reports) {
      if (report.schema !== data.schema || !Array.isArray(report.runs) || !report.runs.length || items.length + report.runs.length > maximumRuns) {
        throw Error("报告版本或数量不受支持，请从工作台重新导出。");
      }
      for (const entry of report.runs) items.push({ run: validateRun(entry), comparison: Lab.isObject(report.comparison) ? report.comparison : null });
    }
    return items;
  }

  const percentage = (part, base) => base > 0 ? `${(100 * part / base).toFixed(1)}%` : "—";
  const ranked = (values) => Object.entries(values).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([label, value]) => ({ label, value, display: num(value) }));

  function mount(root, benchmark) {
    if (!root) return;
    root.innerHTML = `<h2>自动标注统计</h2>
      <p class="help">读取本站已保存的标注，或导入工作台导出的 CSV、JSON、JSONL。通过、修改和驳回以已复核数为分母，标签确认率不是模型准确率。</p>
      <div class="filter-row"><label>导入标注报告（最多 5 MiB）<input type="file" accept=".csv,.json,.jsonl" data-stat="file"></label>
        <label>评测类型<select data-stat="kind"><option value="">全部</option><option value="audio">音频</option>
          <option value="video">视频</option><option value="sound-check">视频音轨检测</option></select></label></div>
      <p class="status" data-stat="status" role="status"></p><dl class="stat-grid" data-stat="totals"></dl>
      <div class="comparison-grid"><div><h3>标签分布</h3><div data-stat="labels"></div></div>
        <div><h3>Bad Case 分布</h3><p class="help">已确认或修订后通过，且最终严重度高。</p><div data-stat="bad"></div></div></div>
      <h3>${benchmark ? "规则与模型表现" : "标注来源与复核分布"}</h3>
      <div class="scroll-table" role="region" tabindex="0" aria-label="标注来源统计"><table class="lab-table"><thead>
        <tr><th>来源与版本</th><th>总量</th><th>已复核</th><th>直接通过</th><th>人工修改</th><th>驳回</th></tr>
        </thead><tbody data-stat="sources"></tbody></table></div>
      ${benchmark ? '<p class="help" data-stat="gsb"></p>' : ""}
      <div class="lab-actions"><button class="button button-secondary" type="button" data-stat="export">导出标注统计 CSV</button></div>`;
    const $ = (name) => root.querySelector(`[data-stat="${name}"]`);
    let imports = Lab.readLocal(importKey, [], (value) => Array.isArray(value) && value.every((item) => item?.run?.id));
    let snapshot, finals = {};
    const setStatus = (message, error = false) => { $("status").textContent = message; $("status").classList.toggle("error", error); };

    function draw() {
      const local = AnnotationWorkbench.read();
      const records = new Map(imports.map(({ run }) => [run.id, run]));
      for (const run of local) records.set(run.id, run);
      const kind = $("kind").value;
      const runs = [...records.values()].filter((run) => !kind || run.kind === kind);
      const stats = snapshot = data.aggregate(runs);
      const totals = [["自动标注", num(stats.total)], ["已复核", num(stats.reviewed)], ["直接通过率", percentage(stats.accepted, stats.reviewed)],
        ["人工修改率", percentage(stats.modified, stats.reviewed)], ["驳回率", percentage(stats.rejected, stats.reviewed)],
        ["平均单份处理时长", runs.length ? `${(stats.elapsedMs / runs.length / 1000).toFixed(2)} 秒` : "—"]];
      $("totals").replaceChildren(...totals.map(([label, value]) => {
        const card = Lab.element("div", undefined, "card stat-card");
        card.append(Lab.element("dt", label), Lab.element("dd", value)); return card;
      }));
      for (const [name, entries] of [["labels", stats.labels], ["bad", stats.badCases]]) {
        const rows = ranked(entries);
        Lab.bars($(name), rows, rows[0]?.value ?? 0, "当前没有匹配的标注。");
      }
      const sources = $("sources");
      sources.replaceChildren();
      for (const [source, item] of Object.entries(stats.sources)) {
        const row = Lab.element("tr");
        row.append(...[source, num(item.total), num(item.reviewed), percentage(item.accepted, item.reviewed),
          percentage(item.modified, item.reviewed), percentage(item.rejected, item.reviewed)].map((cell) => Lab.element("td", cell)));
        sources.append(row);
      }
      finals = {};
      if (benchmark) {
        const available = new Set(runs.map(({ id }) => id));
        const pairs = new Map();
        for (const { run, comparison } of imports) {
          if (!available.has(run.id) || !["Good", "Same", "Bad", "无法判断"].includes(comparison?.final)) continue;
          const key = JSON.stringify(comparison.media ?? [run.id]);
          pairs.set(key, comparison.final);
        }
        for (const mode of ["audio", "video"]) {
          if (kind && kind !== mode) continue;
          const groups = Lab.readLocal(`annotation-gsb:${mode}:v1`, [], Array.isArray);
          for (const group of groups) if (["Good", "Same", "Bad", "无法判断"].includes(group?.final) && Array.isArray(group.media)) pairs.set(JSON.stringify(group.media), group.final);
        }
        for (const result of pairs.values()) finals[result] = (finals[result] ?? 0) + 1;
        $("gsb").textContent = pairs.size ? `人工 GSB · ${[...Object.entries(finals)].map(([label, count]) => `${label} ${count}`).join(" · ")}（A 相对 B）` : "暂无人工 GSB 结论。";
      }
    }

    $("file").addEventListener("change", async () => {
      const file = $("file").files[0];
      $("file").value = "";
      if (!file) return;
      const ext = file.name.toLowerCase().split(".").at(-1);
      if (!["csv", "json", "jsonl"].includes(ext) || !file.size || file.size > 5 * 1024 * 1024) {
        setStatus("请选择不超过 5 MiB 的标注 CSV、JSON 或 JSONL。", true); return;
      }
      $("file").disabled = true;
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        const loaded = parse(text, ext);
        const next = new Map(imports.map((item) => [item.run.id, item]));
        for (const item of loaded) next.set(item.run.id, item);
        if (next.size > maximumRuns) throw Error("导入区最多保留 60 份独立报告。");
        imports = [...next.values()];
        const saved = Lab.writeLocal(importKey, imports);
        setStatus(saved ? `已读取 ${loaded.length} 份标注报告，同编号记录只计一次。` : "存储空间不足，导入数据暂在当前页面使用。", !saved);
        draw();
      } catch (error) { setStatus(`导入失败。${error.message}`, true); }
      finally { $("file").disabled = false; }
    });
    $("kind").addEventListener("change", draw);
    $("export").addEventListener("click", () => {
      const values = snapshot;
      Lab.downloadCsv("annotation-summary.csv", [["分类", "指标", "总量", "已复核", "直接通过", "修改后通过", "驳回误报", "总处理耗时（ms）"],
        ["总览", "全部", values.total, values.reviewed, values.accepted, values.modified, values.rejected, values.elapsedMs],
        ...Object.entries(values.sources).map(([label, item]) => ["来源", label, item.total, item.reviewed, item.accepted, item.modified, item.rejected]),
        ...Object.entries(values.labels).map(([label, count]) => ["标签", label, count]),
        ...Object.entries(values.badCases).map(([label, count]) => ["Bad Case", label, count]),
        ...Object.entries(finals).map(([label, count]) => ["人工 GSB", label, count])]);
    });
    window.addEventListener("storage", (event) => {
      if (!event.key?.includes("annotation-")) return;
      imports = Lab.readLocal(importKey, imports, Array.isArray);
      draw();
    });
    draw();
  }

  globalThis.AnnotationReporting = { mount, parse };
  const target = document.querySelector("[data-annotation-summary]");
  if (target) mount(target, target.dataset.annotationSummary === "benchmark");
})();

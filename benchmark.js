(() => {
  const $ = (id) => document.getElementById(`bench-${id}`);
  const element = Lab.element;
  const metadata = new Map([
    ["dimension", { label: "维度", detail: "维度说明", column: "dimension_detail" }],
    ["test_set", { label: "测试集", detail: "覆盖范围、样本编号或版本说明", column: "test_set_detail" }],
    ["prompt", { label: "Prompt", detail: "Prompt 正文", column: "prompt_text" }],
    ["rubric", { label: "评分标准", detail: "0–5 分的判定依据", column: "rubric_detail" }]
  ]);
  const kinds = [...metadata.keys()];
  const required = ["id", "model", ...kinds, "score"];
  const columns = [...required, "sample_id", "case_type", "notes", "source", ...[...metadata.values()].map(({ column }) => column)];
  const caseLabels = new Map([["", "未分类"], ["good", "Good Case"], ["bad", "Bad Case"]]);
  const key = "benchmark-workspace:v1";
  const saved = Lab.readLocal(key, {});
  let catalog = Object.fromEntries(kinds.map((kind) => [kind, Array.isArray(saved?.catalog?.[kind]) ? saved.catalog[kind] : []]));
  let records = Array.isArray(saved?.records) ? saved.records : [];
  let editingCatalog = "";
  let editingRecord = "";
  let catalogPage = 0;
  let recordPage = 0;
  let importRequest = 0;
  const pageSize = 12;
  const catalogForm = $("catalog-form");
  const recordForm = $("record-form");
  const conditionFields = [...$("conditions").querySelectorAll("[data-condition]")];

  function store(target, message) {
    $(target).classList.remove("error");
    $(target).textContent = Lab.writeLocal(key, { catalog, records }) ? message : `${message} 浏览器存储不可用或空间不足，请及时导出。`;
  }

  function error(target, message) {
    $(target).classList.add("error");
    $(target).textContent = message;
  }

  function validateRecord(raw, index) {
    const identify = index === undefined ? "评测记录" : `第 ${index + 2} 条记录`;
    for (const field of required.slice(0, -1)) {
      if (!raw[field] || raw[field].length > 120) throw new Error(`${identify}的 ${field} 必须填写，最多 120 字。`);
    }
    const score = Number(raw.score);
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw.score) || !Number.isFinite(score) || score < 0 || score > 5) throw new Error(`${identify}的评分必须为 0–5 的数字。`);
    const case_type = (raw.case_type || "").toLowerCase();
    if (!caseLabels.has(case_type)) throw new Error(`${identify}的 case_type 只能为 good、bad 或空白。`);
    if ((raw.sample_id?.length ?? 0) > 120 || (raw.notes?.length ?? 0) > 4000) throw new Error(`${identify}的样本编号或备注过长。`);
    return { ...Object.fromEntries(required.slice(0, -1).map((field) => [field, raw[field]])), score, sample_id: raw.sample_id || "", case_type,
      notes: raw.notes || "", source: raw.source?.toLowerCase() === "demo" ? "Demo" : "" };
  }

  function selectOptions(select, values, selected) {
    select.replaceChildren(new Option("请选择", ""), ...values.map((value) => new Option(value, value)));
    select.value = values.includes(selected) ? selected : "";
  }

  function updateSelectors(preferred = null) {
    for (const condition of conditionFields) {
      const kind = condition.dataset.condition;
      const values = catalog[kind].map(({ name }) => name);
      const selected = preferred?.[kind] || condition.value || records[0]?.[kind];
      selectOptions(condition, values, selected);
      const field = recordForm.elements[kind];
      selectOptions(field, values, field.value || preferred?.[kind]);
    }
    $("record-save").disabled = kinds.some((kind) => !catalog[kind].length);
  }

  function comparison() {
    const conditions = Object.fromEntries(conditionFields.map((select) => [select.dataset.condition, select.value]));
    const selected = records.filter((record) => kinds.every((kind) => record[kind] === conditions[kind]));
    const models = new Map();
    for (const record of selected) {
      if (!models.has(record.model)) models.set(record.model, { name: record.model, count: 0, sum: 0 });
      const model = models.get(record.model);
      model.count += 1;
      model.sum += record.score;
    }
    const averages = [...models.values()].map((model) => ({ ...model, average: model.sum / model.count }))
      .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
    return { conditions, selected, averages };
  }

  function renderCompare() {
    const { averages } = comparison();
    const missing = conditionFields.some((field) => !field.value);
    Lab.bars($("chart"), averages.slice(0, 20).map(({ name, count, average }) => ({ label: name, value: average, display: `${average.toFixed(2)} / 5（${count} 条）` })), 5,
      missing ? "请选择全部四项对比条件。" : "这些条件下没有评测记录。");
    if (averages.length > 20) $("chart").append(element("p", "图表显示前 20 个模型，完整结果可生成报告。", "help"));
    $("generate").disabled = !averages.length;
    $("download").disabled = true;
    $("report").hidden = true;
  }

  function resetCatalog() {
    editingCatalog = "";
    catalogForm.reset();
    $("catalog-save").textContent = "添加设置";
    $("catalog-cancel").hidden = true;
    $("detail-label").querySelector("span").textContent = metadata.get($("catalog-kind").value).detail;
  }

  function button(label, action) {
    const control = element("button", label, "button button-secondary");
    control.type = "button";
    control.addEventListener("click", action);
    return control;
  }

  function renderCatalog() {
    const kind = $("catalog-kind").value;
    const values = catalog[kind];
    const target = $("catalog-list");
    const pages = Math.ceil(values.length / pageSize);
    catalogPage = Math.min(catalogPage, Math.max(0, pages - 1));
    target.replaceChildren();
    if (!values.length) target.append(element("li", "暂无设置。"));
    for (const entry of values.slice(catalogPage * pageSize, (catalogPage + 1) * pageSize)) {
      const item = element("li");
      const details = element("details");
      details.append(element("summary", entry.name), element("p", entry.detail || "暂无说明。"));
      const actions = element("div", undefined, "lab-actions");
      const edit = button("编辑", () => {
        editingCatalog = entry.name;
        catalogForm.elements.name.value = entry.name;
        catalogForm.elements.detail.value = entry.detail;
        $("catalog-save").textContent = "保存设置";
        $("catalog-cancel").hidden = false;
        catalogForm.elements.name.focus();
      });
      const remove = button("删除", () => {
        if (records.some((row) => row[kind] === entry.name)) { error("catalog-status", "该设置仍被评测记录引用，移除引用后再删除。"); return; }
        if (!window.confirm(`删除「${entry.name}」？`)) return;
        catalog[kind] = catalog[kind].filter(({ name }) => name !== entry.name);
        if (editingCatalog === entry.name) resetCatalog();
        store("catalog-status", "已删除设置。");
        refresh();
      });
      actions.append(edit, remove);
      details.append(actions);
      item.append(details);
      target.append(item);
    }
    $("catalog-prev").disabled = catalogPage === 0;
    $("catalog-next").disabled = catalogPage + 1 >= pages;
    $("catalog-page").textContent = values.length ? `第 ${catalogPage + 1} / ${pages} 页，共 ${values.length} 项设置` : "";
  }

  function resetRecord() {
    editingRecord = "";
    recordForm.reset();
    $("record-save").textContent = "添加记录";
    $("record-cancel").hidden = true;
  }

  function renderRecords() {
    const mode = $("case-filter").value;
    const search = $("search").value.trim().toLowerCase();
    const filtered = records.filter((row) => (mode === "all" || mode === row.case_type) &&
      (!search || [row.id, row.model, row.sample_id, row.notes].some((value) => value.toLowerCase().includes(search))));
    const pages = Math.ceil(filtered.length / pageSize);
    recordPage = Math.min(recordPage, Math.max(0, pages - 1));
    const target = $("records");
    target.replaceChildren();
    if (!filtered.length) {
      const row = element("tr");
      const empty = element("td", "当前条件下没有记录。");
      empty.colSpan = 3;
      row.append(empty);
      target.append(row);
    }
    for (const record of filtered.slice(recordPage * pageSize, (recordPage + 1) * pageSize)) {
      const row = element("tr");
      const fields = element("td");
      fields.append(element("strong", `${record.id} · ${record.model}${record.source ? ` · ${record.source}` : ""}`));
      fields.append(element("p", [record.dimension, record.test_set, record.prompt, record.rubric, record.sample_id].filter(Boolean).join(" · "), "help"));
      if (record.notes) fields.append(element("p", record.notes, "help"));
      const actions = element("td");
      const edit = button("编辑", () => {
        editingRecord = record.id;
        for (const [key, value] of Object.entries(record)) {
          const field = recordForm.elements.namedItem(key);
          if (field) field.value = value;
        }
        $("record-save").textContent = "保存记录";
        $("record-cancel").hidden = false;
        recordForm.elements.id.focus();
      });
      const remove = button("删除", () => {
        if (!window.confirm(`删除记录「${record.id}」？`)) return;
        records = records.filter(({ id }) => id !== record.id);
        if (editingRecord === record.id) resetRecord();
        store("record-status", "已删除评测记录。");
        refresh();
      });
      actions.append(edit, remove);
      row.append(fields, element("td", `${record.score} / 5\n${caseLabels.get(record.case_type)}`), actions);
      target.append(row);
    }
    $("record-prev").disabled = recordPage === 0;
    $("record-next").disabled = recordPage + 1 >= pages;
    $("record-page").textContent = filtered.length ? `第 ${recordPage + 1} / ${pages} 页，共 ${filtered.length} 条` : "0 条记录";
  }

  function refresh(preferred) {
    const demoCount = records.filter(({ source }) => source === "Demo").length;
    $("source").textContent = records.length ? `本机评测记录 ${records.length} 条${demoCount ? `，含 Demo ${demoCount} 条` : ""}。` : "暂无评测记录。";
    $("export").disabled = records.length === 0;
    updateSelectors(preferred);
    renderCatalog();
    renderRecords();
    renderCompare();
  }

  $("catalog-kind").addEventListener("change", () => { catalogPage = 0; resetCatalog(); renderCatalog(); });
  $("catalog-cancel").addEventListener("click", resetCatalog);
  $("record-cancel").addEventListener("click", resetRecord);
  $("catalog-prev").addEventListener("click", () => { catalogPage -= 1; renderCatalog(); });
  $("catalog-next").addEventListener("click", () => { catalogPage += 1; renderCatalog(); });
  $("record-prev").addEventListener("click", () => { recordPage -= 1; renderRecords(); });
  $("record-next").addEventListener("click", () => { recordPage += 1; renderRecords(); });
  for (const id of ["case-filter", "search"]) $(id).addEventListener("input", () => { recordPage = 0; renderRecords(); });
  $("conditions").addEventListener("change", renderCompare);

  catalogForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const kind = $("catalog-kind").value;
    const name = catalogForm.elements.name.value.trim();
    const detail = catalogForm.elements.detail.value.trim();
    if (!name) { error("catalog-status", "请填写设置名称。"); return; }
    if (catalog[kind].some((entry) => entry.name === name && entry.name !== editingCatalog)) { error("catalog-status", "这个名称已存在，请使用不同名称或编辑原设置。"); return; }
    const entry = { name, detail };
    if (editingCatalog) {
      catalog[kind] = catalog[kind].map((existing) => existing.name === editingCatalog ? entry : existing);
      records = records.map((row) => row[kind] === editingCatalog ? { ...row, [kind]: name } : row);
    } else {
      catalog[kind].push(entry);
      catalogPage = Math.floor((catalog[kind].length - 1) / pageSize);
    }
    resetCatalog();
    store("catalog-status", "已保存评测设置。");
    refresh();
  });

  recordForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const source = records.find(({ id }) => id === editingRecord)?.source;
    const raw = Object.fromEntries([...new FormData(recordForm)].map(([name, value]) => [name, value.trim()]));
    try {
      const record = validateRecord({ ...raw, source });
      if (records.some(({ id }) => id === record.id && id !== editingRecord)) throw new Error("记录编号已存在。");
      if (editingRecord) records = records.map((row) => row.id === editingRecord ? record : row);
      else records.push(record);
      resetRecord();
      store("record-status", "已保存评测记录。");
      refresh(record);
    } catch (failure) { error("record-status", failure.message); }
  });

  $("file").addEventListener("change", async () => {
    const file = $("file").files[0];
    $("file").value = "";
    if (!file) return;
    const request = ++importRequest;
    $("status").classList.remove("error");
    $("status").textContent = "正在检查 CSV…";
    try {
      const rows = await Lab.readCsv(file, required);
      if (request !== importRequest) return;
      const knownIds = new Set();
      const maps = Object.fromEntries(kinds.map((kind) => [kind, new Map(catalog[kind].map(({ name, detail }) => [name, detail]))]));
      const nextRecords = rows.map((row, index) => {
        const normalized = validateRecord(row, index);
        if (knownIds.has(normalized.id)) throw new Error(`第 ${index + 2} 条记录的 id 重复。`);
        knownIds.add(normalized.id);
        for (const [kind, { label, column }] of metadata) {
          const name = normalized[kind];
          const detail = row[column] || "";
          const previous = maps[kind].get(name);
          if (detail.length > 4000) throw new Error(`第 ${index + 2} 条记录的 ${column} 超过 4000 字。`);
          if (detail && previous && previous !== detail) throw new Error(`第 ${index + 2} 条记录的${label}「${name}」说明与已有设置不一致，请区分名称或版本。`);
          maps[kind].set(name, previous || detail);
        }
        return normalized;
      });
      catalog = Object.fromEntries(kinds.map((kind) => [kind, [...maps[kind]].map(([name, detail]) => ({ name, detail }))]));
      records = nextRecords;
      catalogPage = 0;
      recordPage = 0;
      resetCatalog();
      resetRecord();
      store("status", `已导入 ${records.length} 条评测记录。`);
      refresh(records[0]);
    } catch (failure) {
      if (request === importRequest) error("status", `${failure.message} 原有数据保持不变。`);
    }
  });

  $("template").addEventListener("click", () => Lab.downloadCsv("benchmark-template.csv", [columns]));
  $("export").addEventListener("click", () => {
    const names = Object.fromEntries(kinds.map((kind) => [kind, new Map(catalog[kind].map(({ name, detail }) => [name, detail]))]));
    const rows = records.map((row) => [...columns.slice(0, -kinds.length).map((column) => row[column]), ...kinds.map((kind) => names[kind].get(row[kind]) || "")]);
    Lab.downloadCsv(records.some(({ source }) => source === "Demo") ? "benchmark-with-demo.csv" : "benchmark-results.csv", [columns, ...rows]);
  });

  $("generate").addEventListener("click", () => {
    const { conditions, selected, averages } = comparison();
    const demoCount = selected.filter(({ source }) => source === "Demo").length;
    $("report").textContent = ["Benchmark 人工评测报告", ...kinds.map((kind) => `${metadata.get(kind).label}：${conditions[kind]}`),
      `记录数：${selected.length}${demoCount ? `（含 Demo ${demoCount} 条）` : ""}`, "", "模型得分（0–5）", ...averages.map(({ name, count, average }) => `${name}：${average.toFixed(2)}（${count} 条）`), "",
      ...["good", "bad"].flatMap((type) => [caseLabels.get(type), ...selected.filter(({ case_type }) => case_type === type).map((row) => `${row.id} · ${row.model}${row.sample_id ? ` · ${row.sample_id}` : ""}${row.source ? ` · ${row.source}` : ""}${row.notes ? ` · ${row.notes}` : ""}`), ""]),
      "平均分基于当前条件下各模型已有记录，样本数量和组成可能不同。"].join("\n");
    $("report").hidden = false;
    $("download").disabled = false;
  });
  $("download").addEventListener("click", () => {
    const hasDemo = comparison().selected.some(({ source }) => source === "Demo");
    Lab.download(hasDemo ? "benchmark-report-with-demo.txt" : "benchmark-report.txt", $("report").textContent, "text/plain;charset=utf-8");
  });

  const requestedKind = new URLSearchParams(location.search).get("catalog");
  if (metadata.has(requestedKind)) $("catalog-kind").value = requestedKind;
  resetCatalog();
  refresh();
})();

(() => {
  const $ = (id) => document.getElementById(`bench-${id}`);
  const element = Lab.element;
  const metadata = new Map([
    ["dimension", { label: "一级指标", detail: "一级指标说明", column: "dimension_detail", weighted: true }],
    ["test_set", { label: "测试集", detail: "覆盖范围、样本编号或版本说明", column: "test_set_detail" }],
    ["prompt", { label: "Prompt", detail: "Prompt 正文", column: "prompt_text" }],
    ["rubric", { label: "评分标准", detail: "0–5 分的判定依据", column: "rubric_detail" }],
    ["submetric", { label: "二级指标", detail: "二级指标说明", column: "submetric_detail", parent: "dimension", weighted: true }],
    ["test_version", { label: "测试集版本", detail: "版本变更与覆盖范围", column: "test_version_detail", parent: "test_set" }]
  ]);
  const kinds = [...metadata.keys()];
  const core = kinds.slice(0, 4);
  const required = ["id", "model", ...core, "score"];
  const recordColumns = [...required, "sample_id", "case_type", "notes", "source", "submetric", "test_version", "root_cause"];
  const columns = [...recordColumns, ...[...metadata.values()].map(({ column }) => column), "dimension_weight", "submetric_weight"];
  const caseLabels = new Map([["", "未分类"], ["good", "Good Case"], ["bad", "Bad Case"]]);
  const key = "benchmark-workspace:v1";
  const saved = Lab.readLocal(key, {}, Lab.isObject);
  let catalog = Object.fromEntries(kinds.map((kind) => [kind, Array.isArray(saved.catalog?.[kind]) ? saved.catalog[kind].filter((entry) => Lab.isObject(entry) && typeof entry.name === "string") : []]));
  let records = Array.isArray(saved.records) ? saved.records.filter((row) => Lab.isObject(row) && Number.isFinite(row.score) &&
    required.slice(0, -1).every((column) => typeof row[column] === "string")) : [];
  let editingCatalog = "";
  let editingRecord = "";
  let catalogPage = 0;
  let recordPage = 0;
  let importRequest = 0;
  const pageSize = 12;
  const catalogForm = $("catalog-form");
  const recordForm = $("record-form");
  const conditionFields = [...$("conditions").querySelectorAll("[data-condition]")];
  let radarData = null;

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
    if ([raw.sample_id, raw.submetric, raw.test_version, raw.root_cause].some((value) => (value?.length ?? 0) > 120) || (raw.notes?.length ?? 0) > 4000) throw new Error(`${identify}的选填字段或备注过长。`);
    return { ...Object.fromEntries(required.slice(0, -1).map((field) => [field, raw[field]])), score, sample_id: raw.sample_id || "", case_type,
      notes: raw.notes || "", source: raw.source?.toLowerCase() === "demo" ? "Demo" : "",
      submetric: raw.submetric || "", test_version: raw.test_version || "", root_cause: raw.root_cause || "" };
  }

  function selectOptions(select, values, selected, empty = "请选择") {
    select.replaceChildren(new Option(empty, ""), ...values.map((value) => new Option(value, value)));
    select.value = values.includes(selected) ? selected : "";
  }

  function childrenOf(kind, parent) { return catalog[kind].filter((entry) => entry.parent === parent).map(({ name }) => name); }

  function updateRecordChildren(preferred) {
    const fields = recordForm.elements;
    selectOptions(fields.submetric, childrenOf("submetric", fields.dimension.value), preferred?.submetric ?? fields.submetric.value, "未细分");
    selectOptions(fields.test_version, childrenOf("test_version", fields.test_set.value), preferred?.test_version ?? fields.test_version.value, "未标版本");
  }

  function updateConditionVersion(preferred) {
    const version = $("conditions").querySelector('[data-condition="test_version"]');
    const testSet = $("conditions").querySelector('[data-condition="test_set"]').value;
    selectOptions(version, childrenOf("test_version", testSet), preferred?.test_version ?? version.value, "未标版本");
  }

  function updateSelectors(preferred = null) {
    for (const condition of conditionFields) {
      const kind = condition.dataset.condition;
      if (kind === "test_version") continue;
      const values = catalog[kind].map(({ name }) => name);
      const selected = preferred?.[kind] || condition.value || records[0]?.[kind];
      selectOptions(condition, values, selected);
      const field = recordForm.elements[kind];
      selectOptions(field, values, field.value || preferred?.[kind]);
    }
    updateConditionVersion(preferred);
    updateRecordChildren(preferred);
    $("record-save").disabled = core.some((kind) => !catalog[kind].length);
  }

  function comparison() {
    const conditions = Object.fromEntries(conditionFields.map((select) => [select.dataset.condition, select.value]));
    const cross = $("cross").checked;
    const selected = records.filter((record) => (cross || record.dimension === conditions.dimension) &&
      ["test_set", "prompt", "rubric"].every((kind) => record[kind] === conditions[kind]) &&
      (record.test_version || "") === conditions.test_version);
    const models = new Map();
    const axes = new Map();
    const dimensionWeights = new Map(catalog.dimension.map((entry) => [entry.name, entry.weight ?? 1]));
    const submetricWeights = new Map(catalog.submetric.map((entry) => [entry.name, entry.weight ?? 1]));
    for (const record of selected) {
      if (!models.has(record.model)) models.set(record.model, new Map());
      const metrics = models.get(record.model);
      const child = record.submetric || "";
      const key = JSON.stringify([record.dimension, child]);
      if (!axes.has(key)) axes.set(key, { key, parent: record.dimension, child, label: child || record.dimension, weight: child ? submetricWeights.get(child) ?? 1 : 1, coverage: 0 });
      if (!metrics.has(key)) {
        metrics.set(key, { count: 0, sum: 0 });
        axes.get(key).coverage += 1;
      }
      const metric = metrics.get(key);
      metric.count += 1;
      metric.sum += record.score;
    }
    const shared = [...axes.values()].filter((axis) => axis.weight > 0 && (dimensionWeights.get(axis.parent) ?? 1) > 0 && axis.coverage === models.size);
    const parentsWithChildren = new Set(shared.filter(({ child }) => child).map(({ parent }) => parent));
    const common = shared.filter(({ child, parent }) => child || !parentsWithChildren.has(parent));
    const averages = common.length ? [...models].map(([name, metrics]) => {
      const groups = new Map();
      let count = 0;
      const values = common.map((axis) => {
        const metric = metrics.get(axis.key);
        count += metric.count;
        const score = metric.sum / metric.count;
        if (!groups.has(axis.parent)) groups.set(axis.parent, []);
        groups.get(axis.parent).push({ score, weight: axis.weight });
        return score;
      });
      const { value: average } = Lab.weighted([...groups].map(([parent, rows]) => ({ score: Lab.weighted(rows).value, weight: dimensionWeights.get(parent) ?? 1 })));
      return { name, count, average, values };
    }).sort((a, b) => b.average - a.average || a.name.localeCompare(b.name)) : [];
    const causes = new Map();
    for (const row of selected) {
      if (row.case_type !== "bad") continue;
      const cause = row.root_cause || "未归因";
      causes.set(cause, (causes.get(cause) || 0) + 1);
    }
    return { conditions, selected, averages, common, cross, causes: [...causes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN")) };
  }

  function renderCompare() {
    const { averages, common, selected, cross, causes } = comparison();
    const missing = conditionFields.some((field) => !field.value && field.dataset.condition !== "test_version" && !(cross && field.dataset.condition === "dimension"));
    Lab.bars($("chart"), averages.slice(0, 20).map(({ name, count, average }) => ({ label: name, value: average, display: `${average.toFixed(2)} / 5（${count} 条）` })), 5,
      missing ? "请选择所需对比条件。" : selected.length ? "各模型没有共同覆盖的正权重指标。" : "这些条件下没有评测记录。");
    if (averages.length > 20) $("chart").append(element("p", "图表显示前 20 个模型，完整结果可生成报告。", "help"));
    Lab.bars($("causes"), causes.slice(0, 8).map(([label, value]) => ({ label, value, display: `${value} 条` })), causes[0]?.[1], "当前条件下没有 Bad Case。");
    renderRadar(common, averages);
    $("generate").disabled = !averages.length;
    $("download").disabled = true;
    $("report").hidden = true;
  }

  const colors = ["#91c8ff", "#bf9dff", "#76d5be", "#ffb27b"];

  function renderRadar(axes, models) {
    const available = axes.length >= 3 && models.length;
    $("radar").hidden = !available;
    $("radar-legend").replaceChildren();
    if (!available) {
      radarData = null;
      $("radar-note").textContent = "至少需要 3 个共同覆盖的有效指标。";
      return;
    }
    const displayAxes = axes.slice(0, 8);
    const displayModels = models.slice(0, 4);
    radarData = { axes: displayAxes, models: displayModels };
    $("radar-note").textContent = `绘制 ${displayAxes.length} / ${axes.length} 个共同指标和 ${displayModels.length} / ${models.length} 个模型。刻度为 0–5。`;
    for (const [index, model] of displayModels.entries()) {
      const label = element("li", `${model.name}：${displayAxes.map(({ label }, i) => `${label} ${model.values[i].toFixed(2)}`).join(" · ")}`);
      label.style.color = colors[index];
      $("radar-legend").append(label);
    }
    drawRadar();
  }

  function drawRadar() {
    if (!radarData) return;
    const canvas = $("radar");
    const { axes, models } = radarData;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    const radius = Math.min(width * .28, height * .33);
    const point = (i, fraction) => {
      const angle = i * 2 * Math.PI / axes.length - Math.PI / 2;
      return [width / 2 + Math.cos(angle) * radius * fraction, height / 2 + Math.sin(angle) * radius * fraction];
    };
    function polygon(values) {
      ctx.beginPath();
      for (const [i, fraction] of values.entries()) {
        const [x, y] = point(i, fraction);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = "#455274";
    for (let ring = 1; ring <= 5; ring += 1) { polygon(axes.map(() => ring / 5)); ctx.stroke(); }
    ctx.font = "12px system-ui";
    ctx.fillStyle = "#e0e5ff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    axes.forEach(({ label }, i) => {
      ctx.beginPath(); ctx.moveTo(width / 2, height / 2); ctx.lineTo(...point(i, 1)); ctx.stroke();
      const [x, y] = point(i, 1.22);
      const shortened = [...label].slice(0, 7).join("") + ([...label].length > 7 ? "…" : "");
      ctx.fillText(shortened, Math.max(42, Math.min(width - 42, x)), y, 95);
    });
    models.forEach(({ values }, index) => {
      polygon(values.slice(0, axes.length).map((value) => value / 5));
      ctx.fillStyle = `${colors[index]}24`; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = colors[index]; ctx.stroke();
    });
  }

  function resetCatalog() {
    editingCatalog = "";
    catalogForm.reset();
    $("catalog-save").textContent = "添加设置";
    $("catalog-cancel").hidden = true;
    updateCatalogFields();
  }

  function updateCatalogFields(entry) {
    const kind = $("catalog-kind").value;
    const info = metadata.get(kind);
    $("detail-label").querySelector("span").textContent = info.detail;
    $("parent-label").hidden = !info.parent;
    catalogForm.elements.parent.disabled = !info.parent;
    catalogForm.elements.parent.required = Boolean(info.parent);
    if (info.parent) {
      $("parent-label").querySelector("span").textContent = `归属${metadata.get(info.parent).label}`;
      selectOptions(catalogForm.elements.parent, catalog[info.parent].map(({ name }) => name), entry?.parent);
    }
    $("weight-label").hidden = !info.weighted;
    catalogForm.elements.weight.disabled = !info.weighted;
    catalogForm.elements.weight.required = Boolean(info.weighted);
    catalogForm.elements.weight.value = entry?.weight ?? 1;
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
      const info = metadata.get(kind);
      details.append(element("summary", entry.name), element("p", entry.detail || "暂无说明。"));
      if (info.parent || info.weighted) details.append(element("p", [info.parent ? `归属：${entry.parent}` : "", info.weighted ? `权重：${entry.weight ?? 1}` : ""].filter(Boolean).join(" · "), "help"));
      const actions = element("div", undefined, "lab-actions");
      const edit = button("编辑", () => {
        editingCatalog = entry.name;
        catalogForm.elements.name.value = entry.name;
        catalogForm.elements.detail.value = entry.detail;
        updateCatalogFields(entry);
        $("catalog-save").textContent = "保存设置";
        $("catalog-cancel").hidden = false;
        catalogForm.elements.name.focus();
      });
      const remove = button("删除", () => {
        if (records.some((row) => row[kind] === entry.name)) { error("catalog-status", "该设置仍被评测记录引用，移除引用后再删除。"); return; }
        if ([...metadata].some(([child, info]) => info.parent === kind && catalog[child].some(({ parent }) => parent === entry.name))) { error("catalog-status", "该设置仍有子项，请先处理所属子项。"); return; }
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
    updateRecordChildren();
    $("record-save").textContent = "添加记录";
    $("record-cancel").hidden = true;
  }

  function renderRecords() {
    const mode = $("case-filter").value;
    const search = $("search").value.trim().toLowerCase();
    const filtered = records.filter((row) => (mode === "all" || mode === row.case_type) &&
      (!search || [row.id, row.model, row.sample_id, row.notes, row.root_cause].some((value) => value?.toLowerCase().includes(search))));
    if ($("sort").value === "score") filtered.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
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
      fields.append(element("p", [record.dimension, record.submetric, record.test_set, record.test_version, record.prompt, record.rubric, record.sample_id].filter(Boolean).join(" · "), "help"));
      if (record.notes) fields.append(element("p", record.notes, "help"));
      if (record.root_cause) fields.append(element("p", `归因：${record.root_cause}`, "help"));
      const actions = element("td");
      const edit = button("编辑", () => {
        editingRecord = record.id;
        recordForm.elements.dimension.value = record.dimension;
        recordForm.elements.test_set.value = record.test_set;
        updateRecordChildren(record);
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
  for (const id of ["case-filter", "search", "sort"]) $(id).addEventListener("input", () => { recordPage = 0; renderRecords(); });
  $("conditions").addEventListener("change", (event) => {
    if (event.target.dataset.condition === "test_set") updateConditionVersion();
    renderCompare();
  });
  recordForm.elements.dimension.addEventListener("change", () => updateRecordChildren());
  recordForm.elements.test_set.addEventListener("change", () => updateRecordChildren());
  $("cross").addEventListener("change", () => {
    conditionFields.find((field) => field.dataset.condition === "dimension").disabled = $("cross").checked;
    renderCompare();
  });
  new ResizeObserver(drawRadar).observe($("radar"));

  catalogForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const kind = $("catalog-kind").value;
    const name = catalogForm.elements.name.value.trim();
    const detail = catalogForm.elements.detail.value.trim();
    const info = metadata.get(kind);
    if (!name) { error("catalog-status", "请填写设置名称。"); return; }
    if (catalog[kind].some((entry) => entry.name === name && entry.name !== editingCatalog)) { error("catalog-status", "这个名称已存在，请使用不同名称或编辑原设置。"); return; }
    const entry = { name, detail };
    if (info.weighted) entry.weight = catalogForm.elements.weight.valueAsNumber;
    if (info.parent) {
      entry.parent = catalogForm.elements.parent.value;
      if (!catalog[info.parent].some(({ name }) => name === entry.parent)) { error("catalog-status", "请先添加并选择归属设置。"); return; }
      const existing = catalog[kind].find(({ name }) => name === editingCatalog);
      if (existing && existing.parent !== entry.parent && records.some((row) => row[kind] === editingCatalog)) { error("catalog-status", "已有记录引用此项，不能直接改变归属。请创建新条目。"); return; }
    }
    if (editingCatalog) {
      catalog[kind] = catalog[kind].map((existing) => existing.name === editingCatalog ? entry : existing);
      records = records.map((row) => row[kind] === editingCatalog ? { ...row, [kind]: name } : row);
      for (const [child, relation] of metadata) {
        if (relation.parent === kind) catalog[child] = catalog[child].map((item) => item.parent === editingCatalog ? { ...item, parent: name } : item);
      }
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
      for (const [kind, info] of metadata) {
        if (info.parent && record[kind] && !childrenOf(kind, record[info.parent]).includes(record[kind])) throw new Error("子项必须归属于已选指标或测试集。");
      }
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
    $("file").setAttribute("aria-busy", "true");
    try {
      const rows = await Lab.readCsv(file, required);
      if (request !== importRequest) return;
      const knownIds = new Set();
      const maps = Object.fromEntries(kinds.map((kind) => [kind, new Map(catalog[kind].map((entry) => [entry.name, { ...entry }]))]));
      const nextRecords = rows.map((row, index) => {
        const normalized = validateRecord(row, index);
        if (knownIds.has(normalized.id)) throw new Error(`第 ${index + 2} 条记录的 id 重复。`);
        knownIds.add(normalized.id);
        for (const [kind, { label, column, parent, weighted }] of metadata) {
          const name = normalized[kind];
          if (!name) continue;
          const detail = row[column] || "";
          const previous = maps[kind].get(name);
          if (detail.length > 4000) throw new Error(`第 ${index + 2} 条记录的 ${column} 超过 4000 字。`);
          if (detail && previous?.detail && previous.detail !== detail) throw new Error(`第 ${index + 2} 条记录的${label}「${name}」说明与已有设置不一致，请区分名称或版本。`);
          const entry = { ...previous, name, detail: previous?.detail || detail };
          if (parent) {
            entry.parent = normalized[parent];
            if (previous?.parent && previous.parent !== entry.parent) throw new Error(`第 ${index + 2} 条记录的${label}归属与已有设置不一致。`);
          }
          if (weighted && row[`${kind}_weight`]) {
            const raw = row[`${kind}_weight`];
            const weight = Number(raw);
            if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) || !Number.isFinite(weight) || weight < 0 || weight > 100) throw new Error(`第 ${index + 2} 条记录的${label}权重须为 0–100。`);
            if (previous?.weight !== undefined && previous.weight !== weight) throw new Error(`第 ${index + 2} 条记录的${label}权重与已有设置不一致。`);
            entry.weight = weight;
          }
          maps[kind].set(name, entry);
        }
        return normalized;
      });
      catalog = Object.fromEntries(kinds.map((kind) => [kind, [...maps[kind].values()]]));
      records = nextRecords;
      catalogPage = 0;
      recordPage = 0;
      resetCatalog();
      resetRecord();
      store("status", `已导入 ${records.length} 条评测记录。`);
      refresh(records[0]);
    } catch (failure) {
      if (request === importRequest) error("status", `${failure.message} 原有数据保持不变。`);
    } finally {
      if (request === importRequest) $("file").removeAttribute("aria-busy");
    }
  });

  $("template").addEventListener("click", () => Lab.downloadCsv("benchmark-template.csv", [columns]));
  $("export").addEventListener("click", () => {
    const names = Object.fromEntries(kinds.map((kind) => [kind, new Map(catalog[kind].map((entry) => [entry.name, entry]))]));
    const rows = records.map((row) => [...recordColumns.map((column) => row[column]), ...kinds.map((kind) => names[kind].get(row[kind])?.detail || ""), names.dimension.get(row.dimension)?.weight ?? 1, row.submetric ? names.submetric.get(row.submetric)?.weight ?? 1 : ""]);
    Lab.downloadCsv(records.some(({ source }) => source === "Demo") ? "benchmark-with-demo.csv" : "benchmark-results.csv", [columns, ...rows]);
  });

  $("generate").addEventListener("click", () => {
    const { conditions, selected, averages, cross, common, causes } = comparison();
    const demoCount = selected.filter(({ source }) => source === "Demo").length;
    $("report").textContent = ["Benchmark 人工评测报告", ...[...core, "test_version"].map((kind) => `${metadata.get(kind).label}：${kind === "dimension" && cross ? "跨指标" : conditions[kind] || "未标版本"}`),
      `记录数：${selected.length}${demoCount ? `（含 Demo ${demoCount} 条）` : ""}`, "", "模型得分（0–5）", ...averages.map(({ name, count, average }) => `${name}：${average.toFixed(2)}（${count} 条）`), "",
      "共同指标", ...common.map(({ label, parent, weight }, i) => `${parent === label ? label : `${parent} / ${label}`}（权重 ${weight}）：${averages.map(({ name, values }) => `${name} ${values[i].toFixed(2)}`).join(" · ")}`),
      "", "Bad Case 人工归因", ...causes.map(([label, count]) => `${label}：${count} 条`), "",
      ...["good", "bad"].flatMap((type) => [caseLabels.get(type), ...selected.filter(({ case_type }) => case_type === type).map((row) => `${row.id} · ${row.model}${row.sample_id ? ` · ${row.sample_id}` : ""}${row.source ? ` · ${row.source}` : ""}${row.notes ? ` · ${row.notes}` : ""}`), ""]),
      "加权分使用共同覆盖的正权重指标。先计同指标平均分，再按二级和一级权重依次汇总。样本数量和组成可能不同。"].join("\n");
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
  refresh(records[0]);
})();

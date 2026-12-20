(() => {
  const element = Lab.element;
  const $ = (id) => document.getElementById(`quality-${id}`);
  const key = "quality-dataset:v1";
  const headers = ["id", "batch", "status", "error_type", "description", "review_date", "supplier", "root_cause", "review_action", "source"];
  const validStatus = new Map([["pass", "pass"], ["fail", "fail"], ["pending", "pending"], ["通过", "pass"], ["不通过", "fail"], ["待审核", "pending"]]);
  const demo = {
    name: "Demo · 模拟审核记录", demo: true, rows: [
      { id: "demo-01", batch: "Demo 批次 A", status: "pass", error_type: "", description: "示例通过", review_date: "2026-01-01", supplier: "Demo 供应商甲" },
      { id: "demo-02", batch: "Demo 批次 A", status: "fail", error_type: "图文不一致", description: "Demo：描述中出现了图像未包含的物体。", review_date: "2026-01-01", supplier: "Demo 供应商甲", root_cause: "Demo：主体识别偏差", review_action: "Demo：重审图像和描述。" },
      { id: "demo-03", batch: "Demo 批次 A", status: "pending", error_type: "", description: "待审核示例", review_date: "2026-01-01", supplier: "Demo 供应商乙" },
      { id: "demo-04", batch: "Demo 批次 B", status: "pass", error_type: "", description: "示例通过", review_date: "2026-01-02", supplier: "Demo 供应商乙" },
      { id: "demo-05", batch: "Demo 批次 B", status: "pass", error_type: "", description: "示例通过", review_date: "2026-01-02", supplier: "Demo 供应商乙" },
      { id: "demo-06", batch: "Demo 批次 B", status: "fail", error_type: "标注遗漏", description: "Demo：遗漏主体的一个可见属性。", review_date: "2026-01-02", supplier: "Demo 供应商甲" }
    ]
  };
  let saved = Lab.readLocal(key, null, (value) => Lab.isObject(value) && typeof value.name === "string" && Array.isArray(value.rows) &&
    value.rows.every((row) => Lab.isObject(row) && typeof row.id === "string" && typeof row.batch === "string" && ["pass", "fail", "pending"].includes(row.status)));
  let current = saved;
  let page = 0;
  let request = 0;
  const pageSize = 15;
  const ruleKey = "quality-alert-rules:v1";
  let rules = Lab.readLocal(ruleKey, { threshold: 8, minReviewed: 5 }, (value) => Lab.isObject(value) && Number.isFinite(value.threshold) &&
    value.threshold >= .1 && value.threshold <= 100 && Number.isInteger(value.minReviewed) && value.minReviewed >= 1 && value.minReviewed <= 10000);
  let editing = null;
  const review = $("review");
  const alertForm = $("alert-form");
  alertForm.elements.threshold.value = rules.threshold;
  alertForm.elements.minReviewed.value = rules.minReviewed;

  function typeOf(row) { return row.error_type || "未分类"; }
  function percent(value) { return value === null ? "—" : `${(value * 100).toFixed(1)}%`; }
  function delta(value) { return `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)} 个百分点`; }
  function supplierOf(row) { return row.supplier || "未填写"; }

  function group(groups, label, row) {
    if (!groups.has(label)) groups.set(label, { label, reviewed: 0, passed: 0, total: 0, bad: 0, firstDate: "" });
    const entry = groups.get(label);
    entry.total += 1;
    if (row.review_date && (!entry.firstDate || row.review_date < entry.firstDate)) entry.firstDate = row.review_date;
    if (row.status !== "pending") entry.reviewed += 1;
    if (row.status === "pass") entry.passed += 1;
    if (row.status === "fail") entry.bad += 1;
  }

  function withRate(entry) { return { ...entry, rate: entry.reviewed ? entry.passed / entry.reviewed : null }; }

  function summarize(rows) {
    const batches = new Map();
    const errorTypes = new Map();
    const days = new Map();
    const suppliers = new Map();
    let reviewed = 0;
    let passed = 0;
    let bad = 0;
    for (const row of rows) {
      group(batches, row.batch, row);
      group(suppliers, supplierOf(row), row);
      if (row.review_date && validDate(row.review_date)) group(days, row.review_date, row);
      if (row.status !== "pending") reviewed += 1;
      if (row.status === "pass") passed += 1;
      if (row.status === "fail") {
        bad += 1;
        const type = typeOf(row);
        errorTypes.set(type, (errorTypes.get(type) ?? 0) + 1);
      }
    }
    return {
      reviewed, passed, bad, rate: reviewed ? passed / reviewed : null,
      batches: [...batches.values()].map(withRate).sort((a, b) => (a.firstDate || "99999").localeCompare(b.firstDate || "99999")),
      days: [...days.values()].filter(({ reviewed }) => reviewed).map(withRate).sort((a, b) => a.label.localeCompare(b.label)),
      suppliers: [...suppliers.values()].map(withRate).sort((a, b) => b.reviewed - a.reviewed || b.total - a.total || a.label.localeCompare(b.label, "zh-CN")),
      types: [...errorTypes].sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0], "zh-CN"))
    };
  }

  function initialDays(data) {
    if (!data.days.length) return [];
    const first = data.days[0];
    const date = new Date(`${first.label}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    const secondDay = date.toISOString().slice(0, 10);
    const second = data.days.find(({ label }) => label === secondDay);
    return [{ ...first, label: `首日 · ${first.label}` },
      { rate: second?.rate ?? null, passed: second?.passed ?? 0, reviewed: second?.reviewed ?? 0, label: `次日 · ${secondDay}` }];
  }

  function slideAlerts(batches) {
    const entries = [];
    let compared = 0;
    for (let i = 1; i < batches.length; i += 1) {
      const previous = batches[i - 1];
      const current = batches[i];
      if (previous.reviewed < rules.minReviewed || current.reviewed < rules.minReviewed) continue;
      compared += 1;
      const change = current.rate - previous.rate;
      if (-change + 1e-10 >= rules.threshold / 100) entries.push(`${previous.label} → ${current.label}：${delta(change)}（${percent(previous.rate)} → ${percent(current.rate)}）`);
    }
    return { entries, compared };
  }

  function renderAlerts(batches) {
    const { entries, compared } = slideAlerts(batches);
    $("alerts").replaceChildren();
    if (!entries.length) {
      $("alerts").append(element("p", compared ? "未触发滑坡预警。" : "暂无达到最少审核数的相邻批次。", "empty"));
      return;
    }
    const list = element("ul", undefined, "lab-list quality-alert-list");
    for (const alert of entries.slice(-10)) list.append(element("li", alert));
    $("alerts").append(element("p", `触发 ${entries.length} 次预警，显示最近 ${Math.min(10, entries.length)} 次。`), list);
  }

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function rateRows(rows) {
    return rows.map(({ label, rate, passed, reviewed }) => ({ label, value: rate ?? 0, display: reviewed ? `${percent(rate)}（${passed}/${reviewed}）` : "尚未审核" }));
  }

  function rampSummary(batches) {
    const reviewed = batches.filter(({ rate }) => rate !== null);
    if (reviewed.length < 2) return "需要至少两个有审核结果的批次来计算累计变化。";
    const first = reviewed[0];
    const last = reviewed.at(-1);
    const latest = reviewed.slice(-3);
    const total = latest.reduce((sum, row) => sum + row.reviewed, 0);
    const passed = latest.reduce((sum, row) => sum + row.passed, 0);
    return `从首个已审核批次到最新批次：${delta(last.rate - first.rate)}。最近 ${latest.length} 个已审核批次合计：${percent(passed / total)}。`;
  }

  function sourceName() {
    if (!current) return "尚未导入数据。";
    if (current === demo) return demo.name;
    return current.demo ? `含 Demo 数据 · ${current.name}` : `用户导入 · ${current.name}`;
  }

  function filterOptions(select, firstLabel, values) {
    select.replaceChildren(new Option(firstLabel, ""), ...values.map((value) => new Option(value, value)));
  }

  function renderCases() {
    const search = $("search").value.trim().toLowerCase();
    const batch = $("batch").value;
    const type = $("type").value;
    const supplier = $("supplier").value;
    const rows = (current?.rows ?? []).filter((row) => row.status === "fail" &&
      (!batch || row.batch === batch) && (!type || typeOf(row) === type) && (!supplier || supplierOf(row) === supplier) &&
      (!search || `${row.id} ${row.description} ${row.root_cause || ""}`.toLowerCase().includes(search)));
    if ($("sort").value === "recent") rows.sort((a, b) => (b.review_date || "").localeCompare(a.review_date || "") || a.id.localeCompare(b.id));
    const body = $("cases");
    body.replaceChildren();
    for (const row of rows.slice(page * pageSize, (page + 1) * pageSize)) {
      const tr = element("tr");
      for (const value of [row.id, [row.batch, supplierOf(row), row.review_date].filter(Boolean).join("\n"), typeOf(row), row.description || "—"]) tr.append(element("td", value));
      const action = element("td");
      const button = element("button", row.root_cause || row.review_action ? "编辑复盘" : "复盘", "button button-secondary");
      button.type = "button";
      button.addEventListener("click", () => {
        editing = row;
        $("review-status").textContent = "";
        $("review-title").textContent = `案例复盘 · ${row.id}`;
        review.elements.rootCause.value = row.root_cause || "";
        review.elements.action.value = row.review_action || "";
        review.hidden = false;
        review.elements.rootCause.focus();
      });
      action.append(button);
      tr.append(action);
      body.append(tr);
    }
    if (!rows.length) {
      const row = element("tr");
      const cell = element("td", "当前条件下没有 Bad Case。");
      cell.colSpan = 5;
      row.append(cell);
      body.append(row);
    }
    const pages = Math.ceil(rows.length / pageSize);
    $("prev").disabled = page === 0;
    $("next").disabled = page + 1 >= pages;
    $("page").textContent = rows.length ? `第 ${page + 1} / ${pages} 页，共 ${rows.length} 条` : "0 条案例";
  }

  function render() {
    const rows = current?.rows ?? [];
    const data = summarize(rows);
    $("source").textContent = sourceName();
    $("total").textContent = rows.length.toLocaleString("zh-CN");
    $("reviewed").textContent = data.reviewed.toLocaleString("zh-CN");
    $("bad").textContent = data.bad.toLocaleString("zh-CN");
    $("rate").textContent = percent(data.rate);
    Lab.bars($("errors"), data.types.slice(0, 12).map(([label, value]) => ({ label, value, display: `${value} 条 · ${percent(value / data.bad)}` })), data.bad, "暂无问题类型。");
    $("ramp").textContent = rampSummary(data.batches);
    Lab.bars($("trend"), rateRows(data.batches.slice(-12)), 1, "暂无批次数据。");
    Lab.bars($("days"), rateRows(initialDays(data)), 1, "缺少有效的审核日期或审核结果。");
    renderAlerts(data.batches);
    const suppliers = $("suppliers");
    suppliers.replaceChildren();
    for (const supplier of data.suppliers.slice(0, 20)) {
      const row = element("tr");
      for (const value of [supplier.label, supplier.total, supplier.reviewed, percent(supplier.rate), supplier.bad]) row.append(element("td", value));
      suppliers.append(row);
    }
    if (!suppliers.childElementCount) {
      const row = element("tr");
      const column = element("td", "尚无供应商数据。");
      column.colSpan = 5;
      row.append(column);
      suppliers.append(row);
    }
    filterOptions($("batch"), "全部批次", data.batches.map(({ label }) => label));
    filterOptions($("type"), "全部分类", data.types.map(([label]) => label));
    filterOptions($("supplier"), "全部供应商", data.suppliers.map(({ label }) => label));
    $("search").value = "";
    $("sort").value = "original";
    editing = null;
    review.hidden = true;
    $("review-status").textContent = "";
    page = 0;
    renderCases();
    $("restore").hidden = current !== demo;
    $("export").disabled = !rows.length;
    $("generate").disabled = !rows.length;
    $("report").hidden = true;
    $("download").disabled = true;
  }

  $("file").addEventListener("change", async () => {
    const file = $("file").files[0];
    $("file").value = "";
    if (!file) return;
    const id = ++request;
    $("status").classList.remove("error");
    $("status").textContent = "正在检查 CSV…";
    $("file").setAttribute("aria-busy", "true");
    try {
      const rows = await Lab.readCsv(file, headers.slice(0, 3));
      if (id !== request) return;
      const ids = new Set();
      const normalized = rows.map((row, index) => {
        const status = validStatus.get(row.status.toLowerCase());
        if (!row.id || !row.batch || !status) throw new Error(`第 ${index + 2} 条记录需要有效的 id、batch 和 status。`);
        if (ids.has(row.id)) throw new Error(`第 ${index + 2} 条记录的 id 重复。`);
        if ([row.id, row.batch, row.error_type, row.supplier, row.root_cause].some((value) => (value?.length ?? 0) > 120) || (row.description?.length ?? 0) > 4000 || (row.review_action?.length ?? 0) > 2000) throw new Error(`第 ${index + 2} 条记录的字段过长。`);
        const review_date = row.review_date || "";
        if (review_date && !validDate(review_date)) throw new Error(`第 ${index + 2} 条记录的 review_date 不是有效的 YYYY-MM-DD 日期。`);
        ids.add(row.id);
        return { id: row.id, batch: row.batch, status, error_type: row.error_type || "", description: row.description || "", review_date,
          supplier: row.supplier || "", root_cause: row.root_cause || "", review_action: row.review_action || "" };
      });
      saved = { name: file.name, demo: rows.some(({ source }) => source?.toLowerCase() === "demo"), rows: normalized };
      current = saved;
      const stored = Lab.writeLocal(key, saved);
      $("status").textContent = stored ? `已导入 ${normalized.length} 条，并保存到本机。` : `已导入 ${normalized.length} 条。无法永久保存，请导出备份。`;
      render();
    } catch (error) {
      if (id !== request) return;
      $("status").classList.add("error");
      $("status").textContent = `${error.message} 原有数据保持不变。`;
    } finally {
      if (id === request) $("file").removeAttribute("aria-busy");
    }
  });

  $("template").addEventListener("click", () => Lab.downloadCsv("quality-template.csv", [headers]));
  $("demo").addEventListener("click", () => {
    request += 1;
    $("file").removeAttribute("aria-busy");
    current = demo;
    $("status").classList.remove("error");
    $("status").textContent = "正在查看 Demo，示例不会覆盖已导入的数据。";
    render();
  });
  $("restore").addEventListener("click", () => {
    current = saved;
    $("status").textContent = saved ? "已返回导入的数据。" : "还没有导入数据。";
    render();
  });
  $("export").addEventListener("click", () => {
    const rows = current.rows.map((row) => [...headers.slice(0, -1).map((key) => row[key]), current.demo ? "Demo" : ""]);
    Lab.downloadCsv(current.demo ? "quality-demo.csv" : "quality-results.csv", [headers, ...rows]);
  });
  for (const id of ["batch", "type", "supplier", "search", "sort"]) $(id).addEventListener("input", () => { page = 0; renderCases(); });
  $("prev").addEventListener("click", () => { page -= 1; renderCases(); });
  $("next").addEventListener("click", () => { page += 1; renderCases(); });

  alertForm.addEventListener("submit", (event) => {
    event.preventDefault();
    rules = { threshold: alertForm.elements.threshold.valueAsNumber, minReviewed: alertForm.elements.minReviewed.valueAsNumber };
    $("alert-status").textContent = Lab.writeLocal(ruleKey, rules) ? "已应用并保存预警规则。" : "已应用规则，本机保存失败。";
    renderAlerts(summarize(current?.rows ?? []).batches);
    $("report").hidden = true;
    $("download").disabled = true;
  });

  $("review-close").addEventListener("click", () => { review.hidden = true; editing = null; });
  review.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!editing) return;
    editing.root_cause = review.elements.rootCause.value.trim();
    editing.review_action = review.elements.action.value.trim();
    if (current === demo) $("review-status").textContent = "已更新 Demo 复盘，仅在本次会话显示。";
    else $("review-status").textContent = Lab.writeLocal(key, current) ? "已保存复盘到本机。" : "已更新复盘，本机保存失败，请导出当前 CSV。";
    page = 0;
    renderCases();
    $("report").hidden = true;
    $("download").disabled = true;
  });

  $("generate").addEventListener("click", () => {
    const rows = current.rows;
    const data = summarize(rows);
    const alerts = slideAlerts(data.batches);
    $("report").textContent = ["数据质量分析报告", `来源：${sourceName()}`, `总量：${rows.length} | 已审核：${data.reviewed} | 通过：${data.passed}`,
      `审核通过率：${percent(data.rate)} | Bad Case：${data.bad}`, "", "问题类型占比", ...data.types.map(([name, n]) => `${name}：${n} 条 · ${percent(n / data.bad)}`),
      "", "首日与次日", ...initialDays(data).map(({ label, rate, passed, reviewed }) => `${label}：${percent(rate)}（通过 ${passed} / 已审核 ${reviewed}）`),
      "", "批次趋势", rampSummary(data.batches), ...data.batches.map(({ label, passed, reviewed, rate, total }) => `${label}：${percent(rate)}（通过 ${passed} / 已审核 ${reviewed} / 总量 ${total}）`),
      "", `滑坡预警（下降 ${rules.threshold} 个百分点，每批至少审核 ${rules.minReviewed} 条）`, ...(alerts.entries.length ? alerts.entries : [alerts.compared ? "未触发" : "暂无可比批次"]),
      "", "供应商质量", ...data.suppliers.map(({ label, rate, reviewed, bad }) => `${label}：${percent(rate)}（已审核 ${reviewed}，Bad Case ${bad}）`),
      "", "Bad Case 复盘", ...rows.filter((row) => row.status === "fail" && (row.root_cause || row.review_action)).map((row) => `${row.id} · ${supplierOf(row)} · ${row.root_cause || "未归因"} · ${row.review_action || "暂无后续动作"}`)].join("\n");
    $("report").hidden = false;
    $("download").disabled = false;
  });
  $("download").addEventListener("click", () => Lab.download(current.demo ? "quality-report-demo.txt" : "quality-report.txt", $("report").textContent, "text/plain;charset=utf-8"));
  render();
})();

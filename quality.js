(() => {
  const element = Lab.element;
  const $ = (id) => document.getElementById(`quality-${id}`);
  const key = "quality-dataset:v1";
  const headers = ["id", "batch", "status", "error_type", "description", "source"];
  const validStatus = new Map([["pass", "pass"], ["fail", "fail"], ["pending", "pending"], ["通过", "pass"], ["不通过", "fail"], ["待审核", "pending"]]);
  const demo = {
    name: "Demo · 模拟审核记录", demo: true, rows: [
      { id: "demo-01", batch: "Demo 批次 A", status: "pass", error_type: "", description: "示例通过" },
      { id: "demo-02", batch: "Demo 批次 A", status: "fail", error_type: "图文不一致", description: "Demo：描述中出现了图像未包含的物体。" },
      { id: "demo-03", batch: "Demo 批次 A", status: "pending", error_type: "", description: "待审核示例" },
      { id: "demo-04", batch: "Demo 批次 B", status: "pass", error_type: "", description: "示例通过" },
      { id: "demo-05", batch: "Demo 批次 B", status: "pass", error_type: "", description: "示例通过" },
      { id: "demo-06", batch: "Demo 批次 B", status: "fail", error_type: "标注遗漏", description: "Demo：遗漏主体的一个可见属性。" }
    ]
  };
  let saved = Lab.readLocal(key, null);
  let current = saved;
  let page = 0;
  let request = 0;
  const pageSize = 15;

  function typeOf(row) { return row.error_type || "未分类"; }
  function percent(value) { return value === null ? "—" : `${(value * 100).toFixed(1)}%`; }

  function summarize(rows) {
    const batches = new Map();
    const errorTypes = new Map();
    let reviewed = 0;
    let passed = 0;
    let bad = 0;
    for (const row of rows) {
      if (!batches.has(row.batch)) batches.set(row.batch, { label: row.batch, reviewed: 0, passed: 0, total: 0 });
      const batch = batches.get(row.batch);
      batch.total += 1;
      if (row.status !== "pending") { reviewed += 1; batch.reviewed += 1; }
      if (row.status === "pass") { passed += 1; batch.passed += 1; }
      if (row.status === "fail") {
        bad += 1;
        const type = typeOf(row);
        errorTypes.set(type, (errorTypes.get(type) ?? 0) + 1);
      }
    }
    return {
      reviewed, passed, bad, rate: reviewed ? passed / reviewed : null,
      batches: [...batches.values()].map((batch) => ({ ...batch, rate: batch.reviewed ? batch.passed / batch.reviewed : null })),
      types: [...errorTypes].sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0], "zh-CN"))
    };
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
    const rows = (current?.rows ?? []).filter((row) => row.status === "fail" &&
      (!batch || row.batch === batch) && (!type || typeOf(row) === type) &&
      (!search || `${row.id} ${row.description}`.toLowerCase().includes(search)));
    const body = $("cases");
    body.replaceChildren();
    for (const row of rows.slice(page * pageSize, (page + 1) * pageSize)) {
      const tr = element("tr");
      for (const value of [row.id, row.batch, typeOf(row), row.description || "—"]) tr.append(element("td", value));
      body.append(tr);
    }
    if (!rows.length) {
      const row = element("tr");
      const cell = element("td", "当前条件下没有 Bad Case。");
      cell.colSpan = 4;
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
    Lab.bars($("errors"), data.types.slice(0, 12).map(([label, value]) => ({ label, value, display: `${value} 条` })), data.types[0]?.[1], "暂无问题类型。");
    Lab.bars($("trend"), data.batches.slice(-12).map(({ label, rate, passed, reviewed }) => ({ label, value: rate ?? 0, display: reviewed ? `${percent(rate)}（${passed}/${reviewed}）` : "尚未审核" })), 1, "暂无批次数据。");
    filterOptions($("batch"), "全部批次", data.batches.map(({ label }) => label));
    filterOptions($("type"), "全部分类", data.types.map(([label]) => label));
    $("search").value = "";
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
    try {
      const rows = await Lab.readCsv(file, headers.slice(0, 3));
      if (id !== request) return;
      const ids = new Set();
      const normalized = rows.map((row, index) => {
        const status = validStatus.get(row.status.toLowerCase());
        if (!row.id || !row.batch || !status) throw new Error(`第 ${index + 2} 条记录需要有效的 id、batch 和 status。`);
        if (ids.has(row.id)) throw new Error(`第 ${index + 2} 条记录的 id 重复。`);
        if (row.id.length > 120 || row.batch.length > 120 || (row.error_type?.length ?? 0) > 120 || (row.description?.length ?? 0) > 4000) throw new Error(`第 ${index + 2} 条记录的字段过长。`);
        ids.add(row.id);
        return { id: row.id, batch: row.batch, status, error_type: row.error_type || "", description: row.description || "" };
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
    }
  });

  $("template").addEventListener("click", () => Lab.downloadCsv("quality-template.csv", [headers]));
  $("demo").addEventListener("click", () => {
    request += 1;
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
    const rows = current.rows.map((row) => [...headers.slice(0, 5).map((key) => row[key]), current.demo ? "Demo" : ""]);
    Lab.downloadCsv(current.demo ? "quality-demo.csv" : "quality-results.csv", [headers, ...rows]);
  });
  for (const id of ["batch", "type", "search"]) $(id).addEventListener("input", () => { page = 0; renderCases(); });
  $("prev").addEventListener("click", () => { page -= 1; renderCases(); });
  $("next").addEventListener("click", () => { page += 1; renderCases(); });

  $("generate").addEventListener("click", () => {
    const rows = current.rows;
    const data = summarize(rows);
    $("report").textContent = ["数据质量分析报告", `来源：${sourceName()}`, `总量：${rows.length} | 已审核：${data.reviewed} | 通过：${data.passed}`,
      `审核通过率：${percent(data.rate)} | Bad Case：${data.bad}`, "", "问题类型", ...data.types.map(([name, n]) => `${name}：${n}`),
      "", "批次趋势（CSV 顺序）", ...data.batches.map(({ label, passed, reviewed, rate, total }) => `${label}：${percent(rate)}（通过 ${passed} / 已审核 ${reviewed} / 总量 ${total}）`)].join("\n");
    $("report").hidden = false;
    $("download").disabled = false;
  });
  $("download").addEventListener("click", () => Lab.download(current.demo ? "quality-report-demo.txt" : "quality-report.txt", $("report").textContent, "text/plain;charset=utf-8"));
  render();
})();

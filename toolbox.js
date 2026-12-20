(() => {
  const $ = (id) => document.getElementById(`tool-${id}`);
  const element = Lab.element;
  const scoreKey = "tool-score:v1";
  const caseKey = "tool-cases:v1";
  const blankScore = () => ({ name: "", score: "", weight: "1" });
  const saved = Lab.readLocal(scoreKey, [], (value) => Array.isArray(value) && value.every((row) => Lab.isObject(row) &&
    [row.name, row.score, row.weight].every((field) => typeof field === "string")));
  let scores = saved.length ? saved : [blankScore()];
  let cases = Lab.readLocal(caseKey, [], (value) => Array.isArray(value) && value.every((row) => Lab.isObject(row) &&
    [row.id, row.notes, row.category, row.severity].every((field) => typeof field === "string")));
  let editingCase = "";

  function scoreValues() {
    return [...$("score-rows").children].map((row) => {
      const [name, score, weight] = row.querySelectorAll("input");
      return { name: name.value.trim(), score: score.validity.valid ? score.valueAsNumber : NaN, weight: weight.validity.valid ? weight.valueAsNumber : NaN };
    });
  }

  function showScore() {
    const { value, count } = Lab.weighted(scoreValues());
    $("score-total").value = value === null ? "待评分" : `${value.toFixed(2)} / 5（${count} 项）`;
  }

  function saveScores() {
    scores = [...$("score-rows").children].map((row) => Object.fromEntries([...row.querySelectorAll("input")].map((input) => [input.name, input.value])));
    $("score-status").textContent = Lab.writeLocal(scoreKey, scores) ? "已保存到本机。" : "无法保存到本机，可以导出计算结果。";
    showScore();
  }

  function renderScores(focusIndex) {
    const rows = $("score-rows");
    rows.replaceChildren();
    scores.forEach((entry, index) => {
      const row = element("div", undefined, "calculator-row");
      for (const [name, label, attributes] of [
        ["name", "维度", { type: "text", maxLength: 120 }],
        ["score", "分数", { type: "number", min: "0", max: "5", step: "any" }],
        ["weight", "权重", { type: "number", min: "0", max: "100", step: "any", required: true }]
      ]) {
        const wrapper = element("label", label);
        const input = element("input");
        Object.assign(input, attributes, { name, value: entry[name], placeholder: name === "name" ? `维度 ${index + 1}` : "" });
        input.setAttribute("aria-label", `第 ${index + 1} 项${label}`);
        wrapper.append(input);
        row.append(wrapper);
      }
      const remove = element("button", "移除", "button button-secondary");
      remove.type = "button";
      remove.disabled = scores.length === 1;
      remove.setAttribute("aria-label", `移除第 ${index + 1} 项`);
      remove.addEventListener("click", () => {
        scores.splice(index, 1);
        renderScores(Math.min(index, scores.length - 1));
        saveScores();
      });
      row.append(remove);
      rows.append(row);
    });
    $("score-add").disabled = scores.length >= 20;
    if (focusIndex !== undefined) rows.children[focusIndex].querySelector("input").focus();
    showScore();
  }

  $("score-form").addEventListener("input", saveScores);
  $("score-add").addEventListener("click", () => { scores.push(blankScore()); renderScores(scores.length - 1); saveScores(); });
  $("score-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const rows = scoreValues();
    const { value } = Lab.weighted(rows);
    if (value === null) { $("score-status").textContent = "请先输入至少一个计入的评分。"; return; }
    Lab.downloadCsv("weighted-scores.csv", [["维度", "分数(0–5)", "权重"], ...rows.map(({ name, score, weight }, i) => [name || `维度 ${i + 1}`, Number.isFinite(score) ? score : "", weight]), ["加权总分", value.toFixed(2), ""]]);
    $("score-status").textContent = "已生成评分 CSV。";
  });

  const caseForm = $("bad-form");

  function resetCase() {
    editingCase = "";
    caseForm.reset();
    $("bad-save").textContent = "保存分类";
    $("bad-cancel").hidden = true;
  }

  function saveCases(message) {
    $("bad-status").textContent = Lab.writeLocal(caseKey, cases) ? message : `${message} 本机存储失败，请导出备份。`;
    renderCases();
  }

  function renderCases() {
    const list = $("bad-list");
    list.replaceChildren();
    if (!cases.length) {
      const row = element("tr");
      const column = element("td", "尚未保存案例。");
      column.colSpan = 3;
      row.append(column);
      list.append(row);
    }
    for (const entry of cases) {
      const row = element("tr");
      const actions = element("td");
      const edit = element("button", "编辑", "button button-secondary");
      edit.type = "button";
      edit.addEventListener("click", () => {
        editingCase = entry.id;
        for (const key of ["id", "category", "severity", "notes"]) caseForm.elements[key].value = entry[key];
        $("bad-save").textContent = "更新分类";
        $("bad-cancel").hidden = false;
        caseForm.elements.id.focus();
      });
      const remove = element("button", "删除", "button button-secondary");
      remove.type = "button";
      remove.addEventListener("click", () => {
        if (!window.confirm(`删除「${entry.id}」的分类记录？`)) return;
        cases = cases.filter(({ id }) => id !== entry.id);
        if (editingCase === entry.id) resetCase();
        saveCases("已删除案例分类。");
      });
      actions.append(edit, remove);
      row.append(element("td", [entry.id, entry.notes].filter(Boolean).join("\n")), element("td", `${entry.category}\n${entry.severity}`), actions);
      list.append(row);
    }
    $("bad-export").disabled = cases.length === 0;
  }

  caseForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(caseForm)].map(([key, value]) => [key, value.trim()]));
    if (!values.id) { $("bad-status").textContent = "请填写案例编号。"; return; }
    if (cases.some(({ id }) => id === values.id && id !== editingCase)) { $("bad-status").textContent = "编号已存在，请在列表中编辑原记录。"; return; }
    if (!editingCase && cases.length >= 100) { $("bad-status").textContent = "已达到 100 条，请导出后删除不再使用的记录。"; return; }
    if (editingCase) cases = cases.map((entry) => entry.id === editingCase ? values : entry);
    else cases.push(values);
    resetCase();
    saveCases("已保存案例分类。");
  });
  $("bad-cancel").addEventListener("click", resetCase);
  $("bad-export").addEventListener("click", () => Lab.downloadCsv("bad-case-classifications.csv", [["id", "error_type", "severity", "description"], ...cases.map(({ id, category, severity, notes }) => [id, category, severity, notes])]));
  renderScores();
  renderCases();
})();

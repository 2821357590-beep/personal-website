window.Lab = (() => {
  function readLocal(key, fallback, validate = () => true) {
    try {
      const value = JSON.parse(localStorage.getItem(`personal-website:${key}`));
      return value !== null && validate(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  function isObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

  function writeLocal(key, value) {
    try {
      localStorage.setItem(`personal-website:${key}`, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function checkFile(file, extensions, types, maxMiB) {
    if (!file) return "请选择文件。";
    const extension = file.name.toLowerCase().split(".").at(-1);
    if (!extensions.includes(extension) || (file.type && !types.includes(file.type))) return "文件类型不受支持。";
    if (!file.size) return "文件为空。";
    if (file.size > maxMiB * 1024 * 1024) return `单个文件不能超过 ${maxMiB} MB。`;
    return "";
  }

  function download(name, data, type) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function downloadCsv(name, rows) {
    const cell = (value) => {
      const text = String(value ?? "");
      const safe = typeof value !== "number" && /^[\s\u0000-\u001f]*[=+@-]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    download(name, "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  }

  function timecode(seconds) {
    const milliseconds = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000));
    const minutes = String(Math.floor(milliseconds / 60000)).padStart(2, "0");
    const remainder = String(milliseconds % 60000).padStart(5, "0");
    return `${minutes}:${remainder.slice(0, 2)}.${remainder.slice(2)}`;
  }

  function appendText(control, text) {
    const separator = control.value && !control.value.endsWith("\n") ? "\n" : "";
    if (control.value.length + separator.length + text.length > control.maxLength) return false;
    control.value += separator + text;
    control.dispatchEvent(new Event("input", { bubbles: true }));
    control.focus();
    return true;
  }

  function weighted(rows) {
    const rated = rows.filter(({ score, weight }) => Number.isFinite(score) && Number.isFinite(weight) && weight > 0);
    const weight = rated.reduce((sum, row) => sum + row.weight, 0);
    const total = rated.reduce((sum, row) => sum + row.score * row.weight, 0);
    return { value: weight ? total / weight : null, count: rated.length };
  }

  function rememberForm(form, key, onChange) {
    const fields = [...form.elements].filter((field) => field.name && !["file", "button", "submit"].includes(field.type));
    const saved = readLocal(key, {}, isObject);
    for (const field of fields) {
      const value = saved?.[field.name];
      if (typeof value === "string") field.value = value;
    }
    form.addEventListener("input", () => {
      const values = Object.fromEntries(fields.map((field) => [field.name, field.value]));
      onChange(writeLocal(key, values));
    });
    onChange(null);
  }

  function parseCsv(input) {
    const text = input.replace(/^\uFEFF/, "");
    const records = [];
    let row = [];
    let field = "";
    let state = "start";

    function finishField() { row.push(field); field = ""; state = "start"; }
    function finishRow() {
      finishField();
      if (row.some((value) => value.trim())) records.push(row);
      row = [];
    }

    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (state === "quoted") {
        if (char !== '"') field += char;
        else if (text[i + 1] === '"') { field += '"'; i += 1; }
        else state = "after-quote";
      } else if (char === ",") {
        finishField();
      } else if (char === "\r" || char === "\n") {
        finishRow();
        if (char === "\r" && text[i + 1] === "\n") i += 1;
      } else if (state === "after-quote" || (char === '"' && state !== "start")) {
        throw new Error(`CSV 第 ${records.length + 1} 条记录的引号格式有误。`);
      } else if (char === '"') {
        state = "quoted";
      } else {
        state = "unquoted";
        field += char;
      }
    }

    if (state === "quoted") throw new Error("CSV 中有未闭合的引号。");
    finishRow();
    return records;
  }

  async function readCsv(file, requiredColumns, maxRows = 10000) {
    const error = checkFile(file, ["csv"], ["text/csv", "text/plain", "application/csv", "application/vnd.ms-excel", "application/octet-stream"], 2);
    if (error) throw new Error(error);
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      throw new Error("无法读取 CSV，请保存为 UTF-8 编码后重试。");
    }

    const [headerRow, ...records] = parseCsv(text);
    const headers = headerRow?.map((header) => header.trim()) ?? [];
    const missing = requiredColumns.filter((column) => !headers.includes(column));
    if (missing.length) throw new Error(`缺少列：${missing.join("、")}。`);
    if (headers.some((header) => !header) || new Set(headers).size !== headers.length) throw new Error("CSV 表头不能为空或重复。");
    if (!records.length || records.length > maxRows) throw new Error(`CSV 需要 1–${maxRows} 条数据记录。`);
    return records.map((cells, i) => {
      if (cells.length !== headers.length) throw new Error(`CSV 第 ${i + 2} 条记录的列数与表头不一致。`);
      return Object.fromEntries(headers.map((header, column) => [header, cells[column].trim()]));
    });
  }

  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function bars(container, rows, maximum, emptyText) {
    container.replaceChildren();
    if (!rows.length) { container.append(element("p", emptyText, "empty")); return; }
    const list = element("ol", undefined, "chart-list");
    for (const { label, value, display } of rows) {
      const row = element("li");
      const labels = element("div", undefined, "chart-label");
      labels.append(element("span", label), element("strong", display));
      const track = element("div", undefined, "chart-track");
      const bar = element("div", undefined, "chart-fill");
      track.setAttribute("aria-hidden", "true");
      bar.style.width = `${maximum > 0 ? 100 * value / maximum : 0}%`;
      track.append(bar);
      row.append(labels, track);
      list.append(row);
    }
    container.append(list);
  }

  return { readLocal, writeLocal, isObject, checkFile, download, downloadCsv, timecode, appendText, weighted, rememberForm, parseCsv, readCsv, element, bars };
})();

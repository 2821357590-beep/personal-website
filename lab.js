window.Lab = (() => {
  function readLocal(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(`personal-website:${key}`)) ?? fallback;
    } catch {
      return fallback;
    }
  }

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
    const saved = readLocal(key, {});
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

  return { readLocal, writeLocal, checkFile, download, downloadCsv, timecode, appendText, weighted, rememberForm };
})();

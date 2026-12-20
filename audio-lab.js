(() => {
  const dimensions = ["基础音质", "人声质量", "背景音乐", "环境音效", "指令遵循", "音画一致性"];
  const form = document.querySelector("#audio-form");
  const ratings = document.querySelector("#audio-ratings");
  const output = document.querySelector("#audio-total");
  const fileInput = document.querySelector("#audio-file");
  const audio = document.querySelector("#audio-player");
  const status = document.querySelector("#audio-status");
  const saveStatus = document.querySelector("#audio-save-status");
  const noteStatus = document.querySelector("#audio-note-status");
  const mark = document.querySelector("#audio-mark");
  const canvas = document.querySelector(".wave-canvas");
  const context = canvas.getContext("2d");
  let fileName = "";
  let objectUrl = "";
  let peaks = [];
  let selection = 0;

  const makeInput = (name, label, max, step, value) => {
    const input = document.createElement("input");
    Object.assign(input, { name, type: "number", min: "0", max, step, value, defaultValue: value });
    input.setAttribute("aria-label", label);
    return input;
  };

  const labels = document.createElement("div");
  labels.className = "rating-row help";
  for (const value of ["维度", "分数", "权重"]) {
    const label = document.createElement("span");
    label.textContent = value;
    labels.append(label);
  }
  ratings.append(labels);

  const rows = dimensions.map((dimension, i) => {
    const row = document.createElement("div");
    row.className = "rating-row";
    const label = document.createElement("span");
    label.textContent = dimension;
    const score = makeInput(`score-${i}`, `${dimension}分数`, "5", ".5", "");
    const weight = makeInput(`weight-${i}`, `${dimension}权重`, "10", "1", "1");
    weight.required = true;
    row.append(label, score, weight);
    ratings.append(row);
    return { dimension, score, weight };
  });

  function readRatings() {
    return rows.map(({ dimension, score, weight }) => ({
      dimension,
      score: score.validity.valid ? score.valueAsNumber : NaN,
      weight: weight.validity.valid ? weight.valueAsNumber : NaN
    }));
  }

  function showTotal(saved) {
    const { value, count } = Lab.weighted(readRatings());
    output.value = value === null ? "待评分" : `${value.toFixed(2)} / 5（${count} 项）`;
    if (saved !== null) saveStatus.textContent = saved ? "评分和备注已保存到本机。" : "当前浏览器无法保存，请导出 CSV 留档。";
  }

  // 备注框在表单之外，通过 form 属性与评分表单关联。
  for (const field of [form.elements.notes, form.elements.issues]) {
    field.addEventListener("input", () => form.dispatchEvent(new Event("input")));
  }
  Lab.rememberForm(form, "audio-review:v1", showTotal);

  function drawWave() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!context || !width || !height) return;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.strokeStyle = "#364368";
    context.beginPath();
    context.moveTo(0, height / 2);
    context.lineTo(width, height / 2);
    context.stroke();
    const progress = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.currentTime / audio.duration : 0;
    const step = width / peaks.length;
    peaks.forEach((peak, i) => {
      const extent = Math.max(1, peak * height * .41);
      context.fillStyle = i / peaks.length <= progress ? "#9cc7ff" : "#867adb";
      context.fillRect(i * step, height / 2 - extent, Math.max(.7, step * .78), 2 * extent);
    });
  }

  function waveform(buffer) {
    const buckets = Math.min(420, buffer.length);
    const result = Array(buckets).fill(0);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const samples = buffer.getChannelData(channel);
      for (let bucket = 0; bucket < buckets; bucket += 1) {
        const start = Math.floor(bucket * samples.length / buckets);
        const end = Math.floor((bucket + 1) * samples.length / buckets);
        for (let index = start; index < end; index += 1) {
          result[bucket] = Math.max(result[bucket], Math.abs(samples[index]));
        }
      }
    }
    return result;
  }

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const error = Lab.checkFile(file, ["mp3", "wav"], ["audio/mpeg", "audio/mp3", "audio/x-mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave", "application/octet-stream"], 30);
    fileInput.value = "";
    if (error) {
      status.textContent = `${error}${fileName ? " 当前样本仍可使用。" : ""}`;
      status.classList.add("error");
      return;
    }
    const loadId = ++selection;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    fileName = file.name;
    peaks = [];
    mark.disabled = true;
    audio.src = objectUrl;
    drawWave();
    status.classList.remove("error");
    status.textContent = `正在读取 ${file.name}…`;
    const wasReviewed = readRatings().some(({ score }) => Number.isFinite(score)) || form.elements.notes.value || form.elements.issues.value;
    if (wasReviewed) noteStatus.textContent = "已保留当前评分和备注。请确认它们是否适用于新样本。";
    try {
      const decoder = new OfflineAudioContext(1, 1, 12000);
      const decoded = await decoder.decodeAudioData(await file.arrayBuffer());
      if (loadId !== selection || audio.error) return;
      peaks = waveform(decoded);
      drawWave();
      status.textContent = `${file.name} · ${Lab.timecode(decoded.duration)} · 波形已就绪`;
    } catch {
      if (loadId === selection && !audio.error) status.textContent = `${file.name} 的波形无法解码，可以尝试使用播放器。`;
    }
  });

  audio.addEventListener("loadedmetadata", () => { mark.disabled = false; drawWave(); });
  audio.addEventListener("timeupdate", drawWave);
  audio.addEventListener("error", () => {
    if (!fileName) return;
    mark.disabled = true;
    fileName = "";
    status.classList.add("error");
    status.textContent = "浏览器无法播放此音频，请检查文件或换一个 MP3 / WAV。";
  });
  new ResizeObserver(drawWave).observe(canvas);

  mark.addEventListener("click", () => {
    const added = Lab.appendText(form.elements.issues, `[${Lab.timecode(audio.currentTime)}] `);
    noteStatus.textContent = added ? "已插入当前时间点。" : "问题记录已达到长度限制。";
  });

  document.querySelector("#audio-clear").addEventListener("click", () => {
    if (!window.confirm("清空当前评分、权重设置和备注？已选音频仍可播放。")) return;
    form.reset();
    form.dispatchEvent(new Event("input"));
    noteStatus.textContent = "已清空评测内容。";
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const scores = readRatings();
    const { value } = Lab.weighted(scores);
    const numberOrBlank = (number) => Number.isFinite(number) ? number : "";
    Lab.downloadCsv("audio-evaluation.csv", [
      ["样本", "维度", "人工分数(0–5)", "权重", "加权总分(0–5)", "备注", "问题记录"],
      ...scores.map(({ dimension, score, weight }, i) => [fileName, dimension, numberOrBlank(score), numberOrBlank(weight), value?.toFixed(2) ?? "", i === 0 ? form.elements.notes.value : "", i === 0 ? form.elements.issues.value : ""])
    ]);
    saveStatus.textContent = "已生成 CSV，查看浏览器的下载记录。";
  });
})();

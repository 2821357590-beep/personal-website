(() => {
  const dimensions = ["基础音质", "人声质量", "背景音乐", "环境音效", "指令遵循", "音画一致性"];
  const form = document.querySelector("#audio-form");
  const ratings = document.querySelector("#audio-ratings");
  const output = document.querySelector("#audio-total");
  const saveStatus = document.querySelector("#audio-save-status");
  const noteStatus = document.querySelector("#audio-note-status");
  const mark = document.querySelector("#audio-mark");
  const $ = (id) => document.getElementById(`audio-${id}`);
  const historyKey = "audio-rounds:v1";
  let rounds = Lab.readLocal(historyKey, [], (value) => Array.isArray(value) && value.every((round) => Lab.isObject(round) &&
    [round.id, round.time, round.reviewer, round.target, round.reference].every((field) => typeof field === "string") &&
    Number.isFinite(round.total) && Array.isArray(round.scores) && round.scores.every(Lab.isObject)));
  const tagLabels = new Map([["", "未分类"], ["good", "Good Case"], ["bad", "Bad Case"]]);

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

  function drawWave({ canvas, context, audio, peaks }) {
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
    context.strokeStyle = "#718b9a";
    context.beginPath();
    context.moveTo(0, height / 2);
    context.lineTo(width, height / 2);
    context.stroke();
    const progress = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.currentTime / audio.duration : 0;
    const step = width / peaks.length;
    peaks.forEach((peak, i) => {
      const extent = Math.max(1, peak * height * .41);
      context.fillStyle = i / peaks.length <= progress ? "#244b66" : "#688497";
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

  function deck(prefix) {
    const fileInput = $(`${prefix}file`);
    const audio = $(`${prefix}player`);
    const status = $(`${prefix}status`);
    const canvas = $(`${prefix}wave`);
    const state = { audio, canvas, context: canvas.getContext("2d"), file: null, fileName: "", url: "", peaks: [], selection: 0, ready: false };
    const draw = () => drawWave(state);

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files[0];
      if (!file) return;
      fileInput.value = "";
      const error = Lab.checkFile(file, ["mp3", "wav"], ["audio/mpeg", "audio/mp3", "audio/x-mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave", "application/octet-stream"], 30);
      if (error) {
        status.textContent = `${error}${state.ready ? " 当前样本仍可使用。" : ""}`;
        status.classList.add("error");
        return;
      }
      const loadId = ++state.selection;
      if (state.url) URL.revokeObjectURL(state.url);
      state.url = URL.createObjectURL(file);
      state.file = file;
      comparison.refresh();
      state.fileName = file.name;
      state.peaks = [];
      state.ready = false;
      updatePlayback();
      audio.src = state.url;
      draw();
      status.classList.remove("error");
      status.textContent = `正在读取 ${file.name}…`;
      fileInput.setAttribute("aria-busy", "true");
      if (readRatings().some(({ score }) => Number.isFinite(score)) || form.elements.notes.value || form.elements.issues.value) {
        noteStatus.textContent = "已保留评分和备注。请确认它们是否适用于本次对照。";
      }
      try {
        const decoder = new OfflineAudioContext(1, 1, 12000);
        const decoded = await decoder.decodeAudioData(await file.arrayBuffer());
        if (loadId !== state.selection || audio.error) return;
        state.peaks = waveform(decoded);
        draw();
        status.textContent = `${file.name} · ${Lab.timecode(decoded.duration)} · 波形已就绪`;
      } catch {
        if (loadId === state.selection && !audio.error) status.textContent = `${file.name} 的波形无法解码，可以尝试使用播放器。`;
      } finally {
        if (loadId === state.selection) fileInput.removeAttribute("aria-busy");
      }
    });
    audio.addEventListener("loadedmetadata", () => {
      state.ready = Number.isFinite(audio.duration) && audio.duration > 0;
      updatePlayback();
      draw();
    });
    audio.addEventListener("timeupdate", draw);
    audio.addEventListener("error", () => {
      if (!state.fileName) return;
      state.ready = false;
      state.fileName = "";
      state.peaks = [];
      updatePlayback();
      draw();
      status.classList.add("error");
      status.textContent = "浏览器无法播放此音频，请检查文件或换一个 MP3 / WAV。";
    });
    new ResizeObserver(draw).observe(canvas);
    return state;
  }

  const target = deck("");
  const reference = deck("reference-");
  const annotationDeck = (side) => side === "B" ? reference : target;
  const annotationSample = (side) => {
    const deck = annotationDeck(side);
    return { file: deck.file, player: deck.audio };
  };
  const annotations = AnnotationWorkbench.mount($("annotations"), {
    kind: "audio", sideLabel: "A 为待测，B 为参考", sample: annotationSample, analyze: AnnotationWorkbench.audio,
    player: (run) => {
      const deck = annotationDeck(run.side);
      return deck.file && deck.ready && AnnotationData.identity(deck.file).key === run.media.key ? deck.audio : null;
    },
    scores: () => ({ scores: readRatings(), total: Lab.weighted(readRatings()).value }), comparison: () => comparison.output()
  });
  AnnotationModels.mountAudio(annotations);
  const comparison = AnnotationComparison.mount(annotations, { kind: "audio", sample: annotationSample });

  function updatePlayback() {
    mark.disabled = !target.ready;
    $("to-reference").disabled = $("to-target").disabled = !(target.ready && reference.ready);
  }

  async function switchAudio(from, to, label) {
    if (!from.ready || !to.ready) return;
    from.audio.pause();
    const time = Math.min(from.audio.currentTime, to.audio.duration);
    to.audio.currentTime = time;
    if (time >= to.audio.duration) {
      $("compare-status").textContent = `${label}长度不足以播放此时间点，已定位到末尾。`;
      return;
    }
    try {
      await to.audio.play();
      $("compare-status").textContent = `从 ${Lab.timecode(time)} 开始试听${label}。`;
    } catch { $("compare-status").textContent = `已定位${label}，可用播放器开始播放。`; }
  }

  target.audio.addEventListener("play", () => reference.audio.pause());
  reference.audio.addEventListener("play", () => target.audio.pause());
  $("to-reference").addEventListener("click", () => switchAudio(target, reference, "参考音频"));
  $("to-target").addEventListener("click", () => switchAudio(reference, target, "待测音频"));

  mark.addEventListener("click", () => {
    const added = Lab.appendText(form.elements.issues, `[${Lab.timecode(target.audio.currentTime)}] `);
    noteStatus.textContent = added ? "已插入当前时间点。" : "问题记录已达到长度限制。";
  });

  document.querySelector("#audio-clear").addEventListener("click", () => {
    if (!window.confirm("清空当前评分、权重设置和备注？已选音频仍可播放。")) return;
    form.reset();
    form.dispatchEvent(new Event("input"));
    noteStatus.textContent = "已清空评测内容。";
  });

  $("equal-weights").addEventListener("click", () => {
    rows.forEach(({ weight }) => { weight.value = "1"; });
    form.dispatchEvent(new Event("input"));
    saveStatus.textContent += " 已应用等权重。";
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const scores = readRatings();
    const { value } = Lab.weighted(scores);
    const numberOrBlank = (number) => Number.isFinite(number) ? number : "";
    Lab.downloadCsv("audio-evaluation.csv", [
      ["样本", "维度", "人工分数(0–5)", "权重", "加权总分(0–5)", "备注", "问题记录"],
      ...scores.map(({ dimension, score, weight }, i) => [target.fileName, dimension, numberOrBlank(score), numberOrBlank(weight), value?.toFixed(2) ?? "", i === 0 ? form.elements.notes.value : "", i === 0 ? form.elements.issues.value : ""])
    ]);
    saveStatus.textContent = "已生成 CSV，查看浏览器的下载记录。";
  });

  function filteredRounds() {
    const search = $("history-search").value.trim().toLowerCase();
    const tag = $("history-tag").value;
    const sorted = rounds.filter((round) => (tag === "all" || round.tag === tag) &&
      (!search || [round.reviewer, round.target, round.reference].some((value) => value.toLowerCase().includes(search))));
    return sorted.sort((a, b) => $("history-sort").value === "score" ? b.total - a.total || b.time.localeCompare(a.time) : b.time.localeCompare(a.time) || b.id.localeCompare(a.id));
  }

  function historyStats(records) {
    const format = (value) => value.toFixed(2);
    const average = records.reduce((sum, { total }) => sum + total, 0) / records.length;
    const tagged = (tag) => records.filter((record) => record.tag === tag).length;
    return records.length ? `${records.length} 轮 · 平均 ${format(average)} / 5 · Good Case ${tagged("good")} · Bad Case ${tagged("bad")}` : "当前条件下没有评测轮次。";
  }

  function saveHistory(message) {
    $("history-status").textContent = Lab.writeLocal(historyKey, rounds) ? message : `${message} 本机存储不可用，请先导出。`;
    renderHistory();
  }

  function restoreRound(round) {
    for (const [name, value] of Object.entries({ reviewer: round.reviewer, reviewedAt: round.time, round: round.round, tag: round.tag, notes: round.notes, issues: round.issues })) form.elements[name].value = value;
    round.scores.forEach(({ score, weight }, index) => {
      if (!rows[index]) return;
      rows[index].score.value = score ?? "";
      rows[index].weight.value = weight ?? 1;
    });
    form.dispatchEvent(new Event("input"));
    form.elements.reviewer.focus();
    $("history-status").textContent = "已载入评分和备注。音频文件需重新选择，历史记录保持原样。";
  }

  function renderHistory() {
    const records = filteredRounds();
    $("history-summary").textContent = historyStats(records);
    $("history-csv").disabled = $("history-report").disabled = !records.length;
    const list = $("history-rows");
    list.replaceChildren();
    if (!records.length) {
      const row = Lab.element("tr");
      const cell = Lab.element("td", "可保存当前评分以建立多轮评测记录。");
      cell.colSpan = 4;
      row.append(cell);
      list.append(row);
    }
    for (const round of records) {
      const row = Lab.element("tr");
      const actions = Lab.element("td");
      const load = Lab.element("button", "载入评分", "button button-secondary");
      const remove = Lab.element("button", "删除", "button button-secondary");
      load.addEventListener("click", () => restoreRound(round));
      remove.addEventListener("click", () => {
        if (!window.confirm("删除这条已保存的评测轮次？")) return;
        rounds = rounds.filter(({ id }) => id !== round.id);
        saveHistory("已删除评测轮次。");
      });
      const controls = Lab.element("div", undefined, "history-actions");
      controls.append(load, remove);
      actions.append(controls);
      row.append(Lab.element("td", `第 ${round.round} 轮\n${round.reviewer || "未填写人员"}\n${round.time.replace("T", " ")}`),
        Lab.element("td", `${round.target || "未选待测"}\n参考：${round.reference || "未选"}\n${tagLabels.get(round.tag)}`), Lab.element("td", `${round.total.toFixed(2)} / 5`), actions);
      list.append(row);
    }
  }

  $("save-round").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    if (rounds.length >= 60) { saveStatus.textContent = "已达到 60 轮。请先导出并删除无需保留的记录。"; return; }
    const scores = readRatings();
    const { value } = Lab.weighted(scores);
    if (value === null) { saveStatus.textContent = "请至少填写一项权重大于 0 的有效评分。"; return; }
    const now = new Date();
    const localTime = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const round = {
      id: `${now.getTime()}-${performance.now()}`, round: form.elements.round.valueAsNumber,
      reviewer: form.elements.reviewer.value.trim(), time: form.elements.reviewedAt.value || localTime,
      tag: form.elements.tag.value, notes: form.elements.notes.value, issues: form.elements.issues.value,
      target: target.fileName, reference: reference.fileName, scores, total: value
    };
    rounds.push(round);
    saveHistory("已保存评测轮次。");
    saveStatus.textContent = "已保存轮次，详情见下方历史。";
  });

  for (const id of ["history-search", "history-tag", "history-sort"]) $(id).addEventListener("input", renderHistory);
  $("history-csv").addEventListener("click", () => {
    Lab.downloadCsv("audio-review-history.csv", [["轮次", "人员", "评测时间", "待测样本", "参考样本", "案例标签", "加权总分", "维度", "分数", "权重", "备注", "问题"],
      ...filteredRounds().flatMap((round) => round.scores.map(({ dimension, score, weight }, i) => [round.round, round.reviewer, round.time, round.target, round.reference, tagLabels.get(round.tag), round.total.toFixed(2), dimension, Number.isFinite(score) ? score : null, weight, i ? "" : round.notes, i ? "" : round.issues]))]);
    $("history-status").textContent = "已生成筛选结果 CSV。";
  });
  $("history-report").addEventListener("click", () => {
    const records = filteredRounds();
    const summary = ["音频人工评测报告", historyStats(records), "跨轮均值等权汇总各轮总分，个别轮次的维度权重可能不同。", "",
      ...records.flatMap((round) => [`第 ${round.round} 轮｜${round.time}｜${round.reviewer || "未填写人员"}｜${tagLabels.get(round.tag)}`, `待测：${round.target || "未选"}；参考：${round.reference || "未选"}；得分：${round.total.toFixed(2)} / 5`,
        ...round.scores.map(({ dimension, score, weight }) => `${dimension}：${Number.isFinite(score) ? score : "未评分"}（权重 ${weight}）`), `备注：${round.notes || "—"}`, `问题：${round.issues || "—"}`, ""])].join("\n");
    Lab.download("audio-review-report.txt", summary, "text/plain;charset=utf-8");
    $("history-status").textContent = "已生成评测报告。";
  });
  renderHistory();
})();

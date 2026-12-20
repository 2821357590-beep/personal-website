(() => {
  const dimensions = ["指令遵循", "画面质量", "内容一致性", "时序连贯性", "镜头语言", "音画一致性"];
  const select = (id) => document.getElementById(id);
  const sync = select("sync-enabled");
  const syncControls = select("sync-controls");
  const play = select("sync-play");
  const position = select("sync-position");
  const syncStatus = select("video-sync-status");
  const form = select("video-form");
  const ratings = select("video-ratings");
  const frameList = select("frame-list");
  const frameStatus = select("frame-status");
  const frameNote = select("frame-note");
  const report = select("video-report");
  const reportStatus = select("video-report-status");
  const textButton = select("video-text");
  const clips = [...document.querySelectorAll("[data-video]")].map((slot) => ({
    side: slot.dataset.video,
    input: slot.querySelector("input"),
    video: slot.querySelector("video"),
    capture: slot.querySelector("button"),
    status: slot.querySelector(".status"),
    name: "",
    url: "",
    ready: false,
    previousMuted: false
  }));
  const [a, b] = clips.map(({ video }) => video);
  const saved = Lab.readLocal("video-frames:v1", []);
  let frames = Array.isArray(saved) ? saved : [];
  const imageUrls = new Map();

  function limits() { return Math.min(a.duration, b.duration); }

  function pauseBoth() {
    a.pause();
    b.pause();
    play.textContent = "播放两段";
  }

  function setPosition(value) {
    const time = Math.min(Math.max(0, value), limits());
    a.currentTime = time;
    b.currentTime = time;
    showPosition();
  }

  function showPosition() {
    if (!sync.checked) return;
    position.value = String(Math.min(a.currentTime, limits()));
    select("sync-time").value = `${Lab.timecode(a.currentTime)} / ${Lab.timecode(limits())}`;
  }

  function updateSync() {
    const ready = clips.every((clip) => clip.ready);
    if (!ready && sync.checked) {
      sync.checked = false;
      b.muted = clips[1].previousMuted;
      pauseBoth();
    }
    sync.disabled = !ready;
    syncControls.hidden = !sync.checked;
    clips.forEach(({ video }) => { video.controls = !sync.checked; });
  }

  sync.addEventListener("change", () => {
    pauseBoth();
    syncStatus.textContent = "";
    if (sync.checked) {
      clips[1].previousMuted = b.muted;
      b.muted = true;
      position.max = String(limits());
      setPosition(a.currentTime);
    } else {
      b.muted = clips[1].previousMuted;
    }
    updateSync();
  });

  position.addEventListener("input", () => setPosition(position.valueAsNumber));
  play.addEventListener("click", async () => {
    if (!sync.checked) return;
    if (!a.paused || !b.paused) { pauseBoth(); return; }
    if (a.currentTime >= limits() - .04) setPosition(0);
    try {
      await Promise.all([a.play(), b.play()]);
      if (sync.checked && !a.paused && !b.paused) play.textContent = "暂停两段";
    } catch {
      pauseBoth();
      syncStatus.textContent = "无法同时播放，请确认两个视频均能单独播放。";
    }
  });
  a.addEventListener("timeupdate", () => {
    if (!sync.checked) return;
    if (a.currentTime >= limits()) pauseBoth();
    if (!a.seeking && !b.seeking && Math.abs(a.currentTime - b.currentTime) > .22) b.currentTime = Math.min(a.currentTime, limits());
    showPosition();
  });
  clips.forEach(({ video }) => video.addEventListener("ended", () => { if (sync.checked) pauseBoth(); }));

  function saveFrames() {
    if (!Lab.writeLocal("video-frames:v1", frames)) frameStatus.textContent = "当前浏览器无法保存帧记录，请在关闭页面前导出。";
    renderFrames();
  }

  function renderFrames() {
    frameList.replaceChildren();
    if (!frames.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "还没有关键帧记录。";
      frameList.append(empty);
    }
    frames.forEach((frame) => {
      const entry = document.createElement("article");
      entry.className = "frame-entry";
      const source = imageUrls.get(frame.id);
      const title = document.createElement("h3");
      title.textContent = `${frame.side} · ${frame.time}`;
      const description = document.createElement("p");
      description.textContent = [frame.name, frame.note].filter(Boolean).join(" · ");
      const actions = document.createElement("div");
      actions.className = "lab-actions";
      if (source) {
        const image = document.createElement("img");
        image.src = source;
        image.alt = `视频 ${frame.side} 在 ${frame.time} 的帧`;
        image.loading = "lazy";
        entry.append(image);
        const link = document.createElement("a");
        link.className = "button button-secondary";
        link.href = source;
        link.download = `frame-${frame.side}-${frame.time.replaceAll(":", "-")}.jpg`;
        link.textContent = "下载截图";
        actions.append(link);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "button button-secondary";
      remove.textContent = "删除记录";
      remove.addEventListener("click", () => {
        if (source) URL.revokeObjectURL(source);
        imageUrls.delete(frame.id);
        frames = frames.filter(({ id }) => id !== frame.id);
        frameStatus.textContent = "已删除记录。";
        saveFrames();
      });
      actions.append(remove);
      entry.append(title, description, actions);
      frameList.append(entry);
    });
  }

  function screenshot(clip) {
    if (!clip.ready || clip.video.readyState < 2 || clip.video.seeking) {
      frameStatus.textContent = "请等待当前帧就绪后重试。";
      return;
    }
    if (frames.length >= 30) { frameStatus.textContent = "最多保存 30 条帧记录，请先导出并清理记录。"; return; }
    const { video } = clip;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(960, video.videoWidth);
    canvas.height = Math.max(1, Math.round(video.videoHeight * canvas.width / video.videoWidth));
    const frame = { id: `${Date.now()}-${performance.now()}`, side: clip.side, time: Lab.timecode(video.currentTime), name: clip.name, note: frameNote.value.trim() };
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    clip.capture.disabled = true;
    canvas.toBlob((blob) => {
      clip.capture.disabled = !clip.ready;
      if (!blob || frames.length >= 30) { frameStatus.textContent = "未能保存截图，请重试或清理旧记录。"; return; }
      imageUrls.set(frame.id, URL.createObjectURL(blob));
      frames = [...frames, frame];
      frameStatus.textContent = `已记录视频 ${frame.side} 的 ${frame.time}。`;
      if (frameNote.value.trim() === frame.note) frameNote.value = "";
      saveFrames();
    }, "image/jpeg", .86);
  }

  clips.forEach((clip) => {
    clip.input.addEventListener("change", () => {
      const file = clip.input.files[0];
      if (!file) return;
      const error = Lab.checkFile(file, ["mp4", "webm", "ogv", "ogg"], ["video/mp4", "video/webm", "video/ogg", "application/ogg", "application/octet-stream"], 100);
      clip.input.value = "";
      if (error) { clip.status.textContent = `${error}${clip.ready ? " 当前视频仍可使用。" : ""}`; return; }
      clip.ready = false;
      clip.capture.disabled = true;
      updateSync();
      if (clip.url) URL.revokeObjectURL(clip.url);
      clip.url = URL.createObjectURL(file);
      clip.name = file.name;
      clip.video.src = clip.url;
      clip.status.textContent = `正在读取 ${file.name}…`;
    });
    clip.video.addEventListener("loadedmetadata", () => {
      clip.ready = Number.isFinite(clip.video.duration) && clip.video.duration > 0 && clip.video.videoWidth > 0;
      clip.capture.disabled = !clip.ready;
      clip.status.textContent = clip.ready ? `${clip.name} · ${Lab.timecode(clip.video.duration)}` : "未识别到有效的视频画面或时长。";
      updateSync();
    });
    clip.video.addEventListener("error", () => {
      clip.ready = false;
      clip.capture.disabled = true;
      clip.status.textContent = "无法播放此文件，请使用当前浏览器支持的编码。";
      updateSync();
    });
    clip.capture.addEventListener("click", () => screenshot(clip));
  });

  const scoreRows = dimensions.map((dimension, index) => {
    const row = document.createElement("div");
    row.className = "rating-row";
    const label = document.createElement("span");
    label.textContent = dimension;
    row.append(label);
    const inputs = clips.map(({ side }) => {
      const input = document.createElement("input");
      Object.assign(input, { type: "number", min: "0", max: "5", step: ".5", name: `${side}-${index}`, placeholder: side });
      input.setAttribute("aria-label", `${dimension} 视频 ${side} 分数`);
      row.append(input);
      return input;
    });
    ratings.append(row);
    return { dimension, inputs };
  });

  Lab.rememberForm(form, "video-review:v1", (savedReview) => {
    if (savedReview !== null) select("video-save-status").textContent = savedReview ? "评分和说明已保存到本机。" : "本机保存失败，请导出结果。";
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  renderFrames();

  function collect() {
    const scores = scoreRows.map(({ dimension, inputs }) => {
      const [first, second] = inputs.map((input) => Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : null);
      return { dimension, first, second, difference: first !== null && second !== null ? first - second : null };
    });
    const differences = scores.filter(({ difference }) => difference !== null);
    const average = differences.length ? differences.reduce((sum, { difference }) => sum + difference, 0) / differences.length : null;
    return { scores, average, count: differences.length, notes: form.elements.notes.value };
  }

  function buildReport() {
    const { scores, average, count, notes } = collect();
    return ["视频 A/B 人工评测报告", ...clips.map(({ side, name, ready }) => `${side}：${ready ? name : "未加载"}`), "",
      ...scores.map(({ dimension, first, second, difference }) => `${dimension}｜A ${first ?? "—"}｜B ${second ?? "—"}｜差值 ${difference ?? "—"}`), "",
      `共同评分：${count} 项。平均差值（A − B）：${average?.toFixed(2) ?? "待完成共同评分"}。`,
      `评价说明：${notes || "未填写"}`, "关键帧",
      ...frames.map(({ side, time, name, note }) => `${side} ${time} ${name}${note ? `｜${note}` : ""}`)
    ].join("\n");
  }

  select("video-generate").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    report.textContent = buildReport();
    report.hidden = false;
    textButton.disabled = false;
    reportStatus.textContent = "报告已生成。";
  });
  textButton.addEventListener("click", () => {
    if (!form.reportValidity()) return;
    report.textContent = buildReport();
    Lab.download("video-comparison.txt", report.textContent, "text/plain;charset=utf-8");
  });
  select("video-csv").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    const { scores, average, notes } = collect();
    Lab.downloadCsv("video-comparison.csv", [
      ["记录类型", "项目", "视频 A", "视频 B", "差值(A−B)", "时间码", "文件", "备注"],
      ["样本", "文件名", ...clips.map(({ name, ready }) => ready ? name : "")],
      ...scores.map(({ dimension, first, second, difference }) => ["人工评分", dimension, first, second, difference]),
      ["汇总", "共同评分平均差值", "", "", average?.toFixed(2), "", "", notes],
      ...frames.map(({ side, time, name, note }) => ["关键帧", side, "", "", "", time, name, note])
    ]);
    reportStatus.textContent = "已生成 CSV。";
  });
})();

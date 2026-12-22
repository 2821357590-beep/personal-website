(() => {
  "use strict";
  function audioAnalysis(mode) {
    return async (context) => {
      const { selection, samples } = await AnnotationWorkbench.audio({ ...context, modelMode: mode });
      const inference = AnnotationWorkbench.localWorker("./annotation-model-worker.js", context.progress, context.signal, "module");
      try {
        const { records, description } = await inference.call({ mode, startMs: selection.startMs, samples }, [samples.buffer]);
        return { scope: selection, records, metrics: { description } };
      } finally { inference.close(); }
    };
  }

  function mountAudio(panel) {
    const element = document.createElement("section");
    element.className = "ann-tools";
    element.innerHTML = `<h3>本地 ASR 与声音事件</h3>
      <p class="help">先指定要识别的范围，或留空检测整段。每次最多 60 秒。点击后下载模型与 WASM 资源，媒体留在本机。首用下载较大，建议使用桌面浏览器。</p>
      <div class="lab-actions"><button class="button button-secondary" type="button" data-model="asr">Whisper 转写</button>
      <button class="button button-secondary" type="button" data-model="sound">识别声音事件</button></div>
      <p class="help">ASR 自动选择识别语言，可转写多语种讲话。独立语种标注、情绪判断以及声源分离未启用。</p>`;
    panel.extensions.append(element);
    for (const button of element.querySelectorAll("[data-model]")) {
      button.addEventListener("click", () => panel.run(panel.selection(), audioAnalysis(button.dataset.model)));
    }
  }

  function videoAnalysis(mode, candidates) {
    return ({ sample, scope, progress, signal }) => AnnotationVideo.withFrames(sample, signal, async (duration, capture, video) => {
      const selection = scope ?? { startMs: 0, endMs: duration, mode: "full" };
      if (selection.endMs > duration) throw Error("选区结束时间超出视频时长。");
      const step = (selection.endMs - selection.startMs) / 3;
      const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.max(2, Math.round(video.videoWidth * scale)), height = Math.max(2, Math.round(video.videoHeight * scale));
      const times = [...new Set([.5, 1.5, 2.5].map((factor) => Math.floor(selection.startMs + factor * step)))];
      const frames = [];
      for (const ms of times) {
        const frame = await capture(ms, width, height);
        frames.push({ ms, width, height, rgba: frame.data });
      }
      const inference = AnnotationWorkbench.localWorker("./annotation-vision-worker.js", progress, signal, "module");
      try {
        const { records, description } = await inference.call({ mode, frames, candidates }, frames.map((frame) => frame.rgba.buffer));
        return { scope: selection, records, metrics: { description } };
      } finally { inference.close(); }
    });
  }

  function mountVideo(panel) {
    const section = document.createElement("section");
    section.className = "ann-tools";
    section.innerHTML = `<h3>关键帧内容标注</h3>
      <p class="help">在当前范围等距采 3 帧，按需下载本地模型。Caption 的两份量化权重合计约 246 MB，首用可能耗时数分钟。动作连续性、肢体异常、物理合理性与镜头运动未启用。</p>
      <div class="lab-actions"><button class="button button-secondary" type="button" data-vision="objects">检测人物和物体</button>
      <button class="button button-secondary" type="button" data-vision="caption">生成关键帧 Caption</button></div>
      <label>关键帧 Prompt 对齐候选<textarea rows="2" maxlength="380" data-vision-candidates placeholder="每行一条，填写 2–4 种不同可见场景，建议英文"></textarea></label>
      <p class="help">CLIP 返回同候选组的图文相对匹配顺序。A/B 对比时请使用同一组候选描述。</p>
      <button class="button button-secondary" type="button" data-vision="match">分析关键帧与候选描述</button>`;
    panel.extensions.append(section);
    for (const button of section.querySelectorAll("[data-vision]")) {
      button.addEventListener("click", () => {
        const mode = button.dataset.vision;
        const candidates = [...new Set(section.querySelector("[data-vision-candidates]").value.split(/\r?\n/).map((text) => text.trim()).filter(Boolean))];
        if (mode === "match" && (candidates.length < 2 || candidates.length > 4 || candidates.some((text) => text.length > 90))) {
          panel.status("请输入 2–4 条不同的候选描述，每条最多 90 字。", true);
          return;
        }
        panel.run(panel.selection(), videoAnalysis(mode, candidates));
      });
    }
  }

  globalThis.AnnotationModels = { mountAudio, mountVideo };
})();

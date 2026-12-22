const runtime = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2";
const models = {
  objects: ["object-detection", "Xenova/detr-resnet-50", "8be7ab59ff663484ee9ba2e8d8f267330d5ad03e", "DETR 本机模型"],
  caption: ["image-to-text", "Xenova/vit-gpt2-image-captioning", "077550ae0729f9af280c9d885ea9b0380fc8e815", "ViT-GPT2 本机模型"],
  match: ["zero-shot-image-classification", "Xenova/clip-vit-base-patch32", "6b7c523703ae26e39be4b03774966f8571c7f523", "CLIP 本机图文模型"]
};
let active;

self.onmessage = async ({ data }) => {
  if (active) return;
  active = true;
  const emit = (message) => self.postMessage({ job: data.job, ...message });
  const progress = (phase, percent = null) => emit({ type: "progress", phase, percent });
  try {
    const { frames, mode, candidates } = data;
    if (!Object.hasOwn(models, mode) || !Array.isArray(frames) || !frames.length || frames.length > 3) throw Error("关键帧模型输入无效。");
    if (mode === "match" && (!Array.isArray(candidates) || candidates.length < 2 || candidates.length > 4 ||
      !candidates.every((text) => typeof text === "string" && text.length > 0 && text.length <= 90))) throw Error("请填写 2–4 条不同的可见内容候选描述。");
    const [task, model, revision, source] = models[mode];
    const version = `${model}@${revision}`;
    progress("正在准备浏览器视觉模型");
    const { pipeline, env, RawImage } = await import(runtime);
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    const run = await pipeline(task, model, { dtype: "q8", device: "wasm", revision, progress_callback: ({ status, progress: percent, file }) => {
      if (status === "progress") progress(`正在下载视觉模型文件 ${String(file ?? "").split("/").at(-1)} · ${Math.round(percent ?? 0)}%`, percent);
    } });
    const records = [];
    for (const [index, frame] of frames.entries()) {
      progress("正在本机分析视频采样关键帧", 100 * index / frames.length);
      const image = new RawImage(frame.rgba, frame.width, frame.height, 4);
      const row = { source, version, startMs: frame.ms, endMs: frame.ms, risk: "不适用" };
      if (mode === "objects") {
        const found = await run(image, { threshold: .55, percentage: true });
        for (const item of found.sort((a, b) => b.score - a.score).slice(0, 8)) {
          if (!Number.isFinite(item.score) || !item.label) continue;
          records.push({ ...row, code: "object", path: ["视频内容", item.label === "person" ? "人物" : "物体", item.label],
            confidence: item.score, box: item.box, indicator: `检测分数 ${item.score.toFixed(3)}`, basis: "单帧 COCO 类别检测。框位置以采样图像的比例表示。" });
        }
      } else if (mode === "match") {
        const ranked = await run(image, candidates, { hypothesis_template: "{}" });
        for (const [rank, item] of ranked.entries()) {
          if (!Number.isFinite(item.score)) continue;
          records.push({ ...row, code: "visual-match", path: ["视频内容", "图文候选对齐", "关键帧相对排序"], text: item.label, rank: rank + 1,
            similarity: item.score, indicator: `第 ${rank + 1} 位，同组归一化 ${(item.score * 100).toFixed(1)}%`,
            basis: "CLIP 比较同一画面与输入的候选描述。分数随候选组变化，适合提示可见内容对齐。" });
        }
      } else {
        const result = await run(image, { max_new_tokens: 36 });
        const text = result[0]?.generated_text?.trim();
        if (text) records.push({ ...row, code: "caption", path: ["视频内容", "场景与可见动作", "关键帧 Caption"], text, indicator: "关键帧描述",
          basis: "单帧图像 Caption；描述该时点的可见内容，时序及镜头运动须另外复核。" });
      }
    }
    emit({ type: "result", records, description: `采样 ${frames.length} 帧，视觉模型返回 ${records.length} 条标注。` });
  } catch (error) {
    emit({ type: "error", message: `本地视觉模型执行失败。可以继续使用采样帧规则。 ${String(error?.message ?? "").slice(0, 240)}` });
  } finally { active = false; }
};

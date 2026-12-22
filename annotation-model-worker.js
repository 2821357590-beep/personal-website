const runtime = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2";
const checkpoints = {
  asr: { repo: "Xenova/whisper-tiny", revision: "5332fcc35e32a33b86612b9a57a89be7906102b1", dtype: "q8" },
  sound: { repo: "Xenova/ast-finetuned-audioset-10-10-0.4593", revision: "249a1fbf0286b40e7f1ed687a8ae396997bf7dc6", dtype: "q8" }
};
let job;
function emit(message) { self.postMessage({ job, ...message }); }
function progress(phase, percent = null) { emit({ type: "progress", phase, percent }); }
const rms = (signal) => Math.sqrt(signal.reduce((sum, sample) => sum + sample ** 2, 0) / signal.length);

async function engine() {
  const transformers = await import(runtime);
  const { env } = transformers;
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  return transformers;
}

function config(mode) {
  const { repo, revision, dtype } = checkpoints[mode];
  return { repo, options: { revision, dtype, device: "wasm", progress_callback: ({ status, progress: percent }) => {
    if (status === "progress") progress("正在下载固定版本模型文件", percent);
  } }, version: `${repo}@${revision}` };
}

async function translateAudio(input, engine, base) {
  const { repo, options, version } = config("asr");
  const transcriber = await engine.pipeline("automatic-speech-recognition", repo, options);
  progress("Whisper 正在本机转写");
  const result = await transcriber(input, { task: "transcribe", return_timestamps: true, chunk_length_s: 25, stride_length_s: 4 });
  const limit = Math.round(input.length / 16);
  const rows = (result.chunks ?? []).flatMap(({ timestamp, text }) => {
    const [start, end] = timestamp ?? [];
    if (!text?.trim() || !Number.isFinite(start) || start < 0) return [];
    const startMs = Math.min(limit, Math.round(start * 1000));
    const endMs = Math.min(limit, Number.isFinite(end) ? Math.round(end * 1000) : limit);
    if (endMs <= startMs) return [];
    return [{ code: "transcript", path: ["音频内容", "语音", "ASR 转写"], startMs: base + startMs, endMs: base + endMs, text: text.trim(),
      source: "Whisper 本机模型", version, risk: "不适用", basis: "Whisper 段时间戳，原文转写，需人工校对。", indicator: "模型段边界" }];
  });
  if (result.text?.trim() && !rows.length) throw Error("模型输出缺少可用段时间戳，无法导出有定位依据的转写。请换较短选区重试。");
  return rows;
}

function soundFamily(label) {
  if (/sing|choir|yodel|humming|rapping/i.test(label)) return "歌唱";
  if (/conversation|speech|narration|whisper|speaking|babbl|monologue|talking/i.test(label)) return "语音";
  if (/music|instrument|piano|guitar|drum|bell|orchestra|synthesizer|violin|flute/i.test(label)) return "音乐与乐器";
  return "环境与音效";
}

async function classifyAudio(input, engine, base) {
  const { repo, options, version } = config("sound");
  const processor = await engine.AutoProcessor.from_pretrained(repo, options);
  const classifier = await engine.AutoModelForAudioClassification.from_pretrained(repo, options);
  const hop = 5 * 16000, window = 10 * 16000, minimum = .28;
  const rows = [];
  for (let start = 0; start < input.length; start += hop) {
    const chunk = input.subarray(start, Math.min(start + window, input.length));
    if (chunk.length < 8000) break;
    progress("AST 正在本机识别多标签声音事件", 100 * start / input.length);
    if (rms(chunk) < .0006) continue;
    const { logits } = await classifier(await processor(chunk));
    const ranked = Array.from(logits.data, (value, i) => ({ label: classifier.config.id2label[i], score: 1 / (1 + Math.exp(-value)) }))
      .filter(({ label, score }) => label && Number.isFinite(score) && score >= minimum).sort((a, b) => b.score - a.score).slice(0, 7);
    for (const { label, score } of ranked) rows.push({
      code: "audio-event", path: ["音频内容", soundFamily(label), label], startMs: base + Math.round(start / 16), endMs: base + Math.round((start + chunk.length) / 16),
      source: "AST AudioSet 本机模型", version, risk: "不适用", confidence: score, indicator: `标签 sigmoid ${score.toFixed(3)}`,
      basis: "10 秒内独立多标签分类，步长 5 秒。边界为采样窗，标签可重叠，输出未校准。"
    });
    if (start + window >= input.length) break;
  }
  return rows;
}

self.onmessage = async ({ data }) => {
  if (job !== undefined) return;
  job = data.job;
  try {
    const { mode, samples, startMs } = data;
    if (!["asr", "sound"].includes(mode) || !(samples instanceof Float32Array) || samples.length > 960000 ||
      !Number.isInteger(startMs) || startMs < 0) throw Error("模型输入无效。");
    if (samples.length < 8000 || rms(samples) < .0006) {
      emit({ type: "result", records: [], description: "选区不足 0.5 秒或整体电平过低，本次未执行模型识别。" });
      return;
    }
    progress("正在准备浏览器本机模型");
    const transformers = await engine();
    const records = mode === "asr" ? await translateAudio(samples, transformers, startMs) : await classifyAudio(samples, transformers, startMs);
    emit({ type: "result", records, description: records.length ? `本机模型返回 ${records.length} 条标注，需复核。` : "模型此次未返回满足条件的标签。" });
  } catch (error) {
    emit({ type: "error", message: `本地模型执行失败。请检查模型资源连接，或换较短选区与桌面浏览器。 ${String(error?.message ?? "").slice(0, 260)}` });
  } finally { job = undefined; }
};

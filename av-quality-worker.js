"use strict";

importScripts("./av-quality-dsp.js");

const CORE_BASES = [
  "https://fastly.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/",
  "https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd/"
];
const CORE_INTEGRITY = {
  "ffmpeg-core.js": "sha256-smarW5UlVYgd1jEGY5hplKGCrLK3/yXPEKJfejesKyE=",
  "ffmpeg-core.wasm": "sha256-n1eUelvVMNjwDFs/LLKjSS+qfl2CMxU0LWqGVtCmt7c="
};
const MAX_DURATION_MS = 30 * 60 * 1000;
const MAX_FILE_BYTES = 220 * 1024 * 1024;
const MAX_PCM_SAMPLES = 360e6;
let corePromise;
let audioMeta;
let mountPath;
let active;
let pcmSink;

function send(message, transfer = []) {
  postMessage({ job: active, ...message }, transfer);
}

async function coreAsset(name) {
  for (const base of CORE_BASES) {
    try {
      const response = await fetch(base + name, {
        credentials: "omit", referrerPolicy: "no-referrer", integrity: CORE_INTEGRITY[name], signal: AbortSignal.timeout(65000)
      });
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
    } catch { /* Retry the same verified release from the second CDN. */ }
  }
  throw new Error("未能加载或校验 FFmpeg.wasm 解码引擎。请检查网络后重试。");
}

async function loadCore() {
  if (corePromise) return corePromise;
  send({ type: "progress", phase: "首次加载 FFmpeg.wasm 引擎（约 32 MB）", percent: null });
  corePromise = (async () => {
    const [script, wasmBinary] = await Promise.all([coreAsset("ffmpeg-core.js"), coreAsset("ffmpeg-core.wasm")]);
    const source = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
    try { importScripts(source); } finally { URL.revokeObjectURL(source); }
    const core = await self.createFFmpegCore({ wasmBinary });
    const fs = core.FS;
    if (!fs.filesystems?.WORKERFS || typeof fs.registerDevice !== "function") throw new Error("当前解码引擎不支持文件分块读取或 PCM 输出。");
    fs.mkdir("/media");
    const device = fs.makedev(62, 1);
    fs.registerDevice(device, {
      open(stream) { stream.seekable = false; },
      write(_stream, buffer, offset, length) {
        if (!pcmSink) throw new Error("PCM 输出尚未准备。");
        pcmSink(buffer.subarray(offset, offset + length));
        return length;
      }
    });
    fs.mkdev("/dev/quality-pcm", 0o666, device);
    return core;
  })().catch((error) => { corePromise = null; throw error; });
  return corePromise;
}

function finite(value) {
  if (value === undefined || value === null || value === "" || value === "N/A") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function probeCommand(core, args, collect) {
  const errors = [];
  let lines = 0;
  core.setTimeout(40000);
  core.setLogger(({ type, message }) => {
    if (type === "stdout") { lines += 1; collect(message); }
    else if (errors.length < 4) errors.push(message);
  });
  try {
    core.ffprobe(...args);
    // This single-thread build leaves ret at -1 after successful ffprobe output.
    if (!lines || (core.ret !== 0 && core.ret !== -1)) throw new Error(`无法读取媒体元数据。${errors.slice(-2).join(" ").slice(0, 220)}`);
  } finally { core.reset(); core.setLogger(() => {}); }
}

function durationFromPackets(core, stream, offset) {
  let latest = 0;
  probeCommand(core, ["-v", "error", "-select_streams", String(stream), "-show_entries", "packet=pts_time,duration_time", "-of", "csv=p=0", mountPath], (line) => {
    const [pts, extent] = line.trim().split(",").map(finite);
    if (pts !== null && pts !== undefined) latest = Math.max(latest, pts - offset + (extent ?? 0));
  });
  return latest;
}

async function openFile(file, audioOnly) {
  const extension = (audioOnly ? /\.(mp3|wav)$/i : /\.(mp4|mov|webm)$/i).exec(file?.name ?? "")?.[1].toLowerCase();
  if (!extension || !file.size || file.size > (audioOnly ? 30 * 1024 * 1024 : MAX_FILE_BYTES)) {
    throw new Error(audioOnly ? "请选择不超过 30 MiB 的 MP3 或 WAV。" : "请选择不超过 220 MiB 的 MP4、MOV 或 WebM 视频。");
  }
  const core = await loadCore();
  send({ type: "progress", phase: "正在检查视频流和音轨", percent: null });
  const fs = core.FS;
  if (mountPath) { fs.unmount("/media"); mountPath = null; }
  audioMeta = null;
  const fileName = `input.${extension}`;
  fs.mount(fs.filesystems.WORKERFS, { blobs: [{ name: fileName, data: file }] }, "/media");
  mountPath = `/media/${fileName}`;
  let complete = false;
  try {
    const output = [];
    probeCommand(core, ["-v", "error", "-show_entries", "stream=index,codec_type,codec_name,width,height,start_time,duration,sample_rate,channels,channel_layout:stream_disposition=default,attached_pic:format=duration,start_time,format_name", "-of", "json", mountPath], (line) => output.push(line));
    let metadata;
    try { metadata = JSON.parse(output.join("\n")); } catch { throw new Error("无法解析媒体元数据，请确认视频可以正常播放。"); }
    const format = String(metadata.format?.format_name || "").split(",");
    const recognized = audioOnly || extension === "webm" ? format.includes(extension) : format.includes("mov") || format.includes("mp4");
    if (!recognized) throw new Error("文件实际容器与扩展名不符，请检查源文件。");
    const streams = Array.isArray(metadata.streams) ? metadata.streams : [];
    const video = streams.find((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic);
    if (!audioOnly && !video) throw new Error("文件不包含可识别的视频流。");
    const audioTracks = streams.filter((stream) => stream.codec_type === "audio");
    const audio = audioTracks.find((stream) => stream.disposition?.default) ?? audioTracks[0];
    if (audioOnly && !audio) throw new Error("没有找到可用音轨。");
    const primary = audioOnly ? audio : video;
    const origin = finite(metadata.format.start_time) ?? 0;
    let duration = Math.max(finite(metadata.format.duration) ?? 0, (finite(primary.duration) ?? 0) + Math.max(0, (finite(primary.start_time) ?? origin) - origin));
    if (!duration) {
      send({ type: "progress", phase: "文件未记录时长，正在扫描视频时间戳", percent: null });
      duration = durationFromPackets(core, primary.index, origin);
    }
    const durationMs = Math.round(duration * 1000);
    if (!durationMs || durationMs > MAX_DURATION_MS) throw new Error("文件时长无法确定，或超过本工作台 30 分钟上限。");
    const info = {
      name: file.name, bytes: file.size, lastModified: file.lastModified, format: metadata.format.format_name,
      video: { codec: video?.codec_name, width: video?.width, height: video?.height, durationMs },
      audio: audio ? {
        index: audio.index, trackCount: audioTracks.length, codec: audio.codec_name, sampleRate: Number(audio.sample_rate) || null,
        channels: audio.channels || null, layout: audio.channel_layout ?? null,
        durationMs: finite(audio.duration) === null ? null : Math.round(Number(audio.duration) * 1000), startMs: finite(audio.start_time) === null ? null : Math.round((Number(audio.start_time) - origin) * 1000)
      } : null
    };
    audioMeta = info;
    complete = true;
    return info;
  } finally {
    if (!complete) { fs.unmount("/media"); mountPath = null; }
  }
}

function toMilliseconds(frame, rate) { return Math.round(frame * 1000 / rate); }

function decode(core, config, accept) {
  const { rate, channels, format, codec, bytesPerSample, first, last, stopMs, max, phase } = config;
  const stride = channels * bytesPerSample;
  const carry = new Uint8Array(stride);
  let held = 0, decoded = 0, lastProgress = 0;
  let sinkFailure;
  const errors = [];
  function acceptFrames(bytes) {
    const length = bytes.length / stride;
    const lo = Math.max(0, first - decoded), hi = Math.min(length, last - decoded);
    if (hi > lo) accept(bytes.subarray(lo * stride, hi * stride));
    decoded += length;
    if (decoded > max) throw new Error("解码超过允许的 PCM 时长或样本数量，请缩短视频或选区。");
    const now = performance.now();
    if (now - lastProgress >= 140) {
      lastProgress = now;
      const estimate = stopMs || audioMeta.video.durationMs;
      send({ type: "progress", phase, percent: Math.min(99, 100 * toMilliseconds(decoded, rate) / estimate) });
    }
  }
  pcmSink = (bytes) => {
    try {
      let offset = 0;
      if (held) {
        offset = Math.min(stride - held, bytes.length);
        carry.set(bytes.subarray(0, offset), held);
        held += offset;
        if (held === stride) { acceptFrames(carry); held = 0; }
        else return;
      }
      const end = bytes.length - (bytes.length - offset) % stride;
      if (end > offset) acceptFrames(bytes.subarray(offset, end));
      if (bytes.length > end) { carry.set(bytes.subarray(end)); held = bytes.length - end; }
    } catch (error) { sinkFailure = error; throw error; }
  };
  core.setLogger(({ type, message }) => {
    if (type === "stderr" && errors.length < 5 && !message.startsWith("size=")) errors.push(message);
  });
  core.setTimeout(360000);
  try {
    core.exec("-v", "error", "-xerror", "-i", mountPath, "-map", `0:${audioMeta.audio.index}`, "-vn", "-sn", "-dn",
      "-af", "aresample=async=1:first_pts=0:min_hard_comp=0.015", "-ar", String(rate), "-ac", String(channels),
      ...(stopMs === null ? [] : ["-t", (stopMs / 1000).toFixed(3)]), "-c:a", codec, "-f", format, "/dev/quality-pcm");
    if (sinkFailure) throw sinkFailure;
    if (core.ret !== 0 || held) throw new Error(`音轨解码失败。${errors.slice(-2).join(" ").slice(0, 240)}`);
    return decoded;
  } finally { pcmSink = null; core.reset(); core.setLogger(() => {}); }
}

function validateRange(range, full) {
  if (!audioMeta?.audio) throw new Error("该视频没有可用音轨。");
  const { durationMs } = audioMeta.video;
  if (full) return { startMs: 0, endMs: durationMs, mode: "full" };
  const { startMs, endMs } = range ?? {};
  if (!Number.isInteger(startMs) || !Number.isInteger(endMs) || startMs < 0 || endMs > durationMs || endMs <= startMs) throw new Error("选区须在视频时长范围内，且结束时间大于开始时间。");
  return { startMs, endMs, mode: "segment" };
}

async function analyze(range, full, settings) {
  const selection = validateRange(range, full);
  const core = await loadCore();
  const { sampleRate: rate, channels } = audioMeta.audio;
  if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 || !Number.isInteger(channels) || channels < 1 || channels > 8) throw new Error("当前分析支持 8–192 kHz、1–8 声道的音轨。");
  const first = Math.round(selection.startMs * rate / 1000);
  const last = Math.round(selection.endMs * rate / 1000);
  // Full runs read until end-of-stream. The one-second allowance accommodates container rounding and encoder padding.
  const cap = full ? Math.min(last + rate, Math.floor(MAX_PCM_SAMPLES / channels)) : last;
  if ((last - first) * channels > MAX_PCM_SAMPLES) throw new Error("预计样本数超过 3.6 亿。请选择较短片段分析。");
  const analyzer = QualityDsp.create({ rate, channels, startFrame: first, endFrame: cap, settings });
  send({ type: "progress", phase: "离线解码并分块分析 PCM", percent: 0 });
  decode(core, { rate, channels, format: "f32le", codec: "pcm_f32le", bytesPerSample: 4, first, last: cap, stopMs: full ? null : selection.endMs,
    max: full ? cap : last + rate, phase: "离线解码并分块分析 PCM" }, (bytes) => {
    const data = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
    analyzer.push(new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4));
  });
  send({ type: "progress", phase: "正在汇总质量指标与异常时间戳", percent: 99 });
  const result = analyzer.finish();
  if (!result) throw new Error("这个范围内没有可解码的 PCM 样本。音轨可能提前结束，请调整选区。");
  return { selection, media: audioMeta, result };
}

async function preview(range) {
  const { startMs, endMs } = validateRange(range, false);
  if (endMs - startMs > 45000) throw new Error("独立音频试听最多 45 秒，请缩短选区或使用视频播放器。");
  const core = await loadCore();
  const rate = 24000, first = Math.round(startMs * rate / 1000), last = Math.round(endMs * rate / 1000);
  const wav = new Uint8Array(44 + (last - first) * 2);
  let used = 0;
  decode(core, { rate, channels: 1, format: "s16le", codec: "pcm_s16le", bytesPerSample: 2, first, last, stopMs: endMs, max: last + rate, phase: "正在提取试听音频" }, (pcm) => {
    wav.set(pcm, 44 + used);
    used += pcm.length;
  });
  if (!used) throw new Error("选区没有可以试听的音频。");
  const view = new DataView(wav.buffer);
  for (const [offset, value] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]]) wav.set(new TextEncoder().encode(value), offset);
  for (const [offset, value] of [[4, 36 + used], [16, 16], [24, rate], [28, rate * 2], [40, used]]) view.setUint32(offset, value, true);
  for (const [offset, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) view.setUint16(offset, value, true);
  return wav.buffer.slice(0, 44 + used);
}

async function modelInput(range) {
  const { startMs, endMs } = validateRange(range, false);
  if (endMs - startMs > 60000) throw new Error("单次模型输入上限 60 秒，请缩短选区。");
  const core = await loadCore();
  const rate = 16000, first = Math.round(startMs * rate / 1000), last = Math.round(endMs * rate / 1000);
  const samples = new Float32Array(last - first);
  let used = 0;
  decode(core, { rate, channels: 1, format: "f32le", codec: "pcm_f32le", bytesPerSample: 4,
    first, last, stopMs: endMs, max: last + rate, phase: "正在准备本机音频模型输入" }, (bytes) => {
    const aligned = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
    const frames = new Float32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
    samples.set(frames, used);
    used += frames.length;
  });
  if (!used) throw new Error("选区中没有可用声音样本。");
  return samples.slice(0, used);
}

self.onmessage = async ({ data }) => {
  if (active !== undefined) return;
  active = data.job;
  try {
    if (data.type === "open") send({ type: "media", info: await openFile(data.file, data.audioOnly === true) });
    else if (data.type === "analyze") send({ type: "result", report: await analyze(data.range, data.full === true, data.settings) });
    else if (data.type === "model-input") {
      const samples = await modelInput(data.range);
      send({ type: "model-input", samples }, [samples.buffer]);
    }
    else if (data.type === "preview") {
      const wav = await preview(data.range);
      send({ type: "preview", wav }, [wav]);
    }
  } catch (error) {
    send({ type: "error", message: error?.message || "媒体处理失败，请重新选择文件。" });
  } finally { active = undefined; }
};

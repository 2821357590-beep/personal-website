(() => {
  "use strict";
  const qualityVersion = "sampled-frames-1.0";

  function measure(rgba, width, height) {
    const luma = new Uint8Array(width * height);
    const histogram = new Uint32Array(16);
    let sum = 0, black = 0, white = 0, dark = 0, squares = 0;
    for (let i = 0; i < luma.length; i += 1) {
      const j = 4 * i;
      const value = Math.round(.2126 * rgba[j] + .7152 * rgba[j + 1] + .0722 * rgba[j + 2]);
      luma[i] = value;
      sum += value; squares += value * value;
      if (value <= 12) black += 1;
      if (value <= 24) dark += 1;
      if (value >= 242) white += 1;
      histogram[value >> 4] += 1;
    }
    let laplace = 0;
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const i = y * width + x;
        laplace += (4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - width] - luma[i + width]) ** 2;
      }
    }
    const mean = sum / luma.length;
    return { luma, histogram, black: black / luma.length, dark: dark / luma.length, white: white / luma.length, mean,
      variation: Math.sqrt(Math.max(0, squares / luma.length - mean ** 2)), laplace: laplace / ((width - 2) * (height - 2)) };
  }

  function motion(previous, frame) {
    let difference = 0, histogram = 0;
    for (let i = 0; i < frame.luma.length; i += 1) difference += Math.abs(frame.luma[i] - previous.luma[i]);
    for (let i = 0; i < 16; i += 1) histogram += Math.abs(frame.histogram[i] - previous.histogram[i]);
    return { mae: difference / frame.luma.length, histogram: histogram / (2 * frame.luma.length), delta: frame.mean - previous.mean };
  }

  function detector(thresholds, scope, stepMs) {
    const records = [], seen = {}, groups = new Map();
    let previous, beforePrevious, frames = 0, totalLuma = 0;
    const capped = (record) => {
      seen[record.code] = (seen[record.code] ?? 0) + 1;
      if (records.length < 340) records.push(record);
    };
    const entry = (code, startMs, endMs, indicator, basis) => ({
      code, startMs, endMs: Math.min(scope.endMs, endMs), indicator, basis, source: "采样帧规则", version: qualityVersion
    });
    function scan(code, current, ms, indicator, basis, required = 2) {
      const group = groups.get(code);
      if (current) {
        if (group) { group.count += 1; group.endMs = ms + stepMs; group.indicator = indicator; }
        else groups.set(code, { ...entry(code, ms, ms + stepMs, indicator, basis), count: 1, required });
      } else if (group) {
        if (group.count >= group.required) capped({ ...group, endMs: Math.min(group.endMs, scope.endMs, ms) });
        groups.delete(code);
      }
    }

    function push(frame, ms) {
      totalLuma += frame.mean; frames += 1;
      const black = frame.mean <= thresholds.blackLuma && frame.black >= .92;
      scan("black", black, ms, `平均亮度 ${frame.mean.toFixed(1)}/255，近黑像素 ${(100 * frame.black).toFixed(1)}%`,
        `亮度均值 ≤ ${thresholds.blackLuma}，近黑像素 ≥ 92%。有意黑场可触发。`, 1);
      scan("blur", !black && frame.variation >= 12 && frame.laplace < thresholds.blurVariance, ms,
        `拉普拉斯均方 ${frame.laplace.toFixed(1)}，亮度标准差 ${frame.variation.toFixed(1)}`,
        "连续采样的细节能量偏低，浅景深或平滑画面可触发。");
      scan("exposure", !black && (frame.white >= .82 || frame.dark >= .89), ms,
        `亮端 ${(frame.white * 100).toFixed(1)}%，暗端 ${(frame.dark * 100).toFixed(1)}%`,
        "连续采样亮端像素 ≥ 82% 或暗端 ≥ 89%。构图意图须人工复核。");
      if (previous) {
        const diff = motion(previous.frame, frame);
        scan("repeat", !black && diff.mae <= thresholds.repeatMae, previous.ms, `平均绝对亮度差 ${diff.mae.toFixed(2)}`,
          "连续采样画面差很小。静态镜头、幻灯片或定格都可能触发。", 3);
        if (diff.mae >= thresholds.cutMae && diff.histogram >= .32) capped(entry("cut", previous.ms, ms,
          `平均绝对亮度差 ${diff.mae.toFixed(1)}，直方图差 ${diff.histogram.toFixed(2)}`,
          "相邻采样图像明显变化，标注范围为两帧间的定位区间。快速运动也可触发。"));
        if (beforePrevious && ms - beforePrevious.ms <= 1250) {
          const lastDiff = previous.frame.mean - beforePrevious.frame.mean;
          if (Math.abs(lastDiff) >= thresholds.flashDelta && Math.abs(diff.delta) >= thresholds.flashDelta && lastDiff * diff.delta < 0) {
            capped(entry("flicker", beforePrevious.ms, ms, `连续亮度差 ${lastDiff.toFixed(1)} / ${diff.delta.toFixed(1)}`,
              "三个相邻采样点出现明显亮度方向反转，可能为闪光、闪烁或剪辑。"));
          }
        }
      }
      beforePrevious = previous; previous = { frame, ms };
    }

    function finish() {
      for (const group of groups.values()) if (group.count >= group.required) capped(entry(group.code, group.startMs, group.endMs, group.indicator, group.basis));
      records.sort((a, b) => a.startMs - b.startMs || a.code.localeCompare(b.code));
      return { records, metrics: { frameCount: frames, sampleFps: Number((1000 / stepMs).toFixed(2)), meanLuma: frames ? totalLuma / frames : null,
        counts: seen, omitted: Object.values(seen).reduce((a, b) => a + b, 0) - records.length } };
    }
    return { push, finish };
  }

  async function withFrames(sample, signal, action) {
    const video = document.createElement("video");
    const url = URL.createObjectURL(sample.file);
    video.preload = "auto"; video.muted = true; video.playsInline = true;
    function ready(test, types) {
      if (test()) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => end(Error("等待视频帧超时，请换用浏览器支持的视频编码。")), 7000);
        const abort = () => end(signal.reason);
        const check = () => { if (video.error) end(Error("浏览器无法解码该视频画面。")); else if (test()) end(); };
        function end(error) {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          types.forEach((type) => video.removeEventListener(type, check));
          if (error) reject(error); else resolve();
        }
        signal.addEventListener("abort", abort, { once: true });
        types.forEach((type) => video.addEventListener(type, check));
        if (signal.aborted) abort();
      });
    }
    try {
      video.src = url;
      await ready(() => video.readyState >= 2, ["loadeddata", "error"]);
      const endMs = Math.round(video.duration * 1000);
      if (!Number.isFinite(endMs) || endMs <= 0) throw Error("无法读取该视频时长。");
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw Error("浏览器画布不可用。");
      return await action(endMs, async (ms, width, height) => {
        signal.throwIfAborted();
        canvas.width = width; canvas.height = height;
        const time = Math.min(ms / 1000, Math.max(0, video.duration - .005));
        if (Math.abs(video.currentTime - time) > .001) video.currentTime = time;
        await ready(() => !video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - time) <= .06, ["seeked", "loadeddata", "error"]);
        context.drawImage(video, 0, 0, width, height);
        return context.getImageData(0, 0, width, height);
      }, video);
    } finally { video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url); }
  }

  async function analyze({ sample, scope, template, progress, signal }) {
    return withFrames(sample, signal, async (duration, capture) => {
      const actual = scope ?? { startMs: 0, endMs: duration, mode: "full" };
      if (actual.endMs > duration) throw Error("结束时间超出实际视频时长。");
      const step = Math.max(250, Math.ceil((actual.endMs - actual.startMs) / 480));
      const scanner = detector(template.thresholds, actual, step);
      for (let ms = actual.startMs; ms < actual.endMs; ms += step) {
        const frame = await capture(ms, 96, 54);
        scanner.push(measure(frame.data, frame.width, frame.height), ms);
        progress("正在本机采样视频帧并计算亮度与帧差", 100 * (ms - actual.startMs) / (actual.endMs - actual.startMs));
      }
      return { scope: actual, ...scanner.finish() };
    });
  }

  globalThis.AnnotationVideo = { measure, detector, withFrames, analyze };
})();

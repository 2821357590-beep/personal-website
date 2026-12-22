(() => {
  const RULES = Object.freeze({
    version: "pcm-basic-1.0", clipping: .999, clipRunFrames: 3,
    windowMs: 10, silenceDb: -60, silenceMinMs: 350, dropoutMinMs: 80, dropoutMaxMs: 1500,
    activeSideDb: -35, lowLevelDb: -34, highLevelDb: -12, levelMinMs: 750,
    transientMinPeak: .25, transientRiseDb: 12, transientDifferenceRatio: .38,
    pulseCrestDb: 12, pulseContrastDb: 14, pulseEdgeRatio: 5,
    noiseMinDb: -85, noiseMaxDb: -36, noiseContrastDb: 10, noiseMinSeconds: .45,
    spectraSpacingMs: 250, eventsPerType: 100, eventsPerReport: 450
  });
  const ampDb = (value) => value > 0 ? 20 * Math.log10(value) : null;
  const powerDb = (value) => value > 0 ? 10 * Math.log10(value) : null;
  const quantile = (sorted, probability) => sorted.length ? sorted[Math.floor((sorted.length - 1) * probability)] : null;

  function fftPlan(size) {
    const reversed = new Uint16Array(size);
    const cosine = new Float64Array(size / 2);
    const sine = new Float64Array(size / 2);
    const window = new Float32Array(size);
    let weight = 0;
    for (let i = 0; i < size; i += 1) {
      reversed[i] = (reversed[i >> 1] >> 1) | ((i & 1) * (size / 2));
      window[i] = .5 * (1 - Math.cos(2 * Math.PI * i / (size - 1)));
      weight += window[i] ** 2;
      if (i < size / 2) {
        cosine[i] = Math.cos(-2 * Math.PI * i / size);
        sine[i] = Math.sin(-2 * Math.PI * i / size);
      }
    }
    const real = new Float64Array(size);
    const imag = new Float64Array(size);
    const powers = new Float64Array(size / 2 + 1);
    return (samples, length) => {
      if (length < size) {
        weight = 0;
        for (let i = 0; i < length; i += 1) weight += (.5 * (1 - Math.cos(2 * Math.PI * i / (length - 1)))) ** 2;
      }
      for (let i = 0; i < size; i += 1) {
        const gain = length === size ? window[i] : i < length ? .5 * (1 - Math.cos(2 * Math.PI * i / (length - 1))) : 0;
        real[reversed[i]] = i < length ? samples[i] * gain : 0;
      }
      imag.fill(0);
      for (let width = 2; width <= size; width *= 2) {
        const half = width / 2;
        const stride = size / width;
        for (let start = 0; start < size; start += width) {
          for (let j = 0, k = 0; j < half; j += 1, k += stride) {
            const a = start + j, b = a + half;
            const re = real[b] * cosine[k] - imag[b] * sine[k];
            const im = real[b] * sine[k] + imag[b] * cosine[k];
            real[b] = real[a] - re; imag[b] = imag[a] - im;
            real[a] += re; imag[a] += im;
          }
        }
      }
      for (let i = 0; i < powers.length; i += 1) {
        powers[i] = (real[i] ** 2 + imag[i] ** 2) * (i > 0 && i < size / 2 ? 2 : 1) / (size * weight);
      }
      return powers;
    };
  }

  function summarizeSpectrum(powers, count, spacing) {
    if (!count) return null;
    const bands = [0, 0, 0];
    const chart = Array.from({ length: 144 }, () => 0);
    const maxHz = spacing * (powers.length - 1);
    const logRange = Math.log(maxHz / 20);
    let max = 0, peak = 0, total = 0;
    for (let i = Math.ceil(20 / spacing); i < powers.length; i += 1) {
      const frequency = i * spacing;
      const power = powers[i] / count;
      bands[frequency < 250 ? 0 : frequency < 4000 ? 1 : 2] += power;
      if (power > max) { max = power; peak = i; }
      chart[Math.min(chart.length - 1, Math.floor(Math.log(frequency / 20) / logRange * chart.length))] += power;
      total += power;
    }
    const points = chart.map((power, i) => ({ hz: 20 * Math.exp(logRange * (i + .5) / chart.length), db: powerDb(power) }));
    return {
      windows: count, binHz: spacing, maxHz, peakHz: max > 0 ? peak * spacing : null, peakDb: powerDb(max),
      bands: bands.map((power) => ({ db: powerDb(power), ratio: total > 0 ? power / total : null })), points
    };
  }

  function humEvidence(powers, spacing) {
    const fundamentals = [];
    const total = powers.reduce((sum, power, i) => i * spacing >= 20 ? sum + power : sum, 0);
    const peakNear = (frequency, minimumShare) => {
      const center = Math.round(frequency / spacing);
      if (center < 2 || center >= powers.length - 2) return null;
      if (powers[center] < total * minimumShare) return null;
      if (powers[center] <= powers[center - 1] || powers[center] < powers[center + 1]) return null;
      const [previous, current, next] = [center - 1, center, center + 1].map((i) => Math.log(Math.max(powers[i], 1e-30)));
      const denominator = previous - 2 * current + next;
      const offset = denominator ? .5 * (previous - next) / denominator : 0;
      const hz = (center + offset) * spacing;
      const surrounding = ((powers[center - 2] || 0) + (powers[center + 2] || 0)) / 2;
      if (Math.abs(hz - frequency) > Math.min(4.8, 3 + spacing * .22) || powers[center] < surrounding * 3 || powers[center] <= 0) return null;
      return hz;
    };
    for (const hz of [50, 60]) {
      const main = peakNear(hz, .015);
      const harmonics = [2, 3, 4, 5].map((multiple) => peakNear(hz * multiple, .003)).filter((value) => value !== null);
      if (main !== null && harmonics.length) fundamentals.push({ hz, measuredHz: main, harmonics });
    }
    return fundamentals;
  }

  function create({ rate, channels, startFrame, endFrame, settings }) {
    const bounded = (key, min, max, fallback) => Number.isFinite(settings?.[key]) && settings[key] >= min && settings[key] <= max ? settings[key] : fallback;
    const rules = { ...RULES,
      ...(settings ? { version: "pcm-basic-1.1", levelJumpDb: bounded("levelJumpDb", 6, 28, 12) } : {}),
      silenceDb: bounded("silenceDb", -95, -35, RULES.silenceDb), lowLevelDb: bounded("lowLevelDb", -55, -20, RULES.lowLevelDb),
      highLevelDb: bounded("highLevelDb", -24, -2, RULES.highLevelDb), clipping: bounded("clipLevel", .95, 1, RULES.clipping) };
    const expected = endFrame - startFrame;
    if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 || !Number.isInteger(channels) || channels < 1 || channels > 8 ||
      !Number.isSafeInteger(startFrame) || startFrame < 0 || !Number.isSafeInteger(endFrame) || expected < 1) throw new Error("采样率、声道或分析范围无效。");
    if (expected * channels > 360e6) throw new Error("选区的 PCM 样本数超过 3.6 亿，请缩短选区。");
    const tileSize = Math.round(rate * rules.windowMs / 1000);
    const tilePower = new Float64Array(Math.ceil(expected / tileSize));
    const tilePeak = new Float32Array(tilePower.length);
    const tilePeakFrame = new Uint32Array(tilePower.length);
    const tileSharp = new Float32Array(tilePower.length);
    const tileEdge = new Float32Array(tilePower.length);
    const plotSize = Math.max(tileSize, Math.ceil(expected / 1800));
    const waveform = [];
    const perChannel = Array.from({ length: channels }, () => ({ peak: 0, squares: 0, clipping: 0, runStart: -1, last: 0 }));
    const fftSize = rate >= 32000 ? 8192 : rate >= 16000 ? 4096 : 2048;
    const fftSpacing = rate / fftSize;
    const fftStep = Math.max(fftSize, Math.round(rate * rules.spectraSpacingMs / 1000));
    const fft = fftPlan(fftSize);
    const fftSamples = Array.from({ length: channels }, () => new Float32Array(fftSize));
    const fftSquares = new Float64Array(channels);
    const spectrum = new Float64Array(fftSize / 2 + 1);
    const noiseGroups = new Map();
    const events = [];
    const counts = {};
    let frames = 0, tiles = 0, fftWindows = 0, fftAt = 0, fftUsed = 0;
    let overallSquares = 0, overallPeak = 0, clipping = 0, invalidSamples = 0;
    let tileSum = 0, tileTop = 0, topAt = 0, tileDelta = 0, tileLargestEdge = 0, tileFrames = 0;
    let plotMin = Infinity, plotMax = -Infinity, plotSum = 0, plotFrames = 0;
    function emit(type, start, end, metric, basis, risk, confidence, data = {}) {
      counts[type] = (counts[type] || 0) + 1;
      if (counts[type] > rules.eventsPerType) return;
      events.push({ type, startFrame: startFrame + start, endFrame: startFrame + end, metric, basis, risk, confidence, ...data });
    }

    function closeClip(channel, index, end) {
      if (channel.runStart < 0) return;
      const duration = end - channel.runStart;
      if (duration >= rules.clipRunFrames) emit("clipping", channel.runStart, end, `声道 ${index + 1}，${duration} 个连续样本`, "连续样本绝对幅度达到 0.999 满刻度阈值。", duration / rate >= .005 ? "高" : "中", "阈值观测明确，是否可听失真需复核。", { channel: index + 1, consecutiveSamples: duration });
      channel.runStart = -1;
    }

    function finishTile() {
      tilePower[tiles] = tileSum / (tileFrames * channels);
      tilePeak[tiles] = tileTop;
      tilePeakFrame[tiles] = topAt;
      tileSharp[tiles] = tileSum ? tileDelta / tileSum : 0;
      tileEdge[tiles] = tileLargestEdge;
      tiles += 1;
      tileSum = tileTop = topAt = tileDelta = tileLargestEdge = tileFrames = 0;
    }

    function finishPlot() {
      waveform.push({ start: (startFrame + frames - plotFrames) / rate, end: (startFrame + frames) / rate, min: plotMin, max: plotMax,
        rmsDb: powerDb(plotSum / (plotFrames * channels)), peakDb: ampDb(Math.max(Math.abs(plotMin), Math.abs(plotMax))) });
      plotMin = Infinity; plotMax = -Infinity; plotSum = plotFrames = 0;
    }

    function finishSpectrum() {
      if (fftUsed < 32) return;
      let strongest = 0;
      for (let i = 1; i < channels; i += 1) if (fftSquares[i] > fftSquares[strongest]) strongest = i;
      const powers = fft(fftSamples[strongest], fftUsed);
      fftWindows += 1;
      for (let i = 0; i < powers.length; i += 1) spectrum[i] += powers[i];
      const rawPower = fftSquares.reduce((sum, value) => sum + value, 0);
      const count = fftUsed * channels;
      const level = powerDb(rawPower / count);
      if (level !== null && level >= rules.noiseMinDb && level < rules.noiseMaxDb) {
        const bucket = Math.floor(level);
        if (!noiseGroups.has(bucket)) noiseGroups.set(bucket, { count: 0, frames: 0, squares: 0, first: fftAt, last: fftAt, powers: new Float64Array(powers.length) });
        const group = noiseGroups.get(bucket);
        group.count += 1;
        group.frames += fftUsed;
        group.squares += rawPower;
        group.last = fftAt + fftUsed;
        for (let i = 0; i < powers.length; i += 1) group.powers[i] += powers[i];
      }
      fftUsed = 0;
      fftSquares.fill(0);
      fftAt += fftStep;
    }

    function push(samples) {
      const realFrames = samples.length / channels;
      if (!Number.isInteger(realFrames) || frames + realFrames > expected) throw new Error("PCM 分块与分析范围不匹配。");
      for (let i = 0; i < samples.length; i += channels) {
        const sampleSpectrum = frames >= fftAt;
        for (let c = 0; c < channels; c += 1) {
          let s = samples[i + c];
          if (!Number.isFinite(s)) { s = 0; invalidSamples += 1; }
          const channel = perChannel[c], magnitude = Math.abs(s), square = s * s;
          channel.peak = Math.max(channel.peak, magnitude);
          channel.squares += square;
          if (magnitude >= rules.clipping) {
            channel.clipping += 1;
            clipping += 1;
            if (channel.runStart < 0) channel.runStart = frames;
          } else if (channel.runStart >= 0) closeClip(channel, c, frames);
          if (frames) {
            const edge = Math.abs(s - channel.last);
            tileDelta += edge ** 2;
            tileLargestEdge = Math.max(tileLargestEdge, edge);
          }
          channel.last = s;
          if (magnitude > tileTop) { tileTop = magnitude; topAt = frames; }
          tileSum += square;
          plotSum += square;
          plotMin = Math.min(plotMin, s);
          plotMax = Math.max(plotMax, s);
          overallPeak = Math.max(overallPeak, magnitude);
          overallSquares += square;
          if (sampleSpectrum) { fftSamples[c][fftUsed] = s; fftSquares[c] += square; }
        }
        frames += 1;
        if (++tileFrames === tileSize) finishTile();
        if (++plotFrames === plotSize) finishPlot();
        if (sampleSpectrum && ++fftUsed === fftSize) finishSpectrum();
      }
    }

    function eachRun(test, act) {
      let start = -1;
      for (let i = 0; i <= tiles; i += 1) {
        if (i < tiles && test(tilePower[i])) { if (start < 0) start = i; }
        else if (start >= 0) { act(start, i); start = -1; }
      }
    }

    function measureEvents() {
      let silenceFrames = 0, lowEnergyFrames = 0, silenceIntervals = 0;
      const active = [];
      for (let i = 0; i < tiles; i += 1) {
        const level = powerDb(tilePower[i]);
        if (level !== null && level > rules.silenceDb) active.push(level);
        if (level === null || level < rules.noiseMaxDb) lowEnergyFrames += Math.min(tileSize, frames - i * tileSize);
      }
      active.sort((a, b) => a - b);
      eachRun((power) => power <= 10 ** (rules.silenceDb / 10), (lo, hi) => {
        const start = lo * tileSize, end = Math.min(frames, hi * tileSize), ms = (end - start) * 1000 / rate;
        const activePower = 10 ** (rules.activeSideDb / 10);
        const bracketed = lo > 0 && hi < tiles && tilePower[lo - 1] > activePower && tilePower[hi] > activePower;
        silenceFrames += end - start;
        if (ms >= rules.silenceMinMs) {
          silenceIntervals += 1;
          emit("silence", start, end, `${(ms / 1000).toFixed(3)} 秒`, `连续 10 ms 帧的 RMS 达到静音阈值（≤ ${rules.silenceDb} dBFS）。`, "低", "计时为分帧估计。静音可能是正常停顿。");
        }
        if (bracketed && ms >= rules.dropoutMinMs && ms <= rules.dropoutMaxMs) {
          emit("dropout", start, end, `${Math.round(ms)} 毫秒，随后恢复`, "两侧有明显信号，中间连续静音，右边界突然恢复。", "中", "规则线索，需通过语境区分中断和自然停顿。", { recoveryFrame: startFrame + end });
        } else if (hi < tiles && ms > rules.dropoutMaxMs && tilePower[hi] > activePower) {
          emit("recovery", end, Math.min(frames, end + tileSize), `${powerDb(tilePower[hi]).toFixed(1)} dBFS`, "长静音后的第一帧出现明显能量。", "低", "恢复位置可测，突变的业务意义需试听。");
        }
      });
      for (const [type, threshold, compare] of [["low", rules.lowLevelDb, (db, limit) => db > rules.silenceDb && db < limit], ["high", rules.highLevelDb, (db, limit) => db > limit]]) {
        eachRun((power) => power > 0 && compare(powerDb(power), threshold), (lo, hi) => {
          const start = lo * tileSize, end = Math.min(frames, hi * tileSize);
          if ((end - start) * 1000 / rate < rules.levelMinMs) return;
          let sum = 0;
          for (let i = lo; i < hi; i += 1) sum += tilePower[i];
          emit(type, start, end, `${powerDb(sum / (hi - lo)).toFixed(1)} dBFS RMS`, `至少 750 ms 的连续短时 RMS ${type === "low" ? "低于" : "高于"} ${threshold} dBFS。`, "低", "工程参考阈值，需结合用途、增益和听感判断。");
        });
      }
      let previous = -Infinity;
      for (let i = 3; i + 3 < tiles; i += 1) {
        if (i - previous < 7 || tilePeak[i] < rules.transientMinPeak) continue;
        const before = (tilePower[i - 3] + tilePower[i - 2] + tilePower[i - 1]) / 3;
        const after = (tilePower[i + 1] + tilePower[i + 2] + tilePower[i + 3]) / 3;
        const baseline = Math.max(1e-10, before, after);
        const rise = 10 * Math.log10(tilePower[i] / baseline);
        const crest = 20 * Math.log10(tilePeak[i] / Math.sqrt(tilePower[i]));
        const pulseContrast = 20 * Math.log10(tilePeak[i] / Math.sqrt(baseline));
        const edgeRatio = tileEdge[i] / Math.sqrt(baseline);
        const burst = rise >= rules.transientRiseDb && tileSharp[i] >= rules.transientDifferenceRatio;
        const impulse = crest >= rules.pulseCrestDb && pulseContrast >= rules.pulseContrastDb && edgeRatio >= rules.pulseEdgeRatio;
        if (burst || impulse) {
          const frame = tilePeakFrame[i];
          emit("transient", frame, Math.min(frames, (i + 1) * tileSize), `峰值 ${ampDb(tilePeak[i]).toFixed(1)} dBFS，短时突升 ${rise.toFixed(1)} dB，峰均比 ${crest.toFixed(1)} dB`, "短时能量突升并伴随高差分能量，或单样本跃变、峰均比均明显高于局部基线。", "中", "短脉冲及快速变化线索，正常鼓点、齿音或编辑也可触发。", { riseDb: rise, crestDb: crest, pulseContrastDb: pulseContrast, edgeRatio });
          previous = i;
        }
      }
      if (rules.levelJumpDb) {
        const side = 12;
        let lastJump = -50;
        for (let i = side; i + side < tiles; i += 1) {
          if (i - lastJump < 36) continue;
          const delta = powerDb(tilePower[i]) - powerDb(tilePower[i - 1]);
          if (!Number.isFinite(delta) || Math.abs(delta) < rules.levelJumpDb) continue;
          let before = 0, after = 0, min = Infinity;
          for (let j = 0; j < side; j += 1) {
            before += tilePower[i - 1 - j]; after += tilePower[i + j];
            min = Math.min(min, tilePower[i - 1 - j], tilePower[i + j]);
          }
          const sustained = 10 * Math.log10(after / before);
          if (!(min > 10 ** ((rules.silenceDb + 6) / 10)) || Math.abs(sustained) < rules.levelJumpDb) continue;
          emit("level-jump", i * tileSize, (i + side) * tileSize, `${sustained.toFixed(1)} dB`,
            `相邻 120 ms 有声窗口 RMS 跃变达到 ${rules.levelJumpDb} dB，边界两帧也出现跃变。`, "低", "电平阶跃也可能来自正常动态变化或剪辑。");
          lastJump = i;
        }
      }
      const lo = quantile(active, .1), hi = quantile(active, .95);
      return { activeP10Db: lo, activeP95Db: hi, dynamicSpanDb: lo === null ? null : hi - lo,
        activeReferenceDb: active.length >= 25 ? quantile(active, .8) : null, silenceSeconds: silenceFrames / rate, lowEnergySeconds: lowEnergyFrames / rate, silenceIntervals };
    }

    function measureNoise(referenceDb) {
      const reason = "缺少相对明显信号至少低 10 dB、总取样时长至少 0.45 秒的可测低能量参考。";
      if (referenceDb === null) return { rmsDb: null, reason };
      const suitable = [...noiseGroups].filter(([bucket]) => bucket + 1 <= Math.min(rules.noiseMaxDb, referenceDb - rules.noiseContrastDb));
      const merged = new Float64Array(spectrum.length);
      let samples = 0, squares = 0, windows = 0, start = Infinity;
      for (const [, group] of suitable) {
        windows += group.count; samples += group.frames; squares += group.squares; start = Math.min(start, group.first);
        for (let i = 0; i < merged.length; i += 1) merged[i] += group.powers[i];
      }
      if (windows < 3 || samples / rate < rules.noiseMinSeconds) return { rmsDb: null, reason };
      const rmsDb = powerDb(squares / (samples * channels));
      const reference = summarizeSpectrum(merged, windows, fftSpacing);
      const [low, , high] = reference.bands;
      const highHiss = high.ratio !== null && high.ratio >= .5 && reference.maxHz > 5000;
      const lowInterference = low.ratio !== null && low.ratio >= .55;
      const hum = humEvidence(merged, fftSpacing);
      const end = Math.min(frames, start + fftSize);
      const confidence = "基于低能量参考窗口的估计。背景乐尾音、室内低频声或编解码噪声也可能触发。";
      if (rmsDb >= -54) emit("noise", start, end, `参考 RMS ${rmsDb.toFixed(1)} dBFS`, "符合条件的低能量参考窗口 RMS 高于 −54 dBFS；标记落在首个参考窗。", "低", confidence);
      if (highHiss) emit("hiss", start, end, `高频功率 ${(high.ratio * 100).toFixed(1)}%`, "低能量参考在 4 kHz 以上的频带功率占比至少为 50%。", "低", confidence);
      if (lowInterference) emit("low-frequency", start, end, `低频功率 ${(low.ratio * 100).toFixed(1)}%`, "低能量参考在 20–250 Hz 的频带功率占比至少为 55%。", "低", confidence);
      for (const item of hum) emit("hum", start, end, `${item.hz} Hz，${item.harmonics.length} 个近邻谐波`, "参考频谱出现接近 50/60 Hz 的局部峰，同时找到至少一个整数倍谐波。", "低", "频率匹配线索，无法凭此证明存在电源干扰。");
      return { rmsDb, seconds: samples / rate, firstReferenceMs: Math.round((startFrame + start) * 1000 / rate), spectrum: reference, highHiss, lowInterference, hum, reason: "从可测低能量窗口估计，需试听确认。" };
    }

    function finish() {
      if (!frames) return null;
      perChannel.forEach((channel, i) => closeClip(channel, i, frames));
      if (tileFrames) finishTile();
      if (plotFrames) finishPlot();
      if (fftUsed) finishSpectrum();
      const measures = measureEvents();
      const noise = measureNoise(measures.activeReferenceDb);
      events.sort((a, b) => a.startFrame - b.startFrame || a.endFrame - b.endFrame || a.type.localeCompare(b.type));
      const time = (samples) => Math.round(samples * 1000 / rate);
      const presented = events.slice(0, rules.eventsPerReport).map((event, i) => ({ ...event, id: `E${String(i + 1).padStart(3, "0")}`,
        absoluteStartMs: time(event.startFrame), absoluteEndMs: time(event.endFrame), relativeStartMs: time(event.startFrame - startFrame), relativeEndMs: time(event.endFrame - startFrame),
        ...(event.recoveryFrame === undefined ? {} : { recoveryMs: time(event.recoveryFrame), relativeRecoveryMs: time(event.recoveryFrame - startFrame) }) }));
      return { rules: rules, sampleRate: rate, channels, samples: frames * channels, frames, invalidSamples, startFrame, endFrame: startFrame + frames,
        durationMs: time(frames), peak: overallPeak, peakDb: ampDb(overallPeak), rmsDb: powerDb(overallSquares / (frames * channels)),
        clipping, clippingRatio: clipping / (frames * channels), clippedRuns: counts.clipping || 0, levels: measures,
        perChannel: perChannel.map(({ peak, squares, clipping }) => ({ peak, peakDb: ampDb(peak), rmsDb: powerDb(squares / frames), clipping })),
        noise, spectrum: summarizeSpectrum(spectrum, fftWindows, fftSpacing), waveform, events: presented, counts,
        omittedEvents: Object.values(counts).reduce((sum, count) => sum + count, 0) - presented.length };
    }

    return { push, finish };
  }

  globalThis.QualityDsp = { create, rules: RULES };
})();

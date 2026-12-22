(() => {
  "use strict";
  const schema = "media-annotations/v1";
  const states = ["待复核", "确认正确", "修改后通过", "驳回误报", "无法判断"];
  const risks = ["低", "中", "高", "不适用"];
  const riskPoints = { "低": 1, "中": 2, "高": 3, "不适用": 0 };
  const topic = (group, label, definition, positive, negative, risk = "中") => ({ path: group.split("/").concat(label), definition, positive, negative, risk, weight: 1 });
  const audio = (group, label, ...description) => topic("音频质量/" + group, label, ...description);
  const video = (group, label, ...description) => topic("视频质量/" + group, label, ...description);
  const labels = {
    clipping: audio("信号失真", "削波 / 疑似失真", "连续近满刻度样本，可能削波", "波形顶部被截平", "未达满幅的短脉冲", "高"),
    noise: audio("背景干扰", "底噪", "低能窗相对活跃段仍有可测声能", "停顿中持续噪声", "没有可信参考的持续音乐"),
    hum: audio("背景干扰", "疑似电流声", "参考频谱含工频和谐波", "50 Hz 及倍频", "近工频的音乐基音"),
    hiss: audio("频谱线索", "高频嘶声", "低能参考的高频能量占比", "停顿中的嘶声", "正常镲片尾音", "低"),
    "low-frequency": audio("频谱线索", "持续低频", "低能参考的低频能量占比", "持续低频嗡鸣", "音乐低音", "低"),
    transient: audio("瞬态干扰", "爆音 / 瞬态杂音", "局部单样本边沿或短时能量突升", "插拔麦克风产生的尖脉冲", "鼓点或敲击"),
    high: audio("电平异常", "音量过高", "连续短时 RMS 超过上限", "连续高电平", "孤立高峰", "低"),
    low: audio("电平异常", "音量过低", "连续短时 RMS 低于参考值", "持续偏小的语音", "自然停顿", "低"),
    "level-jump": audio("电平异常", "音量突变", "相邻活跃窗间持续电平变化", "音量阶跃", "淡入或正常剪辑", "低"),
    silence: audio("连续性", "静音", "短时 RMS 持续低于静音阈值", "音轨中没有可测声能", "弱语音", "低"),
    dropout: audio("连续性", "疑似音频中断", "两侧活跃信号之间突然静音", "语句中丢失一段声音", "自然断句"),
    recovery: audio("连续性", "恢复", "长静音后能量恢复", "从静音突然回到有声", "预期的片头空白", "低"),
    blur: video("清晰度", "疑似模糊", "纹理区拉普拉斯方差持续偏低", "可见边缘变软", "纯色和浅景深背景"),
    black: video("曝光", "疑似黑帧", "绝大部分采样像素接近数字黑", "异常黑屏", "有意黑场"),
    exposure: video("曝光", "曝光线索", "亮度分布集中在暗端或亮端", "大片区域压黑或过白", "夜景或白色背景"),
    repeat: video("连续性", "重复画面", "相邻采样帧像素差持续很小", "运动过程中的定格", "固定机位静物", "低"),
    flicker: video("连续性", "闪烁线索", "采样亮度出现显著方向反转", "周期明暗跳变", "闪光灯或快速剪辑"),
    cut: topic("视频内容/镜头", "疑似切换", "相邻采样画面的亮度分布和像素发生变化", "跳切", "快速推拉或遮挡", "不适用")
  };
  const thresholds = { silenceDb: -60, highLevelDb: -12, lowLevelDb: -34, clipLevel: .999, levelJumpDb: 12, blackLuma: 16, blurVariance: 42, repeatMae: 1.5, flashDelta: 24, cutMae: 36 };
  const limits = { silenceDb: [-95, -35], highLevelDb: [-24, -2], lowLevelDb: [-55, -20], clipLevel: [.95, 1],
    levelJumpDb: [6, 28], blackLuma: [5, 35], blurVariance: [10, 200], repeatMae: [.1, 7], flashDelta: [10, 60], cutMae: [20, 90] };
  const id = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const clone = (value) => structuredClone(value);
  const mediaKey = (item) => JSON.stringify([item.name, item.size, item.lastModified]);
  const identity = (file) => ({ name: file.name, size: file.size, lastModified: file.lastModified, key: mediaKey(file) });
  const clean = (value, length = 500) => String(value ?? "").trim().slice(0, length);
  const pathOK = (path) => Array.isArray(path) && path.length === 3 && path.every((part) => typeof part === "string" && !!part.trim() && part.length <= 80);

  function defaults(kind) {
    const keys = Object.keys(labels).filter((key) => kind === "video" ? labels[key].path[0].startsWith("视频") : labels[key].path[0] === "音频质量");
    return { version: kind + "-default-1", prompt: "", thresholds: clone(thresholds), labels: Object.fromEntries(keys.map((key) => [key, clone(labels[key])])) };
  }

  function rules(value, kind) {
    const base = defaults(kind);
    const version = clean(value?.version, 64);
    if (!version) throw Error("请填写规则版本。");
    base.version = version;
    base.prompt = clean(value.prompt, 2000);
    for (const [key, [min, max]] of Object.entries(limits)) {
      const number = Number(value.thresholds?.[key] ?? thresholds[key]);
      if (!Number.isFinite(number) || number < min || number > max) throw Error(`${key} 的范围是 ${min} 到 ${max}。`);
      base.thresholds[key] = number;
    }
    if (!(base.thresholds.silenceDb < base.thresholds.lowLevelDb && base.thresholds.lowLevelDb < base.thresholds.highLevelDb)) throw Error("静音阈值须低于低电平阈值，低电平阈值须低于高电平阈值。");
    const entries = Object.entries(value.labels ?? {});
    if (entries.length > 64) throw Error("最多保存 64 个标签。");
    for (const [key, entry] of entries) {
      if (!/^[a-z0-9-]{1,36}$/.test(key) || !pathOK(entry?.path) || !risks.includes(entry.risk) ||
        !Number.isFinite(entry.weight) || entry.weight < 0 || entry.weight > 10) throw Error(`标签 ${key} 需有三级名称、有效严重度和 0–10 权重。`);
      base.labels[key] = { path: entry.path.map((part) => part.trim()), risk: entry.risk, weight: entry.weight,
        definition: clean(entry.definition), positive: clean(entry.positive), negative: clean(entry.negative) };
    }
    return base;
  }

  function create({ media, side, kind, scope, template, records, metrics = {}, elapsedMs = 0 }) {
    return { id: id(), createdAt: new Date().toISOString(), media, side, kind, scope: clone(scope), template: clone(template), metrics, elapsedMs,
      original: records.map((row, index) => {
        const rule = template.labels[row.code];
        return { ...row, id: `A${index + 1}`, path: rule?.path ?? row.path ?? ["其他", "信号", row.code], risk: rule?.risk ?? row.risk ?? "低" };
      }), edits: {}, additions: [] };
  }

  function issueRows(result) {
    return result.events.map((event) => ({ code: event.type,
      startMs: event.absoluteStartMs, endMs: event.absoluteEndMs,
      basis: event.basis, indicator: event.metric, risk: event.risk, source: "PCM 规则",
      version: result.rules.version, originalEventId: event.id, sampleStart: event.startFrame, sampleEnd: event.endFrame }));
  }

  function effective(session, includeRemoved = false) {
    return [...session.original, ...session.additions].map((row) => {
      const edit = session.edits[row.id];
      return { ...row, ...edit, status: edit?.status ?? states[0], note: edit?.note ?? "" };
    }).filter((row) => includeRemoved || !row.removed).sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id));
  }

  function interval(session, startMs, endMs) {
    const { startMs: first, endMs: last } = session.scope;
    if (![startMs, endMs].every(Number.isInteger) || startMs < first || endMs < startMs || endMs > last) throw Error("时间须在分析范围内，结束不得早于开始，精确到毫秒。");
    return { startMs, endMs };
  }

  function edit(session, rowId, values) {
    if (!effective(session, true).some((row) => row.id === rowId)) throw Error("标注不存在。");
    interval(session, values.startMs, values.endMs);
    if (!pathOK(values.path) || !states.includes(values.status) || !risks.includes(values.risk)) throw Error("请填写三级标签、严重度和复核状态。");
    session.edits[rowId] = { ...session.edits[rowId], startMs: values.startMs, endMs: values.endMs, path: clone(values.path),
      risk: values.risk, status: values.status, note: clean(values.note, 1600), ...(values.text == null ? {} : { text: clean(values.text, 2000) }) };
  }

  function add(session, values) {
    const row = { id: id(), code: "manual", source: "人工新增", version: session.template.version, basis: "", indicator: "",
      ...values };
    session.additions.push(row);
    edit(session, row.id, { ...row, status: states[2] });
    return row.id;
  }

  function remove(session, rowId) { session.edits[rowId] = { ...session.edits[rowId], removed: true }; }

  function split(session, row, ms) {
    if (!Number.isInteger(ms) || ms <= row.startMs || ms >= row.endMs) throw Error("拆分时间必须严格位于标注区间内。");
    edit(session, row.id, { ...row, endMs: ms, status: states[2] });
    return add(session, { code: row.code, path: row.path, risk: row.risk, startMs: ms, endMs: row.endMs, basis: row.basis,
      indicator: row.indicator, text: row.text, note: row.code === "transcript" ? "已人工拆分，核对各段对应文本。" : row.note, derivedFrom: [row.id] });
  }

  function merge(session, rows) {
    if (rows.length < 2 || new Set(rows.map((row) => row.path.join("\n"))).size !== 1 || rows.some((row) => row.text)) throw Error("请选择至少两条同标签的非转写标注。");
    const next = add(session, { path: rows[0].path, startMs: Math.min(...rows.map((row) => row.startMs)), endMs: Math.max(...rows.map((row) => row.endMs)),
      risk: risks.findLast((risk) => risk !== "不适用" && rows.some((row) => row.risk === risk)) ?? "不适用", basis: "人工合并区间",
      note: rows.filter((row) => row.note).map((row) => row.note).join(" / "), derivedFrom: rows.map((row) => row.id) });
    for (const row of rows) remove(session, row.id);
    return next;
  }

  function aggregate(sessions) {
    const summary = { total: 0, reviewed: 0, accepted: 0, modified: 0, rejected: 0, unknown: 0, elapsedMs: 0, labels: {}, badCases: {}, sources: {} };
    for (const session of sessions) {
      summary.elapsedMs += session.elapsedMs ?? 0;
      for (const row of effective(session, true)) {
        if (row.source === "人工新增") continue;
        summary.total += 1;
        const status = row.status;
        if (status !== states[0]) summary.reviewed += 1;
        if (status === states[1]) summary.accepted += 1;
        if (status === states[2]) summary.modified += 1;
        if (status === states[3]) summary.rejected += 1;
        if (status === states[4]) summary.unknown += 1;
        const label = row.path.join(" / ");
        summary.labels[label] = (summary.labels[label] ?? 0) + 1;
        if (row.risk === "高" && (status === states[1] || status === states[2])) summary.badCases[label] = (summary.badCases[label] ?? 0) + 1;
        const name = [row.source, row.version].join(" / ");
        const group = summary.sources[name] ??= { total: 0, reviewed: 0, accepted: 0, modified: 0, rejected: 0 };
        group.total += 1;
        if (status !== states[0]) group.reviewed += 1;
        if (status === states[1]) group.accepted += 1;
        if (status === states[2]) group.modified += 1;
        if (status === states[3]) group.rejected += 1;
      }
    }
    return summary;
  }

  function riskIndex(run) {
    const duration = run.metrics.analyzedMs ?? (run.scope.endMs - run.scope.startMs);
    const available = !run.metrics.omitted && duration >= 1000 && (Number.isFinite(run.metrics.analyzedMs) || run.metrics.frameCount >= 4);
    if (!available) return null;
    const points = run.original.reduce((sum, row) => sum + (riskPoints[row.risk] ?? 0) * (run.template.labels[row.code]?.weight ?? 1), 0);
    return 60000 * points / duration;
  }

  const captionTime = (ms, separator = ".") => {
    const [h, m, s, milli] = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60, ms % 1000];
    return [h, m, s].map((value) => String(value).padStart(2, "0")).join(":") + separator + String(milli).padStart(3, "0");
  };

  function captions(session, vtt) {
    const rows = effective(session).filter((row) => row.code === "transcript" && row.text && row.endMs > row.startMs && row.status !== states[3]);
    const body = rows.map((row, index) => [String(index + 1),
      `${captionTime(row.startMs, vtt ? "." : ",")} --> ${captionTime(row.endMs, vtt ? "." : ",")}`,
      clean(row.text, 2000).replace(/(?:\r?\n)+/g, " ").replace(/[<>&]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[char])].join("\n")).join("\n\n");
    return (vtt ? "WEBVTT\n\n" : "") + body + "\n";
  }

  globalThis.AnnotationData = { schema, states, risks, labels, riskPoints, identity, id, clone, clean, defaults, rules, create, issueRows,
    effective, interval, edit, add, remove, split, merge, aggregate, riskIndex, captions };
})();

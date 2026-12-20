(() => {
  const INK = "#30474f", GRID = "#b7c5bf", BLUE = "#2d657f", OCHRE = "#8d5b2c";
  const riskColor = { 高: "#a94339", 中: "#93602a", 低: "#4f7560" };
  const margin = { left: 45, top: 15, right: 16, bottom: 28 };

  function prepare(canvas) {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width < 70 || height < 60) return null;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.font = "11px system-ui, sans-serif";
    return { context, width, height, left: margin.left, right: width - margin.right, top: margin.top, bottom: height - margin.bottom };
  }

  function grid(chart, xTicks, yTicks) {
    const { context: ctx, left, right, top, bottom } = chart;
    ctx.lineWidth = 1;
    ctx.strokeStyle = GRID;
    ctx.fillStyle = INK;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    for (const { pos, label } of yTicks) {
      ctx.beginPath(); ctx.moveTo(left, pos); ctx.lineTo(right, pos); ctx.stroke();
      ctx.fillText(label, left - 6, pos);
    }
    ctx.textBaseline = "top";
    for (const { pos, label } of xTicks) {
      ctx.beginPath(); ctx.moveTo(pos, top); ctx.lineTo(pos, bottom); ctx.stroke();
      ctx.textAlign = pos < left + 10 ? "left" : pos > right - 10 ? "right" : "center";
      ctx.fillText(label, pos, bottom + 6);
    }
  }

  function timeScale(chart, view) {
    const span = Math.max(1, view.end - view.start);
    const x = (time) => chart.left + (time - view.start) / span * (chart.right - chart.left);
    const count = chart.width < 430 ? 2 : 4;
    const ticks = Array.from({ length: count + 1 }, (_, i) => {
      const time = view.start + span * i / count;
      return { pos: x(time), label: span < 4000 ? `${(time / 1000).toFixed(2)}s` : Lab.timecode(time / 1000).split(".")[0] };
    });
    return { x, ticks };
  }

  function line(ctx, points, color, width = 1.5) {
    let started = false;
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const point of points) {
      if (!point) { started = false; continue; }
      if (started) ctx.lineTo(...point);
      else { ctx.moveTo(...point); started = true; }
    }
    ctx.stroke();
  }

  function empty(chart, text) {
    const { context, width, top, bottom } = chart;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = INK;
    context.fillText(text, width / 2, (top + bottom) / 2, width - 50);
  }

  function wave(canvas, view, report, selection, cursorMs, current) {
    const chart = prepare(canvas);
    if (!chart) return;
    const { context: ctx, left, right, top, bottom } = chart;
    const { x, ticks } = timeScale(chart, view);
    const y = (value) => top + (1 - Math.max(-1, Math.min(1, value))) * (bottom - top) / 2;
    if (selection && selection.startMs < view.end && selection.endMs > view.start) {
      ctx.fillStyle = "#7aa8c34a";
      const lo = Math.max(left, x(selection.startMs)), hi = Math.min(right, x(selection.endMs));
      ctx.fillRect(lo, top, hi - lo, bottom - top);
    }
    grid(chart, ticks, [1, 0, -1].map((value) => ({ pos: y(value), label: String(value) })));
    if (!report?.waveform.length) empty(chart, "完成检测后显示波形；下方滑块可先选片段。");
    else {
      ctx.strokeStyle = BLUE;
      ctx.beginPath();
      for (const point of report.waveform) {
        const time = 500 * (point.start + point.end);
        if (time < view.start || time > view.end) continue;
        const px = x(time);
        ctx.moveTo(px, y(point.min)); ctx.lineTo(px, y(point.max));
      }
      ctx.stroke();
      for (const event of report.events) {
        if (event.absoluteStartMs < view.start || event.absoluteStartMs > view.end) continue;
        const px = x(event.absoluteStartMs), isCurrent = current === event.id;
        line(ctx, [[px, top], [px, bottom]], riskColor[event.risk], isCurrent ? 2.5 : .85);
        ctx.fillStyle = riskColor[event.risk];
        ctx.fillRect(px - 3, top, 6, isCurrent ? 10 : 6);
      }
    }
    if (Number.isFinite(cursorMs) && cursorMs >= view.start && cursorMs <= view.end) line(ctx, [[x(cursorMs), top], [x(cursorMs), bottom]], INK, 1.4);
  }

  function levels(canvas, view, report) {
    const chart = prepare(canvas);
    if (!chart) return;
    const { context: ctx, top, bottom } = chart;
    const { x, ticks } = timeScale(chart, view);
    const y = (db) => bottom - (Math.max(-80, Math.min(6, db ?? -80)) + 80) / 86 * (bottom - top);
    grid(chart, ticks, [0, -20, -40, -60, -80].map((level) => ({ pos: y(level), label: String(level) })));
    const visible = report?.waveform.filter((p) => 500 * (p.start + p.end) >= view.start && 500 * (p.start + p.end) <= view.end) ?? [];
    if (!visible.length) { empty(chart, "当前视窗没有已分析的电平数据"); return; }
    line(ctx, visible.map((p) => [x(500 * (p.start + p.end)), y(p.peakDb)]), OCHRE);
    line(ctx, visible.map((p) => [x(500 * (p.start + p.end)), y(p.rmsDb)]), BLUE);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = BLUE; ctx.fillText("RMS（dBFS）", chart.left + 4, chart.top);
    ctx.fillStyle = OCHRE; ctx.fillText("Peak", chart.left + 86, chart.top);
  }

  function frequency(canvas, data, noise) {
    const chart = prepare(canvas);
    if (!chart) return;
    const { context: ctx, left, right, top, bottom } = chart;
    if (!data) { empty(chart, "可分析样本不足，无法估计频谱。"); return; }
    const x = (hz) => left + Math.log(hz / 20) / Math.log(data.maxHz / 20) * (right - left);
    const y = (db) => bottom - (Math.max(-120, Math.min(0, db ?? -120)) + 120) / 120 * (bottom - top);
    const hzValues = [20, 100, 1000, 4000, 16000].filter((hz) => hz <= data.maxHz);
    grid(chart, hzValues.map((hz) => ({ pos: x(hz), label: hz > 999 ? `${hz / 1000}k` : `${hz}` })), [0, -30, -60, -90, -120].map((db) => ({ pos: y(db), label: `${db}` })));
    line(ctx, data.points.map((p) => [x(p.hz), y(p.db)]), BLUE);
    if (noise) line(ctx, noise.points.map((p) => [x(p.hz), y(p.db)]), OCHRE);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = BLUE; ctx.fillText("信号（Hz / dBFS）", left + 4, top + 4);
    if (noise) { ctx.fillStyle = OCHRE; ctx.fillText("低能量参考", left + 113, top + 4); }
  }

  function timeAt(canvas, view, clientX) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.max(0, Math.min(1, (clientX - rect.left - margin.left) / (rect.width - margin.left - margin.right)));
    return view.start + scale * (view.end - view.start);
  }

  window.QualityCharts = { wave, levels, frequency, timeAt };
})();

import assert from "node:assert/strict";
import test from "node:test";
import "./annotation-data.js";
import "./av-quality-dsp.js";
import "./annotation-video.js";
import "./annotation-comparison.js";

const data = globalThis.AnnotationData;
const media = data.identity({ name: "fixture.wav", size: 8, lastModified: 1 });
function sample(rows) {
  return data.create({ media, side: "A", kind: "audio", scope: { startMs: 2500, endMs: 3500, mode: "segment" },
    template: data.defaults("audio"), records: rows ?? [{ code: "clipping", startMs: 2700, endMs: 2900, source: "PCM 规则", basis: "测试信号" },
      { code: "clipping", startMs: 2900, endMs: 3200, source: "PCM 规则" }] });
}

test("edited, split, and merged annotations preserve original intervals and distinct review decisions", () => {
  const run = sample();
  const before = data.clone(run.original);
  const [first, second] = data.effective(run);
  data.edit(run, first.id, { ...first, path: ["音频质量", "复核", "削波"], status: data.states[2], note: "核对过" });
  assert.equal(run.original[0].path[1], "信号失真");
  assert.throws(() => data.edit(run, first.id, { ...first, startMs: 2400 }));
  const split = data.split(run, second, 3000);
  assert.ok(data.effective(run).some(({ id, startMs }) => id === split && startMs === 3000));
  const merged = data.merge(run, data.effective(run).filter((row) => row.path[1] === "信号失真"));
  assert.equal(data.effective(run).find(({ id }) => id === merged).endMs, 3200);
  assert.deepEqual(run.original, before);
  assert.equal(data.aggregate([run]).total, 2);
});

test("transcript exports contain absolute millisecond times and exclude rejected cues", () => {
  const row = { code: "transcript", startMs: 2750, endMs: 3210, source: "ASR", text: "示例" };
  const run = sample([row, { ...row, startMs: 3250, endMs: 3350, text: "驳回" }]);
  data.edit(run, "A2", { ...data.effective(run)[1], status: data.states[3] });
  assert.match(data.captions(run, false), /00:00:02,750 --> 00:00:03,210\n示例/);
  assert.match(data.captions(run, true), /WEBVTT\n\n1\n00:00:02.750/);
  assert.doesNotMatch(data.captions(run, true), /驳回/);
  data.split(run, data.effective(run)[0], 3000);
  assert.match(data.captions(run, true), /00:00:03.000 --> 00:00:03.210/);
});

test("rule thresholds are validated and identify a real sustained volume jump inside a slice", () => {
  const template = data.defaults("audio");
  assert.throws(() => data.rules({ ...template, thresholds: { silenceDb: 0 } }, "audio"));
  const rate = 16000;
  const input = Float32Array.from({ length: rate }, (_, i) => (i < rate / 2 ? .035 : .38) * Math.sin(2 * Math.PI * 400 * i / rate));
  const analyzer = QualityDsp.create({ rate, channels: 1, startFrame: rate * 5, endFrame: rate * 6, settings: template.thresholds });
  analyzer.push(input);
  const event = data.issueRows(analyzer.finish()).find((item) => item.code === "level-jump");
  assert.equal(event.startMs, 5500);
  assert.match(event.basis, /120 ms/);
});

test("video rules find synthetic black frames, freeze and flash with absolute sample bounds", () => {
  const width = 20, height = 12;
  const frame = (point) => AnnotationVideo.measure(Uint8ClampedArray.from({ length: width * height * 4 },
    (_, index) => index % 4 === 3 ? 255 : point(Math.floor(index / 4))), width, height);
  const dark = frame(() => 0), stripe = frame((i) => i % 3 === 0 ? 112 : 36), bright = frame(() => 252);
  const scan = AnnotationVideo.detector(data.defaults("video").thresholds, { startMs: 3500, endMs: 5500 }, 250);
  [stripe, stripe, stripe, stripe, dark, bright, dark, stripe].forEach((value, i) => scan.push(value, 3500 + 250 * i));
  const result = scan.finish();
  assert.ok(result.records.some(({ code, startMs }) => code === "black" && startMs === 4500));
  assert.ok(result.records.some(({ code, startMs }) => code === "repeat" && startMs === 3500));
  assert.ok(result.records.some(({ code }) => code === "flicker"));
  assert.equal(result.metrics.frameCount, 8);
  assert.ok(result.records.every(({ endMs }) => endMs <= 5500));
});

test("GSB respects A-vs-B, Same tolerance, explicit content evidence, and unequal rule coverage", () => {
  const clip = (side, count) => {
    const result = sample(Array.from({ length: count }, (_, n) => ({ code: "clipping", source: "PCM 规则", startMs: 2710 + n, endMs: 2750 })));
    result.scope = { mode: "full", startMs: 0, endMs: 60000 };
    result.metrics.analyzedMs = 60000;
    result.side = side;
    return result;
  };
  const a = clip("A", 1), b = clip("B", 2);
  const audio = AnnotationComparison;
  const voice = structuredClone(a);
  voice.original = [{ code: "transcript", text: "hello 世界", path: ["音频内容", "语音", "ASR 转写"], startMs: 500, endMs: 2500 }];
  assert.deepEqual(audio.distance("Hello 世界", "hello 世界"), { referenceTokens: 3, observedTokens: 3, edits: 0, errorRate: 0 });
  assert.equal(audio.comparison({ first: a, second: b, same: 2 }).suggestion, "Good");
  assert.match(audio.comparison({ first: a, second: b }).notes.join(" "), /未填写 TTS 参考文本/);
  assert.equal(audio.comparison({ first: a, second: b, same: 3 }).suggestion, "Same");
  const report = audio.comparison({ first: a, second: b, analyses: [voice], terms: ["世界"] });
  assert.equal(report.contentEvidence[0].hits[0].occurrences[0].startMs, 500);
  b.template.thresholds.clipLevel = 1;
  assert.equal(audio.comparison({ first: a, second: b }).suggestion, null);
});

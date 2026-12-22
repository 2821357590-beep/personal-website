import assert from "node:assert/strict";
import test from "node:test";
import "./annotation-data.js";
import "./av-quality-dsp.js";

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

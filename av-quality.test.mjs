import assert from "node:assert/strict";
import test from "node:test";
import "./av-quality-dsp.js";

const rate = 48000;
const signal = (t, amplitude = .22, frequency = 437) => amplitude * Math.sin(2 * Math.PI * frequency * t);

function measure(seconds, sample, { start = 0, channels = 1, chunk = 793 } = {}) {
  const startFrame = Math.round(start * rate);
  const frames = Math.round(seconds * rate);
  const analyzer = QualityDsp.create({ rate, channels, startFrame, endFrame: startFrame + frames });
  for (let frame = 0; frame < frames; frame += chunk) {
    const count = Math.min(chunk, frames - frame);
    const buffer = new Float32Array(count * channels);
    for (let i = 0; i < count; i += 1) {
      const absolute = startFrame + frame + i;
      for (let ch = 0; ch < channels; ch += 1) buffer[i * channels + ch] = sample(absolute / rate, absolute, ch);
    }
    analyzer.push(buffer);
  }
  return analyzer.finish();
}

function near(value, target, tolerance) {
  assert.ok(Number.isFinite(value) && Math.abs(value - target) <= tolerance, `${value} is not within ${tolerance} of ${target}`);
}

test("normal tone has expected Peak, RMS and FFT and does not invent a noise floor", () => {
  const report = measure(2, (t) => signal(t));
  near(report.peak, .22, .00001);
  near(report.rmsDb, 20 * Math.log10(.22 / Math.sqrt(2)), .01);
  near(report.spectrum.peakHz, 437, report.spectrum.binHz);
  assert.equal(report.clipping, 0);
  assert.equal(report.noise.rmsDb, null);
  assert.equal(report.events.length, 0);
});

test("clipped samples and runs are exact by channel across PCM chunks", () => {
  const report = measure(2, (t, i, channel) => i >= 47990 && i < 48015 && channel === 1 ? -1 : signal(t), { channels: 2, chunk: 17 });
  const event = report.events.find((item) => item.type === "clipping");
  assert.equal(report.clipping, 25);
  assert.equal(report.perChannel[0].clipping, 0);
  assert.equal(report.perChannel[1].clipping, 25);
  assert.equal(report.clippedRuns, 1);
  assert.equal(event.channel, 2);
  assert.equal(event.startFrame, 47990);
  assert.equal(event.endFrame, 48015);
  near(report.clippingRatio, 25 / (2 * rate * 2), 1e-10);
});

test("quiet reference estimates a 50 Hz hum and background RMS, whole-track noise alone stays indeterminate", () => {
  const hum = (t) => signal(t, .0075, 50) + signal(t, .005, 100) + signal(t, .004, 150);
  const report = measure(6, (t) => t >= 2 && t < 4 ? hum(t) : signal(t));
  near(report.noise.rmsDb, 20 * Math.log10(Math.sqrt((.0075 ** 2 + .005 ** 2 + .004 ** 2) / 2)), .3);
  assert.ok(report.noise.lowInterference);
  assert.ok(report.noise.hum.some((item) => item.hz === 50));
  assert.equal(measure(3, hum).noise.rmsDb, null);
});

test("high frequency hiss and 60 Hz harmonic patterns use real FFT values", () => {
  const hiss = (t, i) => t >= 2 && t < 4 ? .0095 * (i % 2 ? -1 : 1) : signal(t);
  const report = measure(6, hiss);
  assert.ok(report.noise.highHiss);
  assert.ok(report.noise.spectrum.bands[2].ratio > .95);
  const hum60 = measure(6, (t) => t >= 2 && t < 4 ? signal(t, .009, 60) + signal(t, .005, 120) : signal(t));
  assert.ok(hum60.noise.hum.some((item) => item.hz === 60));
});

test("transient timestamps use the actual peak; selected ranges use separate sample offsets", () => {
  const pulse = (t, i) => i === Math.round(2.754 * rate) ? .96 : signal(t, .22);
  const slot = measure(1.1, pulse, { start: 2 });
  const event = slot.events.find(({ type }) => type === "transient");
  assert.ok(event);
  assert.equal(event.absoluteStartMs, 2754);
  assert.equal(event.relativeStartMs, 754);
  assert.equal(slot.startFrame, 2 * rate);
  assert.equal(slot.frames, Math.round(1.1 * rate));
  assert.equal(measure(1.05, pulse, { start: .5 }).counts.transient, undefined);
});

test("silence, internal short dropout and restoration are distinguishable", () => {
  const mute = (t) => (t >= 1 && t < 1.24) || (t >= 2.5 && t < 4.5) ? 0 : signal(t);
  const report = measure(6, mute);
  assert.equal(report.counts.dropout, 1);
  assert.equal(report.counts.silence, 1);
  assert.equal(report.counts.recovery, 1);
  const dropout = report.events.find(({ type }) => type === "dropout");
  near(dropout.absoluteStartMs, 1000, 10);
  near(dropout.recoveryMs, 1240, 10);
  near(report.levels.silenceSeconds, 2.24, .02);
  assert.equal(measure(2, () => 0).counts.dropout, undefined);
});

test("volume segmentation is independent and identical across chunk sizes", () => {
  const sample = (t) => signal(t, t < 1 ? .025 : t < 2 ? .6 : .18);
  const a = measure(3, sample, { chunk: 517 });
  assert.equal(a.counts.low, 1);
  assert.equal(a.counts.high, 1);
  assert.ok(a.levels.dynamicSpanDb > 20);
  assert.deepEqual(a, measure(3, sample, { chunk: 4096 }));
});

test("refuses an invalid or excessive PCM budget and reports no PCM distinctly", () => {
  assert.throws(() => QualityDsp.create({ startFrame: 5, endFrame: 3, rate, channels: 1 }));
  assert.throws(() => QualityDsp.create({ startFrame: 0, endFrame: 46000000, rate, channels: 8 }), /3\.6 亿/);
  assert.equal(QualityDsp.create({ startFrame: 0, endFrame: 1000, rate, channels: 1 }).finish(), null);
});

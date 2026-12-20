const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const [coreDirectory, outputDirectory] = process.argv.slice(2);
if (!coreDirectory || !outputDirectory) {
  console.error("Usage: node av-quality-fixtures.cjs <ffmpeg-core-directory> <output-directory>");
  process.exit(2);
}

const corePath = path.resolve(coreDirectory, "ffmpeg-core.js");
const wasmPath = path.resolve(coreDirectory, "ffmpeg-core.wasm");
const outputPath = path.resolve(outputDirectory);
globalThis.self = { location: { href: pathToFileURL(corePath).href } };
const make = require(corePath);
function wave(rate, duration, sample) {
  const b = Buffer.alloc(44 + duration * rate * 2);
  b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(b.length - 44, 40);
  for (let i = 0; i < duration * rate; i += 1) {
    const amplitude = sample(i / rate, i);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, amplitude)) * 32767), 44 + i * 2);
  }
  return b;
}

async function main() {
  fs.mkdirSync(outputPath, { recursive: true });
  const core = await make({ wasmBinary: fs.readFileSync(wasmPath) });
  core.setLogger((log) => { if (log.type === "stderr") process.stderr.write(log.message + "\n"); });
  function run(args) {
    core.exec("-v", "error", ...args);
    const status = core.ret;
    core.reset();
    if (status !== 0) throw new Error(`FFmpeg refused ${args.at(-1)}: ${status}`);
  }
  const tone = (t, amplitude = .22, frequency = 437) => amplitude * Math.sin(2 * Math.PI * frequency * t);
  const normal = (t) => tone(t);
  const issues = (t, i) => {
    if (t >= 1 && t < 1.18) return 1;
    if ((t >= 1.75 && t < 1.98) || (t >= 5.25 && t < 6.85)) return 0;
    if (i === 2.75 * 48000) return .95;
    if (t >= 3.05 && t < 5.05) return tone(t, .0075, 50) + tone(t, .005, 100) + tone(t, .004, 150);
    return normal(t);
  };
  core.FS.writeFile("/normal.wav", wave(48000, 2, normal));
  core.FS.writeFile("/issues.wav", wave(48000, 8, issues));
  function video(name, dur, audio, options, extra = []) {
    const args = ["-f", "lavfi", "-i", `color=c=royalblue:s=160x90:r=15:d=${dur}`];
    if (audio) args.push(...extra, "-i", `/${audio}.wav`, "-map", "0:v:0", "-map", "1:a:0");
    else args.push("-an");
    run([...args, ...options, `/${name}`]);
    fs.writeFileSync(path.join(outputPath, name), core.FS.readFile(`/${name}`));
  }
  const h264 = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast"];
  video("known-issues.mov", 8, "issues", [...h264, "-c:a", "pcm_s16le"]);
  video("clean.mp4", 2, "normal", [...h264, "-c:a", "aac", "-b:a", "128k"]);
  video("clean.webm", 2, "normal", ["-c:v", "libvpx", "-deadline", "realtime", "-c:a", "libopus"]);
  video("silent-video.mp4", 2, null, h264);
  video("offset.mov", 3, "normal", [...h264, "-c:a", "pcm_s16le"], ["-itsoffset", "0.5"]);
  const d = core.FS.makedev(62, 1);
  let bytes = 0;
  core.FS.registerDevice(d, { open(stream) { stream.seekable = false; }, write(_stream, _b, _offset, n) { bytes += n; return n; } });
  core.FS.mkdev("/dev/quality-pcm", 0o666, d);
  run(["-i", "/known-issues.mov", "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0:min_hard_comp=0.015", "-f", "f32le", "/dev/quality-pcm"]);
  if (bytes !== 8 * 48000 * 4) throw new Error(`Wrong streaming length ${bytes}`);
  console.log(`Generated fixtures in ${outputPath}. The eight-second MOV produced ${bytes} PCM bytes.`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });


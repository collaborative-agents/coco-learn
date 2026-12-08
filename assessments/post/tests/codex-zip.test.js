import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import fs from 'node:fs';
import vm from 'node:vm';
const src = fs.readFileSync(new URL('../codex-logs.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(src, { window, Blob, Response, CompressionStream, TextEncoder, TextDecoder, Uint8Array, Uint32Array, DataView, ArrayBuffer, Date, Math });
test('browser ZIP writer produces a valid archive that round-trips', async () => {
  const big = Buffer.from('{"type":"event_msg","payload":{"x":"hello"}}\n'.repeat(2000));
  const small = Buffer.from('tiny');
  const blob = await window.codexLogs.buildZip([
    { name: 'sessions/2026/12/01/rollout-a.jsonl', data: new Uint8Array(big), time: new Date() },
    { name: 'manifest.json', data: new Uint8Array(small), time: new Date() }
  ]);
  const buf = Buffer.from(await blob.arrayBuffer());
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.equal(buf.readUInt16LE(eocd + 10), 2);
  let p = buf.readUInt32LE(eocd + 16); const out = {};
  for (let i = 0; i < 2; i++) {
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42), name = buf.subarray(p + 46, p + 46 + nlen).toString();
    const lh = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(lh, lh + csize);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.equal(data.length, usize); assert.equal(zlib.crc32(data), crc);
    out[name] = data; p += 46 + nlen;
  }
  assert.ok(out['sessions/2026/12/01/rollout-a.jsonl'].equals(big)); assert.ok(out['manifest.json'].equals(small));
  assert.ok(blob.size < big.length / 4, 'deflate should shrink repetitive logs');
});
test('an uploaded ZIP is accepted only when it holds Codex sessions', async () => {
  const zip = async name => window.codexLogs.buildZip([{ name, data: new Uint8Array([1, 2, 3]), time: new Date() }]);
  const check = async blob => window.codexLogs.hasSessions(await window.codexLogs.zipNames(blob));
  assert.equal(await check(await zip('rollout-2026-12-09T01-02-03-abc.jsonl')), true);
  assert.equal(await check(await zip('sessions/2026/12/09/rollout-a.jsonl')), true);
  assert.equal(await check(await zip('answer_template.docx')), false);
  assert.equal(await check(new Blob(['not a zip at all, just text'])), false);
});
test('the prompt for Codex carries the task time window and the ZIP name', () => {
  const prompt = window.codexLogs.finderPrompt({ assessment: 'pre', startedAt: '2026-12-09T01:00:00Z', endedAt: '2026-12-09T02:00:00Z' });
  for (const part of ['2026-12-09T01:00:00.000Z to 2026-12-09T02:00:00.000Z', 'coco-pre-codex-log.zip', 'Do not include this current session']) assert.ok(prompt.includes(part), part);
});

/* global AudioEncoder, AudioData */ // WebCodecs browser globals
// T-018: encode a mono Float32 clip to Ogg Opus in the browser.
// The Opus encoder is the browser's own (WebCodecs AudioEncoder, Chrome/Edge 94+), so no
// third-party encoder ships with the app. This file only wraps its packets in an Ogg container
// (RFC 7845 Ogg Opus, RFC 3533 Ogg). muxOggOpus is pure and unit-tested in Node.

export const OPUS_BITRATE = 32000; // 32 kbps mono: clear speech, ~4 KB per second
const OPUS_RATES = [8000, 12000, 16000, 24000, 48000];

// ── Ogg CRC-32 (polynomial 0x04C11DB7, not reflected, init 0, no final xor) ──
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    t[i] = r >>> 0;
  }
  return t;
})();

export function oggCrc(bytes) {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
  return crc >>> 0;
}

function oggPage({ packets, granule, serial, sequence, bos = false, eos = false }) {
  const lacing = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) { lacing.push(255); n -= 255; }
    lacing.push(n);
  }
  const bodyLen = packets.reduce((s, p) => s + p.length, 0);
  const page = new Uint8Array(27 + lacing.length + bodyLen);
  const v = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53], 0); // "OggS"
  page[4] = 0; // version
  page[5] = (bos ? 0x02 : 0) | (eos ? 0x04 : 0);
  v.setBigInt64(6, BigInt(granule), true);
  v.setUint32(14, serial >>> 0, true);
  v.setUint32(18, sequence, true);
  v.setUint32(22, 0, true); // CRC, filled below
  page[26] = lacing.length;
  page.set(lacing, 27);
  let off = 27 + lacing.length;
  for (const p of packets) { page.set(p, off); off += p.length; }
  v.setUint32(22, oggCrc(page), true);
  return page;
}

/** RFC 7845 identification header. */
export function opusHead({ channels = 1, preSkip = 312, inputSampleRate = 48000 } = {}) {
  const h = new Uint8Array(19);
  const v = new DataView(h.buffer);
  h.set([...'OpusHead'].map((c) => c.charCodeAt(0)), 0);
  h[8] = 1; // version
  h[9] = channels;
  v.setUint16(10, preSkip, true);
  v.setUint32(12, inputSampleRate, true);
  v.setInt16(16, 0, true); // output gain
  h[18] = 0; // channel mapping family 0 (mono/stereo)
  return h;
}

function opusTags(vendor = 'portfolio car audio') {
  const enc = new TextEncoder().encode(vendor);
  const t = new Uint8Array(8 + 4 + enc.length + 4);
  const v = new DataView(t.buffer);
  t.set([...'OpusTags'].map((c) => c.charCodeAt(0)), 0);
  v.setUint32(8, enc.length, true);
  t.set(enc, 12);
  v.setUint32(12 + enc.length, 0, true); // no user comments
  return t;
}

/** Pre-skip from an OpusHead (e.g. WebCodecs decoderConfig.description), or null. */
export function readPreSkip(head) {
  if (!head || head.length < 19) return null;
  const magic = String.fromCharCode(...head.slice(0, 8));
  if (magic !== 'OpusHead') return null;
  return head[10] | (head[11] << 8);
}

/**
 * Wrap Opus packets in an Ogg Opus stream.
 * @param {Uint8Array[]} packets  raw Opus packets in order
 * @param {number[]} durations48  each packet's duration in 48 kHz samples (e.g. 960 for 20 ms)
 * @param {{ preSkip, inputSampleRate, samples48 }} opts  samples48 = real length of the audio at
 *        48 kHz; the last page's granule trims the encoder's padding at the end.
 */
export function muxOggOpus(packets, durations48, { preSkip = 312, inputSampleRate = 48000, samples48 = null, serial } = {}) {
  const sn = serial ?? ((Math.random() * 0xffffffff) >>> 0);
  const pages = [
    oggPage({ packets: [opusHead({ preSkip, inputSampleRate })], granule: 0, serial: sn, sequence: 0, bos: true }),
    oggPage({ packets: [opusTags()], granule: 0, serial: sn, sequence: 1 }),
  ];
  const total = durations48.reduce((s, d) => s + d, 0);
  const endGranule = samples48 == null ? preSkip + total : Math.min(preSkip + total, preSkip + samples48);
  let granule = preSkip;
  let seq = 2;
  let page = [];
  let segs = 0;
  const flush = (eos) => {
    pages.push(oggPage({
      packets: page, granule: eos ? endGranule : granule, serial: sn, sequence: seq++, eos,
    }));
    page = [];
    segs = 0;
  };
  packets.forEach((p, i) => {
    const need = Math.floor(p.length / 255) + 1;
    if (segs + need > 255 || page.length >= 50) flush(false); // ~1 s per page
    page.push(p);
    segs += need;
    granule += durations48[i];
  });
  flush(true); // last page (EOS), its granule trims the encoder's end padding
  const out = new Uint8Array(pages.reduce((s, x) => s + x.length, 0));
  let off = 0;
  for (const x of pages) { out.set(x, off); off += x.length; }
  return out;
}

/** True when this browser can encode Opus with WebCodecs. */
export async function canEncodeOpus(sampleRate = 24000) {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;
  try {
    const rate = OPUS_RATES.includes(sampleRate) ? sampleRate : 48000;
    const { supported } = await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: rate, numberOfChannels: 1, bitrate: OPUS_BITRATE });
    return !!supported;
  } catch { return false; }
}

/** Linear resample (only used when a renderer returns a rate Opus doesn't take). */
function resample(samples, from, to) {
  const n = Math.round(samples.length * to / from);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * from / to;
    const i0 = Math.floor(x);
    const f = x - i0;
    out[i] = (samples[i0] ?? 0) * (1 - f) + (samples[i0 + 1] ?? samples[i0] ?? 0) * f;
  }
  return out;
}

/**
 * Encode mono Float32 samples to an Ogg Opus Blob (audio/ogg) with WebCodecs.
 * Throws when the browser has no Opus encoder.
 */
export async function encodeOggOpus(samples, sampleRate, { bitrate = OPUS_BITRATE } = {}) {
  if (!(await canEncodeOpus(sampleRate))) {
    throw new Error('This browser cannot encode Opus audio (WebCodecs). Use a current Chrome or Edge.');
  }
  let data = samples instanceof Float32Array ? samples : Float32Array.from(samples);
  let rate = sampleRate;
  if (!OPUS_RATES.includes(rate)) { data = resample(data, rate, 48000); rate = 48000; }

  const packets = [];
  const durations48 = [];
  let description = null;
  let failure = null;
  const encoder = new AudioEncoder({
    output(chunk, meta) {
      const buf = new Uint8Array(chunk.byteLength);
      chunk.copyTo(buf);
      packets.push(buf);
      // chunk.duration is in microseconds; Ogg Opus granules count 48 kHz samples.
      durations48.push(Math.round(((chunk.duration ?? 20000) * 48000) / 1e6));
      if (meta && meta.decoderConfig && meta.decoderConfig.description && !description) {
        const d = meta.decoderConfig.description;
        description = d instanceof ArrayBuffer
          ? new Uint8Array(d.slice(0))
          : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
      }
    },
    error(e) { failure = e; },
  });
  const base = { codec: 'opus', sampleRate: rate, numberOfChannels: 1, bitrate };
  const withOpus = { ...base, opus: { frameDuration: 20000, complexity: 10 } };
  encoder.configure((await AudioEncoder.isConfigSupported(withOpus)).supported ? withOpus : base);
  const frame = new AudioData({
    format: 'f32-planar', sampleRate: rate, numberOfFrames: data.length, numberOfChannels: 1, timestamp: 0, data,
  });
  encoder.encode(frame);
  frame.close();
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  if (!packets.length) throw new Error('Opus encoder produced no audio');

  const preSkip = readPreSkip(description) ?? 312;
  const bytes = muxOggOpus(packets, durations48, {
    preSkip, inputSampleRate: rate, samples48: Math.round(data.length * 48000 / rate),
  });
  return new Blob([bytes], { type: 'audio/ogg' });
}

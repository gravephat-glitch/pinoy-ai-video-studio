type Bytes = Uint8Array<ArrayBuffer>;

type Block = { track: number; ms: number; data: Bytes; key: boolean };

const enc = new TextEncoder();

function idBytes(id: number): number[] {
  const out: number[] = [];
  let n = id;
  while (n > 0) {
    out.unshift(n % 256);
    n = Math.floor(n / 256);
  }
  return out;
}

function vint(n: number): number[] {
  for (let len = 1; len <= 8; len++) {
    const max = Math.pow(2, 7 * len) - 1;
    if (n < max) {
      const out: number[] = new Array(len).fill(0);
      let v = n;
      for (let i = len - 1; i >= 0; i--) {
        out[i] = v % 256;
        v = Math.floor(v / 256);
      }
      out[0] |= 1 << (8 - len);
      return out;
    }
  }
  throw new Error("Masyadong malaki ang laki ng element.");
}

function uint(n: number, fixedLen?: number): Bytes {
  const out: number[] = [];
  let v = Math.max(0, Math.floor(n));
  do {
    out.unshift(v % 256);
    v = Math.floor(v / 256);
  } while (v > 0);
  while (fixedLen !== undefined && out.length < fixedLen) out.unshift(0);
  return Uint8Array.from(out);
}

function float64(n: number): Bytes {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, n, false);
  return b;
}

function cat(parts: Bytes[]): Bytes {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function elem(id: number, ...payload: Bytes[]): Bytes {
  const body = cat(payload);
  return cat([Uint8Array.from(idBytes(id)), Uint8Array.from(vint(body.length)), body]);
}

function str(s: string): Bytes {
  return enc.encode(s);
}

function opusHead(channels: number, sampleRate: number, preSkip: number): Bytes {
  const b = new Uint8Array(19);
  b.set(str("OpusHead"), 0);
  b[8] = 1;
  b[9] = channels;
  b[10] = preSkip & 255;
  b[11] = (preSkip >> 8) & 255;
  b[12] = sampleRate & 255;
  b[13] = (sampleRate >> 8) & 255;
  b[14] = (sampleRate >> 16) & 255;
  b[15] = (sampleRate >> 24) & 255;
  b[16] = 0;
  b[17] = 0;
  b[18] = 0;
  return b;
}

export type AudioConfig = { sampleRate: number; channels: number; codecPrivate?: Bytes };

export class WebmWriter {
  private blocks: Block[] = [];
  private audio: AudioConfig | null = null;

  constructor(
    private width: number,
    private height: number,
    private videoCodecId: string
  ) {}

  enableAudio(cfg: AudioConfig) {
    this.audio = cfg;
  }

  setAudioPrivate(p: Bytes) {
    if (this.audio) this.audio.codecPrivate = p;
  }

  addVideo(ms: number, data: Bytes, key: boolean) {
    this.blocks.push({ track: 1, ms: Math.round(ms), data, key });
  }

  addAudio(ms: number, data: Bytes) {
    this.blocks.push({ track: 2, ms: Math.round(ms), data, key: true });
  }

  private info(durationMs: number): Bytes {
    return elem(
      0x1549a966,
      elem(0x2ad7b1, uint(1000000)),
      elem(0x4489, float64(durationMs)),
      elem(0x4d80, str("PINoy Studio")),
      elem(0x5741, str("PINoy Studio"))
    );
  }

  private tracks(): Bytes {
    const video = elem(
      0xae,
      elem(0xd7, uint(1)),
      elem(0x73c5, uint(1)),
      elem(0x83, uint(1)),
      elem(0x9c, uint(0)),
      elem(0x86, str(this.videoCodecId)),
      elem(0xe0, elem(0xb0, uint(this.width)), elem(0xba, uint(this.height)))
    );
    const entries = [video];
    if (this.audio) {
      const a = this.audio;
      const priv = a.codecPrivate ?? opusHead(a.channels, a.sampleRate, 312);
      const preSkip = priv.length >= 12 ? priv[10] | (priv[11] << 8) : 312;
      const codecDelay = Math.round((preSkip * 1e9) / a.sampleRate);
      entries.push(
        elem(
          0xae,
          elem(0xd7, uint(2)),
          elem(0x73c5, uint(2)),
          elem(0x83, uint(2)),
          elem(0x9c, uint(0)),
          elem(0x86, str("A_OPUS")),
          elem(0x63a2, priv),
          elem(0x56aa, uint(codecDelay)),
          elem(0x56bb, uint(80000000)),
          elem(0xe1, elem(0xb5, float64(a.sampleRate)), elem(0x9f, uint(a.channels)))
        )
      );
    }
    return elem(0x1654ae6b, ...entries);
  }

  private seekHead(infoPos: number, tracksPos: number, cuesPos: number): Bytes {
    const entry = (id: number, pos: number) =>
      elem(0x4dbb, elem(0x53ab, Uint8Array.from(idBytes(id))), elem(0x53ac, uint(pos, 4)));
    return elem(
      0x114d9b74,
      entry(0x1549a966, infoPos),
      entry(0x1654ae6b, tracksPos),
      entry(0x1c53bb6b, cuesPos)
    );
  }

  private cues(times: number[], positions: number[]): Bytes {
    const points = times.map((t, i) =>
      elem(
        0xbb,
        elem(0xb3, uint(t, 4)),
        elem(0xb7, elem(0xf7, uint(1)), elem(0xf1, uint(positions[i] ?? 0, 4)))
      )
    );
    return elem(0x1c53bb6b, ...points);
  }

  private simpleBlock(b: Block, clusterStart: number): Bytes {
    const rel = b.ms - clusterStart;
    const head = Uint8Array.from([0x80 | b.track, (rel >> 8) & 255, rel & 255, b.key ? 0x80 : 0]);
    return elem(0xa3, head, b.data);
  }

  finish(durationMs: number): Blob {
    const sorted = [...this.blocks].sort((a, b) => a.ms - b.ms || a.track - b.track);
    const clusters: Bytes[] = [];
    const clusterTimes: number[] = [];
    let cur: Block[] = [];
    let start = 0;
    const flush = () => {
      if (cur.length === 0) return;
      clusterTimes.push(start);
      clusters.push(
        elem(0x1f43b675, elem(0xe7, uint(start)), ...cur.map((b) => this.simpleBlock(b, start)))
      );
      cur = [];
    };
    for (const b of sorted) {
      const newCluster =
        cur.length === 0 || (b.track === 1 && b.key) || b.ms - start > 30000;
      if (newCluster) {
        flush();
        start = b.ms;
      }
      cur.push(b);
    }
    flush();

    const info = this.info(durationMs);
    const tracks = this.tracks();
    const seekSize = this.seekHead(0, 0, 0).length;
    const cuesSize = this.cues(clusterTimes, clusterTimes.map(() => 0)).length;
    const infoPos = seekSize;
    const tracksPos = infoPos + info.length;
    const cuesPos = tracksPos + tracks.length;
    let pos = cuesPos + cuesSize;
    const positions: number[] = [];
    for (const c of clusters) {
      positions.push(pos);
      pos += c.length;
    }
    const seek = this.seekHead(infoPos, tracksPos, cuesPos);
    const cues = this.cues(clusterTimes, positions);

    const header = elem(
      0x1a45dfa3,
      elem(0x4286, uint(1)),
      elem(0x42f7, uint(1)),
      elem(0x42f2, uint(4)),
      elem(0x42f3, uint(8)),
      elem(0x4282, str("webm")),
      elem(0x4287, uint(4)),
      elem(0x4285, uint(2))
    );
    const segHead = Uint8Array.from([...idBytes(0x18538067), ...vint(pos)]);
    return new Blob([header, segHead, seek, info, tracks, cues, ...clusters], {
      type: "video/webm",
    });
  }
}

function readVint(b: Uint8Array, p: number): { len: number; value: number; unknown: boolean } | null {
  if (p >= b.length) return null;
  const first = b[p];
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && (first & mask) === 0) {
    len++;
    mask >>= 1;
  }
  if (len > 8 || p + len > b.length) return null;
  let value = first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[p + i];
    if (b[p + i] !== 255) allOnes = false;
  }
  return { len, value, unknown: allOnes };
}

function readId(b: Uint8Array, p: number): { len: number; id: number } | null {
  if (p >= b.length) return null;
  const first = b[p];
  let len = 1;
  let mask = 0x80;
  while (len <= 4 && (first & mask) === 0) {
    len++;
    mask >>= 1;
  }
  if (len > 4 || p + len > b.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + b[p + i];
  return { len, id };
}

/**
 * Isinusulat ang haba (Duration) sa WebM na gawa ng MediaRecorder.
 * Kapag may hindi inaasahang istruktura, ibinabalik ang orihinal na file.
 */
export async function fixWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  try {
    const headBuf = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
    let p = 0;
    const ebml = readId(headBuf, p);
    if (!ebml || ebml.id !== 0x1a45dfa3) return blob;
    const ebmlSize = readVint(headBuf, p + ebml.len);
    if (!ebmlSize) return blob;
    p += ebml.len + ebmlSize.len + ebmlSize.value;
    const seg = readId(headBuf, p);
    if (!seg || seg.id !== 0x18538067) return blob;
    const segSize = readVint(headBuf, p + seg.len);
    if (!segSize) return blob;
    const segSizePos = p + seg.len;
    const segDataStart = segSizePos + segSize.len;
    let q = segDataStart;
    let infoStart = -1;
    let infoDataStart = 0;
    let infoSize = 0;
    while (q < headBuf.length) {
      const id = readId(headBuf, q);
      if (!id) return blob;
      const sz = readVint(headBuf, q + id.len);
      if (!sz || sz.unknown) return blob;
      if (id.id === 0x114d9b74) return blob;
      if (id.id === 0x1549a966) {
        infoStart = q;
        infoDataStart = q + id.len + sz.len;
        infoSize = sz.value;
        break;
      }
      q += id.len + sz.len + sz.value;
    }
    if (infoStart < 0 || infoDataStart + infoSize > headBuf.length) return blob;
    const info = headBuf.subarray(infoDataStart, infoDataStart + infoSize);
    let scale = 1000000;
    let r = 0;
    while (r < info.length) {
      const cid = readId(info, r);
      if (!cid) return blob;
      const csz = readVint(info, r + cid.len);
      if (!csz) return blob;
      const dataPos = r + cid.len + csz.len;
      if (cid.id === 0x4489) return blob;
      if (cid.id === 0x2ad7b1) {
        let v = 0;
        for (let i = 0; i < csz.value; i++) v = v * 256 + info[dataPos + i];
        if (v > 0) scale = v;
      }
      r = dataPos + csz.value;
    }
    const dur = elem(0x4489, float64(durationMs / (scale / 1e6)));
    const newInfoBody = cat([info, dur]);
    const newInfoHead = Uint8Array.from([...idBytes(0x1549a966), ...vint(newInfoBody.length)]);
    const added = newInfoHead.length + newInfoBody.length - (infoDataStart + infoSize - infoStart);
    const parts: BlobPart[] = [];
    parts.push(headBuf.subarray(0, segSizePos));
    if (segSize.unknown) {
      parts.push(headBuf.subarray(segSizePos, segDataStart));
    } else {
      parts.push(Uint8Array.from(vint(segSize.value + added)));
    }
    parts.push(headBuf.subarray(segDataStart, infoStart));
    parts.push(newInfoHead);
    parts.push(newInfoBody);
    parts.push(blob.slice(infoDataStart + infoSize));
    return new Blob(parts, { type: "video/webm" });
  } catch {
    return blob;
  }
}

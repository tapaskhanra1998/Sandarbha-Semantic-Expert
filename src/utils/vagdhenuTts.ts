/**
 * Vāgdhenu — Browser & Mobile Neural Sanskrit TTS Engine
 * Uses Hugging Face ONNX/WASM weights:
 *   - gnumanth/sanskrit-tts-wasm (Fast WASM SIMD MatMulInteger QUInt8)
 *   - gnumanth/sanskrit-tts-onnx (WebGPU / ONNX FP16/Q8)
 * Adapted from gnumanth/sanskrit-tts-web (MIT License)
 */
import * as ort from 'onnxruntime-web';
import {
  aksharas,
  alignSlp1,
  detectMeterKey,
  endsHalant,
  nAksharas,
  preparePieces,
  repDepths,
  splitPadas,
  toDeva,
} from './vagdhenuText.js';

export const HF_WASM_REPO = 'gnumanth/sanskrit-tts-wasm';
export const HF_ONNX_REPO = 'gnumanth/sanskrit-tts-onnx';
export const HF_WASM_BASE = `https://huggingface.co/${HF_WASM_REPO}/resolve/main`;
export const HF_ONNX_BASE = `https://huggingface.co/${HF_ONNX_REPO}/resolve/main`;

const ORT_WASM_CDN_PATH = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const SR = 24000;
const HOP = 256;
const CACHE_NAME = 'vagdhenu-models-v10';

export interface VagdhenuProgress {
  stage: string;
  message: string;
  progress: number;
}

interface RefEntry {
  byte_offset: number;
  mel_frames: number;
  ref_audio_len: number;
  ref_len_sec: number;
  ref_tokens: number[];
  sec_per_syll: number;
  ref_rms?: number;
  target_rms: number;
  di_max?: number;
  mono_max?: number;
  _key?: string;
}

interface BankManifest {
  vocab_char_map: Record<string, number>;
  y0_seed60?: { byte_offset: number; frames: number };
  fallback_meter: string;
  aliases: Record<string, string>;
  entries: Record<string, RefEntry>;
  primes?: Record<string, RefEntry>;
}

const TAIL_REF_LUT: Record<string, { frame: number; tok: number; sps: number }> = {
  'anuṣṭubh': { frame: 282, tok: 23, sps: 0.24 },
  'pramāṇikā': { frame: 142, tok: 15, sps: 0.275 },
  'vasantatilakā': { frame: 315, tok: 37, sps: 0.259 },
  'upajāti': { frame: 323, tok: 26, sps: 0.24 },
  'indravajrā': { frame: 367, tok: 35, sps: 0.24 },
  'upendravajrā': { frame: 162, tok: 32, sps: 0.269 },
  'vaṃśastha': { frame: 322, tok: 35, sps: 0.24 },
  'rathoddhatā': { frame: 969, tok: 72, sps: 0.24 },
  'śālinī': { frame: 311, tok: 27, sps: 0.248 },
  'bhujaṅgaprayāta': { frame: 318, tok: 32, sps: 0.251 },
  'drutavilambita': { frame: 263, tok: 31, sps: 0.256 },
  'mālinī': { frame: 289, tok: 36, sps: 0.251 },
  'śikhariṇī': { frame: 416, tok: 44, sps: 0.259 },
  'mandākrāntā': { frame: 451, tok: 44, sps: 0.246 },
  'hariṇī': { frame: 348, tok: 41, sps: 0.24 },
  'pṛthvī': { frame: 440, tok: 46, sps: 0.254 },
  'śārdūlavikrīḍita': { frame: 423, tok: 45, sps: 0.24 },
  'sragdharā': { frame: 473, tok: 51, sps: 0.243 },
  'prime_mono': { frame: 497, tok: 57, sps: 0.26 },
  'prime_chata': { frame: 517, tok: 43, sps: 0.24 },
  'prime_jaya': { frame: 454, tok: 38, sps: 0.24 },
};

// IEEE-754 Float16 -> Float32 lookup table
const FP16_TO_FP32 = new Float32Array(65536);
(() => {
  const buf = new ArrayBuffer(4);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  for (let i = 0; i < 65536; i++) {
    const s = (i & 0x8000) << 16;
    let e = (i >> 10) & 0x1f;
    let m = i & 0x03ff;
    if (e === 0) {
      if (m === 0) {
        u32[0] = s;
      } else {
        e = 1;
        while ((m & 0x0400) === 0) {
          m <<= 1;
          e--;
        }
        m &= 0x03ff;
        u32[0] = s | ((e + (127 - 15)) << 23) | (m << 13);
      }
    } else if (e === 31) {
      u32[0] = s | 0x7f800000 | (m << 13);
    } else {
      u32[0] = s | ((e + (127 - 15)) << 23) | (m << 13);
    }
    FP16_TO_FP32[i] = f32[0];
  }
})();

function decodeFp16Buffer(
  arrayBuffer: ArrayBuffer,
  byteOffset: number,
  frameCount: number,
  channels = 100
): Float32Array {
  const u16 = new Uint16Array(arrayBuffer, byteOffset, frameCount * channels);
  const out = new Float32Array(frameCount * channels);
  for (let i = 0; i < u16.length; i++) {
    out[i] = FP16_TO_FP32[u16[i]];
  }
  return out;
}

function createRng(seed: number) {
  let a = seed >>> 0;
  return function nextUniform(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randnArray(length: number, seed = 60): Float32Array {
  const rng = createRng(seed);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 2) {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    const r = Math.sqrt(-2.0 * Math.log(u1));
    const theta = 2.0 * Math.PI * u2;
    out[i] = r * Math.cos(theta);
    if (i + 1 < length) {
      out[i + 1] = r * Math.sin(theta);
    }
  }
  return out;
}

function gateAudio(
  au: Float32Array,
  {
    fric = false,
    halant = false,
    tailThr = 0.035,
    fin = 0.015,
    fout = 0.04,
    keep = 0.06,
  }: {
    fric?: boolean;
    halant?: boolean;
    tailThr?: number;
    fin?: number;
    fout?: number;
    keep?: number;
  }
): Float32Array {
  if (!au.length) return au;
  const win = Math.floor(0.01 * SR);
  const nf = Math.max(1, Math.floor(au.length / win));
  const env = new Float32Array(nf);
  for (let i = 0; i < nf; i++) {
    let peak = 0;
    const base = i * win;
    for (let j = 0; j < win; j++) {
      const a = Math.abs(au[base + j]);
      if (a > peak) peak = a;
    }
    env[i] = peak;
  }

  let s = 0;
  while (s < nf && env[s] <= 0.08) s++;
  if (s >= nf) s = 0;
  const lead = fric ? 0.06 : 0.025;

  let ve = nf - 1;
  for (let i = nf - 1; i >= 0; i--) {
    if (env[i] > tailThr) {
      ve = i;
      break;
    }
  }
  const keepS = halant ? 0.12 : keep;
  const start = Math.max(0, s * win - Math.floor(lead * SR));
  const end = Math.min(au.length, ve * win + Math.floor(keepS * SR));
  const out = au.slice(start, end);

  const fi = fric ? 0 : Math.floor(fin * SR);
  const fo = Math.floor((halant ? 0.018 : fout) * SR);
  if (fi > 0 && out.length > fi) {
    for (let i = 0; i < fi; i++) {
      out[i] *= i / Math.max(1, fi - 1);
    }
  }
  if (fo > 0 && out.length > fo) {
    const offset = out.length - fo;
    for (let i = 0; i < fo; i++) {
      const w = Math.cos((Math.PI * i) / Math.max(1, fo - 1)) * 0.5 + 0.5;
      out[offset + i] *= w;
    }
  }
  return out;
}

function encodeWavBuffer(samples: Float32Array, sampleRate = SR): ArrayBuffer {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

function splitHemistichAtCaesura(line: string): string[] {
  const words = line.trim().split(/\s+/);
  if (words.length < 2) return [line];
  const totalSylls = nAksharas(toDeva(line));
  if (totalSylls < 14) return [line];
  const target = Math.round(totalSylls / 2);
  let bestIdx = -1;
  let bestDiff = 999;
  let acc = 0;
  for (let i = 0; i < words.length - 1; i++) {
    acc += nAksharas(toDeva(words[i]));
    const diff = Math.abs(acc - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0 && bestDiff <= 2) {
    return [words.slice(0, bestIdx + 1).join(' '), words.slice(bestIdx + 1).join(' ')];
  }
  return [line];
}

function computeHarmonicCombStd(melFlat: Float32Array, numFrames: number): number {
  if (numFrames <= 0) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let f = 0; f < numFrames; f++) {
    const base = f * 100;
    for (let c = 15; c < 80; c++) {
      const env =
        (melFlat[base + c - 2] +
          melFlat[base + c - 1] +
          melFlat[base + c] +
          melFlat[base + c + 1] +
          melFlat[base + c + 2]) *
        0.2;
      const det = melFlat[base + c] - env;
      sum += det;
      sumSq += det * det;
      count++;
    }
  }
  if (count <= 1) return 0;
  const mean = sum / count;
  return Math.sqrt(Math.max(0, sumSq / count - mean * mean));
}

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  if (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua)) return true;
  if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 820px)').matches) {
    return true;
  }
  return false;
}

function safeDisposeTensor(t: ort.Tensor | undefined | null) {
  if (t && typeof t.dispose === 'function') {
    try {
      t.dispose();
    } catch {
      // ignore already disposed tensor
    }
  }
}

async function fetchWithCache(
  url: string,
  onProgress?: (loaded: number, total: number, cached: boolean) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url);
      if (cached) {
        const buf = await cached.arrayBuffer();
        onProgress?.(buf.byteLength, buf.byteLength, true);
        return buf;
      }
    } catch {
      cache = null;
    }
  }

  const resp = await fetch(url, { signal });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Hugging Face Vāgdhenu weights (${resp.status}).`);
  }

  const total = Number(resp.headers.get('content-length')) || 0;
  if (!resp.body) {
    const buf = await resp.arrayBuffer();
    onProgress?.(buf.byteLength, total || buf.byteLength, false);
    return buf;
  }

  const reader = resp.body.getReader();
  let full: Uint8Array | null = total > 0 ? new Uint8Array(total) : null;
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  let lastReportTime = 0;

  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => undefined);
      throw new DOMException('Model download cancelled', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (full) {
      if (loaded + value.byteLength <= full.byteLength) {
        full.set(value, loaded);
      } else {
        const grown = new Uint8Array(loaded + value.byteLength);
        grown.set(full.subarray(0, loaded), 0);
        grown.set(value, loaded);
        full = grown;
      }
    } else {
      chunks.push(value);
    }
    loaded += value.byteLength;
    if (onProgress) {
      const now = performance.now();
      if (loaded === total || now - lastReportTime >= 60) {
        lastReportTime = now;
        onProgress(loaded, total, false);
      }
    }
  }

  if (!full) {
    full = new Uint8Array(loaded);
    let pos = 0;
    for (const c of chunks) {
      full.set(c, pos);
      pos += c.byteLength;
    }
  } else if (loaded < full.byteLength) {
    full = full.slice(0, loaded);
  }

  if (cache) {
    try {
      const copy = new Uint8Array(full);
      await cache.put(
        url,
        new Response(copy.buffer, {
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(loaded),
          },
        })
      );
    } catch {
      // Cache quota exceeded on constrained device; still keep working in-memory
    }
  }

  const result = new Uint8Array(full.byteLength);
  result.set(full);
  return result.buffer;
}

export async function hasCachedVagdhenuModels(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(CACHE_NAME);
    const [bank, cond, step, vocos] = await Promise.all([
      cache.match(`${HF_WASM_BASE}/baked_bank.bin?v=23`),
      cache.match(`${HF_WASM_BASE}/vagdhenu_cond_q8.onnx`),
      cache.match(`${HF_WASM_BASE}/vagdhenu_dit_step_q8.onnx`),
      cache.match(`${HF_WASM_BASE}/vagdhenu_vocos_q8.onnx`),
    ]);
    return Boolean(bank && cond && step && vocos);
  } catch {
    return false;
  }
}

class VagdhenuBrowserEngine {
  private bankManifest: BankManifest | null = null;
  private bankBin: ArrayBuffer | null = null;
  private condSession: ort.InferenceSession | null = null;
  private stepSession: ort.InferenceSession | null = null;
  private vocosSession: ort.InferenceSession | null = null;
  private provider: 'webgpu' | 'wasm' = 'wasm';
  private isWarmedUp = false;
  private initPromise: Promise<void> | null = null;
  private isMobile = false;

  get backendProvider(): 'webgpu' | 'wasm' {
    return this.provider;
  }

  isReady(): boolean {
    return Boolean(this.condSession && this.stepSession && this.vocosSession && this.isWarmedUp);
  }

  private async loadBank(
    baseUrl: string,
    onProgress?: (loaded: number, total: number, cached: boolean) => void,
    signal?: AbortSignal
  ) {
    if (this.bankManifest && this.bankBin) return;
    const resp = await fetch(`${baseUrl}/baked_bank.json?v=23`, { signal });
    if (!resp.ok) {
      throw new Error(`Failed to fetch Vāgdhenu reference bank (${resp.status}).`);
    }
    this.bankManifest = (await resp.json()) as BankManifest;
    this.bankBin = await fetchWithCache(`${baseUrl}/baked_bank.bin?v=23`, onProgress, signal);
  }

  async ensureInitialized(
    onStatus?: (status: VagdhenuProgress) => void,
    signal?: AbortSignal
  ): Promise<void> {
    if (this.isReady()) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this._doInit(onStatus, signal).finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async _doInit(onStatus?: (status: VagdhenuProgress) => void, signal?: AbortSignal) {
    this.isMobile = isMobileDevice();

    // Configure ORT WASM paths so Vite dev/build & AI Studio iframes resolve .wasm cleanly
    ort.env.wasm.wasmPaths = ORT_WASM_CDN_PATH;
    const isIsolated = typeof window !== 'undefined' && Boolean(window.crossOriginIsolated);
    const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    const optimalThreads = this.isMobile ? Math.min(4, hc) : Math.min(6, hc);
    ort.env.wasm.numThreads = isIsolated ? optimalThreads : 1;
    ort.env.wasm.simd = true;

    let hasWebGpu = false;
    if (!this.isMobile && typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) {
          const device = await adapter.requestDevice();
          hasWebGpu = Boolean(device);
          device?.destroy?.();
        }
      } catch {
        hasWebGpu = false;
      }
    }

    this.provider = hasWebGpu ? 'webgpu' : 'wasm';
    // Fast WASM SIMD MatMulInteger weights on CPU/mobile; ONNX WebGPU weights when WebGPU is active
    const baseUrl = this.provider === 'wasm' ? HF_WASM_BASE : HF_ONNX_BASE;

    await this.loadBank(
      baseUrl,
      (loaded, total, cached) => {
        onStatus?.({
          stage: 'bank',
          message: cached
            ? 'Loaded Sanskrit prosody bank from browser cache'
            : `Downloading Vāgdhenu reference bank (${(loaded / 1048576).toFixed(1)} MB)…`,
          progress: total ? Math.round((loaded / total) * 5) : 5,
        });
      },
      signal
    );

    const files = [
      {
        key: 'vocos' as const,
        file: 'vagdhenu_vocos_q8.onnx',
        label: 'Vocos Sanskrit Vocoder',
        weight: 14,
        sizeMB: 56,
      },
      {
        key: 'cond' as const,
        file: 'vagdhenu_cond_q8.onnx',
        label: 'Sanskrit Text Conditioner',
        weight: 16,
        sizeMB: 20,
      },
      {
        key: 'step' as const,
        file: 'vagdhenu_dit_step_q8.onnx',
        label:
          this.provider === 'wasm'
            ? 'HF Vāgdhenu WASM Diffusion Model'
            : 'HF Vāgdhenu WebGPU Diffusion Model',
        weight: 62,
        sizeMB: this.provider === 'wasm' ? 199 : 192,
      },
    ];

    let basePct = 5;
    for (const item of files) {
      if (signal?.aborted) {
        throw new DOMException('Initialization cancelled', 'AbortError');
      }
      if (
        (item.key === 'vocos' && this.vocosSession) ||
        (item.key === 'cond' && this.condSession) ||
        (item.key === 'step' && this.stepSession)
      ) {
        basePct += item.weight;
        continue;
      }

      let buf: ArrayBuffer | null = await fetchWithCache(
        `${baseUrl}/${item.file}`,
        (loaded, total, cached) => {
          const frac = total ? loaded / total : 0.5;
          onStatus?.({
            stage: `download_${item.key}`,
            message: cached
              ? `Loaded ${item.label} from browser cache`
              : `Downloading ${item.label}: ${(loaded / 1048576).toFixed(1)} / ${(
                  (total || item.sizeMB * 1048576) / 1048576
                ).toFixed(1)} MB`,
            progress: Math.min(92, Math.round(basePct + frac * item.weight)),
          });
        },
        signal
      );

      const useGpu = this.provider === 'webgpu' && item.key === 'step';
      onStatus?.({
        stage: `compile_${item.key}`,
        message: `Initializing ${item.label} (${useGpu ? 'WebGPU' : 'WASM SIMD'})…`,
        progress: Math.min(94, Math.round(basePct + item.weight)),
      });

      let sess: ort.InferenceSession | null = null;
      if (useGpu) {
        try {
          sess = await ort.InferenceSession.create(buf, {
            executionProviders: ['webgpu', 'wasm'],
            graphOptimizationLevel: 'all',
          });
        } catch {
          this.provider = 'wasm';
        }
      }

      if (!sess) {
        sess = await ort.InferenceSession.create(buf, {
          executionProviders: ['wasm'],
          graphOptimizationLevel: 'all',
        });
      }

      buf = null;
      if (this.isMobile) {
        await new Promise((r) => setTimeout(r, 25));
      }

      if (item.key === 'vocos') this.vocosSession = sess;
      else if (item.key === 'cond') this.condSession = sess;
      else if (item.key === 'step') this.stepSession = sess;

      basePct += item.weight;
    }

    if (!this.isWarmedUp && this.condSession && this.stepSession && this.vocosSession) {
      onStatus?.({
        stage: 'warmup',
        message: `Warming up Sanskrit neural pipeline (${this.provider.toUpperCase()})…`,
        progress: 96,
      });

      const wDur = this.isMobile ? 16 : 32;
      const cOut = await this.condSession.run({
        cond_mel: new ort.Tensor('float32', new Float32Array(wDur * 100), [1, wDur, 100]),
        text_in: new ort.Tensor('int64', new BigInt64Array(wDur), [1, wDur]),
      });
      safeDisposeTensor(cOut.static_bias);
      safeDisposeTensor(cOut.rope_cos);
      safeDisposeTensor(cOut.rope_sin);

      const wRc = new ort.Tensor('float32', new Float32Array(wDur * 64), [1, wDur, 64]);
      const wRs = new ort.Tensor('float32', new Float32Array(wDur * 64), [1, wDur, 64]);
      const sOut = await this.stepSession.run({
        x: new ort.Tensor('float32', new Float32Array(2 * wDur * 100), [2, wDur, 100]),
        static_bias: new ort.Tensor('float32', new Float32Array(2 * wDur * 1024), [2, wDur, 1024]),
        t: new ort.Tensor('float32', new Float32Array([0.1, 0.1]), [2]),
        rope_cos: wRc,
        rope_sin: wRs,
      });
      safeDisposeTensor(sOut.v_out);
      safeDisposeTensor(wRc);
      safeDisposeTensor(wRs);

      const vOut = await this.vocosSession.run({
        mel: new ort.Tensor('float32', new Float32Array(100 * 16), [1, 100, 16]),
      });
      safeDisposeTensor(vOut.wav);
      this.isWarmedUp = true;
    }

    onStatus?.({
      stage: 'ready',
      message: `HF Vāgdhenu ready (${this.provider.toUpperCase()} · Cached)`,
      progress: 100,
    });
  }

  private getRefEntry(meter: string, monoDepth = 1, diDepth = 1): RefEntry {
    const m = this.bankManifest;
    if (!m) {
      throw new Error('Vāgdhenu reference bank is not loaded.');
    }
    const primes = m.primes || {};
    if (diDepth >= 3) {
      for (const k of ['prime_jaya', 'prime_chata']) {
        if (primes[k] && (primes[k].di_max || 0) >= diDepth) {
          return { ...primes[k], _key: k };
        }
      }
    }
    if (monoDepth >= 2 && primes.prime_mono && (primes.prime_mono.mono_max || 0) >= monoDepth) {
      return { ...primes.prime_mono, _key: 'prime_mono' };
    }
    const key = (meter || '').toLowerCase().replace(/\.wav$/, '');
    const resolved = m.aliases[key] || m.aliases[m.fallback_meter] || Object.keys(m.entries)[0];
    return { ...m.entries[resolved], _key: resolved };
  }

  async synthesize(
    text: string,
    options?: {
      speed?: number;
      onProgress?: (status: VagdhenuProgress) => void;
      signal?: AbortSignal;
    }
  ): Promise<{ wavBlob: Blob; provider: 'webgpu' | 'wasm' }> {
    const onProgress = options?.onProgress;
    const signal = options?.signal;
    const speed = options?.speed ?? 0.9;

    await this.ensureInitialized(onProgress, signal);

    if (!this.condSession || !this.stepSession || !this.vocosSession || !this.bankManifest || !this.bankBin) {
      throw new Error('HF Vāgdhenu sessions could not be initialized.');
    }

    let basePadas = splitPadas(text);
    if (!basePadas.length) {
      throw new Error('Sanskrit text is required for pronunciation.');
    }

    let firstHemistichSplit = false;
    if (this.isMobile && basePadas.length === 2) {
      const firstSplit = splitHemistichAtCaesura(basePadas[0]);
      const secondSplit = splitHemistichAtCaesura(basePadas[1]);
      firstHemistichSplit = firstSplit.length === 2;
      basePadas = [...firstSplit, ...secondSplit];
    } else if (!this.isMobile && basePadas.length === 4) {
      basePadas = [`${basePadas[0]} ${basePadas[1]}`, `${basePadas[2]} ${basePadas[3]}`];
    }

    // Use noSandhi = true so curated sandhi, punctuation, and word boundaries in Sandarbha stay faithful
    const { padas, pieces } = preparePieces(basePadas, true);
    if (!pieces.length) {
      throw new Error('No pronounceable Sanskrit syllables found.');
    }

    const resolvedMeter = detectMeterKey(text) || 'vasantatilaka';
    let monoMax = 1;
    let diMax = 1;
    for (const x of pieces) {
      const [mo, di] = repDepths(aksharas(x));
      if (mo > monoMax) monoMax = mo;
      if (di > diMax) diMax = di;
    }

    const entry = this.getRefEntry(resolvedMeter, monoMax, diMax);
    const fullRefMel = decodeFp16Buffer(this.bankBin, entry.byte_offset, entry.mel_frames, 100);
    const refLut =
      (this.isMobile || this.provider === 'wasm') && entry._key ? TAIL_REF_LUT[entry._key] : null;

    let refMel = fullRefMel;
    let refMelFrames = entry.mel_frames;
    let refAudioLen = entry.ref_audio_len;
    let refLenSec = entry.ref_len_sec;
    let refTokens = entry.ref_tokens;
    let sps = entry.sec_per_syll;

    if (refLut && entry.mel_frames > refLut.frame + 10 && entry.ref_tokens.length > refLut.tok) {
      refMel = fullRefMel.subarray(refLut.frame * 100);
      refMelFrames = entry.mel_frames - refLut.frame;
      refAudioLen = refMelFrames;
      refLenSec = (refMelFrames * HOP) / SR;
      refTokens = entry.ref_tokens.slice(refLut.tok);
      sps = refLut.sps;
    }

    const refHarmonicStd = computeHarmonicCombStd(refMel, refMelFrames);
    const vmap = this.bankManifest.vocab_char_map;
    const y0Meta = this.bankManifest.y0_seed60;

    const t12 = new Float32Array(13);
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      t12[i] = u - (Math.cos((Math.PI / 2) * u) - 1.0 + u);
    }

    const cfg = 3.0;
    const seed = 60;
    const effectiveNfe = this.isMobile ? 4 : 6;

    const getChunkSchedule = (pIdx: number) => {
      if (effectiveNfe === 4 && this.isMobile && pIdx === 0) {
        return {
          tSteps: new Float32Array([t12[0], t12[1], t12[6], 1.0]),
          stepModes: ['cfg', 'cfg', 'b1'] as const,
          chunkCfg: cfg,
        };
      }
      if (effectiveNfe === 4) {
        return {
          tSteps: new Float32Array([t12[0], t12[1], t12[2], t12[6], 1.0]),
          stepModes: ['cfg', 'cfg', 'b1', 'b1'] as const,
          chunkCfg: cfg,
        };
      }
      return {
        tSteps: new Float32Array([t12[0], t12[1], t12[2], t12[4], t12[7], t12[10], 1.0]),
        stepModes: ['cfg', 'cfg', 'cfg', 'cfg', 'b1', 'b1'] as const,
        chunkCfg: cfg,
      };
    };

    const chunkSchedules = pieces.map((_, idx) => getChunkSchedule(idx));
    const totalSteps = chunkSchedules.reduce((acc, s) => acc + s.stepModes.length, 0);
    let completedSteps = 0;

    const gaps = pieces.map((p, idx) => {
      const isIntraHemistich =
        (pieces.length === 4 && (idx === 0 || idx === 2)) ||
        (pieces.length === 3 && (firstHemistichSplit ? idx === 0 : idx === 1));
      const baseGap = isIntraHemistich ? 0.16 : 0.45;
      return new Float32Array(
        Math.floor(baseGap * SR) + (endsHalant(p) ? Math.floor(0.18 * SR) : 0)
      );
    });

    const slp0 = alignSlp1(padas[0]);
    const fric = Boolean(slp0) && ['S', 'z', 's', 'h'].includes(slp0[0]);
    const halant = endsHalant(pieces[pieces.length - 1]);
    const streamedParts: Float32Array[] = [];
    let streamedTotalLen = 0;

    for (let pIdx = 0; pIdx < pieces.length; pIdx++) {
      if (signal?.aborted) {
        throw new DOMException('Synthesis cancelled', 'AbortError');
      }

      const piece = pieces[pIdx];
      const cleanPiece = piece.replace(/;/g, ',').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
      const rawTokens = [...refTokens];
      for (const ch of cleanPiece) {
        rawTokens.push(vmap[ch] !== undefined ? vmap[ch] : 0);
      }

      const nSyll = nAksharas(piece);
      const speedScale = 0.9 / Math.max(0.3, speed);
      const extraBreathSec = nSyll <= 4 ? 0.14 : 0.0;
      const fixD = refLenSec + (nSyll * sps + extraBreathSec) * speedScale;
      const dur = Math.min(
        4096,
        Math.max(rawTokens.length + 1, refAudioLen + 10, Math.floor((fixD * SR) / HOP))
      );

      const condMelArr = new Float32Array(dur * 100);
      const copyFrames = Math.min(refMelFrames, dur);
      condMelArr.set(refMel.subarray(0, copyFrames * 100), 0);
      const textInArr = new BigInt64Array(dur);
      const tokLimit = Math.min(rawTokens.length, dur);
      for (let i = 0; i < tokLimit; i++) {
        textInArr[i] = BigInt(rawTokens[i] + 1);
      }

      const tCondMel = new ort.Tensor('float32', condMelArr, [1, dur, 100]);
      const tTextIn = new ort.Tensor('int64', textInArr, [1, dur]);
      const condOut = await this.condSession.run({
        cond_mel: tCondMel,
        text_in: tTextIn,
      });
      safeDisposeTensor(tCondMel);
      safeDisposeTensor(tTextIn);

      const useSplitCfg = this.isMobile && dur > 1100;
      const staticBias2B = new Float32Array(condOut.static_bias.data as Float32Array);
      const staticBiasCond = staticBias2B.slice(0, dur * 1024);
      const staticBiasNull = useSplitCfg ? staticBias2B.slice(dur * 1024, 2 * dur * 1024) : null;
      const rcSlice = new Float32Array((condOut.rope_cos.data as Float32Array).slice(0, dur * 64));
      const rsSlice = new Float32Array((condOut.rope_sin.data as Float32Array).slice(0, dur * 64));
      safeDisposeTensor(condOut.static_bias);
      safeDisposeTensor(condOut.rope_cos);
      safeDisposeTensor(condOut.rope_sin);

      const sbTensor2B = useSplitCfg ? null : new ort.Tensor('float32', staticBias2B, [2, dur, 1024]);
      const sbTensor1B = new ort.Tensor('float32', staticBiasCond, [1, dur, 1024]);
      const sbTensorNull1B =
        useSplitCfg && staticBiasNull ? new ort.Tensor('float32', staticBiasNull, [1, dur, 1024]) : null;
      const ropeCos = new ort.Tensor('float32', rcSlice, [1, dur, 64]);
      const ropeSin = new ort.Tensor('float32', rsSlice, [1, dur, 64]);

      const x =
        y0Meta && dur <= y0Meta.frames
          ? decodeFp16Buffer(this.bankBin, y0Meta.byte_offset, dur, 100)
          : randnArray(dur * 100, seed);
      const xBoth = useSplitCfg ? null : new Float32Array(2 * dur * 100);
      const schedule = chunkSchedules[pIdx];

      try {
        for (let s = 0; s < schedule.stepModes.length; s++) {
          if (signal?.aborted) {
            throw new DOMException('Synthesis cancelled', 'AbortError');
          }
          const tCurr = schedule.tSteps[s];
          const dt = schedule.tSteps[s + 1] - tCurr;
          const mode = schedule.stepModes[s];

          onProgress?.({
            stage: 'ode',
            message: `Synthesizing Sanskrit audio (${completedSteps + 1}/${totalSteps})…`,
            progress: Math.round(((completedSteps + 0.5) / totalSteps) * 100),
          });

          if (mode === 'cfg' && !useSplitCfg && xBoth && sbTensor2B) {
            xBoth.set(x, 0);
            xBoth.set(x, dur * 100);
            const tX = new ort.Tensor('float32', xBoth, [2, dur, 100]);
            const tT = new ort.Tensor('float32', new Float32Array([tCurr, tCurr]), [2]);
            const stepOut = await this.stepSession.run({
              x: tX,
              static_bias: sbTensor2B,
              t: tT,
              rope_cos: ropeCos,
              rope_sin: ropeSin,
            });
            const vData = stepOut.v_out.data as Float32Array;
            const offset = dur * 100;
            for (let i = 0; i < offset; i++) {
              const pred = vData[i];
              const diff = pred - vData[offset + i];
              x[i] += (pred + diff * schedule.chunkCfg) * dt;
            }
            safeDisposeTensor(stepOut.v_out);
            safeDisposeTensor(tX);
            safeDisposeTensor(tT);
          } else if (mode === 'cfg' && useSplitCfg && sbTensorNull1B) {
            const tX1 = new ort.Tensor('float32', x, [1, dur, 100]);
            const tT1 = new ort.Tensor('float32', new Float32Array([tCurr]), [1]);
            const condStep = await this.stepSession.run({
              x: tX1,
              static_bias: sbTensor1B,
              t: tT1,
              rope_cos: ropeCos,
              rope_sin: ropeSin,
            });
            const vCond = new Float32Array(condStep.v_out.data as Float32Array);
            safeDisposeTensor(condStep.v_out);
            safeDisposeTensor(tX1);
            safeDisposeTensor(tT1);

            const tX2 = new ort.Tensor('float32', x, [1, dur, 100]);
            const tT2 = new ort.Tensor('float32', new Float32Array([tCurr]), [1]);
            const nullStep = await this.stepSession.run({
              x: tX2,
              static_bias: sbTensorNull1B,
              t: tT2,
              rope_cos: ropeCos,
              rope_sin: ropeSin,
            });
            const vNull = nullStep.v_out.data as Float32Array;
            const len = dur * 100;
            for (let i = 0; i < len; i++) {
              const pred = vCond[i];
              const diff = pred - vNull[i];
              x[i] += (pred + diff * schedule.chunkCfg) * dt;
            }
            safeDisposeTensor(nullStep.v_out);
            safeDisposeTensor(tX2);
            safeDisposeTensor(tT2);
          } else {
            const tX = new ort.Tensor('float32', x, [1, dur, 100]);
            const tT = new ort.Tensor('float32', new Float32Array([tCurr]), [1]);
            const stepOut = await this.stepSession.run({
              x: tX,
              static_bias: sbTensor1B,
              t: tT,
              rope_cos: ropeCos,
              rope_sin: ropeSin,
            });
            const vData = stepOut.v_out.data as Float32Array;
            for (let i = 0; i < dur * 100; i++) {
              x[i] += vData[i] * dt;
            }
            safeDisposeTensor(stepOut.v_out);
            safeDisposeTensor(tX);
            safeDisposeTensor(tT);
          }

          completedSteps++;
          if (this.isMobile || this.provider === 'wasm') {
            await new Promise((r) => setTimeout(r, 2));
          }
        }
      } finally {
        safeDisposeTensor(sbTensor2B);
        safeDisposeTensor(sbTensor1B);
        safeDisposeTensor(sbTensorNull1B);
        safeDisposeTensor(ropeCos);
        safeDisposeTensor(ropeSin);
      }

      const genFrames = dur - refAudioLen;
      const genSlice = x.subarray(refAudioLen * 100, dur * 100);
      const curHarmonicStd = computeHarmonicCombStd(genSlice, genFrames);
      const harmonicBoost =
        curHarmonicStd > 1e-4 && refHarmonicStd > 1e-4
          ? Math.min(1.28, Math.max(1.0, (1.08 * refHarmonicStd) / curHarmonicStd))
          : 1.0;

      const genMelT = new Float32Array(100 * genFrames);
      for (let f = 0; f < genFrames; f++) {
        const srcBase = (refAudioLen + f) * 100;
        if (harmonicBoost > 1.001) {
          for (let c = 0; c < 100; c++) {
            const val = x[srcBase + c];
            if (c >= 15 && c < 80) {
              const env =
                (x[srcBase + c - 2] +
                  x[srcBase + c - 1] +
                  val +
                  x[srcBase + c + 1] +
                  x[srcBase + c + 2]) *
                0.2;
              genMelT[c * genFrames + f] = env + (val - env) * harmonicBoost;
            } else {
              genMelT[c * genFrames + f] = val;
            }
          }
        } else {
          for (let c = 0; c < 100; c++) {
            genMelT[c * genFrames + f] = x[srcBase + c];
          }
        }
      }

      const tMel = new ort.Tensor('float32', genMelT, [1, 100, genFrames]);
      const vocOut = await this.vocosSession.run({ mel: tMel });
      const y = new Float32Array(vocOut.wav.data as Float32Array);
      safeDisposeTensor(vocOut.wav);
      safeDisposeTensor(tMel);

      let activeSumSq = 0;
      let activeCount = 0;
      for (let i = 0; i < y.length; i++) {
        const a = Math.abs(y[i]);
        if (a > 0.015) {
          activeSumSq += y[i] * y[i];
          activeCount++;
        }
      }
      const curRms = activeCount > 200 ? Math.sqrt(activeSumSq / activeCount) : 0;
      const targetRms = entry.ref_rms || 0.095;
      const scale =
        curRms > 1e-4
          ? Math.min(2.2, Math.max(0.45, targetRms / curRms))
          : entry.ref_rms && entry.ref_rms < entry.target_rms
          ? entry.ref_rms / entry.target_rms
          : 1.0;

      let maxAbs = 0;
      for (let i = 0; i < y.length; i++) {
        y[i] *= scale;
        const a = Math.abs(y[i]);
        if (a > maxAbs) maxAbs = a;
      }
      if (maxAbs > 1.0) {
        const norm = 0.97 / maxAbs;
        for (let i = 0; i < y.length; i++) {
          y[i] *= norm;
        }
      }

      const isLast = pIdx === pieces.length - 1;
      const gatedChunk = gateAudio(y, {
        fric: fric && pIdx === 0,
        halant: halant && isLast,
        tailThr: 0.035,
        fin: 0.015,
        fout: 0.04,
        keep: 0.06,
      });

      streamedParts.push(gatedChunk);
      streamedTotalLen += gatedChunk.length;

      if (!isLast && gaps[pIdx]?.length > 0) {
        streamedParts.push(gaps[pIdx]);
        streamedTotalLen += gaps[pIdx].length;
      }
    }

    const finalSamples = new Float32Array(streamedTotalLen);
    let pos = 0;
    for (const p of streamedParts) {
      finalSamples.set(p, pos);
      pos += p.length;
    }

    const wavBuffer = encodeWavBuffer(finalSamples, SR);
    return {
      wavBlob: new Blob([wavBuffer], { type: 'audio/wav' }),
      provider: this.provider,
    };
  }
}

export const vagdhenuEngine = new VagdhenuBrowserEngine();

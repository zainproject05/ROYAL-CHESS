import type {
  AnimationPreset,
  GraphicsQuality,
  ResolvedGraphicsTier,
} from '../shared/chessTypes';

export type StockfishWorkerState = 'idle' | 'loading' | 'analyzing' | 'terminated';

export interface PerformanceSnapshot {
  fps: number;
  avgFps: number;
  frameTimeMs: number;
  frameTimeP95Ms: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  activePreset: GraphicsQuality;
  resolvedTier: ResolvedGraphicsTier;
  dpr: number;
  jsHeapMb: number | null;
  lastApiRttMs: number | null;
  lastMoveRttMs: number | null;
  lastRealtimeDeliveryMs: number | null;
  stockfishState: StockfishWorkerState;
  connectionState: string;
  renderFramesTotal: number;
  updatedAtMs: number;
}

export interface AdaptiveTierConfig {
  tier: ResolvedGraphicsTier;
  maxDpr: number;
  shadowMapSize: number; // 0 disables dynamic shadow map pass
  shadowsEnabled: boolean;
  maxLights: 'minimal' | 'balanced' | 'full';
  textureSize: 128 | 256 | 512;
  pieceDetail: 'low' | 'medium' | 'high';
  particleScale: number; // 0 = off, 0.35 = light, 0.7 = balanced, 1.0 = full
  enableIdleParticleTickInGame: boolean;
  enableClearcoat: boolean;
  enableTransmission: boolean;
}

export const TIER_CONFIGS: Record<ResolvedGraphicsTier, AdaptiveTierConfig> = {
  low: {
    tier: 'low',
    maxDpr: 1.0,
    shadowMapSize: 0,
    shadowsEnabled: false,
    maxLights: 'minimal',
    textureSize: 128,
    pieceDetail: 'low',
    particleScale: 0,
    enableIdleParticleTickInGame: false,
    enableClearcoat: false,
    enableTransmission: false,
  },
  medium: {
    tier: 'medium',
    maxDpr: 1.25,
    shadowMapSize: 512,
    shadowsEnabled: true,
    maxLights: 'balanced',
    textureSize: 256,
    pieceDetail: 'medium',
    particleScale: 0.35,
    enableIdleParticleTickInGame: false,
    enableClearcoat: false,
    enableTransmission: false,
  },
  high: {
    tier: 'high',
    maxDpr: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    maxLights: 'full',
    textureSize: 256,
    pieceDetail: 'high',
    particleScale: 0.7,
    enableIdleParticleTickInGame: true,
    enableClearcoat: true,
    enableTransmission: false,
  },
  ultra: {
    tier: 'ultra',
    maxDpr: 2.0,
    shadowMapSize: 1536,
    shadowsEnabled: true,
    maxLights: 'full',
    textureSize: 512,
    pieceDetail: 'high',
    particleScale: 1.0,
    enableIdleParticleTickInGame: true,
    enableClearcoat: true,
    enableTransmission: true,
  },
};

export function normalizeGraphicsPreset(
  preset: GraphicsQuality | string | null | undefined
): GraphicsQuality {
  if (preset === 'low' || preset === 'medium' || preset === 'high' || preset === 'ultra') {
    return preset;
  }
  if (preset === 'cinematic') return 'ultra';
  return 'auto';
}

export function detectInitialAutoTier(options?: {
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  devicePixelRatio?: number;
  isMobileViewport?: boolean;
  isSoftwareGl?: boolean;
}): ResolvedGraphicsTier {
  const isSoftwareGl = options?.isSoftwareGl ?? false;
  if (isSoftwareGl) return 'low';

  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as {
    deviceMemory?: number;
    hardwareConcurrency?: number;
  }) : undefined;
  const mem = options?.deviceMemoryGb ?? nav?.deviceMemory;
  const cores = options?.hardwareConcurrency ?? nav?.hardwareConcurrency ?? 4;
  const mobile =
    options?.isMobileViewport ??
    (typeof window !== 'undefined' ? window.innerWidth < 820 : false);

  if ((mem !== undefined && mem <= 2) || cores <= 2) {
    return 'low';
  }
  if (mobile || (mem !== undefined && mem <= 4) || cores <= 4) {
    return 'medium';
  }
  return 'high';
}

export function resolveGraphicsTier(
  preset: GraphicsQuality | string | null | undefined,
  autoResolvedTier: ResolvedGraphicsTier = 'high',
  isSoftwareGl = false
): ResolvedGraphicsTier {
  const normalized = normalizeGraphicsPreset(preset);
  if (normalized === 'auto') {
    return isSoftwareGl ? 'low' : autoResolvedTier;
  }
  if (normalized === 'cinematic') return 'ultra';
  return normalized;
}

export function getAnimationPresetFromSpeed(speed: number): AnimationPreset {
  if (speed <= 0 || speed >= 9) return 'instant';
  if (speed >= 1.35) return 'fast';
  if (speed >= 0.85) return 'standard';
  return 'cinematic';
}

export function getSpeedFromAnimationPreset(preset: AnimationPreset): number {
  switch (preset) {
    case 'instant':
      return 0;
    case 'fast':
      return 1.5;
    case 'standard':
      return 1.0;
    case 'cinematic':
      return 0.65;
  }
}

export function computeMoveAnimationDurationSec(
  animationSpeed: number,
  reducedMotion: boolean,
  kind: 'normal' | 'capture' | 'castle' = 'normal'
): number {
  if (reducedMotion || animationSpeed <= 0) return 0;
  // Fast default (speed ~1.5): ~0.145s normal, ~0.18s capture, ~0.20s castling
  const base = kind === 'castle' ? 0.30 : kind === 'capture' ? 0.27 : 0.22;
  const clampedSpeed = Math.max(0.4, Math.min(3.0, animationSpeed));
  return Math.max(0.06, Math.min(0.45, base / clampedSpeed));
}

// Hysteresis controller for Auto Performance mode
export class AdaptiveQualityController {
  private tier: ResolvedGraphicsTier;
  private lastSwitchAtMs = 0;
  private slowStreak = 0;
  private fastStreak = 0;
  private readonly cooldownMs: number;

  constructor(initialTier: ResolvedGraphicsTier = 'high', cooldownMs = 6000) {
    this.tier = initialTier;
    this.cooldownMs = cooldownMs;
  }

  getCurrentTier(): ResolvedGraphicsTier {
    return this.tier;
  }

  setTier(tier: ResolvedGraphicsTier, nowMs = Date.now()): void {
    this.tier = tier;
    this.lastSwitchAtMs = nowMs;
    this.slowStreak = 0;
    this.fastStreak = 0;
  }

  evaluateSample(
    frameTimeP95Ms: number,
    sampleCount: number,
    nowMs = Date.now(),
    isSoftwareGl = false
  ): ResolvedGraphicsTier | null {
    if (isSoftwareGl) {
      if (this.tier !== 'low') {
        this.setTier('low', nowMs);
        return 'low';
      }
      return null;
    }
    if (sampleCount < 16) return null;
    if (nowMs - this.lastSwitchAtMs < this.cooldownMs) return null;

    if (frameTimeP95Ms > 28) {
      this.slowStreak += 1;
      this.fastStreak = 0;
      if (this.slowStreak >= 2) {
        const order: ResolvedGraphicsTier[] = ['low', 'medium', 'high', 'ultra'];
        const idx = order.indexOf(this.tier);
        if (idx > 0) {
          const next = order[idx - 1];
          this.setTier(next, nowMs);
          return next;
        }
      }
    } else if (frameTimeP95Ms > 0 && frameTimeP95Ms < 14) {
      this.fastStreak += 1;
      this.slowStreak = 0;
      if (this.fastStreak >= 4) {
        const order: ResolvedGraphicsTier[] = ['low', 'medium', 'high']; // Auto never climbs past 'high' spontaneously
        const idx = order.indexOf(this.tier);
        if (idx >= 0 && idx < order.length - 1) {
          const next = order[idx + 1];
          this.setTier(next, nowMs);
          return next;
        }
      }
    } else {
      this.slowStreak = 0;
      this.fastStreak = 0;
    }
    return null;
  }
}

export interface LocalPerformancePrefs {
  graphicsQuality?: GraphicsQuality;
  animationSpeed?: number;
  showPerformanceHud?: boolean;
  showPerformanceDiagnostics?: boolean;
}

const LOCAL_PERF_PREFS_KEY = 'rc_v9_perf_prefs';

export function loadLocalPerformancePrefs(): LocalPerformancePrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_PERF_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as LocalPerformancePrefs;
    return typeof parsed === 'object' && parsed ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalPerformancePrefs(prefs: LocalPerformancePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = loadLocalPerformancePrefs();
    window.localStorage.setItem(LOCAL_PERF_PREFS_KEY, JSON.stringify({ ...prev, ...prefs }));
  } catch {
    // Ignore storage quota errors
  }
}

// Lightweight singleton performance monitor (zero continuous polling)
class PerfMonitorStore {
  private snapshot: PerformanceSnapshot = {
    fps: 0,
    avgFps: 0,
    frameTimeMs: 0,
    frameTimeP95Ms: 0,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    activePreset: 'auto',
    resolvedTier: 'high',
    dpr: 1,
    jsHeapMb: null,
    lastApiRttMs: null,
    lastMoveRttMs: null,
    lastRealtimeDeliveryMs: null,
    stockfishState: 'idle',
    connectionState: 'idle',
    renderFramesTotal: 0,
    updatedAtMs: 0,
  };

  private frameTimes: number[] = [];
  private listeners = new Set<() => void>();
  private lastNotifyMs = 0;

  getSnapshot(): PerformanceSnapshot {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastNotifyMs < 400) return;
    this.lastNotifyMs = now;
    for (const cb of this.listeners) cb();
  }

  recordFrame(
    deltaMs: number,
    rendererInfo: {
      calls: number;
      triangles: number;
      geometries: number;
      textures: number;
      dpr: number;
    },
    preset: GraphicsQuality,
    tier: ResolvedGraphicsTier
  ): { p95Ms: number; sampleCount: number } {
    const clampedMs = Math.max(0.5, Math.min(250, deltaMs));
    this.frameTimes.push(clampedMs);
    if (this.frameTimes.length > 60) {
      this.frameTimes.shift();
    }

    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    const p95Ms = sorted[p95Idx] ?? clampedMs;
    const avgMs =
      this.frameTimes.reduce((acc, v) => acc + v, 0) / Math.max(1, this.frameTimes.length);

    let jsHeapMb: number | null = null;
    if (typeof performance !== 'undefined') {
      const memPerf = performance as unknown as {
        memory?: { usedJSHeapSize?: number };
      };
      if (memPerf.memory?.usedJSHeapSize) {
        jsHeapMb = Math.round((memPerf.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
      }
    }

    this.snapshot = {
      ...this.snapshot,
      fps: Math.round(1000 / clampedMs),
      avgFps: Math.round(1000 / avgMs),
      frameTimeMs: Math.round(clampedMs * 10) / 10,
      frameTimeP95Ms: Math.round(p95Ms * 10) / 10,
      drawCalls: rendererInfo.calls,
      triangles: rendererInfo.triangles,
      geometries: rendererInfo.geometries,
      textures: rendererInfo.textures,
      dpr: Math.round(rendererInfo.dpr * 100) / 100,
      activePreset: preset,
      resolvedTier: tier,
      jsHeapMb,
      renderFramesTotal: this.snapshot.renderFramesTotal + 1,
      updatedAtMs: Date.now(),
    };

    if (this.listeners.size > 0) {
      this.emit(false);
    }

    return { p95Ms, sampleCount: this.frameTimes.length };
  }

  recordApiRtt(ms: number): void {
    this.snapshot = { ...this.snapshot, lastApiRttMs: Math.round(ms), updatedAtMs: Date.now() };
    if (this.listeners.size > 0) this.emit(true);
  }

  recordMoveRtt(ms: number): void {
    this.snapshot = { ...this.snapshot, lastMoveRttMs: Math.round(ms), updatedAtMs: Date.now() };
    if (this.listeners.size > 0) this.emit(true);
  }

  recordRealtimeDelivery(ms: number): void {
    this.snapshot = {
      ...this.snapshot,
      lastRealtimeDeliveryMs: Math.max(0, Math.round(ms)),
      updatedAtMs: Date.now(),
    };
    if (this.listeners.size > 0) this.emit(true);
  }

  setStockfishState(stockfishState: StockfishWorkerState): void {
    if (this.snapshot.stockfishState === stockfishState) return;
    this.snapshot = { ...this.snapshot, stockfishState, updatedAtMs: Date.now() };
    if (this.listeners.size > 0) this.emit(true);
  }

  setConnectionState(connectionState: string): void {
    if (this.snapshot.connectionState === connectionState) return;
    this.snapshot = { ...this.snapshot, connectionState, updatedAtMs: Date.now() };
    if (this.listeners.size > 0) this.emit(true);
  }

  setGraphicsState(preset: GraphicsQuality, tier: ResolvedGraphicsTier): void {
    this.snapshot = {
      ...this.snapshot,
      activePreset: preset,
      resolvedTier: tier,
      updatedAtMs: Date.now(),
    };
    if (this.listeners.size > 0) this.emit(true);
  }
}

export const perfMonitor = new PerfMonitorStore();

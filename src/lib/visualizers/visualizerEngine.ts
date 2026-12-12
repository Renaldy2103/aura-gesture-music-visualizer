import * as THREE from 'three';
import {
  QUALITY_PRESET_CONFIG,
  type ActiveLyricSnapshot,
  type AppError,
  type AuraSettings,
  type LyricModeId,
  type LyricsDisplayMode,
  type ResolvedLyricPosition,
  type VisualizerFrameState,
} from '../../types/aura';
import { clamp, expSmooth } from '../gesture/math';
import { Lyric3DHologram } from './lyricHologram3d';
import { COLOR_PALETTES } from './palettes';
import type { ColorPalette } from './types';

export interface VisualizerEngineTelemetry {
  renderFps: number;
  frameTimeMs: number;
}

export function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    return gl !== null;
  } catch {
    return false;
  }
}

export function createWebGLError(detail?: string): AppError {
  return {
    source: 'webgl',
    code: 'WEBGL_UNAVAILABLE',
    title: 'WebGL Renderer Unavailable',
    message:
      detail ||
      'This browser or device could not initialize a WebGL rendering context.',
    recovery:
      'Enable hardware acceleration in your browser settings, update GPU drivers, or switch to Chrome/Edge.',
  };
}

/**
 * Ultra-lightweight transparent Three.js WebGL engine dedicated solely to
 * 3D Kinetic Lyrics behind the user's Face Cam (< 100 triangles, < 0.3ms GPU time).
 */
export class VisualizerEngine {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly lyricHologram: Lyric3DHologram;
  private readonly resizeObserver: ResizeObserver;

  private palette: ColorPalette;
  private maxDpr: number;
  private disposed = false;

  // Real FPS / frame-time measurement
  private frameTimestamps: number[] = [];
  private smoothedFrameMs = 16.6;
  private telemetry: VisualizerEngineTelemetry = {
    renderFps: 0,
    frameTimeMs: 16.6,
  };

  private readonly onContextLost: (e: Event) => void;

  constructor(
    container: HTMLElement,
    initialMode: LyricModeId,
    initialPosition: ResolvedLyricPosition,
    settings: AuraSettings,
    onFatalError?: (err: AppError) => void,
  ) {
    if (!detectWebGLSupport()) {
      throw createWebGLError();
    }

    this.container = container;
    this.palette = COLOR_PALETTES[settings.colorTheme];

    const qualityCfg = QUALITY_PRESET_CONFIG[settings.quality];
    this.maxDpr = qualityCfg.maxDpr;

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: qualityCfg.antialias,
        alpha: true,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      throw createWebGLError(
        err instanceof Error ? err.message : 'WebGLRenderer initialization failed.',
      );
    }

    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxDpr));

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    this.renderer.setSize(width, height, false);

    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const aspect = width / height;
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.1, 40);
    this.camera.position.set(0, 0, 5.8);

    this.lyricHologram = new Lyric3DHologram(this.palette);
    this.lyricHologram.setAspect(aspect);
    this.lyricHologram.setPresentation(initialMode, initialPosition, false);
    this.scene.add(this.lyricHologram.group);

    this.resizeObserver = new ResizeObserver(() => {
      this.handleResize();
    });
    this.resizeObserver.observe(this.container);

    this.onContextLost = (event: Event) => {
      event.preventDefault();
      onFatalError?.(
        createWebGLError(
          'WebGL context was lost by the GPU driver. Reload or switch to Eco/Fast quality.',
        ),
      );
    };
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.onContextLost,
    );
  }

  public setLyricPresentation(
    mode: LyricModeId,
    position: ResolvedLyricPosition,
    triggerPreview = false,
  ): void {
    if (this.disposed) return;
    this.lyricHologram.setPresentation(mode, position, triggerPreview);
  }

  public applySettings(settings: AuraSettings): void {
    if (this.disposed) return;

    const nextPalette = COLOR_PALETTES[settings.colorTheme];
    if (nextPalette.id !== this.palette.id) {
      this.palette = nextPalette;
      this.lyricHologram.setPalette(nextPalette);
    }

    const qualityCfg = QUALITY_PRESET_CONFIG[settings.quality];
    if (qualityCfg.maxDpr !== this.maxDpr) {
      this.maxDpr = qualityCfg.maxDpr;
      this.renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, this.maxDpr),
      );
      this.handleResize();
    }
  }

  public setLyricSnapshot(
    snapshot: ActiveLyricSnapshot,
    displayMode: LyricsDisplayMode,
    nowMs: number,
  ): void {
    if (this.disposed) return;
    this.lyricHologram.setLyricState(snapshot, displayMode, nowMs);
  }

  public render(frame: VisualizerFrameState, nowMs: number): void {
    if (this.disposed) return;

    const dt = clamp(frame.deltaSec, 0, 0.1);

    // Subtle camera breathing & hand parallax
    const targetCamX = frame.directionalOffset.x * 0.25;
    const targetCamY = frame.directionalOffset.y * 0.18;
    const targetCamZ = 5.8 - frame.bass * 0.16;
    this.camera.position.x = expSmooth(this.camera.position.x, targetCamX, 5, dt);
    this.camera.position.y = expSmooth(this.camera.position.y, targetCamY, 5, dt);
    this.camera.position.z = expSmooth(this.camera.position.z, targetCamZ, 5, dt);
    this.camera.lookAt(0, 0, 0);

    this.lyricHologram.update(frame);
    this.renderer.render(this.scene, this.camera);

    // Measure actual render FPS over rolling 1-second window
    this.frameTimestamps.push(nowMs);
    while (
      this.frameTimestamps.length > 0 &&
      nowMs - this.frameTimestamps[0]! > 1000
    ) {
      this.frameTimestamps.shift();
    }
    this.smoothedFrameMs = expSmooth(
      this.smoothedFrameMs,
      Math.max(1, dt * 1000),
      6,
      dt,
    );
    this.telemetry.renderFps = this.frameTimestamps.length;
    this.telemetry.frameTimeMs = this.smoothedFrameMs;
  }

  public getTelemetry(): VisualizerEngineTelemetry {
    return this.telemetry;
  }

  public handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.lyricHologram.setAspect(aspect);
    this.renderer.setSize(width, height, false);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener(
      'webglcontextlost',
      this.onContextLost,
    );

    this.scene.remove(this.lyricHologram.group);
    this.lyricHologram.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

import * as THREE from 'three';
import type {
  ActiveLyricSnapshot,
  LyricModeId,
  LyricsDisplayMode,
  ResolvedLyricPosition,
  VisualizerFrameState,
} from '../../types/aura';
import { clamp, expSmooth } from '../gesture/math';
import { computePlacementTransform } from '../lyrics/lyricStagePlanner';
import type { ColorPalette } from './types';

// Crisp yet lightweight texture resolution (zero per-frame uploads unless line/mode changes)
const CANVAS_WIDTH = 1024;
const CANVAS_HEIGHT = 340;
const PLANE_WIDTH = 5.6;
const PLANE_HEIGHT = 1.86;

/**
 * High-FPS 3D Kinetic Lyrics renderer with 6 distinct visual modes,
 * smooth 3D spatial glide across Top / Center / Bottom / Left / Right positions,
 * and audio + hand-gesture responsiveness.
 */
export class Lyric3DHologram {
  public readonly group = new THREE.Group();

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;

  private readonly curvedGeo: THREE.PlaneGeometry;
  private readonly flatGeo: THREE.PlaneGeometry;
  private readonly planeMat: THREE.MeshBasicMaterial;
  private readonly mainMesh: THREE.Mesh;

  // Lightweight Z-depth echo layers (reusing exact same CanvasTexture — used by `echo-stack` mode)
  private readonly echoMatA: THREE.MeshBasicMaterial;
  private readonly echoMatB: THREE.MeshBasicMaterial;
  private readonly echoMeshA: THREE.Mesh;
  private readonly echoMeshB: THREE.Mesh;

  // Thin 3D glowing progress bar
  private readonly progressBgGeo: THREE.PlaneGeometry;
  private readonly progressBgMat: THREE.MeshBasicMaterial;
  private readonly progressBgMesh: THREE.Mesh;
  private readonly progressFillGeo: THREE.PlaneGeometry;
  private readonly progressFillMat: THREE.MeshBasicMaterial;
  private readonly progressFillMesh: THREE.Mesh;

  private palette: ColorPalette;
  private mode: LyricModeId = 'cinema-arc';
  private position: ResolvedLyricPosition = 'top';
  private aspect = 1.5;

  private enabled = false;
  private previewUntilMs = 0;
  private lastKey = '';
  private lineProgress = 0;
  private transitionProgress = 1;
  private visibleOpacity = 0;

  private readonly primaryColor = new THREE.Color();
  private readonly secondaryColor = new THREE.Color();

  constructor(palette: ColorPalette) {
    this.palette = palette;
    this.primaryColor.set(palette.primary);
    this.secondaryColor.set(palette.secondary);

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_WIDTH;
    this.canvas.height = CANVAS_HEIGHT;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    // Gentle curved cinema arc (16 segments — ultra lightweight!)
    this.curvedGeo = new THREE.PlaneGeometry(PLANE_WIDTH, PLANE_HEIGHT, 16, 1);
    const pos = this.curvedGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const normX = x / (PLANE_WIDTH * 0.5);
      pos.setZ(i, normX * normX * 0.42);
    }
    pos.needsUpdate = true;

    // Crisp flat plane for editorial/side-rail/ribbon modes (2 triangles!)
    this.flatGeo = new THREE.PlaneGeometry(PLANE_WIDTH, PLANE_HEIGHT, 1, 1);

    this.planeMat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });

    this.mainMesh = new THREE.Mesh(this.curvedGeo, this.planeMat);
    this.mainMesh.renderOrder = 20;
    this.group.add(this.mainMesh);

    // 3D Echo Depth ghost planes (zero extra texture memory!)
    this.echoMatA = new THREE.MeshBasicMaterial({
      map: this.texture,
      color: this.primaryColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    this.echoMatB = new THREE.MeshBasicMaterial({
      map: this.texture,
      color: this.secondaryColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });

    this.echoMeshA = new THREE.Mesh(this.flatGeo, this.echoMatA);
    this.echoMeshB = new THREE.Mesh(this.flatGeo, this.echoMatB);
    this.echoMeshA.renderOrder = 18;
    this.echoMeshB.renderOrder = 17;
    this.echoMeshA.visible = false;
    this.echoMeshB.visible = false;
    this.group.add(this.echoMeshB, this.echoMeshA);

    // Thin progress bar
    const barWidth = 2.8;
    const barHeight = 0.022;
    this.progressBgGeo = new THREE.PlaneGeometry(barWidth, barHeight);
    this.progressBgMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
    });
    this.progressBgMesh = new THREE.Mesh(this.progressBgGeo, this.progressBgMat);
    this.progressBgMesh.position.set(0, -0.74, 0.04);
    this.progressBgMesh.renderOrder = 21;

    this.progressFillGeo = new THREE.PlaneGeometry(barWidth, barHeight);
    this.progressFillGeo.translate(barWidth * 0.5, 0, 0);
    this.progressFillMat = new THREE.MeshBasicMaterial({
      color: this.primaryColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.progressFillMesh = new THREE.Mesh(
      this.progressFillGeo,
      this.progressFillMat,
    );
    this.progressFillMesh.position.set(-barWidth * 0.5, -0.74, 0.05);
    this.progressFillMesh.scale.x = 0.001;
    this.progressFillMesh.renderOrder = 22;

    this.group.add(this.progressBgMesh, this.progressFillMesh);
    this.group.visible = false;
  }

  public setAspect(aspect: number): void {
    if (Number.isFinite(aspect) && aspect > 0.3) {
      this.aspect = aspect;
    }
  }

  public setPalette(palette: ColorPalette): void {
    if (this.palette.id === palette.id) return;
    this.palette = palette;
    this.primaryColor.set(palette.primary);
    this.secondaryColor.set(palette.secondary);
    this.echoMatA.color.copy(this.primaryColor);
    this.echoMatB.color.copy(this.secondaryColor);
    this.progressFillMat.color.copy(this.primaryColor);
    this.lastKey = '';
  }

  public setPresentation(
    mode: LyricModeId,
    position: ResolvedLyricPosition,
    triggerPreview = false,
  ): void {
    const changed = this.mode !== mode || this.position !== position;
    this.mode = mode;
    this.position = position;

    // Curved arc for cinema-arc; crisp flat geometry for side/kinetic/echo/ribbon/minimal
    const useCurved = mode === 'cinema-arc' && position !== 'left' && position !== 'right';
    this.mainMesh.geometry = useCurved ? this.curvedGeo : this.flatGeo;

    if (changed) {
      this.lastKey = '';
      this.transitionProgress = 0;
    }
    if (triggerPreview) {
      this.previewUntilMs = performance.now() + 3200;
    }
  }

  public setLyricState(
    snapshot: ActiveLyricSnapshot,
    displayMode: LyricsDisplayMode,
    nowMs = performance.now(),
  ): void {
    const allowedBySetting = displayMode === 'both' || displayMode === '3d';
    const hasRealLine =
      snapshot.hasLyrics && Boolean(snapshot.activeText || snapshot.nextText);
    const showPreview = !hasRealLine && nowMs < this.previewUntilMs;

    this.enabled = allowedBySetting && (hasRealLine || showPreview);
    this.lineProgress = hasRealLine ? clamp(snapshot.lineProgress, 0, 1) : 0.65;

    if (!this.enabled) return;

    const effectiveSnap: ActiveLyricSnapshot = hasRealLine
      ? snapshot
      : {
          hasLyrics: true,
          isSynced: true,
          activeIndex: 0,
          prevText: 'AURA 3D LYRIC STAGE',
          activeText: 'Muat lagu atau klik Lyrics',
          nextText: 'Posisi & Mode 3D siap diacak',
          lineProgress: 0.65,
        };

    const align = computePlacementTransform(
      this.position,
      this.aspect,
      this.mode,
    ).textAlign;

    const key = `${this.palette.id}|${this.mode}|${align}|${effectiveSnap.prevText ?? ''}|${effectiveSnap.activeText ?? ''}|${effectiveSnap.nextText ?? ''}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.transitionProgress = 0;
      this.redrawCanvas(effectiveSnap, align, showPreview);
    }
  }

  private redrawCanvas(
    snapshot: ActiveLyricSnapshot,
    align: 'left' | 'center' | 'right',
    isPreview: boolean,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const padX = this.mode === 'vertical-rail' ? 92 : 64;
    const anchorX =
      align === 'left'
        ? padX
        : align === 'right'
          ? CANVAS_WIDTH - padX
          : CANVAS_WIDTH * 0.5;
    const maxTextWidth = CANVAS_WIDTH - padX * 2;

    ctx.textAlign = align;
    ctx.textBaseline = 'middle';

    // Mode-specific decorative backdrops (cheap 2D vector accents — drawn once per line!)
    if (this.mode === 'vertical-rail') {
      const barX =
        align === 'right' ? CANVAS_WIDTH - padX + 24 : padX - 28;
      const grad = ctx.createLinearGradient(0, 56, 0, CANVAS_HEIGHT - 56);
      grad.addColorStop(0, this.palette.primary);
      grad.addColorStop(1, this.palette.secondary);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(barX, 58, 7, CANVAS_HEIGHT - 116);
      ctx.restore();
    } else if (this.mode === 'neon-ribbon') {
      const grad = ctx.createLinearGradient(60, 0, CANVAS_WIDTH - 60, 0);
      grad.addColorStop(0, 'rgba(4, 7, 17, 0.0)');
      grad.addColorStop(0.15, 'rgba(6, 12, 28, 0.68)');
      grad.addColorStop(0.85, 'rgba(6, 12, 28, 0.68)');
      grad.addColorStop(1, 'rgba(4, 7, 17, 0.0)');
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(40, 102, CANVAS_WIDTH - 80, 136);
      ctx.fillStyle = this.palette.primary;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(120, 102, CANVAS_WIDTH - 240, 3);
      ctx.fillStyle = this.palette.secondary;
      ctx.fillRect(120, 236, CANVAS_WIDTH - 240, 3);
      ctx.restore();
    }

    const rawActive =
      snapshot.activeText ?? (snapshot.nextText ? `♪ ${snapshot.nextText}` : '');
    const displayActive =
      this.mode === 'neon-ribbon' || this.mode === 'kinetic-pop'
        ? rawActive.toUpperCase()
        : rawActive;

    // Previous line (hidden in neon-ribbon to keep bold banner uncluttered)
    if (snapshot.prevText && this.mode !== 'neon-ribbon') {
      ctx.save();
      ctx.font =
        this.mode === 'minimal-editorial'
          ? 'italic 400 22px Georgia, "Times New Roman", serif'
          : '600 22px Inter, "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = isPreview
        ? 'rgba(148, 163, 184, 0.45)'
        : 'rgba(203, 213, 225, 0.36)';
      ctx.fillText(
        this.truncateLine(ctx, snapshot.prevText, maxTextWidth),
        anchorX,
        62,
      );
      ctx.restore();
    }

    // Active Main Lyric Line styled per 3D Mode
    if (displayActive) {
      ctx.save();
      const len = displayActive.length;
      let fontSpec: string;
      let baseSize: number;

      if (this.mode === 'kinetic-pop') {
        baseSize = len > 38 ? 50 : len > 24 ? 62 : 74;
        fontSpec = `900 ${baseSize}px Inter, "Segoe UI", system-ui, sans-serif`;
      } else if (this.mode === 'minimal-editorial') {
        baseSize = len > 40 ? 40 : 50;
        fontSpec = `italic 500 ${baseSize}px Georgia, "Times New Roman", serif`;
      } else if (this.mode === 'neon-ribbon') {
        baseSize = len > 36 ? 44 : 56;
        fontSpec = `800 ${baseSize}px Inter, "Segoe UI", system-ui, sans-serif`;
      } else if (this.mode === 'vertical-rail') {
        baseSize = len > 34 ? 42 : 54;
        fontSpec = `700 ${baseSize}px Inter, "Segoe UI", system-ui, sans-serif`;
      } else {
        baseSize = len > 40 ? 48 : len > 26 ? 58 : 68;
        fontSpec = `800 ${baseSize}px Inter, "Segoe UI", system-ui, sans-serif`;
      }

      ctx.font = fontSpec;
      const wrapped = this.wrapText(ctx, displayActive, maxTextWidth, 2);
      const lineGap = baseSize * 1.16;
      const centerY = 170;
      const startY =
        wrapped.length === 1 ? centerY : centerY - lineGap * 0.46;

      // Primary glowing halo
      ctx.shadowColor = this.palette.primary;
      ctx.shadowBlur = this.mode === 'minimal-editorial' ? 14 : 28;
      ctx.fillStyle = this.palette.primary;
      wrapped.forEach((line, i) => {
        ctx.fillText(line, anchorX, startY + i * lineGap);
      });

      // Crisp white foreground typography
      ctx.shadowColor = this.palette.secondary;
      ctx.shadowBlur = this.mode === 'minimal-editorial' ? 6 : 12;
      ctx.fillStyle = isPreview ? 'rgba(241, 245, 249, 0.85)' : '#ffffff';
      wrapped.forEach((line, i) => {
        ctx.fillText(line, anchorX, startY + i * lineGap);
      });
      ctx.restore();
    }

    // Upcoming next line
    if (snapshot.activeText && snapshot.nextText) {
      ctx.save();
      ctx.font =
        this.mode === 'minimal-editorial'
          ? '400 22px Georgia, "Times New Roman", serif'
          : '600 24px Inter, "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(186, 230, 253, 0.46)';
      ctx.fillText(
        this.truncateLine(ctx, snapshot.nextText, maxTextWidth),
        anchorX,
        280,
      );
      ctx.restore();
    }

    this.texture.needsUpdate = true;
  }

  private truncateLine(
    ctx: CanvasRenderingContext2D,
    text: string,
    maxWidth: number,
  ): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let trimmed = text;
    while (trimmed.length > 4 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    return `${trimmed}…`;
  }

  private wrapText(
    ctx: CanvasRenderingContext2D,
    text: string,
    maxWidth: number,
    maxLines: number,
  ): string[] {
    if (ctx.measureText(text).width <= maxWidth) return [text];
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length === maxLines - 1) break;
      }
    }

    const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
    const remaining = words.slice(usedWords).join(' ');
    if (remaining) {
      lines.push(this.truncateLine(ctx, remaining, maxWidth));
    } else if (current && lines.length < maxLines) {
      lines.push(this.truncateLine(ctx, current, maxWidth));
    }

    return lines.slice(0, maxLines);
  }

  public update(frame: VisualizerFrameState): void {
    const dt = frame.deltaSec;
    const t = frame.elapsedSec;

    const targetOpacity = this.enabled ? 1 : 0;
    this.visibleOpacity = expSmooth(this.visibleOpacity, targetOpacity, 10, dt);

    if (this.visibleOpacity < 0.01 && !this.enabled) {
      this.group.visible = false;
      return;
    }

    this.group.visible = true;

    if (this.transitionProgress < 1) {
      const dur = this.mode === 'kinetic-pop' ? 0.32 : 0.26;
      this.transitionProgress = Math.min(1, this.transitionProgress + dt / dur);
    }
    const easedEnter = 1 - Math.pow(1 - this.transitionProgress, 3);

    // Elastic pop bounce for `kinetic-pop`, smooth glide for other modes
    const kineticOvershoot =
      this.mode === 'kinetic-pop'
        ? 1 + Math.sin(this.transitionProgress * Math.PI) * 0.16
        : 0.94 + 0.06 * easedEnter;

    const placement = computePlacementTransform(
      this.position,
      this.aspect,
      this.mode,
    );

    const floatAmp = this.mode === 'minimal-editorial' ? 0.035 : 0.06;
    const floatY = Math.sin(t * 1.5) * floatAmp;
    const slideY = (1 - easedEnter) * -0.2;

    // Smoothly glide across 3D space when moving between Top / Center / Bottom / Left / Right / Random!
    const targetX = placement.x + frame.directionalOffset.x * 0.36;
    const targetY =
      placement.y + floatY + slideY + frame.directionalOffset.y * 0.22;
    const targetZ =
      placement.z + frame.spreadFactor * 0.38 - frame.gatherFactor * 0.28;

    this.group.position.x = expSmooth(this.group.position.x, targetX, 7, dt);
    this.group.position.y = expSmooth(this.group.position.y, targetY, 7.5, dt);
    this.group.position.z = expSmooth(this.group.position.z, targetZ, 7, dt);

    const kineticTiltZ =
      this.mode === 'kinetic-pop'
        ? Math.sin(t * 3.4) * (0.02 + frame.bass * 0.07)
        : 0;

    const targetRotY =
      placement.rotY -
      frame.directionalOffset.x * 0.24 +
      Math.sin(t * 0.7) * 0.04;
    const targetRotX = placement.rotX + frame.directionalOffset.y * 0.14;
    const targetRotZ = placement.rotZ + kineticTiltZ;

    this.group.rotation.y = expSmooth(this.group.rotation.y, targetRotY, 6, dt);
    this.group.rotation.x = expSmooth(this.group.rotation.x, targetRotX, 6, dt);
    this.group.rotation.z = expSmooth(this.group.rotation.z, targetRotZ, 6, dt);

    // Scale responds smoothly to bass, energy pulse, pinch, spread, and gather
    const bassScaleBoost =
      this.mode === 'kinetic-pop'
        ? frame.bass * 0.14 + frame.energyPulse * 0.1
        : frame.bass * 0.065 + frame.energyPulse * 0.05;

    const gestureScale =
      (0.84 + frame.pinchIntensity * 0.34) *
      (1 + frame.spreadFactor * 0.14 - frame.gatherFactor * 0.16);

    const finalScale = clamp(
      placement.scale * (1 + bassScaleBoost) * gestureScale * kineticOvershoot,
      0.58,
      1.45,
    );
    this.group.scale.setScalar(
      expSmooth(this.group.scale.x || finalScale, finalScale, 10, dt),
    );

    const combinedAlpha = this.visibleOpacity * (0.22 + 0.78 * easedEnter);
    this.planeMat.opacity = clamp(
      combinedAlpha * (0.9 + frame.volume * 0.1),
      0,
      1,
    );

    // Animate 3D Echo Depth ghost planes when `echo-stack` mode is active
    const isEcho = this.mode === 'echo-stack';
    this.echoMeshA.visible = isEcho;
    this.echoMeshB.visible = isEcho;
    if (isEcho) {
      const depthSpread = 0.34 + frame.bass * 0.42 + frame.spreadFactor * 0.55;
      this.echoMeshA.position.set(
        -frame.directionalOffset.x * 0.14,
        0.04,
        -depthSpread,
      );
      this.echoMeshB.position.set(
        -frame.directionalOffset.x * 0.28,
        0.08,
        -depthSpread * 2,
      );
      this.echoMeshA.scale.setScalar(1.03 + frame.bass * 0.05);
      this.echoMeshB.scale.setScalar(1.07 + frame.bass * 0.1);
      this.echoMatA.opacity = clamp(combinedAlpha * 0.42, 0, 0.55);
      this.echoMatB.opacity = clamp(combinedAlpha * 0.22, 0, 0.32);
    }

    // Progress bar visibility (minimal-editorial hides track for ultra-clean look)
    const showBar = this.mode !== 'minimal-editorial';
    this.progressBgMesh.visible = showBar;
    this.progressFillMesh.visible = showBar;
    if (showBar) {
      this.progressBgMat.opacity = clamp(this.visibleOpacity * 0.2, 0, 0.28);
      this.progressFillMat.opacity = clamp(
        this.visibleOpacity * (0.65 + frame.volume * 0.35),
        0,
        1,
      );
      this.progressFillMesh.scale.x = Math.max(0.001, this.lineProgress);
    }
  }

  public dispose(): void {
    this.curvedGeo.dispose();
    this.flatGeo.dispose();
    this.planeMat.dispose();
    this.echoMatA.dispose();
    this.echoMatB.dispose();
    this.texture.dispose();
    this.progressBgGeo.dispose();
    this.progressBgMat.dispose();
    this.progressFillGeo.dispose();
    this.progressFillMat.dispose();
  }
}

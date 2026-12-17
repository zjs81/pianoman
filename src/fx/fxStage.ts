import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { noteBus, type NoteEvent } from '../midi/noteBus';
import { pitchHue } from '../music/pitch';
import { getSettings } from '../state/settings';

/**
 * WebGL effects layer drawn over the page (pointer-events: none):
 *  - glowing light columns that rise from held keys
 *  - spark bursts on every note, coloured by pitch
 *  - a slow star field that brightens as you play
 */

interface Particle { s: Sprite; vx: number; vy: number; life: number; max: number; size: number; gravity: number }
interface Trail { note: number; x: number; w: number; top: number; bottom: number; origin: number; held: boolean; color: number; vel: number }
interface Star { s: Sprite; base: number; phase: number; speed: number }
interface Flash { s: Sprite; life: number; max: number }
interface Ring { g: Graphics; x: number; y: number; color: number; life: number; max: number; r0: number; r1: number }

/** The live effects layer, so game screens can trigger bursts. */
export let activeFx: FxStage | null = null;

const RISE_SPEED = 170; // px/s

export function hslToHex(h: number, s: number, l: number): number {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
}

function glowTexture(size = 64): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return Texture.from(c);
}

export class FxStage {
  private app = new Application();
  private glow!: Texture;
  private starLayer = new Container();
  private trailGfx = new Graphics();
  private sparkLayer = new Container();
  private particles: Particle[] = [];
  private trails: Trail[] = [];
  private stars: Star[] = [];
  private flashes: Flash[] = [];
  private rings: Ring[] = [];
  /** Overall strength of the light columns (screens with notes to read turn them down). */
  trailOpacity = 0.5;
  private energy = 0;
  private unsub: (() => void) | null = null;
  private destroyed = false;

  constructor(private keyLookup: (note: number) => DOMRect | null) {}

  async mount(host: HTMLElement) {
    await this.app.init({
      resizeTo: window,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    if (this.destroyed) { this.app.destroy(true); return; }
    host.appendChild(this.app.canvas);
    this.glow = glowTexture();

    this.trailGfx.blendMode = 'add';
    this.sparkLayer.blendMode = 'add';
    this.app.stage.addChild(this.starLayer, this.trailGfx, this.sparkLayer);
    this.makeStars();

    this.unsub = noteBus.subscribe((e) => this.onNote(e));
    activeFx = this;
    this.app.ticker.add((t) => this.tick(t.deltaMS / 1000));
  }

  /** Leave more frame time for scrolling notation during Listen playback. */
  limitBackgroundFrames() {
    const previous = this.app.ticker.maxFPS;
    this.app.ticker.maxFPS = 20;
    return () => {
      if (!this.destroyed) this.app.ticker.maxFPS = previous;
    };
  }

  destroy() {
    this.destroyed = true;
    if (activeFx === this) activeFx = null;
    this.unsub?.();
    if (this.app.renderer) this.app.destroy(true, { children: true });
  }

  private makeStars() {
    const n = getSettings().reducedMotion ? 40 : 140;
    for (let i = 0; i < n; i++) {
      const s = new Sprite(this.glow);
      s.anchor.set(0.5);
      const size = 2 + Math.random() * 5;
      s.width = s.height = size;
      s.x = Math.random() * window.innerWidth;
      s.y = Math.random() * window.innerHeight;
      s.tint = hslToHex(200 + Math.random() * 80, 70, 80);
      s.blendMode = 'add';
      this.starLayer.addChild(s);
      this.stars.push({ s, base: 0.15 + Math.random() * 0.35, phase: Math.random() * Math.PI * 2, speed: 4 + Math.random() * 10 });
    }
  }

  private spark(x: number, y: number, color: number, vx: number, vy: number, size: number, max: number, gravity = 520) {
    const s = new Sprite(this.glow);
    s.anchor.set(0.5);
    s.tint = color;
    s.width = s.height = size;
    s.x = x; s.y = y;
    this.sparkLayer.addChild(s);
    this.particles.push({ s, vx, vy, life: 0, max, size, gravity });
  }

  /** Radial burst of sparks, e.g. on a correctly played staff note. */
  burst(x: number, y: number, color: number, power = 1) {
    const n = getSettings().reducedMotion ? 5 : Math.round(16 * power + 6);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (90 + Math.random() * 260) * (0.6 + power * 0.5);
      this.spark(x, y, i % 3 === 0 ? 0xffffff : color, Math.cos(ang) * sp, Math.sin(ang) * sp, 4 + Math.random() * 8, 0.45 + Math.random() * 0.5, 160);
    }
    this.ring(x, y, color);
    this.energy = Math.min(1.5, this.energy + 0.3 * power);
  }

  /** Expanding glow ring. */
  ring(x: number, y: number, color: number, r1 = 70) {
    const g = new Graphics();
    g.blendMode = 'add';
    this.sparkLayer.addChild(g);
    this.rings.push({ g, x, y, color, life: 0, max: 0.5, r0: 8, r1 });
  }

  /** Celebration: confetti falling from the top of the screen. */
  confetti(amount = 1) {
    const W = this.app.screen.width;
    const n = getSettings().reducedMotion ? 20 : Math.round(140 * amount);
    for (let i = 0; i < n; i++) {
      const color = hslToHex(Math.random() * 360, 95, 62);
      this.spark(Math.random() * W, -20 - Math.random() * 200, color, (Math.random() - 0.5) * 160, 60 + Math.random() * 220, 6 + Math.random() * 9, 2.2 + Math.random() * 1.6, 90);
    }
  }

  private onNote(e: NoteEvent) {
    if (e.type === 'sustain') return;
    if (e.type === 'off') {
      if (noteBus.isHeld(e.note)) return;
      for (const t of this.trails) if (t.note === e.note && t.held) t.held = false;
      return;
    }
    const r = this.keyLookup(e.note);
    if (!r) return;
    const color = hslToHex(pitchHue(e.note), 95, 62);
    const x = r.left + r.width / 2;
    const y = r.top;
    const reduced = getSettings().reducedMotion;

    this.energy = Math.min(1.5, this.energy + 0.25 + e.velocity * 0.3);

    if (!this.trails.some((t) => t.note === e.note && t.held)) {
      this.trails.push({ note: e.note, x, w: r.width * 0.78, top: y, bottom: y, origin: y, held: true, color, vel: e.velocity });
    }

    // flash at the key
    const f = new Sprite(this.glow);
    f.anchor.set(0.5);
    f.x = x; f.y = y;
    f.tint = color;
    f.width = r.width * 5; f.height = r.width * 3.2;
    this.sparkLayer.addChild(f);
    this.flashes.push({ s: f, life: 0, max: 0.45 });

    // sparks
    const count = reduced ? 4 : Math.round(10 + e.velocity * 22);
    for (let i = 0; i < count; i++) {
      const s = new Sprite(this.glow);
      s.anchor.set(0.5);
      s.tint = i % 4 === 0 ? 0xffffff : color;
      const size = 4 + Math.random() * 9;
      s.width = s.height = size;
      s.x = x + (Math.random() - 0.5) * r.width;
      s.y = y;
      this.sparkLayer.addChild(s);
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const sp = 120 + Math.random() * 380 * (0.5 + e.velocity);
      this.particles.push({ s, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, max: 0.5 + Math.random() * 0.7, size, gravity: 520 });
    }
  }

  private tick(dt: number) {
    dt = Math.min(dt, 0.05);
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    const reduced = getSettings().reducedMotion;

    this.energy *= Math.pow(0.35, dt);

    // stars
    const tNow = performance.now() / 1000;
    for (const st of this.stars) {
      if (!reduced) {
        st.s.y -= st.speed * dt * (1 + this.energy * 3);
        if (st.s.y < -10) { st.s.y = H + 10; st.s.x = Math.random() * W; }
      }
      st.s.alpha = Math.min(1, st.base * (0.6 + 0.4 * Math.sin(tNow * 1.5 + st.phase)) + this.energy * 0.35);
    }

    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) {
        p.s.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(0.4, dt);
      p.s.x += p.vx * dt;
      p.s.y += p.vy * dt;
      const k = 1 - p.life / p.max;
      p.s.alpha = k;
      p.s.width = p.s.height = p.size * (0.4 + 0.6 * k);
    }

    // flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life += dt;
      if (f.life >= f.max) { f.s.destroy(); this.flashes.splice(i, 1); continue; }
      f.s.alpha = 1 - f.life / f.max;
    }

    // rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.max) { r.g.destroy(); this.rings.splice(i, 1); continue; }
      const k = r.life / r.max;
      const ease = 1 - Math.pow(1 - k, 3);
      r.g.clear();
      r.g.circle(r.x, r.y, r.r0 + (r.r1 - r.r0) * ease).stroke({ color: r.color, width: 4 * (1 - k) + 1, alpha: 1 - k });
    }

    // light columns
    const g = this.trailGfx;
    g.clear();
    const speed = RISE_SPEED * (reduced ? 0.6 : 1);
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i];
      t.top -= speed * dt;
      if (!t.held) t.bottom -= speed * dt;
      // columns fade out as they rise away from the keyboard so they never cover the music
      const reach = Math.min(260, t.origin * 0.45);
      const fade = Math.max(0, 1 - (t.origin - t.bottom) / reach);
      if (fade <= 0 || t.bottom < -20) { this.trails.splice(i, 1); continue; }
      // a held column is capped too: its top fades into the air
      t.top = Math.max(t.top, t.origin - reach * 1.2);
      const h = Math.max(2, t.bottom - t.top);
      const a = (0.35 + 0.4 * t.vel) * (0.25 + 0.75 * fade) * this.trailOpacity;
      // outer glow, body, bright core
      g.roundRect(t.x - t.w * 0.9, t.top - 4, t.w * 1.8, h + 4, t.w * 0.9).fill({ color: t.color, alpha: a * 0.18 });
      g.roundRect(t.x - t.w / 2, t.top, t.w, h, t.w / 2.5).fill({ color: t.color, alpha: a * 0.55 });
      g.roundRect(t.x - t.w * 0.14, t.top + 2, t.w * 0.28, Math.max(1, h - 4), t.w * 0.14).fill({ color: 0xffffff, alpha: a * 0.4 });
    }
  }
}

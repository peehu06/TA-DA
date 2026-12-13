import { useEffect, type RefObject } from "react";
import type { CursorPreferences, CursorPreset } from "../settings/studio";

const capacity = 96;
const palette = ["#dec0f8", "#bba3ee", "#f5b8da", "#f6d293", "#fff9f3"];
const profiles = {
  glitter: { density: 0.7, radius: 0.8, lifetime: 0.94, shooting: 0.014 },
  stardust: { density: 1, radius: 1, lifetime: 1, shooting: 0.026 },
  galaxy: { density: 1.55, radius: 1.16, lifetime: 1.1, shooting: 0.05 },
} satisfies Record<Exclude<CursorPreset, "off">, object>;
const editable =
  "textarea,input,select,[contenteditable]:not([contenteditable=false])";
const controls =
  "button,a[href],summary,input[type=button],input[type=submit],input[type=checkbox],input[type=radio],[role=button],[role=link],[role=tab],[role=switch],[role=checkbox],[role=radio]";

interface Particle {
  x: number;
  y: number;
  dx: number;
  dy: number;
  born: number;
  life: number;
  radius: number;
  angle: number;
  spin: number;
  alpha: number;
  points: number;
  color: string;
  glow: number;
  shooting: boolean;
}

function star(
  context: CanvasRenderingContext2D,
  points: number,
  radius: number,
) {
  context.beginPath();
  for (let index = 0; index < points * 2; index++) {
    const angle = (Math.PI * index) / points - Math.PI / 2;
    const size = index % 2 === 0 ? radius : radius * 0.32;
    context.lineTo(Math.cos(angle) * size, Math.sin(angle) * size);
  }
  context.closePath();
  context.fill();
}

export function useCursorParticles(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  preferences: CursorPreferences,
  disabled: boolean,
  preview: boolean,
  focusPage: boolean,
  checkExercise: boolean,
) {
  const {
    preset,
    size,
    intensity,
    length,
    glow,
    clickSparkle,
    themeColors,
    color,
  } = preferences;
  useEffect(() => {
    if (disabled || preset === "off" || !window.matchMedia) return;
    const element = canvasRef.current;
    const drawingContext = element?.getContext("2d");
    if (!element || !drawingContext) return;
    const canvas = element;
    const context = drawingContext;
    const profile = profiles[preset];
    const fine = window.matchMedia("(any-pointer: fine)");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const contrast = window.matchMedia(
      "(forced-colors: active), (prefers-contrast: more)",
    );
    const fullscreen = window.matchMedia("(display-mode: fullscreen)");
    const target = preview ? canvas.parentElement : window;
    if (!target) return;

    const particles: Particle[] = Array.from({ length: capacity }, () => ({
      x: 0,
      y: 0,
      dx: 0,
      dy: 0,
      born: 0,
      life: 0,
      radius: 0,
      angle: 0,
      spin: 0,
      alpha: 0,
      points: 4,
      color: "",
      glow: 0,
      shooting: false,
    }));
    let frame: number | undefined;
    let next = 0;
    let width = 0;
    let height = 0;
    let scale = 1;
    let blurred = false;
    let latest: { x: number; y: number; time: number } | undefined;
    let accent = palette[0];

    function canAnimate() {
      return (
        !blurred &&
        !document.hidden &&
        fine.matches &&
        !motion.matches &&
        !contrast.matches &&
        !(focusPage && (document.fullscreenElement || fullscreen.matches)) &&
        !(checkExercise && document.querySelector("[data-stardust-quiet]"))
      );
    }

    function clear() {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
      latest = undefined;
      for (const particle of particles) particle.life = 0;
      if (width && height) context.clearRect(0, 0, width, height);
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const newWidth = rect.width;
      const newHeight = rect.height;
      const newScale = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(5_000_000 / Math.max(1, newWidth * newHeight)),
      );
      if (width === newWidth && height === newHeight && scale === newScale)
        return;
      clear();
      width = newWidth;
      height = newHeight;
      scale = newScale;
      canvas.width = Math.max(1, Math.floor(width * scale));
      canvas.height = Math.max(1, Math.floor(height * scale));
      context.setTransform(scale, 0, 0, scale, 0, 0);
    }

    function draw(time: number) {
      frame = undefined;
      if (!canAnimate()) {
        clear();
        return;
      }
      context.clearRect(0, 0, width, height);
      let active = false;
      for (const particle of particles) {
        if (!particle.life) continue;
        const age = Math.max(0, time - particle.born) / particle.life;
        if (age >= 1) {
          particle.life = 0;
          continue;
        }
        active = true;
        const radius = particle.radius * (1 - age * 0.82);
        const twinkle = 0.83 + 0.17 * Math.sin(particle.angle + age * 18);
        context.save();
        context.translate(
          particle.x + particle.dx * age,
          particle.y + particle.dy * age + 5 * age * age,
        );
        context.globalAlpha =
          particle.alpha * (1 - age * age) * (1 - age * 0.45) * twinkle;
        context.fillStyle = particle.color;
        if (particle.shooting) {
          context.rotate(Math.atan2(particle.dy, particle.dx));
          const tail = context.createLinearGradient(-9, 0, 0, 0);
          tail.addColorStop(0, "#ffffff00");
          tail.addColorStop(1, particle.color);
          context.fillStyle = tail;
          context.fillRect(-9, -0.45, 9, 0.9);
          context.fillStyle = particle.color;
        } else {
          context.rotate(particle.angle + age * particle.spin);
        }
        if (particle.glow) {
          context.shadowColor = particle.color;
          context.shadowBlur = particle.glow * scale;
        }
        star(context, particle.points, radius);
        context.restore();
      }
      if (active) frame = window.requestAnimationFrame(draw);
    }

    function emit(
      x: number,
      y: number,
      directionX: number,
      directionY: number,
      burst: boolean,
    ) {
      if (!width || !height) resize();
      if (!width || !height) return;
      const time = performance.now();
      if (frame === undefined && themeColors) {
        accent =
          getComputedStyle(canvas).getPropertyValue("--accent").trim() ||
          palette[0];
      }
      const density = profile.density * (0.5 + intensity / 100);
      const count = burst
        ? Math.round(4 + 4 * density)
        : 1 + Number(Math.random() < Math.max(0, density - 0.55));
      for (let index = 0; index < count; index++) {
        const particle = particles[next];
        next = (next + 1) % capacity;
        const angle = Math.random() * Math.PI * 2;
        const speed = burst ? 9 + Math.random() * 20 : 3 + Math.random() * 11;
        const shooting = !burst && Math.random() < profile.shooting;
        const tint = themeColors
          ? Math.random() < 0.38
            ? accent
            : palette[Math.floor(Math.random() * palette.length)]
          : Math.random() < 0.85
            ? color
            : palette[4];
        particle.x = x + (burst ? 0 : (Math.random() - 0.5) * 5);
        particle.y = y + (burst ? 0 : (Math.random() - 0.5) * 5);
        particle.dx =
          Math.cos(angle) * speed - directionX * 5 + (shooting ? 18 : 0);
        particle.dy =
          Math.sin(angle) * speed - directionY * 5 - (shooting ? 14 : 3);
        particle.born = time;
        particle.life = Math.min(
          800,
          Math.max(
            400,
            (415 + length * 2.4 + Math.random() * 115) * profile.lifetime,
          ),
        );
        particle.radius =
          (0.72 + Math.random() * 1.25) *
          (0.65 + size * 0.011) *
          profile.radius;
        particle.angle = angle;
        particle.spin = Math.random() * 1.8 - 0.9;
        particle.alpha = 0.48 + Math.random() * 0.47;
        particle.points = Math.random() < 0.68 ? 4 : 5;
        particle.color = tint;
        particle.glow = Math.random() < 0.3 ? glow * 0.052 : 0;
        particle.shooting = shooting;
      }
      if (frame === undefined) frame = window.requestAnimationFrame(draw);
    }

    function position(event: MouseEvent) {
      const rect = preview ? canvas.getBoundingClientRect() : undefined;
      return {
        x: event.clientX - (rect?.left ?? 0),
        y: event.clientY - (rect?.top ?? 0),
      };
    }

    function move(event: Event) {
      const pointer = event as PointerEvent;
      const element = pointer.target;
      if (
        pointer.pointerType !== "mouse" ||
        pointer.buttons ||
        !(element instanceof Element) ||
        element.closest(`${editable},[data-stardust-ignore]`) ||
        (!preview && element.closest("[data-stardust-preview]")) ||
        !canAnimate()
      ) {
        latest = undefined;
        return;
      }
      const { x, y } = position(pointer);
      const time = performance.now();
      const dx = latest ? x - latest.x : 0;
      const dy = latest ? y - latest.y : 0;
      const distance = Math.hypot(dx, dy);
      const spacing = 11 - intensity * 0.065;
      if (latest && (time - latest.time < 19 || distance < spacing)) return;
      latest = { x, y, time };
      emit(
        x,
        y,
        distance ? dx / distance : 0,
        distance ? dy / distance : 0,
        false,
      );
    }

    function click(event: Event) {
      const pointer = event as PointerEvent;
      const element = pointer.target;
      if (
        !clickSparkle ||
        !pointer.detail ||
        pointer.pointerType !== "mouse" ||
        !(element instanceof Element) ||
        (!preview && element.closest("[data-stardust-preview]")) ||
        !canAnimate()
      )
        return;
      const control = element.closest(controls);
      if (!control || control.closest(":disabled,[aria-disabled=true]")) return;
      const { x, y } = position(pointer);
      emit(x, y, 0, 0, true);
    }

    function pause() {
      blurred = true;
      clear();
    }
    function resume() {
      blurred = false;
    }
    function resizeBackingStore() {
      if (width && height) resize();
    }
    target.addEventListener("pointermove", move, { passive: true });
    target.addEventListener("click", click, { capture: true, passive: true });
    window.addEventListener("blur", pause);
    window.addEventListener("focus", resume);
    window.addEventListener("resize", resizeBackingStore);
    document.addEventListener("visibilitychange", clear);
    document.addEventListener("fullscreenchange", clear);
    for (const query of [fine, motion, contrast, fullscreen])
      query.addEventListener("change", clear);
    const observer = preview
      ? new ResizeObserver(resizeBackingStore)
      : undefined;
    observer?.observe(canvas);
    return () => {
      clear();
      target.removeEventListener("pointermove", move);
      target.removeEventListener("click", click, true);
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", resume);
      window.removeEventListener("resize", resizeBackingStore);
      document.removeEventListener("visibilitychange", clear);
      document.removeEventListener("fullscreenchange", clear);
      for (const query of [fine, motion, contrast, fullscreen])
        query.removeEventListener("change", clear);
      observer?.disconnect();
    };
  }, [
    canvasRef,
    checkExercise,
    disabled,
    focusPage,
    preset,
    preview,
    size,
    intensity,
    length,
    glow,
    clickSparkle,
    themeColors,
    color,
  ]);
}

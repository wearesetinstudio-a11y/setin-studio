import { scheduleMotionFrame } from './prefersReducedMotion.ts';

const EASE = cubicBezier(0.85, 0, 0.15, 1);

function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
	const cx = 3 * x1;
	const bx = 3 * (x2 - x1) - cx;
	const ax = 1 - cx - bx;
	const cy = 3 * y1;
	const by = 3 * (y2 - y1) - cy;
	const ay = 1 - cy - by;

	const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
	const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
	const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;

	const solve = (x: number) => {
		let t = x;
		for (let i = 0; i < 6; i += 1) {
			const dx = sampleDX(t);
			if (Math.abs(dx) < 1e-6) break;
			t -= (sampleX(t) - x) / dx;
		}
		return Math.min(1, Math.max(0, t));
	};

	return (x: number) => sampleY(solve(Math.min(1, Math.max(0, x))));
}

function readDelayMs(bar: HTMLElement, property: string, fallback: number): number {
	const raw = getComputedStyle(bar).getPropertyValue(property).trim();
	if (raw.endsWith('ms')) return Number.parseFloat(raw) || 0;
	if (raw.endsWith('s')) return (Number.parseFloat(raw) || 0) * 1000;
	return fallback;
}

/**
 * iOS Safari often paints a CSS transform animation only after it ends,
 * so loader and menu stripes look instant. Drive each frame from rAF instead.
 */
export function animateBarSlide(
	bars: HTMLElement[],
	fromPercent: number,
	toPercent: number,
	durationMs: number,
	delayProperty: string,
	isActive: () => boolean = () => true,
): Promise<void> {
	if (!bars.length) return Promise.resolve();

	const setBarTransform = (bar: HTMLElement, yPercent: number) => {
		const shift = `translate3d(0, ${yPercent}%, 0)`;
		bar.style.animation = 'none';
		bar.style.transform = shift;
		bar.style.webkitTransform = shift;
	};

	for (const bar of bars) {
		setBarTransform(bar, fromPercent);
	}

	const delays = bars.map((bar, index) => readDelayMs(bar, delayProperty, index * 75));
	let last = performance.now();
	let elapsed = 0;
	const totalMs = durationMs + Math.max(0, ...delays);

	return new Promise((resolve) => {
		const tick = (now: number) => {
			if (!isActive()) {
				resolve();
				return;
			}

			elapsed += Math.min(34, Math.max(0, now - last));
			last = now;
			bars.forEach((bar, index) => {
				const local = Math.min(1, Math.max(0, (elapsed - delays[index]) / durationMs));
				const eased = local <= 0 ? 0 : EASE(local);
				const value = fromPercent + (toPercent - fromPercent) * eased;
				setBarTransform(bar, value);
			});

			if (elapsed >= totalMs) {
				for (const bar of bars) {
					setBarTransform(bar, toPercent);
				}
				resolve();
				return;
			}

			scheduleMotionFrame(tick);
		};

		scheduleMotionFrame(tick);
	});
}

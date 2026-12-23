import {
	findSygnetFlip,
	PANEL_SLIDE_MS,
	playSygnetFlip,
	prefersReducedMotion,
	resetSygnetFlip,
	wait,
	waitForAnimation,
} from './sygnetFlipAnimation.ts';

export const PAGE_TRANSITION_OVERLAY_ID = 'page-transition-overlay';
const BAR_STAGGER_MS = 75;
const BAR_EASING = 'cubic-bezier(0.85, 0, 0.15, 1)';
const BAR_FROM_TOP = 'translate3d(0, -100%, 0)';
const BAR_COVERED = 'translate3d(0, 0, 0)';
const BAR_TO_BOTTOM = 'translate3d(0, 100%, 0)';

export function getPageTransitionOverlay(): HTMLElement | null {
	return document.getElementById(PAGE_TRANSITION_OVERLAY_ID);
}

function getBars(overlay: HTMLElement): HTMLElement[] {
	return Array.from(overlay.querySelectorAll<HTMLElement>('.page-transition-bar'));
}

let motionGeneration = 0;
let runningBarAnimations: Animation[] = [];

function beginOverlayMotion(): number {
	motionGeneration += 1;
	return motionGeneration;
}

function isCurrentOverlayMotion(token: number): boolean {
	return token === motionGeneration;
}

function cancelBarAnimations() {
	for (const animation of runningBarAnimations) {
		try {
			animation.cancel();
		} catch {
			/* already finished */
		}
	}
	runningBarAnimations = [];
}

/** Drop an in-flight cover or reveal so it cannot reset the overlay later. */
export function invalidateOverlayMotion(): void {
	motionGeneration += 1;
	cancelBarAnimations();
}

function lockBarsClosed(overlay: HTMLElement) {
	cancelBarAnimations();
	for (const bar of getBars(overlay)) {
		bar.style.animation = 'none';
		bar.style.transform = BAR_COVERED;
	}
}

function releaseBarStyles(overlay: HTMLElement) {
	for (const bar of getBars(overlay)) {
		bar.style.animation = '';
		bar.style.transform = '';
	}
}

function clearBarAnimations(overlay: HTMLElement) {
	cancelBarAnimations();
	const bars = getBars(overlay);
	for (const bar of bars) {
		bar.style.animation = 'none';
		bar.style.transform = '';
	}
	void overlay.offsetWidth;
	for (const bar of bars) {
		bar.style.animation = '';
	}
}

function barDelayMs(bar: HTMLElement, index: number): number {
	const raw = getComputedStyle(bar).getPropertyValue('--bar-delay').trim();
	if (raw.endsWith('ms')) return Number.parseFloat(raw) || 0;
	if (raw.endsWith('s')) return (Number.parseFloat(raw) || 0) * 1000;
	return index * BAR_STAGGER_MS;
}

/**
 * iOS Safari often skips painting CSS transform animations that enter an
 * overflow:hidden layer, so the covers appear only after the slide ends.
 * Drive the bars with the Web Animations API and keep the last frame inline.
 */
async function playBarSlide(overlay: HTMLElement, from: string, to: string): Promise<boolean> {
	const bars = getBars(overlay);
	if (!bars.length || typeof bars[0].animate !== 'function') return false;

	cancelBarAnimations();
	overlay.classList.add('is-sliding');

	const animations = bars.map((bar, index) => {
		bar.style.animation = 'none';
		bar.style.transform = from;
		return bar.animate([{ transform: from }, { transform: to }], {
			duration: PANEL_SLIDE_MS,
			delay: barDelayMs(bar, index),
			easing: BAR_EASING,
			fill: 'forwards',
		});
	});
	runningBarAnimations = animations;

	await Promise.all(animations.map((animation) => animation.finished.then(() => undefined).catch(() => undefined)));

	if (runningBarAnimations !== animations) return true;

	for (const bar of bars) {
		bar.style.transform = to;
	}
	cancelBarAnimations();
	overlay.classList.remove('is-sliding');
	return true;
}

/**
 * Pin the bars fully shut. Inline transform survives the view-transition
 * snapshot, so the panel cannot jump when scroll is restored on the way home.
 */
export function holdOverlayCover(overlay: HTMLElement) {
	overlay.classList.remove('is-covering', 'is-revealing', 'is-sliding');
	overlay.classList.add('is-active', 'is-covered');
	overlay.style.pointerEvents = 'auto';
	lockBarsClosed(overlay);
}

async function waitForBars(
	overlay: HTMLElement,
	animationName: string,
	baseMs: number,
): Promise<void> {
	const bars = getBars(overlay);
	if (!bars.length) {
		await wait(baseMs);
		return;
	}

	await Promise.all(
		bars.map((bar, index) =>
			waitForAnimation(bar, animationName, baseMs + index * BAR_STAGGER_MS),
		),
	);
}

export function resetPageTransitionOverlay(overlay: HTMLElement) {
	cancelBarAnimations();
	overlay.classList.remove('is-covering', 'is-revealing', 'is-covered', 'is-active', 'is-sliding');
	overlay.style.pointerEvents = 'none';
	releaseBarStyles(overlay);
	void overlay.offsetWidth;

	const sygnet = findSygnetFlip(overlay);
	if (sygnet) resetSygnetFlip(sygnet);
}

export async function slidePanelIn(overlay: HTMLElement): Promise<void> {
	const token = beginOverlayMotion();

	if (prefersReducedMotion()) {
		overlay.classList.add('is-active', 'is-covered');
		overlay.style.pointerEvents = 'auto';
		lockBarsClosed(overlay);
		await wait(120);
		return;
	}

	overlay.classList.remove('is-revealing', 'is-covered');
	overlay.classList.add('is-active');
	overlay.style.pointerEvents = 'auto';

	const sygnet = findSygnetFlip(overlay);
	if (sygnet) resetSygnetFlip(sygnet);

	clearBarAnimations(overlay);
	void overlay.offsetWidth;
	overlay.classList.add('is-covering');
	const usedWaapi = await playBarSlide(overlay, BAR_FROM_TOP, BAR_COVERED);
	if (!usedWaapi) {
		await waitForBars(overlay, 'preloader-bar-cover', PANEL_SLIDE_MS);
	}
	if (!isCurrentOverlayMotion(token)) return;
	overlay.classList.remove('is-covering', 'is-sliding');
	overlay.classList.add('is-covered');
	lockBarsClosed(overlay);
}

export async function slidePanelOut(overlay: HTMLElement): Promise<void> {
	const token = beginOverlayMotion();

	if (prefersReducedMotion()) {
		if (!isCurrentOverlayMotion(token)) return;
		resetPageTransitionOverlay(overlay);
		return;
	}

	// Keep the covered transform until the exit animation is actually applied,
	// otherwise the bars snap to translateY(-100%) and the panel jumps.
	overlay.classList.remove('is-covering');
	overlay.classList.add('is-active', 'is-covered');
	lockBarsClosed(overlay);
	void overlay.offsetWidth;
	if (!isCurrentOverlayMotion(token)) return;

	releaseBarStyles(overlay);
	overlay.classList.add('is-revealing');
	const usedWaapi = await playBarSlide(overlay, BAR_COVERED, BAR_TO_BOTTOM);
	if (!usedWaapi) {
		await waitForBars(overlay, 'preloader-bar-reveal', PANEL_SLIDE_MS);
	}
	if (!isCurrentOverlayMotion(token)) return;
	resetPageTransitionOverlay(overlay);
}

export async function showOverlayCover(overlay: HTMLElement): Promise<void> {
	applyOverlayCover(overlay);

	if (prefersReducedMotion()) {
		await wait(120);
	}
}

export function applyOverlayCover(overlay: HTMLElement): void {
	beginOverlayMotion();

	const sygnet = findSygnetFlip(overlay);
	if (sygnet) resetSygnetFlip(sygnet);

	overlay.classList.remove('is-covering', 'is-revealing', 'is-sliding');
	overlay.classList.add('is-active', 'is-covered');
	overlay.style.pointerEvents = 'auto';
	lockBarsClosed(overlay);
}

async function playOverlaySygnetFlip(overlay: HTMLElement): Promise<void> {
	const sygnet = findSygnetFlip(overlay);
	if (sygnet) await playSygnetFlip(sygnet);
}

export async function animateIntroCover(): Promise<void> {
	const overlay = getPageTransitionOverlay();
	if (!overlay) return;

	// First visit: cover is already on screen — no slide-in
	await showOverlayCover(overlay);
	await waitForPageReady();
	await playOverlaySygnetFlip(overlay);
}

async function waitForPageReady(): Promise<void> {
	const fontsReady =
		'document' in globalThis && 'fonts' in document
			? document.fonts.ready.catch(() => undefined)
			: Promise.resolve();

	if (document.readyState === 'loading') {
		await new Promise<void>((resolve) => {
			document.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
		});
	}

	await fontsReady;
	await wait(180);
}

export async function animatePageTransitionCover(): Promise<void> {
	const overlay = getPageTransitionOverlay();
	if (!overlay) return;

	await slidePanelIn(overlay);
	await playOverlaySygnetFlip(overlay);
}

export async function animatePageTransitionReveal(): Promise<boolean> {
	const overlay = getPageTransitionOverlay();
	if (!overlay?.classList.contains('is-active')) return false;

	await slidePanelOut(overlay);
	return true;
}

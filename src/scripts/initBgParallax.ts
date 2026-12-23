import { getLenis } from './initSmoothScroll.ts';
import { stableViewportHeight } from './stableViewport.ts';

/** Desktop travel factor. */
export const BG_PARALLAX_TRAVEL_DESKTOP = 0.2;
/** Mobile travel factor. */
export const BG_PARALLAX_TRAVEL_MOBILE = 0.12;
export const BG_PARALLAX_LERP_DESKTOP = 0.22;

export type BgParallaxOptions = {
	/** Element whose viewport progress drives the offset (usually the section). */
	root: HTMLElement;
	/**
	 * Clip host — should carry `.bg-parallax`
	 * (and `.bg-parallax--hero` for page-top heroes).
	 */
	visual: HTMLElement;
	/** Layer that receives `translate3d(0, y, 0)`. */
	shift: HTMLElement;
	/** Override travel factor. */
	travel?: number;
};

/**
 * Universal JS parallax (mobile + desktop).
 * Only mutates `transform: translate3d` — never width/height/scale.
 * Mobile uses rAF-coalesced scroll (Lenis when available); no resize thrash.
 */
export function initBgParallax(options: BgParallaxOptions): void {
	const { root, visual, shift, travel: travelOverride } = options;
	if (visual.dataset.parallaxInit === 'true') return;

	const reduceMotion = false;
	if (reduceMotion) return;

	visual.dataset.parallaxInit = 'true';

	const mobileQuery = window.matchMedia('(max-width: 767px)');
	const isHero = visual.classList.contains('bg-parallax--hero');

	let target = 0;
	let current = 0;
	let rafId = 0;
	let desktopRunning = false;
	let mobileTickScheduled = false;
	const unsubscribers: Array<() => void> = [];

	const clearBindings = () => {
		while (unsubscribers.length) unsubscribers.pop()?.();
	};

	const travel = () => {
		if (travelOverride != null) return travelOverride;
		return mobileQuery.matches ? BG_PARALLAX_TRAVEL_MOBILE : BG_PARALLAX_TRAVEL_DESKTOP;
	};

	const readTarget = () => {
		const rect = root.getBoundingClientRect();
		const factor = travel();

		/*
		 * Heroes on mobile: start at 0 when scrollY ≈ 0, then lag gently
		 * as the section moves up. Clamped to the CSS bleed buffer (~10%).
		 */
		if (isHero && mobileQuery.matches) {
			const scrolled = Math.max(0, -rect.top);
			/* Stay inside the mobile CSS bleed buffer. */
			const max = rect.height * 0.12;
			target = Math.max(-max, -scrolled * factor);
			return;
		}

		const viewportH = mobileQuery.matches
			? stableViewportHeight()
			: root.ownerDocument.documentElement.clientHeight;
		const start = viewportH;
		const end = -rect.height;
		const range = start - end;
		const progress =
			range === 0 ? 0 : Math.min(1, Math.max(0, (start - rect.top) / range));
		const max = rect.height * factor;
		target = -max + progress * (2 * max);
	};

	const applyTransform = (y: number) => {
		shift.style.transform = `translate3d(0, ${y}px, 0)`;
	};

	const stopDesktop = () => {
		desktopRunning = false;
		cancelAnimationFrame(rafId);
		rafId = 0;
	};

	const tickDesktop = () => {
		if (!desktopRunning) return;
		current += (target - current) * BG_PARALLAX_LERP_DESKTOP;
		if (Math.abs(target - current) < 0.05) current = target;
		applyTransform(current);
		rafId = requestAnimationFrame(tickDesktop);
	};

	/** Mobile: one rAF per scroll burst — direct transform, no lerp. */
	const syncMobile = () => {
		mobileTickScheduled = false;
		readTarget();
		current = target;
		applyTransform(current);
	};

	const scheduleMobile = () => {
		if (mobileTickScheduled) return;
		mobileTickScheduled = true;
		requestAnimationFrame(syncMobile);
	};

	const startMobile = () => {
		const onScroll = () => {
			scheduleMobile();
		};

		window.addEventListener('scroll', onScroll, { passive: true });
		unsubscribers.push(() => window.removeEventListener('scroll', onScroll));

		const lenis = getLenis();
		if (lenis) {
			unsubscribers.push(lenis.on('scroll', onScroll));
		}

		syncMobile();
	};

	const startDesktop = () => {
		if (desktopRunning) return;
		desktopRunning = true;
		readTarget();
		current = target;
		rafId = requestAnimationFrame(tickDesktop);

		const onScroll = () => {
			readTarget();
		};
		window.addEventListener('scroll', onScroll, { passive: true });
		unsubscribers.push(() => window.removeEventListener('scroll', onScroll));

		const lenis = getLenis();
		if (lenis) {
			unsubscribers.push(lenis.on('scroll', onScroll));
		}
	};

	const pinMobileShift = () => {
		if (!mobileQuery.matches) {
			shift.style.removeProperty('top');
			shift.style.removeProperty('height');
			shift.style.removeProperty('width');
			return;
		}

		const height = visual.clientHeight;
		const width = visual.clientWidth;
		if (height <= 0 || width <= 0) return;

		// Pixel bleed so iOS cannot rescale the cover crop when the URL bar moves.
		shift.style.top = `${Math.round(height * -0.2)}px`;
		shift.style.height = `${Math.round(height * 1.4)}px`;
		shift.style.width = `${width}px`;
	};

	const applyMode = () => {
		stopDesktop();
		clearBindings();
		mobileTickScheduled = false;
		shift.style.removeProperty('transform');
		pinMobileShift();

		if (mobileQuery.matches) {
			startMobile();
			return;
		}
		startDesktop();
	};

	applyMode();
	mobileQuery.addEventListener('change', applyMode);

	let lastWidth = window.innerWidth;
	window.addEventListener(
		'resize',
		() => {
			if (window.innerWidth === lastWidth) return;
			lastWidth = window.innerWidth;
			pinMobileShift();
			if (mobileQuery.matches) {
				syncMobile();
				return;
			}
			readTarget();
			current = target;
		},
		{ passive: true },
	);

	document.addEventListener(
		'astro:before-preparation',
		() => {
			stopDesktop();
			clearBindings();
		},
		{ once: true },
	);
}

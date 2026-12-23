import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

type SmoothScrollWindow = Window &
	typeof globalThis & {
		__setinLenis?: Lenis | null;
		__setinSmoothScrollClicksReady?: boolean;
		/** When set, mobile-nav unlock jumps here (no visible scroll). */
		__setinMobileNavUnlockY?: number;
	};

let lenis: Lenis | null = null;

export function getLenis(): Lenis | null {
	return lenis ?? (window as SmoothScrollWindow).__setinLenis ?? null;
}

export function stopSmoothScroll() {
	getLenis()?.stop();
}

export function startSmoothScroll() {
	getLenis()?.start();
}

export function scrollToImmediate(y: number) {
	const instance = getLenis();
	if (instance) {
		instance.scrollTo(y, { immediate: true, force: true });
		return;
	}
	window.scrollTo(0, y);
}

export function getDocumentScrollY(): number {
	if (document.body.style.position === 'fixed') {
		const locked = Math.abs(Number.parseInt(document.body.style.top || '0', 10));
		if (Number.isFinite(locked)) return locked;
	}
	return window.scrollY || window.pageYOffset || 0;
}

export function getElementScrollTop(id: string): number | null {
	const target = document.getElementById(id);
	if (!target) return null;
	const offset = getScrollOffset();
	return Math.max(0, target.getBoundingClientRect().top + getDocumentScrollY() + offset);
}

function getScrollOffset() {
	const header =
		document.getElementById('site-header') ?? document.getElementById('pitch-nav');
	return -(header?.offsetHeight ?? 0) - 12;
}

export function scrollToId(id: string, options?: { immediate?: boolean }) {
	const target = document.getElementById(id);
	if (!target) return;

	const instance = getLenis();
	const offset = getScrollOffset();

	if (instance) {
		instance.start();
		instance.resize();

		const distance = Math.abs(
			target.getBoundingClientRect().top + instance.scroll + offset - instance.scroll,
		);
		// Smooth but snappier than a long ease — still softer than default lerp.
		const duration = Math.min(1.55, Math.max(0.85, distance / 3200));

		instance.scrollTo(`#${id}`, {
			offset,
			force: true,
			immediate: options?.immediate ?? false,
			...(options?.immediate
				? {}
				: {
						duration,
						easing: (t: number) => 1 - Math.pow(1 - t, 2.6),
					}),
		});
		return;
	}

	const top = target.getBoundingClientRect().top + window.scrollY + offset;
	window.scrollTo({ top, behavior: options?.immediate ? 'auto' : 'smooth' });
}

function waitForMobileNavClosed(timeoutMs = 2200): Promise<void> {
	if (!document.body.classList.contains('mobile-nav-open')) {
		return Promise.resolve();
	}

	return new Promise((resolve) => {
		const started = performance.now();

		const tick = () => {
			if (
				!document.body.classList.contains('mobile-nav-open') ||
				performance.now() - started > timeoutMs
			) {
				resolve();
				return;
			}
			requestAnimationFrame(tick);
		};

		tick();
	});
}

function barePathname(pathname: string) {
	const stripped = pathname.replace(/^\/(pl|es)(?=\/|$)/, '') || '/';
	return stripped.replace(/\/$/, '') || '/';
}

function initAnchorScrollClicks() {
	const scrollWindow = window as SmoothScrollWindow;
	if (scrollWindow.__setinSmoothScrollClicksReady) return;
	scrollWindow.__setinSmoothScrollClicksReady = true;

	document.addEventListener(
		'click',
		(event) => {
			if (event.defaultPrevented) return;
			if (event.button !== 0) return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

			const target = event.target;
			if (!(target instanceof Element)) return;

			const anchor = target.closest('a');
			if (!(anchor instanceof HTMLAnchorElement)) return;
			if (anchor.hasAttribute('data-open-contact')) return;

			const hrefAttr = anchor.getAttribute('href');
			if (!hrefAttr || !hrefAttr.includes('#')) return;

			let url: URL;
			try {
				url = new URL(anchor.href, window.location.href);
			} catch {
				return;
			}

			if (url.origin !== window.location.origin) return;
			if (barePathname(url.pathname) !== barePathname(window.location.pathname)) return;

			const hash = url.hash;
			if (!hash || hash === '#') return;
			const id = decodeURIComponent(hash.slice(1));
			if (!id || !document.getElementById(id)) return;

			event.preventDefault();
			event.stopPropagation();

			void (async () => {
				const menuWasOpen = document.body.classList.contains('mobile-nav-open');
				if (menuWasOpen) {
					const unlockY = getElementScrollTop(id);
					if (unlockY != null) {
						const y = Math.round(unlockY);
						(window as SmoothScrollWindow).__setinMobileNavUnlockY = y;
						document.body.dataset.mobileNavUnlockY = String(y);
						// Shift page under the cover so reveal already shows the target section.
						document.body.style.top = `-${y}px`;
						window.dispatchEvent(
							new CustomEvent('setin:mobile-nav-unlock-y', { detail: y }),
						);
					}

					const toggle = document.getElementById('mobile-nav-toggle');
					if (toggle?.classList.contains('is-open')) {
						toggle.click();
					}
					await waitForMobileNavClosed();
					const finalY = getElementScrollTop(id);
					if (finalY != null) scrollToImmediate(finalY);
					getLenis()?.resize();
				} else {
					scrollToId(id);
				}

				if (window.location.hash !== hash) {
					window.history.pushState(
						window.history.state,
						'',
						`${window.location.pathname}${window.location.search}${hash}`,
					);
				}
			})();
		},
		true,
	);
}

export function initSmoothScroll() {
	const scrollWindow = window as SmoothScrollWindow;

	initAnchorScrollClicks();

	if (lenis) {
		if (!document.documentElement.classList.contains('intro-pending')) {
			lenis.start();
		}
		lenis.resize();
		return;
	}

	lenis = new Lenis({
		autoRaf: true,
		lerp: 0.075,
		smoothWheel: true,
		anchors: {
			offset: getScrollOffset(),
			duration: 1.15,
			easing: (t: number) => 1 - Math.pow(1 - t, 2.6),
		},
		respectReducedMotion: false,
		wheelMultiplier: 0.9,
	});

	scrollWindow.__setinLenis = lenis;

	if (document.documentElement.classList.contains('intro-pending')) {
		lenis.stop();
		window.addEventListener(
			'intro-complete',
			() => {
				// Intro unlocks overflow; re-assert top so mobile refresh/restore
				// cannot leave Lenis mid-page between hero and the next section.
				if (!window.location.hash) {
					scrollToImmediate(0);
				}
				lenis?.start();
			},
			{ once: true },
		);
	}
}

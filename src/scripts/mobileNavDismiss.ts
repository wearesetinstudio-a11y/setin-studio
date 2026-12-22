import { getLenis, scrollToImmediate, startSmoothScroll } from './initSmoothScroll.ts';

type DismissHandler = () => void;

let dismissHandler: DismissHandler | null = null;

export function registerMobileNavDismiss(handler: DismissHandler | null) {
	dismissHandler = handler;
}

function readLockedScrollY() {
	const pendingRaw = document.body.dataset.mobileNavUnlockY;
	const pendingFromDataset = pendingRaw != null ? Number(pendingRaw) : NaN;
	if (Number.isFinite(pendingFromDataset)) return pendingFromDataset;

	const pendingFromWindow = (window as Window & { __setinMobileNavUnlockY?: number })
		.__setinMobileNavUnlockY;
	if (typeof pendingFromWindow === 'number' && Number.isFinite(pendingFromWindow)) {
		return pendingFromWindow;
	}

	const top = document.body.style.top;
	if (top) {
		const parsed = Math.abs(Number.parseInt(top, 10));
		if (Number.isFinite(parsed)) return parsed;
	}

	return window.scrollY;
}

/** Hide the menu panel and release the scroll lock without playing the close animation. */
export function hideMobileNavDom() {
	const panel = document.getElementById('mobile-nav-panel');
	const toggle = document.getElementById('mobile-nav-toggle');

	if (panel) {
		panel.classList.remove(
			'is-covering',
			'is-revealing',
			'is-covered',
			'is-open',
			'is-closing',
			'is-active',
		);
		panel.setAttribute('aria-hidden', 'true');
		panel.querySelectorAll<HTMLElement>('.mobile-nav-bar').forEach((bar) => {
			bar.style.animation = 'none';
			bar.style.transform = '';
		});
	}

	if (toggle) {
		toggle.classList.remove('is-open', 'is-morphing');
		toggle.setAttribute('aria-expanded', 'false');
		toggle.querySelectorAll<HTMLElement>('.mobile-nav-toggle__dot, .mobile-nav-toggle__glow').forEach((node) => {
			node.style.removeProperty('animation');
			node.style.removeProperty('transition');
			node.style.removeProperty('transform');
			node.style.removeProperty('opacity');
			node.style.removeProperty('width');
			node.style.removeProperty('height');
			node.style.removeProperty('margin');
			node.style.removeProperty('filter');
		});
	}

	if (!document.body.classList.contains('mobile-nav-open')) return;

	if (document.body.classList.contains('contact-modal-open')) {
		document.documentElement.classList.remove('mobile-nav-open');
		document.body.classList.remove('mobile-nav-open');
		return;
	}

	const scrollY = readLockedScrollY();
	delete document.body.dataset.mobileNavUnlockY;
	delete (window as Window & { __setinMobileNavUnlockY?: number }).__setinMobileNavUnlockY;

	document.documentElement.classList.remove('mobile-nav-open');
	document.body.classList.remove('mobile-nav-open');
	document.body.style.position = '';
	document.body.style.top = '';
	document.body.style.left = '';
	document.body.style.right = '';
	document.body.style.width = '';
	scrollToImmediate(scrollY);
	startSmoothScroll();
	getLenis()?.resize();
}

export function dismissMobileNavInstantly() {
	try {
		dismissHandler?.();
	} finally {
		hideMobileNavDom();
	}
}

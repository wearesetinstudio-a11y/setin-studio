type OverscrollWindow = Window &
	typeof globalThis & {
		__setinIosOverscrollLockReady?: boolean;
	};

function isIOS(): boolean {
	const ua = navigator.userAgent;
	if (/iP(hone|ad|od)/.test(ua)) return true;
	return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function scrollTop(): number {
	return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
}

function nestedScrollerCanMove(target: EventTarget | null, dy: number): boolean {
	let node = target instanceof Element ? target : null;

	while (node && node !== document.body && node !== document.documentElement) {
		const style = window.getComputedStyle(node);
		const overflowY = style.overflowY;
		const scrollable =
			(overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
			node.scrollHeight > node.clientHeight + 1;

		if (scrollable) {
			if (dy > 0 && node.scrollTop > 0) return true;
			if (dy < 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1) return true;
		}

		node = node.parentElement;
	}

	return false;
}

/**
 * iOS Safari still rubber-bands the page when overscroll-behavior is set,
 * which pulls the fixed navbar down and shows a blank strip above it.
 * Cancel only the gesture that would start that bounce.
 */
export function initIosOverscrollLock() {
	const scope = window as OverscrollWindow;
	if (scope.__setinIosOverscrollLockReady) return;
	if (!isIOS()) return;
	scope.__setinIosOverscrollLockReady = true;

	let startX = 0;
	let startY = 0;
	let tracking = false;

	document.addEventListener(
		'touchstart',
		(event) => {
			if (event.touches.length !== 1) {
				tracking = false;
				return;
			}
			startX = event.touches[0].clientX;
			startY = event.touches[0].clientY;
			tracking = true;
		},
		{ passive: true },
	);

	document.addEventListener(
		'touchmove',
		(event) => {
			if (!tracking || event.touches.length !== 1) return;

			const dx = event.touches[0].clientX - startX;
			const dy = event.touches[0].clientY - startY;
			if (Math.abs(dx) > Math.abs(dy)) return;
			if (nestedScrollerCanMove(event.target, dy)) return;

			const pullingPastTop = scrollTop() <= 0 && dy > 0;
			if (pullingPastTop) {
				event.preventDefault();
			}
		},
		{ passive: false },
	);

	const stop = () => {
		tracking = false;
	};
	document.addEventListener('touchend', stop, { passive: true });
	document.addEventListener('touchcancel', stop, { passive: true });
}

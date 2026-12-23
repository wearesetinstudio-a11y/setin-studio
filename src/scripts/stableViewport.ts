let lockedWidth = 0;
let lockedHeight = 0;

function readHeight(): number {
	return Math.round(window.innerHeight || document.documentElement.clientHeight || 0);
}

/**
 * iOS changes innerHeight when the URL bar hides at the start of a scroll.
 * Background zoom and parallax must keep the height from first layout,
 * otherwise cover photos jump and grow.
 */
export function stableViewportHeight(): number {
	const width = window.innerWidth;
	const height = readHeight();

	if (width !== lockedWidth || lockedHeight <= 0) {
		lockedWidth = width;
		lockedHeight = height;
	}

	return lockedHeight;
}

export function isMobileViewport(): boolean {
	return window.matchMedia('(max-width: 767px)').matches;
}

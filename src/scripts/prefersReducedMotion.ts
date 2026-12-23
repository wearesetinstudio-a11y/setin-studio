/**
 * The studio motion is part of the site on every phone.
 * iPhone Reduce Motion and Instagram's in-app browser report this preference
 * and would otherwise skip the same animations that play on Android.
 */
export function prefersReducedMotion(): boolean {
	return false;
}

export function scheduleMotionFrame(callback: (now: number) => void): void {
	let called = false;
	const run = (now: number) => {
		if (called) return;
		called = true;
		callback(now);
	};

	requestAnimationFrame(run);
	window.setTimeout(() => run(performance.now()), 34);
}

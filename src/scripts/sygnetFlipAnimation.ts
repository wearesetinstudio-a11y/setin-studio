import { prefersReducedMotion, scheduleMotionFrame } from './prefersReducedMotion.ts';

export { prefersReducedMotion };

export const SYGNET_FLIP_MS = 1400;
export const PANEL_SLIDE_MS = 900;

export function wait(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function waitForAnimation(
	element: HTMLElement,
	animationName: string,
	fallbackMs: number,
): Promise<void> {
	return new Promise((resolve) => {
		let finished = false;

		const finish = () => {
			if (finished) return;
			finished = true;
			element.removeEventListener('animationend', onAnimationEnd);
			resolve();
		};

		const onAnimationEnd = (event: AnimationEvent) => {
			if (event.target !== element || event.animationName !== animationName) return;
			finish();
		};

		element.addEventListener('animationend', onAnimationEnd);
		window.setTimeout(finish, fallbackMs + 80);
	});
}

export function resetSygnetFlip(sygnet: HTMLElement) {
	sygnet.classList.remove('is-flipping');
	sygnet.style.animation = 'none';
	sygnet.style.transform = 'rotateY(0deg)';
}

export async function playSygnetFlip(sygnet: HTMLElement): Promise<void> {
	if (prefersReducedMotion()) return;

	resetSygnetFlip(sygnet);
	sygnet.style.animation = 'none';
	sygnet.classList.add('is-flipping');

	const ease = (t: number) => {
		const c = Math.min(1, Math.max(0, t));
		return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
	};
	let last = performance.now();
	let elapsed = 0;

	await new Promise<void>((resolve) => {
		const tick = (now: number) => {
			elapsed += Math.min(34, Math.max(0, now - last));
			last = now;
			const progress = Math.min(1, elapsed / SYGNET_FLIP_MS);
			const rotate = `rotateY(${ease(progress) * 360}deg)`;
			sygnet.style.transform = rotate;
			sygnet.style.webkitTransform = rotate;
			if (progress >= 1) {
				resolve();
				return;
			}
			scheduleMotionFrame(tick);
		};
		scheduleMotionFrame(tick);
	});

	sygnet.classList.remove('is-flipping');
	resetSygnetFlip(sygnet);
}

export function findSygnetFlip(root: ParentNode = document): HTMLElement | null {
	return root.querySelector<HTMLElement>('.sygnet-flip-x');
}

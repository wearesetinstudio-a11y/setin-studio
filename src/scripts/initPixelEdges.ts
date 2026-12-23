const CELL = 6;
const FLICKER_MS = 220;
const FLICKER_COUNT_MIN = 4;
const FLICKER_COUNT_MAX = 9;
const ENTRANCE_MS = 1400;

type PixelMode = 'rise' | 'fall';

type PixelEdge = {
	root: HTMLElement;
	canvas: HTMLCanvasElement;
	ctx: CanvasRenderingContext2D;
	color: string;
	mode: PixelMode;
	cols: number;
	rows: number;
	noise: Float32Array;
	bias: Float32Array;
	ridge: Float32Array;
	progress: number;
	visible: boolean;
	salt: number;
};

let edges: PixelEdge[] = [];
let rafId = 0;
let flickerTimer = 0;
let running = false;
let reduceMotion = false;
let lastFrame = 0;
let resizeBound = false;
let entrance = 0;
let entranceStart = 0;
let entranceDone = false;
let entranceStarted = false;
let entranceToken = 0;

function hash(col: number, row: number, salt: number): number {
	let n = Math.imul(col + 1, 374761393) ^ Math.imul(row + 1, 668265263) ^ Math.imul(salt + 1, 1274126177);
	n = Math.imul(n ^ (n >>> 13), 1274126177);
	return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function prefersReducedMotion(): boolean {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cellNoise(col: number, row: number, salt: number): number {
	const center = hash(col, row, salt);
	const right = hash(col + 1, row, salt);
	const down = hash(col, row + 1, salt);
	const left = hash(col - 1, row, salt);
	// Keep most of the decision on this square so neighbors can differ.
	return center * 0.78 + right * 0.08 + down * 0.07 + left * 0.07;
}

/** Base zone heights: lower, upper, middle, upper. Each edge rearranges them. */
const ZONE_HEIGHTS = [0.4, 0.66, 0.5, 0.62];

function zoneHeightsFor(salt: number): number[] {
	const heights = [...ZONE_HEIGHTS];
	const shift = salt % heights.length;
	const arranged = heights.map((_, index) => heights[(index + shift) % heights.length]);
	if (Math.floor(salt / heights.length) % 2 === 1) arranged.reverse();
	return arranged;
}

function zoneHeight(col: number, cols: number, salt: number): number {
	const heights = zoneHeightsFor(salt);
	const zoneCount = heights.length;
	const width = Math.max(1, cols);
	const position = (col + 0.5) / width;
	// Blend across the span between zone centers so height changes ramp instead of stepping.
	const scaled = position * zoneCount - 0.5;
	const left = Math.floor(scaled);
	const t = clamp(scaled - left, 0, 1);
	const smooth = t * t * (3 - 2 * t);
	const from = heights[clamp(left, 0, zoneCount - 1)];
	const to = heights[clamp(left + 1, 0, zoneCount - 1)];
	return from * (1 - smooth) + to * smooth;
}

/** Uneven skyline inside each zone: short chunks and occasional taller spikes. */
function columnRidge(col: number, cols: number, salt: number): number {
	const zone = zoneHeight(col, cols, salt);
	const chunk = hash(Math.floor(col / 2), 7, salt + 11);
	const spike = hash(col, 11, salt + 19);
	const pair = hash(col + 1, 5, salt + 23);
	const spikeBoost = spike > 0.72 ? (spike - 0.72) * 1.6 : 0;
	const local = clamp(chunk * 0.42 + spike * 0.38 + pair * 0.2 + spikeBoost, 0, 1);
	// Keep the large zone slope, and let neighboring squares step up and down.
	return clamp(zone + (local - 0.48) * 0.34, 0, 1);
}

function rebuildEdge(edge: PixelEdge) {
	const width = Math.max(1, Math.round(edge.root.clientWidth));
	const height = Math.max(CELL, Math.round(edge.root.clientHeight));
	const dpr = Math.min(window.devicePixelRatio || 1, 2);

	edge.cols = Math.ceil(width / CELL);
	edge.rows = Math.max(1, Math.round(height / CELL));
	edge.canvas.width = Math.round(width * dpr);
	edge.canvas.height = Math.round(height * dpr);
	edge.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	edge.ctx.imageSmoothingEnabled = false;

	const count = edge.cols * edge.rows;
	const noise = new Float32Array(count);
	const bias = new Float32Array(count);
	const ridge = new Float32Array(edge.cols);

	for (let col = 0; col < edge.cols; col += 1) {
		ridge[col] = columnRidge(col, edge.cols, edge.salt);
	}

	for (let row = 0; row < edge.rows; row += 1) {
		for (let col = 0; col < edge.cols; col += 1) {
			const index = row * edge.cols + col;
			noise[index] = cellNoise(col, row, edge.salt);
			bias[index] = edge.bias[index] ?? 0;
		}
	}

	edge.noise = noise;
	edge.bias = bias;
	edge.ridge = ridge;
}

function targetProgress(edge: PixelEdge): number {
	const rect = edge.root.getBoundingClientRect();
	const viewport = window.innerHeight || 1;
	// Resting lip while the junction is entering; full field as it climbs the viewport.
	const entered = clamp((viewport - rect.top) / (viewport * 0.82), 0, 1);
	return 0.22 + entered * 0.78;
}

function cellFill(edge: PixelEdge, col: number, row: number, progress: number): number {
	const rows = edge.rows;
	const ridge = edge.ridge[col] ?? 0.5;
	const reach = 0.28 + progress * 0.72;
	const heightFactor = 0.05 + ridge * 0.95;
	const span = Math.max(2, rows - 2);
	const mass = reach * heightFactor * span;

	if (edge.mode === 'rise') {
		if (row >= rows - 2) return 1;

		const columnTop = rows - 2 - mass;
		if (row >= columnTop + 2.4) return 1;

		const above = columnTop - row;
		if (above <= 2.6) {
			return clamp(0.86 - above * 0.2, 0.12, 0.94);
		}

		// Loose squares and small clusters sit above the ragged rim.
		const drift = Math.max(0, 1 - above / (3.2 + ridge * 7));
		return drift * (0.16 + progress * 0.3);
	}

	if (row < 2) return 1;

	const columnBottom = 1 + mass;
	if (row <= columnBottom - 2.4) return 1;

	const below = row - columnBottom;
	if (below <= 2.6) {
		return clamp(0.86 - below * 0.2, 0.12, 0.94);
	}

	const drift = Math.max(0, 1 - below / (3.2 + ridge * 7));
	return drift * (0.16 + progress * 0.3);
}

function cellRevealRank(edge: PixelEdge, col: number, row: number): number {
	const rowSpan = Math.max(1, edge.rows - 1);
	const fromBottom = (rowSpan - row) / rowSpan;
	const scatter = hash(col, row, edge.salt + 41);
	const chunk = hash(Math.floor(col / 2), row, edge.salt + 17);
	// Bottom still leads, but each square jumps ahead or lags.
	return clamp(fromBottom * 0.58 + scatter * 0.3 + chunk * 0.12, 0, 1);
}

function drawEdge(edge: PixelEdge) {
	const { ctx, cols, rows, color } = edge;
	const width = edge.canvas.clientWidth;
	const height = edge.canvas.clientHeight;

	ctx.clearRect(0, 0, width, height);
	if (!entranceDone && entrance <= 0) return;

	ctx.fillStyle = color;

	for (let row = 0; row < rows; row += 1) {
		for (let col = 0; col < cols; col += 1) {
			if (!entranceDone && cellRevealRank(edge, col, row) > entrance) continue;

			const index = row * cols + col;
			const amount = cellFill(edge, col, row, edge.progress);
			if (amount <= 0.02) continue;

			const threshold = edge.noise[index] + edge.bias[index];
			if (amount < 0.985 && threshold > amount) continue;

			ctx.fillRect(col * CELL, row * CELL, CELL, CELL);
		}
	}

	// Cover the seam where the solid field meets the next section.
	if (entranceDone) {
		if (edge.mode === 'rise') {
			const sealFrom = Math.max(0, height - CELL * 2);
			ctx.fillRect(0, sealFrom, width, height - sealFrom);
		} else {
			ctx.fillRect(0, 0, width, Math.min(height, CELL * 2));
		}
	}
}

function flickerEdge(edge: PixelEdge) {
	if (!entranceDone || !edge.visible || edge.cols === 0) return;

	const count = edge.cols * edge.rows;
	const candidates: number[] = [];

	for (let row = 0; row < edge.rows; row += 1) {
		for (let col = 0; col < edge.cols; col += 1) {
			const amount = cellFill(edge, col, row, edge.progress);
			if (amount < 0.12 || amount > 0.9) continue;
			candidates.push(row * edge.cols + col);
		}
	}

	if (!candidates.length) return;

	const flips = Math.min(
		candidates.length,
		FLICKER_COUNT_MIN + Math.floor(Math.random() * (FLICKER_COUNT_MAX - FLICKER_COUNT_MIN + 1)),
	);

	for (let i = 0; i < flips; i += 1) {
		const pick = candidates[Math.floor(Math.random() * candidates.length)];
		const direction = Math.random() > 0.5 ? 1 : -1;
		edge.bias[pick] = clamp(edge.bias[pick] + direction * (0.18 + Math.random() * 0.16), -0.42, 0.42);
	}

	// Ease untouched cells back so the field keeps drifting instead of locking.
	for (let index = 0; index < count; index += 1) {
		edge.bias[index] *= 0.92;
	}
}

function anyVisible(): boolean {
	return edges.some((edge) => edge.visible);
}

function stopLoop() {
	running = false;
	if (rafId) {
		window.cancelAnimationFrame(rafId);
		rafId = 0;
	}
	if (flickerTimer) {
		window.clearTimeout(flickerTimer);
		flickerTimer = 0;
	}
}

function scheduleFlicker() {
	if (flickerTimer || reduceMotion || !running) return;

	flickerTimer = window.setTimeout(() => {
		flickerTimer = 0;
		if (!running || document.hidden) {
			scheduleFlicker();
			return;
		}

		for (const edge of edges) flickerEdge(edge);
		scheduleFlicker();
	}, FLICKER_MS);
}

function frame(now: number) {
	rafId = 0;
	if (!running) return;

	const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0.016);
	lastFrame = now;
	const follow = reduceMotion ? 1 : 1 - Math.exp(-dt * 7);

	if (!entranceDone) {
		entrance = clamp((now - entranceStart) / ENTRANCE_MS, 0, 1);
		if (entrance >= 1) {
			entrance = 1;
			entranceDone = true;
		}
	}

	for (const edge of edges) {
		if (entranceDone && !edge.visible && edge.progress === 0) continue;

		const target = targetProgress(edge);
		edge.progress += (target - edge.progress) * follow;
		if (Math.abs(target - edge.progress) < 0.001) edge.progress = target;
		drawEdge(edge);
	}

	if (
		!entranceDone ||
		anyVisible() ||
		edges.some((edge) => Math.abs(targetProgress(edge) - edge.progress) > 0.001)
	) {
		rafId = window.requestAnimationFrame(frame);
		return;
	}

	running = false;
}

function startLoop() {
	if (running || !entranceStarted) return;
	running = true;
	lastFrame = performance.now();
	rafId = window.requestAnimationFrame(frame);
	scheduleFlicker();
}

function syncVisibility() {
	const viewport = window.innerHeight;
	let visible = false;

	for (const edge of edges) {
		const rect = edge.root.getBoundingClientRect();
		edge.visible = rect.bottom > -40 && rect.top < viewport + 40;
		if (edge.visible) visible = true;
	}

	if (visible) startLoop();
}

function onScrollOrResize() {
	syncVisibility();
	if (!running) startLoop();
}

function bindGlobalListeners() {
	if (resizeBound) return;
	resizeBound = true;

	window.addEventListener('scroll', onScrollOrResize, { passive: true });
	let lastWidth = window.innerWidth;
	window.addEventListener('resize', () => {
		// iOS fires resize when the URL bar collapses. Rebuilding canvases then
		// hitches the page even though the edge width did not change.
		if (window.innerWidth === lastWidth) {
			onScrollOrResize();
			return;
		}
		lastWidth = window.innerWidth;
		for (const edge of edges) {
			rebuildEdge(edge);
			drawEdge(edge);
		}
		onScrollOrResize();
	}, { passive: true });
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden) onScrollOrResize();
	});
}

function readEdges(): PixelEdge[] {
	const roots = Array.from(document.querySelectorAll<HTMLElement>('[data-pixel-edge]'));

	const pageSalt = Array.from(window.location.pathname).reduce(
		(sum, char) => sum + char.charCodeAt(0),
		0,
	);

	return roots.flatMap((root, index) => {
		const canvas = root.querySelector<HTMLCanvasElement>('.pixel-edge__canvas');
		const ctx = canvas?.getContext('2d');
		const requestedColor = root.dataset.pixelColor;
		const footer = root.closest('.site-footer');
		const color =
			requestedColor === 'footer' && footer
				? getComputedStyle(footer).backgroundColor
				: requestedColor;
		const mode = root.dataset.pixelMode === 'fall' ? 'fall' : 'rise';
		if (!canvas || !ctx || !color) return [];

		const edge: PixelEdge = {
			root,
			canvas,
			ctx,
			color,
			mode,
			cols: 0,
			rows: 0,
			noise: new Float32Array(),
			bias: new Float32Array(),
			ridge: new Float32Array(),
			progress: 0.22,
			visible: false,
			salt: 17 + index * 31 + pageSalt,
		};

		rebuildEdge(edge);
		edge.progress = targetProgress(edge);
		edge.ctx.clearRect(0, 0, edge.canvas.clientWidth, edge.canvas.clientHeight);
		return [edge];
	});
}

function pageIsCovered(): boolean {
	if (document.documentElement.classList.contains('intro-pending')) return true;

	const phase =
		(window as Window & { __setinPageTransitionPhase?: string }).__setinPageTransitionPhase ?? 'idle';
	return phase === 'covering' || phase === 'covered' || phase === 'revealing';
}

function startEntrance() {
	entranceStart = performance.now();
	entrance = reduceMotion ? 1 : 0;
	entranceDone = reduceMotion;
	entranceStarted = true;
	syncVisibility();
	startLoop();
}

function scheduleEntrance() {
	const token = ++entranceToken;

	const start = () => {
		if (token !== entranceToken) return;
		startEntrance();
	};

	if (!pageIsCovered()) {
		start();
		return;
	}

	if (document.documentElement.classList.contains('intro-pending')) {
		window.addEventListener('intro-complete', start, { once: true });
		return;
	}

	window.addEventListener('page-transition-reveal-complete', start, { once: true });
}

export function initPixelEdges() {
	stopLoop();
	entranceToken += 1;
	reduceMotion = prefersReducedMotion();
	entrance = 0;
	entranceDone = false;
	entranceStarted = false;
	edges = readEdges();
	if (!edges.length) return;

	bindGlobalListeners();
	scheduleEntrance();
}

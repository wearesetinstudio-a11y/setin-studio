import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type ImageSize = {
	width: number;
	height: number;
};

const cache = new Map<string, ImageSize | null>();

function publicFilePath(src: string): string | null {
	const clean = src.split('?')[0]?.split('#')[0] ?? '';
	if (!clean.startsWith('/')) return null;
	return join(process.cwd(), 'public', clean.slice(1));
}

function webpSize(buf: Buffer): ImageSize | null {
	if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
		return null;
	}

	const chunk = buf.toString('ascii', 12, 16);
	if (chunk === 'VP8X' && buf.length >= 30) {
		return {
			width: 1 + buf.readUIntLE(24, 3),
			height: 1 + buf.readUIntLE(27, 3),
		};
	}

	if (chunk === 'VP8 ' && buf.length >= 30) {
		return {
			width: buf.readUInt16LE(26) & 0x3fff,
			height: buf.readUInt16LE(28) & 0x3fff,
		};
	}

	if (chunk === 'VP8L' && buf.length >= 25) {
		const bits = buf.readUInt32LE(21);
		return {
			width: (bits & 0x3fff) + 1,
			height: ((bits >> 14) & 0x3fff) + 1,
		};
	}

	return null;
}

function pngSize(buf: Buffer): ImageSize | null {
	if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
	return {
		width: buf.readUInt32BE(16),
		height: buf.readUInt32BE(20),
	};
}

function jpegSize(buf: Buffer): ImageSize | null {
	if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;

	let offset = 2;
	while (offset < buf.length - 8) {
		if (buf[offset] !== 0xff) {
			offset += 1;
			continue;
		}

		const marker = buf[offset + 1];
		if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
			return {
				height: buf.readUInt16BE(offset + 5),
				width: buf.readUInt16BE(offset + 7),
			};
		}

		if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
			offset += 2;
			continue;
		}

		const size = buf.readUInt16BE(offset + 2);
		if (size < 2) return null;
		offset += 2 + size;
	}

	return null;
}

function readSize(buf: Buffer): ImageSize | null {
	return webpSize(buf) ?? pngSize(buf) ?? jpegSize(buf);
}

/** Intrinsic pixel size for a file under `public/`. Used so iOS can reserve layout before decode. */
export function readPublicImageSize(src: string): ImageSize | null {
	const filePath = publicFilePath(src);
	if (!filePath) return null;

	if (cache.has(filePath)) return cache.get(filePath) ?? null;

	try {
		const size = readSize(readFileSync(filePath));
		const valid = size && size.width > 0 && size.height > 0 ? size : null;
		cache.set(filePath, valid);
		return valid;
	} catch {
		cache.set(filePath, null);
		return null;
	}
}

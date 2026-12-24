// The photo library: everything serve.mjs (the uploader) does to photos and the photo list.
//
//   src/photos/<name>.jpg          3200px web copy of a photo on the site (metadata/GPS stripped)
//   src/photos/thumbs/<name>.jpg   800px grid copy
//   staging/<name>.jpg (+ thumbs/) hidden photos: in the studio, not on the site, not in git
//   staging/deleted/               photos deleted in the studio, kept in case you want one back
//   staging/library.json           the full library (what the studio works from; not in git)
//   src/photos.json                the public part of it, which the site reads
//
// The library:
//   { "albums": [{ "slug": "chicago", "title": "chicago", "order": ["b.jpg", "a.jpg"] }, ...],
//     "photos": [{ "file": "x.jpg", "w": 2048, "h": 1365, "tags": ["chicago"],
//                  "date": "2024-05-03T19:50:22", "hidden": true, "dhash": "..." }, ...] }
// Photos are listed in the order "all" shows them (newest uploads first). An album's
// optional "order" is its own photo order. "date" is when the photo was taken (from the
// file, or typed in). "dhash" is a fingerprint used to spot duplicate uploads.
// src/photos.json has only the photos that aren't hidden, and only file/w/h/tags/date.

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = path.join(ROOT, 'src');
const PHOTOS = path.join(SRC, 'photos');
const MANIFEST = path.join(SRC, 'photos.json');
export const STAGING = path.join(ROOT, 'staging');
const DELETED = path.join(STAGING, 'deleted');
const LOCAL = path.join(STAGING, 'library.json');

const FULL = 3200; // long edge of the viewer image (sharp on big high-resolution screens; never enlarged)
const THUMB = 800; // long edge of the grid image

// Typing the name on the left gives the album on the right, so an album isn't made twice.
// Add a line for any other short name you use (left side in lower case).
const SHORT_NAMES = {
    'sf': 'san francisco',
    'la': 'los angeles',
    'new york': 'nyc',
    'new york city': 'nyc',
};

export const IMAGE = /\.(jpe?g|png|webp|tiff?|gif|avif)$/i;
export const UNSUPPORTED = /\.(heic|heif|raw|cr2|cr3|nef|arw|dng|psd)$/i;
// iPhone photos. sharp can't decode them, but macOS can (sips), so on a Mac they're
// turned into a JPEG first (EXIF, including the date taken, comes along).
export const HEIC = /\.(heic|heif)$/i;
export const canReadHeic = process.platform === 'darwin';

const execFileP = promisify(execFile);

// HEIC buffer -> JPEG buffer.
export async function heicToJpeg(input) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whatwesee-heic-'));
    try {
        const src = path.join(dir, 'in.heic');
        await fs.writeFile(src, input);
        const out = path.join(dir, 'out.jpg');
        await execFileP('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', src, '--out', out]);
        return await fs.readFile(out);
    } catch (err) {
        throw new Error(`couldn't convert this iPhone photo (${String(err.stderr || err.message).trim().split('\n')[0]})`);
    } finally {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

const slugify = (s) =>
    String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const exists = (p) => fs.stat(p).then(() => true, () => false);
const mtime = (p) => fs.stat(p).then((s) => s.mtimeMs, () => 0);

let sharpLib = null;
async function loadSharp() {
    // loaded on first use, so tag edits work even before `npm install`
    sharpLib ??= (await import('sharp')).default;
    return sharpLib;
}

/* Where a photo's files are */

const dirOf = (p) => (p.hidden ? STAGING : PHOTOS);
const fullPath = (p) => path.join(dirOf(p), p.file);
const thumbPath = (p) => path.join(dirOf(p), 'thumbs', p.file);

/* Images */

// Does this colour profile hold more colour than sRGB (Display P3 from iPhones and most
// HEICs, Adobe RGB from some scanners)? Profiles name themselves inconsistently, so read
// the red primary instead: its X value (the rXYZ tag) is 0.436 for sRGB, 0.515 for
// Display P3 and 0.610 for Adobe RGB. Profiles without one (gray, CMYK) count as not wide.
function isWideGamut(icc) {
    if (!icc || icc.length < 132) return false;
    const tags = icc.readUInt32BE(128);
    for (let i = 0; i < tags && 132 + i * 12 + 12 <= icc.length; i++) {
        const at = 132 + i * 12;
        if (icc.toString('latin1', at, at + 4) !== 'rXYZ') continue;
        const offset = icc.readUInt32BE(at + 4);
        if (offset + 12 > icc.length || icc.toString('latin1', offset, offset + 4) !== 'XYZ ') return false;
        return icc.readInt32BE(offset + 8) / 65536 > 0.47; // s15Fixed16 number
    }
    return false;
}

// Makes the 3200px and 800px copies of `input` (the image file's bytes) as <name>,
// in src/photos/ or (hidden) staging/.
export async function makeWebCopies(input, name, { hidden = false } = {}) {
    const sharp = await loadSharp();
    const p = { file: name, hidden };
    await fs.mkdir(path.dirname(thumbPath(p)), { recursive: true });
    // Wide-colour photos stay wide: saved as Display P3 instead of squeezed into sRGB.
    // Browsers on P3 screens (Macs, iPhones) show the full colours; others map them to sRGB.
    const { icc } = await sharp(input, { failOn: 'none' }).metadata();
    const wide = isWideGamut(icc);
    // rotate() bakes in the EXIF orientation; sharp drops all metadata
    // (including GPS location) from the output by default, except the colour profile
    // withIccProfile() attaches.
    const make = (size, dest, quality) => {
        const img = sharp(input, { failOn: 'none' })
            .rotate()
            .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true });
        if (wide) img.withIccProfile('p3');
        return img.jpeg({ quality, mozjpeg: true }).toFile(dest);
    };
    try {
        const info = await make(FULL, fullPath(p), 82);
        await make(THUMB, thumbPath(p), 78);
        return { w: info.width, h: info.height };
    } catch (err) {
        await fs.rm(fullPath(p), { force: true }); // don't leave half a photo behind
        throw err;
    }
}

// A file name not used yet: sunset.jpg, sunset-2.jpg, ...
export async function uniqueName(lib, base) {
    // the film lab names scans <name><roll>-<frame>: always use the same name
    const stem = slugify(base).replace(/^[a-z]+(?=\d{3,}(-r\d+)?-\d+(-\d+[a-z]?)?$)/, 'jcretella') || 'photo';
    const taken = new Set(lib.photos.map((p) => p.file));
    for (let n = 1; ; n++) {
        const name = n === 1 ? `${stem}.jpg` : `${stem}-${n}.jpg`;
        if (taken.has(name)) continue;
        if (await exists(path.join(PHOTOS, name))) continue;
        if (await exists(path.join(STAGING, name))) continue;
        return name;
    }
}

// Share-preview image (og.jpg, 1200x630). Made once from the first landscape photo;
// delete src/og.jpg to regenerate it, or drop in your own 1200x630 JPEG.
export async function ensureShareImage(lib) {
    const target = path.join(SRC, 'og.jpg');
    if (await exists(target)) return;
    const shown = lib.photos.filter((p) => !p.hidden);
    // a landing-page photo if there is one (wide first), else the first wide photo
    const covers = shown.filter((p) => p.tags.includes('cover'));
    const pick = covers.find((p) => p.w > p.h) || covers[0] || shown.find((p) => p.w > p.h) || shown[0];
    if (!pick) return;
    const sharp = await loadSharp();
    await sharp(fullPath(pick))
        .resize(1200, 630, { fit: 'cover', position: 'attention' })
        .jpeg({ quality: 82, mozjpeg: true })
        .toFile(target);
    console.log('made src/og.jpg (share preview)');
}

/* When a photo was taken: EXIF DateTimeOriginal (or CreateDate, or DateTime) */

// "2024:05:03 19:50:22" from a TIFF/EXIF block -> "2024-05-03T19:50:22"
function exifDate(block) {
    if (!block || block.length < 8) return null;
    let tiff = block;
    if (tiff.toString('latin1', 0, 6) === 'Exif\0\0') tiff = tiff.subarray(6);
    const order = tiff.toString('latin1', 0, 2);
    if (order !== 'II' && order !== 'MM') return null;
    const le = order === 'II';
    const u16 = (o) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
    const u32 = (o) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));

    const readIfd = (offset) => {
        const tags = new Map();
        if (offset + 2 > tiff.length) return tags;
        const n = u16(offset);
        for (let k = 0; k < n; k++) {
            const e = offset + 2 + k * 12;
            if (e + 12 > tiff.length) break;
            tags.set(u16(e), { type: u16(e + 2), count: u32(e + 4), at: e + 8 });
        }
        return tags;
    };
    const text = (t) => {
        if (!t || t.type !== 2 || t.count < 19) return null;
        const start = t.count > 4 ? u32(t.at) : t.at;
        if (start + 19 > tiff.length) return null;
        const s = tiff.toString('latin1', start, start + 19);
        const m = s.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
        if (!m || Number(m[1]) < 1830 || m[2] === '00') return null;
        return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
    };

    try {
        const ifd0 = readIfd(u32(4));
        const exifPtr = ifd0.get(0x8769);
        const exif = exifPtr ? readIfd(u32(exifPtr.at)) : new Map();
        return text(exif.get(0x9003)) || text(exif.get(0x9004)) || text(ifd0.get(0x0132));
    } catch {
        return null;
    }
}

// Capture date + duplicate fingerprint of an uploaded photo. Either can come back empty.
export async function inspect(buf) {
    try {
        const sharp = await loadSharp();
        return { date: exifDate((await sharp(buf).metadata()).exif), dhash: await dhash(buf) };
    } catch {
        return { date: null, dhash: null }; // unreadable: makeWebCopies reports it
    }
}

/* Duplicates: a 64-bit "difference hash" survives resizing and re-saving */

async function dhash(input) {
    const sharp = await loadSharp();
    const px = await sharp(input, { failOn: 'none' }).rotate().greyscale()
        .resize(9, 8, { fit: 'fill' }).raw().toBuffer();
    let bits = '';
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) bits += px[y * 9 + x] < px[y * 9 + x + 1] ? '1' : '0';
    }
    return BigInt(`0b${bits}`).toString(16).padStart(16, '0');
}

const distance = (a, b) => {
    let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
    let n = 0;
    while (x) {
        n += Number(x & 1n);
        x >>= 1n;
    }
    return n;
};

export function findDuplicate(lib, hash) {
    if (!hash) return null;
    return lib.photos.find((p) => p.dhash && distance(p.dhash, hash) <= 5) || null;
}

/* Tags */

// Turns what was typed into tag slugs. Accepts an existing slug, an existing
// album name, or new text (which creates an album named exactly as typed).
export function resolveTags(lib, texts = []) {
    const out = [];
    for (const raw of texts) {
        const typed = String(raw).trim().replace(/\s+/g, ' ');
        if (!typed) continue;
        const text = SHORT_NAMES[typed.toLowerCase()] || typed;
        const lower = text.toLowerCase();
        let album =
            lib.albums.find((a) => a.slug === text) ||
            lib.albums.find((a) => a.title.toLowerCase() === lower) ||
            lib.albums.find((a) => a.slug === slugify(text));
        if (!album) {
            const slug = slugify(text);
            if (!slug) continue;
            album = { slug, title: text };
            lib.albums.push(album);
        }
        if (!out.includes(album.slug)) out.push(album.slug);
    }
    return out;
}

// Albums = tags in use. Keeps names and order, adds new tags at the end,
// drops tags no photo has any more.
function syncAlbums(lib) {
    const used = new Set(lib.photos.flatMap((p) => p.tags));
    const seen = new Set();
    lib.albums = lib.albums.filter((a) => used.has(a.slug) && !seen.has(a.slug) && seen.add(a.slug));
    for (const p of lib.photos) {
        for (const t of p.tags) {
            if (seen.has(t)) continue;
            seen.add(t);
            lib.albums.push({ slug: t, title: t });
        }
    }
    // an album's own photo order only lists photos that still have its tag
    for (const a of lib.albums) {
        if (!a.order) continue;
        const tagged = new Set(lib.photos.filter((p) => p.tags.includes(a.slug)).map((p) => p.file));
        a.order = [...new Set(a.order)].filter((f) => tagged.has(f));
        if (!a.order.length) delete a.order;
    }
}

// Photos in an album, in that album's own order. Photos not placed yet (newly
// tagged) come first, newest first; same rule as src/app.js and the upload page.
function albumPhotos(lib, slug) {
    const album = lib.albums.find((a) => a.slug === slug);
    const tagged = lib.photos.filter((p) => p.tags.includes(slug));
    if (!album?.order) return tagged;
    const rank = new Map(album.order.map((f, i) => [f, i]));
    return [...tagged.filter((p) => !rank.has(p.file)), ...tagged.filter((p) => rank.has(p.file)).sort((a, b) => rank.get(a.file) - rank.get(b.file))];
}

// Folds album `from` into album `into`: its photos get `into`'s tag instead.
export function mergeAlbums(lib, from, into) {
    const a = lib.albums.find((x) => x.slug === from);
    const b = lib.albums.find((x) => x.slug === into);
    if (!a || !b || a === b) return false;
    const order = albumPhotos(lib, into).map((p) => p.file);
    for (const p of albumPhotos(lib, from)) {
        p.tags = p.tags.filter((t) => t !== from);
        if (!p.tags.includes(into)) p.tags.push(into);
        if (!order.includes(p.file)) order.push(p.file);
    }
    b.order = order;
    if (a.note && !b.note) b.note = a.note;
    return true;
}

// Sorts "all" (no album) or one album by date taken; photos without a date go last.
export function sortByDate(lib, album, newestFirst) {
    const list = album ? albumPhotos(lib, album) : [...lib.photos];
    const at = new Map(list.map((p, i) => [p, i]));
    list.sort((x, y) => {
        if (!x.date || !y.date) return (x.date ? -1 : y.date ? 1 : 0) || at.get(x) - at.get(y);
        const c = x.date < y.date ? -1 : x.date > y.date ? 1 : 0;
        return (newestFirst ? -c : c) || at.get(x) - at.get(y);
    });
    if (album) lib.albums.find((a) => a.slug === album).order = list.map((p) => p.file);
    else lib.photos = list;
}

// Moves photos on or off the site (their files go to src/photos/ or staging/).
export async function setHidden(lib, files, hidden) {
    for (const file of files) {
        const p = lib.photos.find((x) => x.file === file);
        if (!p || Boolean(p.hidden) === hidden) continue;
        const from = { ...p };
        if (hidden) p.hidden = true;
        else delete p.hidden;
        await fs.mkdir(path.dirname(thumbPath(p)), { recursive: true });
        await fs.rename(fullPath(from), fullPath(p));
        await fs.rename(thumbPath(from), thumbPath(p)).catch(() => {});
    }
}

// Takes photos out of the studio and off the site. The full-size copy is kept in
// staging/deleted/: drop it on the upload page to bring the photo back.
export async function removePhotos(lib, files) {
    await fs.mkdir(DELETED, { recursive: true });
    for (const file of files) {
        const p = lib.photos.find((x) => x.file === file);
        if (!p) continue;
        await fs.rename(fullPath(p), path.join(DELETED, `${Date.now()}-${p.file}`)).catch((err) => {
            if (err.code !== 'ENOENT') throw err; // already gone is fine
        });
        await fs.rm(thumbPath(p), { force: true });
        lib.photos = lib.photos.filter((x) => x !== p);
    }
}

/* Reading and saving */

function normalize(data) {
    const photos = (Array.isArray(data.photos) ? data.photos : [])
        .filter((p) => p && typeof p.file === 'string' && !p.file.includes('/'))
        .map((p) => {
            const photo = {
                file: p.file,
                w: Number(p.w) || 0,
                h: Number(p.h) || 0,
                tags: [...new Set((Array.isArray(p.tags) ? p.tags : []).filter((t) => typeof t === 'string' && t))],
            };
            if (typeof p.date === 'string' && p.date) photo.date = p.date;
            if (p.hidden) photo.hidden = true;
            if (typeof p.dhash === 'string' && /^[0-9a-f]{16}$/.test(p.dhash)) photo.dhash = p.dhash;
            return photo;
        });
    const albums = (Array.isArray(data.albums) ? data.albums : [])
        .filter((a) => a && typeof a.slug === 'string' && a.slug)
        .map((a) => {
            const album = { slug: a.slug, title: String(a.title || a.slug) };
            if (Array.isArray(a.order)) album.order = a.order.filter((f) => typeof f === 'string');
            const note = cleanNote(a.note);
            if (note) album.note = note;
            return album;
        });
    return { albums, photos };
}

// An album's note: plain text shown above its photos. Blank line = new paragraph.
const NOTE_MAX = 4000;
export function cleanNote(v) {
    if (typeof v !== 'string') return '';
    return v.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTE_MAX);
}

async function readJsonFile(file, label) {
    let text = '';
    try {
        text = await fs.readFile(file, 'utf8');
    } catch (err) {
        // missing = nothing yet. Anything else (e.g. no permission) must stop here,
        // or the next save would overwrite the real list with an empty one.
        if (err.code !== 'ENOENT') throw err;
        return null;
    }
    if (!text.trim()) return null;
    try {
        return JSON.parse(text);
    } catch (err) {
        throw new Error(`${label} is not valid JSON (${err.message}); fix it before adding photos`);
    }
}

export async function readLibrary() {
    const pub = await readJsonFile(MANIFEST, 'src/photos.json');
    const local = await readJsonFile(LOCAL, 'staging/library.json');
    if (!local) return normalize(pub || {});
    if (!pub || (await mtime(LOCAL)) >= (await mtime(MANIFEST))) return normalize(local);

    // src/photos.json changed since the studio last saved (an older version of the
    // studio, or a git pull): it wins for what's on the site; keep the studio's extras.
    const lib = normalize(pub);
    const extra = normalize(local);
    const byFile = new Map(extra.photos.map((p) => [p.file, p]));
    for (const p of lib.photos) {
        const e = byFile.get(p.file);
        if (e?.dhash) p.dhash = e.dhash;
        if (e?.date && !p.date) p.date = e.date;
    }
    const onSite = new Set(lib.photos.map((p) => p.file));
    lib.photos.push(...extra.photos.filter((p) => p.hidden && !onSite.has(p.file)));
    for (const a of extra.albums) if (!lib.albums.some((b) => b.slug === a.slug)) lib.albums.push(a);
    return lib;
}

// One line per photo/album keeps git diffs readable.
const jsonLines = (lib) => {
    const list = (items) => (items.length ? `[\n${items.map((x) => '  ' + JSON.stringify(x)).join(',\n')}\n ]` : '[]');
    return `{\n "albums": ${list(lib.albums)},\n "photos": ${list(lib.photos)}\n}\n`;
};

async function writeIfChanged(file, text) {
    const prev = await fs.readFile(file, 'utf8').catch(() => '');
    if (text === prev) return false;
    await fs.mkdir(path.dirname(file), { recursive: true });
    // write beside it, then swap: a crash halfway can't leave a broken list
    await fs.writeFile(`${file}.tmp`, text);
    await fs.rename(`${file}.tmp`, file);
    return true;
}

async function writeLibrary(lib) {
    syncAlbums(lib);
    const shown = lib.photos.filter((p) => !p.hidden);
    const onSite = new Set(shown.map((p) => p.file));
    const pub = {
        albums: lib.albums
            .filter((a) => shown.some((p) => p.tags.includes(a.slug)))
            .map((a) => {
                const album = { slug: a.slug, title: a.title };
                if (a.note) album.note = a.note;
                const order = a.order?.filter((f) => onSite.has(f));
                if (order?.length) album.order = order;
                return album;
            }),
        photos: shown.map(({ file, w, h, tags, date }) => (date ? { file, w, h, tags, date } : { file, w, h, tags })),
    };
    const a = await writeIfChanged(MANIFEST, jsonLines(pub));
    const b = await writeIfChanged(LOCAL, jsonLines(lib));
    // keep the local file at least as new as the public one (see readLibrary)
    if (a && !b) await fs.utimes(LOCAL, new Date(), new Date()).catch(() => {});
    return a || b;
}

// Changes and publishing wait their turn, so two never overlap.
let queue = Promise.resolve();
function inTurn(fn) {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
}

// Runs fn(lib) on the library, saves it, and returns it.
export const withLibrary = (fn) => inTurn(async () => {
    const lib = await readLibrary();
    await fn(lib);
    await writeLibrary(lib);
    return lib;
});

// Fills in missing duplicate fingerprints. They're only stored on this computer, so a
// fresh copy of the project starts without them.
export const addFingerprints = () => withLibrary(async (lib) => {
    for (const p of lib.photos) p.dhash ??= await dhash(fullPath(p)).catch(() => undefined);
});

/* Publishing */

const git = (args) =>
    execFileP('git', args, { cwd: ROOT, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });

// True when there are changes not on GitHub yet (photos, and anything else in the project).
export async function hasUnpublished() {
    const { stdout: local } = await git(['status', '--porcelain']);
    if (local.trim()) return true;
    try {
        const { stdout } = await git(['rev-list', '--count', '@{u}..HEAD']);
        return Number(stdout.trim()) > 0;
    } catch {
        return false;
    }
}

// Commits everything that changed (photos, and any other edits; .gitignore'd files,
// like staging/, stay out), brings in anything newer from GitHub (say, a publish from
// another copy of this folder), and pushes. GitHub Pages redeploys when src/ changed.
export const publish = () => inTurn(async () => {
    if (!(await hasUnpublished())) return 'nothing new to publish';
    await git(['add', '-A']);
    const { stdout: staged } = await git(['diff', '--cached', '--name-only']);
    if (staged.trim()) await git(['commit', '-m', 'update photos']);
    try {
        await git(['pull', '--rebase']);
    } catch (err) {
        const clash = await git(['rebase', '--abort']).then(() => true, () => false);
        if (!clash) throw err; // no internet, not signed in, ...
        throw new Error('GitHub has different changes to the same lines, probably published from another copy of this folder. Nothing was lost or published; see "If publishing fails" in README.md');
    }
    await git(['push']);
    return 'published — the live site updates in a minute or two';
});

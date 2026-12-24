// The site: album list, photo grid, landing page, about page and desktop photo viewer.
// Phones open photos in phone-viewer.js instead.
//
// photos.json (written by the studio) looks like this:
//   { albums: [{ slug, title, note?, order? }], photos: [{ file, w, h, tags: [slug], date? }] }
// Each tag is an album, and a photo can be in several.

import { createPhoneViewer } from './phone-viewer.js';

/* Settings */

const SITE = 'what we see is what we are — j cretella';

// The album list has two columns: these albums (by slug) in the first, every other album in the
// second, with the years last. Add a new place here to put it with the other places.
const PLACES = ['japan', 'los-angeles', 'san-francisco', 'nyc', 'new-mexico', 'joshua-tree'];

// Photos with these tags are the landing page's picks. They're never shown as albums.
const COVER_TAG = 'cover';
const PHONE_COVER_TAG = 'phone-cover'; // for phones; vertical photos only

const phone = window.matchMedia('(max-width: 860px)'); // same width as in styles.css

/* What's showing now */

let albums = [];
let photos = [];
let page = null; // 'grid', 'cover' or 'about'
let view = ''; // the album's slug; '' is every photo ("all")
let list = []; // the photos the viewer steps through
let cover = null; // the landing page's photo, picked once per visit
let coverIsPhone = false; // which size it was picked for

/* Helpers */

const $ = (id) => document.getElementById(id);

// el('a', { href: '#all' }, 'all') -> <a href="#all">all</a>
function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

const random = (pool) => pool[Math.floor(Math.random() * pool.length)];
const albumHash = (slug) => (slug ? `#album/${slug}` : '#all');
const photoHash = (p) => (view ? `#album/${view}/${p.file}` : `#photo/${p.file}`);
const albumsOf = (p) => albums.filter((a) => p.tags.includes(a.slug));

// An album's photos in its own order (set in the studio). Photos not placed yet come first.
function inAlbum(slug) {
    const order = albums.find((a) => a.slug === slug)?.order || [];
    // indexOf gives -1 for a photo that isn't placed, which sorts it to the front
    return photos.filter((p) => p.tags.includes(slug))
        .sort((a, b) => order.indexOf(a.file) - order.indexOf(b.file));
}

function formatDate(date = '') {
    const [year, month, day] = date.slice(0, 10).split('-').map(Number);
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    return day ? `${day} ${months[month - 1]} ${year}` : '';
}

// Links to the albums a photo is in. The one you're looking at is plain text.
const albumLinks = (p) => albumsOf(p).map((a) => (a.slug === view
    ? el('span', { ariaCurrent: 'page' }, a.title)
    : el('a', { href: albumHash(a.slug) }, a.title)));

/* Album list */

function renderNav() {
    const isYear = (a) => /^\d{4}$/.test(a.slug);
    const places = PLACES.map((slug) => albums.find((a) => a.slug === slug)).filter(Boolean);
    const others = albums.filter((a) => !places.includes(a));
    const years = others.filter(isYear).sort((a, b) => b.slug.localeCompare(a.slug));
    const columns = [
        [{ slug: '', title: 'all' }, ...places],
        [...others.filter((a) => !isYear(a)), ...years],
    ];
    const current = page === 'grid' ? view : null;

    $('album-nav').hidden = !albums.length;
    $('album-nav').replaceChildren(...columns.map((column) => el('ul', {}, ...column.map((a) =>
        el('li', {}, el('a', { href: albumHash(a.slug), ariaCurrent: a.slug === current ? 'page' : null }, a.title))))));

    // phones: the button that opens the list is named after the album you're in
    const title = albums.find((a) => a.slug === current)?.title || 'all';
    const button = $('nav-toggle');
    button.textContent = current === null ? 'albums' : title;
    button.ariaLabel = current === null ? 'albums' : `albums, showing ${title}`;
    button.classList.toggle('is-current', current !== null);
    $('about-link').ariaCurrent = page === 'about' ? 'page' : null;
}

/* Pages */

function showPage(name, title) {
    page = name;
    document.title = title ? `${title} — ${SITE}` : SITE;
    $('gallery').hidden = name !== 'grid';
    $('gallery').replaceChildren(); // showGrid fills it
    $('cover').hidden = name !== 'cover';
    $('about').hidden = name !== 'about';
    renderNav();
    renderNote(name === 'grid' ? albums.find((a) => a.slug === view)?.note : '');
    window.scrollTo(0, 0);
}

function showGrid(slug) {
    const album = albums.find((a) => a.slug === slug);
    const next = album ? slug : '';
    if (page === 'grid' && view === next) return; // already there: keep the scroll position
    view = next;
    list = album ? inAlbum(slug) : photos;
    showPage('grid', album?.title);
    renderGrid();
}

function showCover() {
    view = '';
    list = photos;
    if (page === 'cover') return; // back from a photo opened on the cover
    if (!cover || coverIsPhone !== phone.matches) cover = pickCover();
    renderCover();
    showPage('cover');
}

function showAbout() {
    view = '';
    list = photos;
    showPage('about', 'about');
}

// The about text is in index.html. Until there is some, the page and its link stay hidden.
const hasAbout = () => $('about').textContent.trim() !== '';

/* Grid */

function renderGrid() {
    const tiles = list.map((p, i) => {
        const img = el('img', { width: p.w, height: p.h, alt: '', decoding: 'async', loading: i > 11 ? 'lazy' : 'eager', src: p.thumb });
        const tile = el('a', { className: 'tile', href: photoHash(p), ariaLabel: `open photo ${i + 1} of ${list.length}` }, img);
        tile.style.setProperty('--ar', (p.w / p.h).toFixed(4)); // styles.css sizes the rows with this
        tile.dataset.file = p.file;
        return tile;
    });
    $('gallery').classList.toggle('is-cols', phone.matches);
    if (!phone.matches) {
        $('gallery').replaceChildren(...tiles);
        return;
    }
    // phones: two columns. Each photo goes in the shorter one, so the order still reads left to right
    const columns = [el('div', { className: 'col' }), el('div', { className: 'col' })];
    const heights = [0, 0];
    list.forEach((p, i) => {
        const shorter = heights[0] <= heights[1] ? 0 : 1;
        columns[shorter].append(tiles[i]);
        heights[shorter] += p.h / p.w;
    });
    $('gallery').replaceChildren(...columns);
}

// An album's note is plain text: a blank line starts a new paragraph, web addresses become links.
function renderNote(note = '') {
    const link = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/;
    const paragraphs = note.trim().split(/\n\s*\n/).filter(Boolean);
    $('album-note').hidden = !paragraphs.length;
    $('album-note').replaceChildren(...paragraphs.map((text) => el('p', {},
        ...text.split('\n').flatMap((line, i) => [
            ...(i ? [el('br')] : []),
            // splitting on the pattern puts the addresses at the odd positions
            ...line.split(link).map((part, j) => (j % 2
                ? el('a', { href: part, rel: 'noopener' }, part.replace(/^https?:\/\//, ''))
                : part)),
        ]))));
}

/* Landing page: one photo, picked at random on each visit */

function pickCover() {
    coverIsPhone = phone.matches;
    const tagged = (tag) => (p) => p.tags.includes(tag);
    const tall = photos.filter((p) => p.h / p.w >= 1.2);
    const wide = photos.filter((p) => p.w / p.h >= 1.2);
    // the first of these that has any photos
    const pools = [
        ...(coverIsPhone ? [tall.filter(tagged(PHONE_COVER_TAG)), tall.filter(tagged(COVER_TAG)), tall] : []),
        photos.filter(tagged(COVER_TAG)),
        wide,
        photos,
    ];
    return random(pools.find((pool) => pool.length));
}

function renderCover() {
    const p = cover;
    // phones get the small copy, which is plenty at that width
    const picture = el('picture', {},
        el('source', { media: phone.media, srcset: p.thumb }),
        el('img', { width: p.w, height: p.h, alt: '', decoding: 'async', src: p.full }));
    const frame = el('div', { className: 'cover-link' }, picture);
    frame.style.backgroundImage = `url("${p.thumb}")`; // shows while the full copy loads
    // phones: tapping opens the photo in its smallest album, so a place beats "b/w" or "color"
    frame.addEventListener('click', () => {
        if (!phone.matches) return;
        const [home] = albumsOf(p).sort((a, b) => inAlbum(a.slug).length - inAlbum(b.slug).length);
        location.hash = home ? `#album/${home.slug}/${p.file}` : `#photo/${p.file}`;
    });

    const caption = el('figcaption', { className: 'cover-meta' }, el('span', { className: 'cover-tags' }, ...albumLinks(p)));
    if (p.date) caption.append(el('time', { className: 'cover-date', dateTime: p.date.slice(0, 10) }, formatDate(p.date)));
    $('cover').style.setProperty('--ar', (p.w / p.h).toFixed(4));
    $('cover').replaceChildren(frame, caption);
}

/* Desktop viewer */

const box = $('lightbox');
const boxImg = $('lb-img');
let index = -1; // the open photo's place in `list`
let opener = null; // what had focus before it opened

function showInBox(i) {
    index = i;
    boxImg.classList.add('is-loading');
    boxImg.src = list[i].full;
    $('lb-count').textContent = `${i + 1} of ${list.length}`;
    $('lb-tags').replaceChildren(...albumLinks(list[i]));
    $('lb-prev').disabled = i === 0;
    $('lb-next').disabled = i === list.length - 1;
    // have the photos on either side ready
    for (const p of [list[i - 1], list[i + 1]]) if (p) new Image().src = p.full;
}

function openBox(i) {
    if (box.hidden) {
        opener = document.activeElement;
        box.hidden = false;
        document.body.classList.add('no-scroll');
        box.focus(); // the viewer itself, not a button, so no focus ring shows
    }
    showInBox(i);
}

function closeBox() {
    if (box.hidden) return;
    setFullScreen(false);
    box.hidden = true;
    document.body.classList.remove('no-scroll');
    boxImg.removeAttribute('src');
    opener?.focus();
}

function step(by) {
    if (!list[index + by]) return;
    showInBox(index + by);
    history.replaceState(null, '', photoHash(list[index]));
}

// Clicking the photo hides the controls, turns the background black and asks for real full screen.
function setFullScreen(on) {
    box.classList.toggle('is-immersive', on);
    if (on) box.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

boxImg.addEventListener('load', () => boxImg.classList.remove('is-loading'));
boxImg.addEventListener('click', () => setFullScreen(!box.classList.contains('is-immersive')));
document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) box.classList.remove('is-immersive');
});
$('lb-close').addEventListener('click', leavePhoto);
$('lb-prev').addEventListener('click', () => step(-1));
$('lb-next').addEventListener('click', () => step(1));

document.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'Escape') leavePhoto();
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'Tab') {
        // keep the focus inside the viewer
        const stops = [...box.querySelectorAll('button:enabled, a')];
        const at = stops.indexOf(document.activeElement);
        const next = e.shiftKey ? Math.max(at, 0) - 1 : at + 1;
        e.preventDefault();
        stops.at(next % stops.length).focus();
    }
});

// tablets: swipe sideways
let touch = null;
box.addEventListener('touchstart', (e) => { touch = e.changedTouches[0]; }, { passive: true });
box.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touch.clientX;
    const dy = e.changedTouches[0].clientY - touch.clientY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
}, { passive: true });

/* Phone viewer */

const phoneViewer = createPhoneViewer({
    onShow(p, swiped) {
        $('pv-tags').replaceChildren(...albumLinks(p));
        if (swiped) history.replaceState(null, '', photoHash(p));
    },
    onClose: leavePhoto,
});

/* Opening and closing photos, and page addresses:
     #   landing page        #album/<tag>           #photo/<file>
     #all   #about           #album/<tag>/<file>    (old links like #photo/<album>/<file> work too) */

function openPhoto(p) {
    if (phone.matches) phoneViewer.open(list, list.indexOf(p));
    else openBox(list.indexOf(p));
}

function closePhoto() {
    closeBox();
    const last = phoneViewer.close();
    // back on the grid, with the last photo you looked at in view
    if (last) document.querySelector(`[data-file="${CSS.escape(last.file)}"]`)?.scrollIntoView({ block: 'nearest' });
}

// changes the address, which makes route() close the photo
function leavePhoto() {
    location.hash = page === 'cover' ? '' : albumHash(view);
}

function route() {
    const [kind, ...rest] = decodeURIComponent(location.hash.slice(1)).split('/');
    toggleMenu(false);

    const file = kind === 'photo' ? rest.at(-1) : rest[1];
    // some photos were renamed: links with the old name still match on the rest of it
    const number = (name = '') => name.replace(/^[a-z]+/, '');
    const photo = photos.find((p) => p.file === file)
        || photos.find((p) => /^\d/.test(number(file)) && number(p.file) === number(file));
    if (photo && kind === 'album') {
        const slug = albumsOf(photo).some((a) => a.slug === rest[0]) ? rest[0] : '';
        if (slug && page === 'cover' && phone.matches) {
            // opened from the cover: step through its album, but keep the cover underneath
            view = slug;
            list = inAlbum(slug);
        } else {
            showGrid(slug);
        }
        return openPhoto(photo);
    }
    if (photo && kind === 'photo') {
        if (!list.includes(photo)) showGrid('');
        return openPhoto(photo);
    }

    closePhoto();
    if (kind === 'album') showGrid(rest[0]);
    else if (kind === 'all') showGrid('');
    else if (kind === 'about' && hasAbout()) showAbout();
    else showCover();
}

/* Start */

function toggleMenu(open) {
    document.querySelector('.layout').classList.toggle('nav-open', open);
    $('nav-toggle').ariaExpanded = String(open);
}
$('nav-toggle').addEventListener('click', () => toggleMenu($('nav-toggle').ariaExpanded !== 'true'));

function start(data) {
    photos = data.photos.map((p) => ({ ...p, full: `photos/${p.file}`, thumb: `photos/thumbs/${p.file}` }));
    albums = data.albums.filter((a) => a.slug !== COVER_TAG && a.slug !== PHONE_COVER_TAG);
    if (!photos.length) throw new Error('photos.json has no photos');
    $('status').hidden = true;
    $('about-link').hidden = !hasAbout();
    route();
    window.addEventListener('hashchange', route);
    // the window crossed the phone width: lay the page out again
    phone.addEventListener('change', () => {
        closePhoto();
        // but keep the cover if a photo opened from it is showing
        if (page !== 'cover' || !location.hash.slice(1)) page = null;
        route();
    });
}

$('copyright').textContent = `© ${new Date().getFullYear()} j cretella`;
history.scrollRestoration = 'manual';

fetch('photos.json', { cache: 'no-cache' })
    .then((res) => res.json())
    .then(start)
    .catch((err) => {
        console.error(err);
        $('status').textContent = 'no photos yet.';
    });

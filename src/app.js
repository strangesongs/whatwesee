(() => {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const navEl = $('album-nav');
    const galleryEl = $('gallery');
    const noteEl = $('album-note');
    const coverEl = $('cover');
    const statusEl = $('status');
    const lb = $('lightbox');
    const lbImg = $('lb-img');
    const lbCount = $('lb-count');
    const lbTags = $('lb-tags');
    const lbClose = $('lb-close');
    const lbPrev = $('lb-prev');
    const lbNext = $('lb-next');
    const layoutEl = document.querySelector('.layout');
    const navToggle = $('nav-toggle');
    const aboutEl = $('about');
    const aboutLink = $('about-link');
    // phones get their own viewer (pv): full screen on black, swipe between photos, tap to hide the
    // controls, fills the screen when the phone is turned. Desktop keeps the lightbox above.
    const pv = $('pv');
    const pvTrack = $('pv-track');
    const pvClose = $('pv-close');
    const pvCount = $('pv-count');
    const pvTags = $('pv-tags');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    const PAPER = themeMeta ? themeMeta.content : '#e8e8e8';
    const phone = window.matchMedia('(max-width: 860px)');

    const SITE = 'what we see is what we are — j cretella';

    // the copyright line under the contact details keeps the current year
    const copyrightEl = $('copyright');
    if (copyrightEl) copyrightEl.textContent = `© ${new Date().getFullYear()} j cretella`;
    const SWIPE = 40;
    const COVER_TAG = 'cover'; // photos tagged "cover" are the landing page's picks; never shown as an album
    // photos tagged "phone cover" are the picks on phones instead (vertical ones only, so they fill a
    // tall screen rather than a landscape cover shrinking to a strip); also never shown as an album
    const PHONE_COVER_TAG = 'phone-cover';
    const HIDDEN_TAGS = [COVER_TAG, PHONE_COVER_TAG];
    const COVER = Symbol('cover'); // renderedView while the landing page's cover photo is showing
    const ABOUT = Symbol('about'); // renderedView while the about page is showing
    // the album list has two columns: these albums (by slug) in the first, every other album in the
    // second, with the years last. Add a new place here to put it with the other places.
    const PLACES = ['japan', 'los-angeles', 'san-francisco', 'nyc', 'new-mexico', 'joshua-tree'];
    const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

    // photos.json: { albums: [{ slug, title, note? }], photos: [{ file, w, h, tags: [slug], date? }] }
    // Each tag is an album; a photo can be in several. '' is the "all" view (#all).
    // The landing page (#) shows one cover photo instead, picked at random on each load.
    let albums = [];
    let photos = [];
    let view = '';
    let renderedView = null;
    let list = [];
    let idx = -1;
    let opener = null;
    let touchX = null;
    let touchY = null;
    let cover = null;
    let coverIsPhone = false; // which size the current cover was picked for
    let pvIdx = -1;
    let pvList = null;
    let pvWidth = 0;

    const fullSrc = (p) => `photos/${p.file}`;
    const thumbSrc = (p) => `photos/thumbs/${p.file}`;
    const albumHash = (slug) => (slug ? `#album/${slug}` : '#all');
    const photoHash = (p) => (view ? `#album/${view}/${p.file}` : `#photo/${p.file}`);
    // an album's own order (set on the upload page); photos not placed yet come first
    function inAlbum(slug) {
        const album = albums.find((a) => a.slug === slug);
        const tagged = photos.filter((p) => p.tags.includes(slug));
        if (!album || !Array.isArray(album.order)) return tagged;
        const rank = new Map(album.order.map((f, i) => [f, i]));
        return [...tagged.filter((p) => !rank.has(p.file)),
            ...tagged.filter((p) => rank.has(p.file)).sort((a, b) => rank.get(a.file) - rank.get(b.file))];
    }

    function renderNav() {
        navEl.textContent = '';
        navEl.hidden = albums.length === 0;
        if (!albums.length) return;

        const isYear = (a) => /^\d{4}$/.test(a.slug);
        const others = albums.filter((a) => !PLACES.includes(a.slug));
        const places = PLACES.map((slug) => albums.find((a) => a.slug === slug)).filter(Boolean);
        const years = others.filter(isYear).sort((a, b) => b.slug.localeCompare(a.slug));
        const onAlbum = renderedView !== COVER && renderedView !== ABOUT;
        for (const column of [
            [{ slug: '', title: 'all' }, ...places],
            [...others.filter((a) => !isYear(a)), ...years],
        ]) {
            const ul = document.createElement('ul');
            for (const a of column) {
                const link = document.createElement('a');
                link.href = albumHash(a.slug);
                link.textContent = a.title;
                if (onAlbum && a.slug === view) link.setAttribute('aria-current', 'page');
                const li = document.createElement('li');
                li.appendChild(link);
                ul.appendChild(li);
            }
            navEl.appendChild(ul);
        }

        // phones: the button that opens the list is named after the album you're in
        const current = albums.find((a) => a.slug === view);
        navToggle.textContent = !onAlbum ? 'albums' : current ? current.title : 'all';
        navToggle.setAttribute('aria-label', onAlbum ? `albums, showing ${navToggle.textContent}` : 'albums');
        navToggle.classList.toggle('is-current', onAlbum);
        if (renderedView === ABOUT) aboutLink.setAttribute('aria-current', 'page');
        else aboutLink.removeAttribute('aria-current');
    }

    function makeTile(p, i) {
            const a = document.createElement('a');
            a.className = 'tile';
            a.href = photoHash(p);
            a.style.setProperty('--ar', (p.w / p.h).toFixed(4));
            a.setAttribute('aria-label', `open photo ${i + 1} of ${list.length}`);
            a.dataset.file = p.file;

            const img = document.createElement('img');
            img.src = thumbSrc(p);
            img.width = p.w;
            img.height = p.h;
            img.alt = '';
            img.decoding = 'async';
            if (i > 11) img.loading = 'lazy';
            a.appendChild(img);
            return a;
    }

    function renderGrid() {
        const frag = document.createDocumentFragment();
        galleryEl.classList.toggle('is-cols', phone.matches);
        if (phone.matches) {
            // phones: two columns, each photo at its real shape; each goes in the shorter column so
            // the album order still reads left-to-right, top-to-bottom
            const cols = [document.createElement('div'), document.createElement('div')];
            const height = [0, 0];
            list.forEach((p, i) => {
                const k = height[0] <= height[1] ? 0 : 1;
                cols[k].appendChild(makeTile(p, i));
                height[k] += p.h / p.w;
            });
            cols.forEach((c) => {
                c.className = 'col';
                frag.appendChild(c);
            });
        } else {
            list.forEach((p, i) => frag.appendChild(makeTile(p, i)));
        }
        galleryEl.textContent = '';
        galleryEl.appendChild(frag);
    }

    // An album's note: plain text. Blank line = new paragraph, line break kept,
    // web addresses become links. Built from text nodes, never HTML.
    const URL_RE = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g;
    function renderNote(album) {
        noteEl.textContent = '';
        const text = album && typeof album.note === 'string' ? album.note.trim() : '';
        noteEl.hidden = !text;
        if (!text) return;
        for (const para of text.split(/\n\s*\n/)) {
            const p = document.createElement('p');
            para.split('\n').forEach((line, i) => {
                if (i) p.appendChild(document.createElement('br'));
                line.split(URL_RE).forEach((part, j) => {
                    if (!part) return;
                    if (j % 2) {
                        const a = document.createElement('a');
                        a.href = part;
                        a.textContent = part.replace(/^https?:\/\//, '');
                        a.rel = 'noopener';
                        p.appendChild(a);
                    } else {
                        p.appendChild(document.createTextNode(part));
                    }
                });
            });
            noteEl.appendChild(p);
        }
    }

    function setView(slug) {
        if (slug === renderedView) return;
        const album = albums.find((a) => a.slug === slug);
        view = album ? slug : '';
        renderedView = view;
        list = album ? inAlbum(slug) : photos;
        document.title = album ? `${album.title} — ${SITE}` : SITE;
        coverEl.hidden = true;
        galleryEl.hidden = false;
        aboutEl.hidden = true;
        window.scrollTo(0, 0);
        renderNav();
        renderNote(album);
        renderGrid();
    }

    /* Landing page: one landscape photo, scaled up where the grid would be.
       A new one is picked on every page load. Clicking it opens its album. */

    const random = (pool) => pool[Math.floor(Math.random() * pool.length)];
    const isTall = (p) => p.h / p.w >= 1.2;

    // desktop: photos tagged "cover", else any landscape, else anything
    function pickDesktopCover() {
        const chosen = photos.filter((p) => p.tags.includes(COVER_TAG));
        const wide = photos.filter((p) => p.w / p.h >= 1.2);
        return random(chosen.length ? chosen : wide.length ? wide : photos);
    }

    // phones: vertical photos tagged "phone cover", else vertical ones tagged "cover",
    // else any vertical photo, else the desktop pick
    function pickPhoneCover() {
        const tall = photos.filter(isTall);
        const pools = [
            tall.filter((p) => p.tags.includes(PHONE_COVER_TAG)),
            tall.filter((p) => p.tags.includes(COVER_TAG)),
            tall,
        ];
        const pool = pools.find((x) => x.length);
        return pool ? random(pool) : pickDesktopCover();
    }

    function pickCover() {
        coverIsPhone = phone.matches;
        return coverIsPhone ? pickPhoneCover() : pickDesktopCover();
    }

    // the photo's most specific album (fewest photos), so a place beats "b/w" or "color"
    function homeAlbum(p) {
        let best = null;
        let size = Infinity;
        for (const a of albums) {
            if (!p.tags.includes(a.slug)) continue;
            const n = inAlbum(a.slug).length;
            if (n < size) {
                best = a;
                size = n;
            }
        }
        return best;
    }

    function formatDate(d) {
        const m = typeof d === 'string' && d.match(/^(\d{4})-(\d{2})-(\d{2})/);
        return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
    }

    function renderCover() {
        const p = cover;
        const home = homeAlbum(p);
        coverEl.textContent = '';
        coverEl.style.setProperty('--ar', (p.w / p.h).toFixed(4));

        // desktop: the cover is just a picture (its album links are underneath, so a click on the
        // big photo doesn't send people to the album and on into the viewer by accident)
        const link = document.createElement('div');
        link.className = 'cover-link';
        // the small grid copy shows straight away underneath while the sharp one loads
        link.style.backgroundImage = `url("${thumbSrc(p)}")`;
        // phones: tapping opens it in the viewer, in the album it comes from; closing comes back here
        link.addEventListener('click', () => {
            if (!phone.matches) return;
            location.hash = home ? `#album/${home.slug}/${p.file}` : `#photo/${p.file}`;
        });
        // phones get the 800px grid copy (plenty at phone width, a fraction of the download)
        const picture = document.createElement('picture');
        const small = document.createElement('source');
        small.media = '(max-width: 860px)';
        small.srcset = thumbSrc(p);
        picture.appendChild(small);
        const img = document.createElement('img');
        img.src = fullSrc(p);
        img.width = p.w;
        img.height = p.h;
        img.alt = '';
        img.decoding = 'async';
        picture.appendChild(img);
        link.appendChild(picture);
        coverEl.appendChild(link);

        // underneath: the albums it's in (sidebar order) and the date it was taken
        const meta = document.createElement('figcaption');
        meta.className = 'cover-meta';
        const tags = document.createElement('span');
        tags.className = 'cover-tags';
        for (const a of albums.filter((x) => p.tags.includes(x.slug))) {
            const t = document.createElement('a');
            t.href = albumHash(a.slug);
            t.textContent = a.title;
            tags.appendChild(t);
        }
        meta.appendChild(tags);
        const date = formatDate(p.date);
        if (date) {
            const time = document.createElement('time');
            time.className = 'cover-date';
            time.dateTime = p.date.slice(0, 10);
            time.textContent = date;
            meta.appendChild(time);
        }
        coverEl.appendChild(meta);
    }

    function showCover() {
        if (renderedView === COVER) {
            // back from the viewer opened on the cover
            view = '';
            list = photos;
            return;
        }
        if (!cover || coverIsPhone !== phone.matches) cover = pickCover();
        view = '';
        renderedView = COVER;
        list = photos;
        document.title = SITE;
        renderNav();
        renderNote(null);
        aboutEl.hidden = true;
        galleryEl.textContent = '';
        galleryEl.hidden = true;
        renderCover();
        coverEl.hidden = false;
    }

    /* About page: the text is in index.html. Until there is some, the page and its link stay hidden. */
    const hasAbout = () => aboutEl.textContent.trim() !== '';

    function showAbout() {
        view = '';
        renderedView = ABOUT;
        list = photos;
        document.title = `about — ${SITE}`;
        renderNav();
        renderNote(null);
        coverEl.hidden = true;
        galleryEl.textContent = '';
        galleryEl.hidden = true;
        aboutEl.hidden = false;
        window.scrollTo(0, 0);
    }

    /* Viewer */

    function preload(i) {
        if (i < 0 || i >= list.length) return;
        const img = new Image();
        img.src = fullSrc(list[i]);
    }

    // the albums this photo is in, in sidebar order; each opens that album (and its note)
    function renderPhotoTags(p, el = lbTags) {
        el.textContent = '';
        for (const a of albums.filter((x) => p.tags.includes(x.slug))) {
            let item;
            if (a.slug === view) {
                item = document.createElement('span');
                item.setAttribute('aria-current', 'page');
            } else {
                item = document.createElement('a');
                item.href = albumHash(a.slug);
            }
            item.textContent = a.title;
            el.appendChild(item);
        }
        el.hidden = !el.childElementCount;
    }

    function show(i) {
        idx = i;
        const p = list[i];
        lbImg.classList.add('is-loading');
        lbImg.onload = () => lbImg.classList.remove('is-loading');
        lbImg.src = fullSrc(p);
        lbCount.textContent = `${i + 1} of ${list.length}`;
        renderPhotoTags(p);
        lbPrev.disabled = i === 0;
        lbNext.disabled = i === list.length - 1;
        preload(i - 1);
        preload(i + 1);
    }

    function openAt(i) {
        if (i < 0) return;
        if (lb.hidden) {
            opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
            lb.hidden = false;
            document.body.classList.add('no-scroll');
            lb.focus(); // the viewer itself, not the close button, so no focus ring shows on a tap
        }
        show(i);
    }

    /* Phone viewer: one slide per photo in a sideways scroller that snaps, so swiping follows
       the finger like the Photos app. Images load for the open photo and its neighbours. */

    function pvLoad(j) {
        const slide = pvTrack.children[j];
        if (!slide) return;
        const img = slide.firstChild;
        if (img.getAttribute('src')) return;
        const p = pvList[j];
        const long = Math.max(p.w, p.h);
        img.srcset = `${thumbSrc(p)} ${Math.round((800 * p.w) / long)}w, ${fullSrc(p)} ${p.w}w`;
        img.sizes = '100vw';
        img.src = thumbSrc(p);
    }

    function pvShow(i) {
        pvIdx = i;
        pvCount.textContent = `${i + 1} of ${pvList.length}`;
        renderPhotoTags(pvList[i], pvTags);
        pvLoad(i);
        pvLoad(i - 1);
        pvLoad(i + 1);
    }

    function openPv(i) {
        if (i < 0) return;
        if (pv.hidden) {
            pv.hidden = false;
            pv.classList.remove('is-bare');
            document.documentElement.classList.add('pv-open');
            document.body.classList.add('no-scroll');
            if (themeMeta) themeMeta.content = '#000';
            pv.focus();
        }
        if (pvList !== list) {
            pvList = list;
            pvTrack.textContent = '';
            for (const p of list) {
                const slide = document.createElement('div');
                slide.className = 'pv-slide';
                const img = document.createElement('img');
                img.alt = '';
                img.decoding = 'async';
                slide.appendChild(img);
                pvTrack.appendChild(slide);
            }
        }
        pvWidth = pvTrack.clientWidth;
        pvTrack.scrollLeft = i * pvWidth;
        pvShow(i);
    }

    function closePv() {
        if (pv.hidden) return;
        clearTimeout(tapTimer);
        gesture = null;
        zs = 1;
        zx = 0;
        zy = 0;
        const img = pvImg();
        if (img) {
            img.style.transition = 'none';
            img.style.transform = '';
        }
        pv.classList.remove('is-zoomed', 'is-dragging');
        pv.hidden = true;
        document.documentElement.classList.remove('pv-open');
        document.body.classList.remove('no-scroll');
        if (themeMeta) themeMeta.content = PAPER;
        // back on the grid with the last photo you looked at in view
        const p = pvList && pvList[pvIdx];
        const tile = p && galleryEl.querySelector(`[data-file="${CSS.escape(p.file)}"]`);
        if (tile) tile.scrollIntoView({ block: 'nearest' });
        pvIdx = -1;
    }

    function closeBox() {
        closePv();
        if (lb.hidden) return;
        setImmersive(false);
        lb.hidden = true;
        document.body.classList.remove('no-scroll');
        lbImg.removeAttribute('src');
        if (opener && document.contains(opener)) opener.focus();
        opener = null;
    }

    // full screen: tap the photo to hide the controls (black background); tap again to bring them back.
    // Where the browser allows it (not iPhone Safari), the browser's own chrome goes too.
    function setImmersive(on) {
        lb.classList.toggle('is-immersive', on);
        if (on && lb.requestFullscreen && !document.fullscreenElement) {
            lb.requestFullscreen().catch(() => {});
        } else if (!on && document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
        }
    }

    function step(d) {
        const n = idx + d;
        if (n < 0 || n >= list.length) return;
        show(n);
        history.replaceState(null, '', photoHash(list[n]));
    }

    function requestClose() {
        location.hash = renderedView === COVER ? '' : albumHash(view);
    }

    /* Routing:  # (cover)  |  #all  |  #album/<tag>  |  #album/<tag>/<file>  |  #photo/<file>
       (old links like #photo/<album>/<file> still open the photo) */

    function openPhoto(p) {
        if (phone.matches) openPv(list.indexOf(p));
        else openAt(list.indexOf(p));
    }

    function route() {
        const h = decodeURIComponent(location.hash.slice(1));
        const byFile = (file) => photos.find((p) => p.file === file);

        layoutEl.classList.remove('nav-open');
        navToggle.setAttribute('aria-expanded', 'false');

        let m = h.match(/^album\/([^/]+)\/([^/]+)$/);
        if (m && byFile(m[2])) {
            const p = byFile(m[2]);
            // phones, opened from the cover: view the photo in its album but keep the cover underneath
            if (phone.matches && renderedView === COVER && p.tags.includes(m[1]) && albums.some((a) => a.slug === m[1])) {
                view = m[1];
                list = inAlbum(view);
                openPhoto(p);
                return;
            }
            setView(p.tags.includes(m[1]) ? m[1] : '');
            openPhoto(p);
            return;
        }

        m = h.match(/^photo\/(?:[^/]+\/)?([^/]+)$/);
        if (m && byFile(m[1])) {
            const p = byFile(m[1]);
            if (!list.includes(p)) setView('');
            openPhoto(p);
            return;
        }

        closeBox();
        m = h.match(/^album\/([^/]+)$/);
        if (m) setView(m[1]);
        else if (h === 'all') setView('');
        else if (h === 'about' && hasAbout()) showAbout();
        else showCover();
    }

    function init(data) {
        photos = (Array.isArray(data.photos) ? data.photos : [])
            .filter((p) => p && p.file && p.w && p.h)
            .map((p) => ({ ...p, tags: Array.isArray(p.tags) ? p.tags : [] }));
        albums = (Array.isArray(data.albums) ? data.albums : [])
            .filter((a) => a && a.slug && !HIDDEN_TAGS.includes(a.slug) && inAlbum(a.slug).length);

        if (!photos.length) {
            statusEl.textContent = 'no photos yet.';
            return;
        }
        statusEl.hidden = true;
        aboutLink.hidden = !hasAbout();
        route();
        window.addEventListener('hashchange', route);
        // crossing the phone/desktop size: lay the page out again for the new size
        phone.addEventListener('change', () => {
            closeBox();
            // the cover too, unless a photo opened from it is showing (phones and desktop pick
            // from different photos, so showCover picks again for the new size)
            if (renderedView !== COVER || !location.hash.slice(1)) renderedView = null;
            route();
        });
    }

    /* Events */

    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

    navToggle.addEventListener('click', () => {
        const open = layoutEl.classList.toggle('nav-open');
        navToggle.setAttribute('aria-expanded', String(open));
    });

    pvClose.addEventListener('click', requestClose);
    /* Phone viewer gestures: tap = show/hide the controls, double-tap = zoom in at that spot (or back
       out), pinch = zoom, drag while zoomed = move around the photo, swipe down = close. Sideways swipes
       are the track's own scrolling. Zooming in swaps the 800px copy for the full one. */
    const ZOOM = 2.5;
    const MAX_ZOOM = 4;
    let zs = 1; // scale of the open photo
    let zx = 0; // its offset, px
    let zy = 0;
    let gesture = null;
    let lastTap = null;
    let tapTimer = 0;
    let lastTouchEnd = 0;

    function pvImg() {
        const slide = pvIdx >= 0 ? pvTrack.children[pvIdx] : null;
        return slide ? slide.firstChild : null;
    }

    function trackCentre() {
        const r = pvTrack.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    }

    // keep the zoomed photo covering the screen (no empty edges dragged into view)
    function clampPan() {
        const p = pvList[pvIdx];
        const c = trackCentre();
        const k = Math.min(c.w / p.w, c.h / p.h); // object-fit: contain
        const mx = Math.max(0, (p.w * k * zs - c.w) / 2);
        const my = Math.max(0, (p.h * k * zs - c.h) / 2);
        zx = Math.min(mx, Math.max(-mx, zx));
        zy = Math.min(my, Math.max(-my, zy));
    }

    // scale to s, keeping the photo point that was under (from.px, from.py) under (x, y)
    function zoomTo(s, x, y, from = { s: zs, x: zx, y: zy, px: x, py: y }) {
        const c = trackCentre();
        const ux = (from.px - c.x - from.x) / from.s;
        const uy = (from.py - c.y - from.y) / from.s;
        zs = Math.min(MAX_ZOOM, Math.max(1, s));
        zx = x - c.x - ux * zs;
        zy = y - c.y - uy * zs;
        clampPan();
    }

    function applyZoom(animate) {
        const img = pvImg();
        if (!img) return;
        img.style.transition = animate ? 'transform 220ms ease' : 'none';
        img.style.transform = zs > 1 ? `translate(${zx}px, ${zy}px) scale(${zs})` : '';
        pv.classList.toggle('is-zoomed', zs > 1);
        if (zs > 1) sharpen(img, pvList[pvIdx]);
    }

    function resetZoom(animate) {
        zs = 1;
        zx = 0;
        zy = 0;
        applyZoom(animate);
    }

    // zoomed in on a phone: swap in the full-size copy once it has downloaded
    function sharpen(img, p) {
        if (img.dataset.full) return;
        img.dataset.full = '1';
        const full = new Image();
        full.onload = () => {
            img.removeAttribute('srcset');
            img.src = full.src;
        };
        full.src = fullSrc(p);
    }

    function tap(x, y) {
        const now = Date.now();
        if (lastTap && now - lastTap.t < 300 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) {
            clearTimeout(tapTimer);
            lastTap = null;
            if (zs > 1) {
                resetZoom(true);
            } else {
                zoomTo(ZOOM, x, y);
                applyZoom(true);
            }
            return;
        }
        lastTap = { t: now, x, y };
        clearTimeout(tapTimer);
        // wait to see if it's a double-tap before showing/hiding the controls
        tapTimer = setTimeout(() => {
            lastTap = null;
            pv.classList.toggle('is-bare');
        }, 300);
    }

    const span = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    pvTrack.addEventListener('touchstart', (e) => {
        const t = e.touches;
        if (t.length === 2) {
            gesture = {
                kind: 'pinch',
                d: span(t[0], t[1]),
                from: { s: zs, x: zx, y: zy, px: (t[0].clientX + t[1].clientX) / 2, py: (t[0].clientY + t[1].clientY) / 2 },
            };
        } else if (t.length === 1) {
            gesture = { kind: null, x0: t[0].clientX, y0: t[0].clientY, zx, zy, time: Date.now(), moved: false };
        }
    }, { passive: true });

    pvTrack.addEventListener('touchmove', (e) => {
        const g = gesture;
        if (!g) return;
        const t = e.touches;
        if (g.kind === 'pinch') {
            if (t.length !== 2) return;
            e.preventDefault();
            const x = (t[0].clientX + t[1].clientX) / 2;
            const y = (t[0].clientY + t[1].clientY) / 2;
            zoomTo((g.from.s * span(t[0], t[1])) / g.d, x, y, g.from);
            applyZoom(false);
            return;
        }
        if (t.length !== 1) return;
        const dx = t[0].clientX - g.x0;
        const dy = t[0].clientY - g.y0;
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) g.moved = true;
        if (zs > 1) {
            e.preventDefault();
            zx = g.zx + dx;
            zy = g.zy + dy;
            clampPan();
            applyZoom(false);
            return;
        }
        if (g.kind === null && g.moved) g.kind = dy > 0 && Math.abs(dy) > Math.abs(dx) ? 'dismiss' : 'swipe';
        if (g.kind === 'dismiss') {
            e.preventDefault();
            g.dy = Math.max(0, dy);
            const img = pvImg();
            if (img) {
                img.style.transition = 'none';
                img.style.transform = `translate(${dx * 0.4}px, ${g.dy}px) scale(${1 - Math.min(g.dy / 1200, 0.2)})`;
            }
            pv.classList.add('is-dragging');
        }
    }, { passive: false });

    pvTrack.addEventListener('touchend', (e) => {
        const g = gesture;
        if (!g) return;
        if (e.touches.length) {
            // one finger of a pinch lifted: carry on as a drag from here
            if (g.kind === 'pinch') {
                const t = e.touches[0];
                gesture = { kind: null, x0: t.clientX, y0: t.clientY, zx, zy, time: 0, moved: true };
            }
            return;
        }
        gesture = null;
        lastTouchEnd = Date.now();
        if (g.kind === 'pinch') {
            if (zs < 1.05) resetZoom(true);
            return;
        }
        if (g.kind === 'dismiss') {
            if (g.dy > 90) {
                requestClose();
                return;
            }
            pv.classList.remove('is-dragging');
            const img = pvImg();
            if (img) {
                img.style.transition = 'transform 220ms ease';
                img.style.transform = '';
            }
            return;
        }
        if (!g.moved && Date.now() - g.time < 300) {
            const t = e.changedTouches[0];
            tap(t.clientX, t.clientY);
        }
    }, { passive: true });

    pvTrack.addEventListener('touchcancel', () => {
        gesture = null;
        pv.classList.remove('is-dragging');
        if (zs > 1) return;
        const img = pvImg();
        if (img) img.style.transform = '';
    }, { passive: true });

    // mouse (and the click iOS sends after a tap, which the touch handlers already dealt with)
    pvTrack.addEventListener('click', (e) => {
        if (Date.now() - lastTouchEnd < 700) return;
        tap(e.clientX, e.clientY);
    });
    pvTrack.addEventListener('scroll', () => {
        const w = pvTrack.clientWidth;
        if (!w || w !== pvWidth || !pvList) return; // mid-rotation: the resize handler re-aligns
        const j = Math.round(pvTrack.scrollLeft / w);
        if (j === pvIdx || j < 0 || j >= pvList.length) return;
        pvShow(j);
        history.replaceState(null, '', photoHash(pvList[j]));
    }, { passive: true });
    // turning the phone: stay on the same photo
    window.addEventListener('resize', () => {
        if (pv.hidden || pvIdx < 0) return;
        if (zs > 1) resetZoom(false);
        pvWidth = pvTrack.clientWidth;
        pvTrack.scrollLeft = pvIdx * pvWidth;
    });

    lbClose.addEventListener('click', requestClose);
    lbImg.addEventListener('click', () => setImmersive(!lb.classList.contains('is-immersive')));
    document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement) lb.classList.remove('is-immersive');
    });
    lbPrev.addEventListener('click', () => step(-1));
    lbNext.addEventListener('click', () => step(1));

    document.addEventListener('keydown', (e) => {
        if (!pv.hidden && e.key === 'Escape') requestClose();
        if (lb.hidden) return;
        if (e.key === 'Escape') {
            requestClose();
        } else if (e.key === 'ArrowLeft') {
            step(-1);
        } else if (e.key === 'ArrowRight') {
            step(1);
        } else if (e.key === 'Tab') {
            const stops = [lbClose, ...lbTags.querySelectorAll('a'), lbPrev, lbNext].filter((b) => !b.disabled);
            const at = stops.indexOf(document.activeElement);
            const next = e.shiftKey ? at - 1 : at + 1;
            e.preventDefault();
            stops[(next + stops.length) % stops.length].focus();
        }
    });

    lb.addEventListener('touchstart', (e) => {
        const t = e.changedTouches[0];
        touchX = t.clientX;
        touchY = t.clientY;
    }, { passive: true });

    lb.addEventListener('touchend', (e) => {
        if (touchX === null) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - touchX;
        const dy = t.clientY - touchY;
        touchX = touchY = null;
        if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    }, { passive: true });

    fetch('photos.json', { cache: 'no-cache' })
        .then((r) => {
            if (!r.ok) throw new Error(`photos.json: ${r.status}`);
            return r.json();
        })
        .then(init)
        .catch(() => {
            statusEl.textContent = 'no photos yet.';
        });
})();

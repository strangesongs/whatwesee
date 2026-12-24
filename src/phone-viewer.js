// The photo viewer on phones: full screen on black, like the Photos app.
//   swipe sideways       next / previous photo (ordinary scrolling that snaps, see .pv in styles.css)
//   tap                  show / hide the controls
//   double-tap, pinch    zoom; drag to move around while zoomed
//   swipe down           close
//
// app.js uses it like this:
//   const viewer = createPhoneViewer({ onShow(photo, swiped) {}, onClose() {} });
//   viewer.open(photos, 3);   viewer.close();
// onClose means "the person wants to close it"; app.js then calls close().

const DOUBLE_TAP_ZOOM = 2.5;
const MAX_ZOOM = 4;
const DOUBLE_TAP_MS = 300;

export function createPhoneViewer({ onShow, onClose }) {
    const viewer = document.getElementById('pv');
    const track = document.getElementById('pv-track');
    const count = document.getElementById('pv-count');
    const themeColor = document.querySelector('meta[name="theme-color"]');
    const pageColor = themeColor.content;

    let photos = null;
    let index = -1;
    let width = 0; // of one photo's slide
    let zoom = { scale: 1, x: 0, y: 0 }; // x and y: how far the photo is moved, in px
    let gesture = null; // what the fingers on the screen are doing
    let lastTap = null;
    let tapTimer = 0;
    let lastTouchEnd = 0;

    const imageAt = (i) => track.children[i]?.firstChild;

    /* Opening, closing, moving between photos */

    // Images load only for the open photo and its neighbours.
    function load(i) {
        const img = imageAt(i);
        if (!img || img.src) return;
        const p = photos[i];
        const thumbWidth = Math.round((800 * p.w) / Math.max(p.w, p.h));
        img.srcset = `${p.thumb} ${thumbWidth}w, ${p.full} ${p.w}w`;
        img.sizes = '100vw';
        img.src = p.thumb;
    }

    function show(i, swiped) {
        index = i;
        count.textContent = `${i + 1} of ${photos.length}`;
        [i, i - 1, i + 1].forEach(load);
        onShow(photos[i], swiped);
    }

    function open(list, i) {
        if (viewer.hidden) {
            viewer.hidden = false;
            viewer.classList.remove('is-bare');
            document.documentElement.classList.add('pv-open');
            document.body.classList.add('no-scroll');
            themeColor.content = '#000'; // black behind the browser's own bars too
            viewer.focus();
        }
        if (photos !== list) {
            photos = list;
            track.replaceChildren(...list.map(() => {
                const slide = document.createElement('div');
                slide.className = 'pv-slide';
                slide.append(Object.assign(new Image(), { alt: '', decoding: 'async' }));
                return slide;
            }));
        }
        width = track.clientWidth;
        track.scrollLeft = i * width;
        show(i, false);
    }

    // Returns the photo that was open, if any.
    function close() {
        if (viewer.hidden) return null;
        clearTimeout(tapTimer);
        gesture = null;
        resetZoom(false);
        viewer.classList.remove('is-dragging');
        viewer.hidden = true;
        document.documentElement.classList.remove('pv-open');
        document.body.classList.remove('no-scroll');
        themeColor.content = pageColor;
        return photos[index];
    }

    track.addEventListener('scroll', () => {
        if (!width || track.clientWidth !== width) return; // the phone is being turned: see resize
        const i = Math.round(track.scrollLeft / width);
        if (i !== index && photos[i]) show(i, true);
    }, { passive: true });

    // turning the phone: stay on the same photo
    window.addEventListener('resize', () => {
        if (viewer.hidden) return;
        resetZoom(false);
        width = track.clientWidth;
        track.scrollLeft = index * width;
    });

    document.getElementById('pv-close').addEventListener('click', onClose);
    document.addEventListener('keydown', (e) => {
        if (!viewer.hidden && e.key === 'Escape') onClose();
    });

    /* Zoom */

    const clamp = (n, limit) => Math.min(limit, Math.max(-limit, n));

    // Moves the photo, but never so far that an empty edge shows.
    function moveTo(scale, x, y) {
        const p = photos[index];
        const fit = Math.min(track.clientWidth / p.w, track.clientHeight / p.h);
        zoom = {
            scale,
            x: clamp(x, Math.max(0, (p.w * fit * scale - track.clientWidth) / 2)),
            y: clamp(y, Math.max(0, (p.h * fit * scale - track.clientHeight) / 2)),
        };
    }

    // Zooms to `scale`, keeping what was under `start` (when the zoom was `from`) under `point`.
    function zoomAt(scale, point, start = point, from = zoom) {
        const next = Math.min(MAX_ZOOM, Math.max(1, scale));
        const middle = { x: track.clientWidth / 2, y: track.clientHeight / 2 };
        const grow = next / from.scale;
        moveTo(next,
            point.x - middle.x - (start.x - middle.x - from.x) * grow,
            point.y - middle.y - (start.y - middle.y - from.y) * grow);
    }

    function setTransform(transform, animate) {
        const img = imageAt(index);
        img.style.transition = animate ? 'transform 220ms ease' : 'none';
        img.style.transform = transform;
    }

    function applyZoom(animate) {
        const zoomed = zoom.scale > 1;
        setTransform(zoomed ? `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` : '', animate);
        viewer.classList.toggle('is-zoomed', zoomed);
        if (zoomed) sharpen(imageAt(index), photos[index]);
    }

    function resetZoom(animate) {
        zoom = { scale: 1, x: 0, y: 0 };
        applyZoom(animate);
    }

    // Swaps in the full-size copy once it has downloaded.
    function sharpen(img, p) {
        if (img.dataset.full) return;
        img.dataset.full = 'yes';
        const full = new Image();
        full.onload = () => {
            img.removeAttribute('srcset');
            img.src = full.src;
        };
        full.src = p.full;
    }

    /* Fingers */

    const at = (touch) => ({ x: touch.clientX, y: touch.clientY });
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const between = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

    function tap(point) {
        clearTimeout(tapTimer);
        if (lastTap && Date.now() - lastTap.time < DOUBLE_TAP_MS && distance(point, lastTap.point) < 40) {
            lastTap = null;
            if (zoom.scale > 1) return resetZoom(true);
            zoomAt(DOUBLE_TAP_ZOOM, point);
            return applyZoom(true);
        }
        lastTap = { time: Date.now(), point };
        // wait to see whether it's a double-tap
        tapTimer = setTimeout(() => {
            lastTap = null;
            viewer.classList.toggle('is-bare');
        }, DOUBLE_TAP_MS);
    }

    // One finger starts as 'press', then turns into 'pan' (zoomed in), 'dismiss' (downwards) or
    // 'swipe' (left to the track's own scrolling). Two fingers are a 'pinch'.
    track.addEventListener('touchstart', (e) => {
        const [a, b] = [...e.touches].map(at);
        if (e.touches.length === 1) gesture = { kind: 'press', start: a, from: zoom, time: Date.now() };
        if (e.touches.length === 2) gesture = { kind: 'pinch', start: between(a, b), spread: distance(a, b), from: zoom };
    }, { passive: true });

    track.addEventListener('touchmove', (e) => {
        if (!gesture) return;
        const { start, from } = gesture;
        const [a, b] = [...e.touches].map(at);
        if (gesture.kind === 'pinch') {
            if (e.touches.length !== 2) return;
            e.preventDefault();
            zoomAt((from.scale * distance(a, b)) / gesture.spread, between(a, b), start, from);
            applyZoom(false);
            return;
        }
        if (e.touches.length !== 1) return;
        const dx = a.x - start.x;
        const dy = a.y - start.y;
        if (gesture.kind === 'press' && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
            gesture.kind = zoom.scale > 1 ? 'pan' : dy > Math.abs(dx) ? 'dismiss' : 'swipe';
        }
        if (zoom.scale > 1) {
            e.preventDefault();
            moveTo(zoom.scale, from.x + dx, from.y + dy);
            applyZoom(false);
        } else if (gesture.kind === 'dismiss') {
            e.preventDefault();
            gesture.down = Math.max(0, dy);
            setTransform(`translate(${dx * 0.4}px, ${gesture.down}px) scale(${1 - Math.min(gesture.down / 1200, 0.2)})`, false);
            viewer.classList.add('is-dragging');
        }
    }, { passive: false });

    track.addEventListener('touchend', (e) => {
        if (!gesture) return;
        const { kind, down, time } = gesture;
        if (e.touches.length) {
            // one finger of a pinch lifted: carry on with the other
            if (kind === 'pinch') gesture = { kind: 'pan', start: at(e.touches[0]), from: zoom };
            return;
        }
        gesture = null;
        lastTouchEnd = Date.now();
        if (kind === 'pinch' && zoom.scale < 1.05) resetZoom(true);
        if (kind === 'press' && Date.now() - time < 300) tap(at(e.changedTouches[0]));
        if (kind === 'dismiss') {
            if (down > 90) return onClose();
            viewer.classList.remove('is-dragging');
            setTransform('', true);
        }
    }, { passive: true });

    track.addEventListener('touchcancel', () => {
        gesture = null;
        viewer.classList.remove('is-dragging');
        if (zoom.scale === 1) setTransform('', false);
    }, { passive: true });

    // a mouse, on a narrow window. Phones also send a click after a tap, already dealt with above
    track.addEventListener('click', (e) => {
        if (Date.now() - lastTouchEnd > 700) tap(at(e));
    });

    return { open, close };
}

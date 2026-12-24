# what we see is what we are

Photography portfolio by j cretella. Read README.md first: it covers the studio app, the folder layout, publishing and domains.

The owner maintains this without an AI agent and doesn't use the terminal. Keep it small: no framework, no build step,
one dependency (sharp), one way to add photos (the studio). Update README.md when behaviour changes.

## Things that aren't obvious from the code

- The studio app is two apps because macOS stops anything an app started once that app exits. The hidden
  `whatwesee server.app` stays running for the server. The server quits after 20 idle minutes, and restarts itself
  (exit code 75) when `scripts/*.mjs` change. Editing those files while the studio is open restarts it.
- `staging/library.json` is the full photo list; `src/photos.json` is its public part. Whichever is newer wins on read
  (`readLibrary`). Change them only through `withLibrary`, never by hand while the studio is open.
- Publish commits the whole folder, so don't leave unfinished work in it.
- Wide-colour photos are saved as Display P3, everything else as sRGB. HEIC goes through macOS `sips`, so it only works on a Mac.
- The phone breakpoint (860px) is in both `src/styles.css` and `src/app.js`; keep them the same.
- Phones open photos in `src/phone-viewer.js`; everything else, including the desktop viewer, is in `src/app.js`.
- Paths in `src/` are relative, except in `404.html`, which is served at any depth.
- Links are hash-based: `#`, `#all`, `#about`, `#album/<tag>`, `#album/<tag>/<file>`, `#photo/<file>`. Keep old ones working.

## Design decisions (don't undo without asking)

- Left sidebar with a large title and albums in two columns (places, then the rest), light grey background, Archivo
  (self-hosted), justified rows at natural aspect ratios with small gaps.
- One text size, sentence spacing, no all-caps labels, no fade-ins.
- The bio lives only on the about page (`#about`), never in the sidebar.
- Photos only, no captions. The one exception is the line under the landing photo (albums and date).
- No serif type. No Flickr.
- On desktop the landing photo isn't a link; the album links under it are.
- On phones: albums menu, two-column grid, full-screen viewer on black. Tried and dropped: a sideways album strip, and a
  scrolling column instead of a viewer.

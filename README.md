# what we see is what we are

Photography by j cretella: https://whatweseeiswhatweare.com

The site is plain HTML, CSS and JavaScript, with no framework and no database. GitHub hosts it for free.
You add photos with **whatwesee studio**, the app in this folder.

## Adding photos

1. Open **whatwesee studio** (drag it to the Dock to keep it handy).
2. Drop photos on the window, pick or type tags, press **upload**. Each tag is an album.
3. Press **publish**. The live site updates in a minute or two.

JPEG, PNG, WebP, TIFF and iPhone (HEIC) photos all work. Export RAW and PSD files as JPEG first.
The site gets a 3200px copy and an 800px copy of each photo, with location data removed.
**Your originals aren't changed or copied, so keep them somewhere safe.**

## Everything else in the studio

| To | Do this |
|---|---|
| Change a photo's albums | edit the tags under it, or select several photos and use the bar that appears |
| Reorder photos | drag them, in "all" or inside one album; or use "sort by date taken" |
| Change a date | click it. Film scans often carry the scan date, or none |
| Rename or reorder albums | the albums list on the left |
| Merge two albums | rename one to the other's name |
| Write a note above an album | pick the album under "photos" |
| Choose landing page photos | tag them "cover", or "phone cover" for vertical photos on phones |
| Take a photo off the site but keep it | **hide**, then publish |
| Delete a photo | **delete**, then publish. A copy is kept in `staging/deleted/`; to bring it back, drop that file on the window |

## Changing the site itself

Open the file in any text editor, save, look at http://localhost:8091 while the studio is open, then press **publish**.

| To change | Edit |
|---|---|
| Name, email, links, page title | `src/index.html` (the title is also in `src/404.html` and near the top of `src/app.js`) |
| Your bio | `src/index.html`, inside `about-text`. The about page and its link stay hidden until there's text there |
| Which albums count as places (first column) | the `PLACES` list near the top of `src/app.js` |
| Colours, type, spacing | `src/styles.css` (the main settings are at the top) |
| How the gallery and the desktop photo viewer behave | `src/app.js` |
| How the photo viewer on phones behaves (swipe, zoom) | `src/phone-viewer.js` |
| The picture shown when someone shares a link | replace `src/og.jpg` (1200x630), or delete it and the next upload makes a new one |
| Short names for albums ("sf" goes to "san francisco") | `SHORT_NAMES` near the top of `scripts/library.mjs` |
| Size of the web copies (new uploads only) | `FULL` and `THUMB` near the top of `scripts/library.mjs` |

**Publish sends every change in this folder to GitHub, where anyone can see it**, not just photos. Don't keep private files here
(except in `staging/` and `inbox/`, which never leave this computer).

## What's in this folder

```
whatwesee studio.app   opens the uploader; keep it in this folder
src/                   the website, exactly as published
  photos.json          the list of photos and albums
  photos/              web copies (thumbs/ has the small ones)
scripts/               the uploader
  serve.mjs            the server behind it, on this computer only
  library.mjs          resizing, dates, duplicates, albums, publishing
  admin/               the uploader's page
staging/               hidden and deleted photos, and the studio's own list (this computer only)
inbox/                 originals from the old way of adding photos; the uploader doesn't use it
.github/workflows/     tells GitHub to put src/ online after each publish
```

## If something goes wrong

**The app won't open.** Right-click it, choose Open, then Open again. If macOS asks about using this folder, choose Allow.
It needs Node.js (https://nodejs.org). Details of any error are in `~/Library/Logs/whatwesee-studio.log`.

**Published, but the site hasn't changed.** Check https://github.com/strangesongs/whatwesee/actions. A red mark means it failed;
open it and press "Re-run jobs".

**Publishing fails** because GitHub has different changes. This happens when another copy of this folder published first.
Use one copy for publishing. To keep this folder's version where the two disagree, open Terminal and run:

```
cd ~/programming/whatwesee
git pull --rebase -X theirs
git push
```

**Undo something already published.** Every publish is saved at https://github.com/strangesongs/whatwesee/commits/main.

## Moving to a new computer

Copy this whole folder, including `staging/`. Install Node.js, sign in to GitHub (GitHub Desktop is the easy way), and open the app.
It sets itself up the first time. A fresh download from GitHub works too, but has no hidden or deleted photos.

## Hosting and domains

- GitHub Pages. In the repository's Settings > Pages, Source is "GitHub Actions". The repository has to stay public on the free plan.
- whatweseeiswhatweare.com is registered with Cloudflare DNS: A records to 185.199.108.153 through 185.199.111.153, `www` as a CNAME to
  strangesongs.github.io, all "DNS only". wearewhatwesee.com forwards to it with a Cloudflare redirect rule.
- Keep the `_github-pages-challenge` TXT records on both domains.
- GitHub's limit is about 1 GB for the site, which is well over 1,000 photos.

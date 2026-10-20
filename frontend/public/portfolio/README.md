# Portfolio concept screenshots

Each concept folder (`evergreen`, `blackwell`, `sorella`) contains six local SVG placeholders:

- `hero-desktop.svg`: homepage hero (also used by the overview card)
- `section-1-desktop.svg` through `section-4-desktop.svg`: four homepage sections
- `homepage-mobile.svg`: mobile homepage

To replace these with Lovable screenshots:

1. Export five desktop screenshots and one mobile screenshot per project, preferably as WebP or PNG. Keep their original aspect ratios.
2. Place the files in the matching folder. Do not rename raster image extensions to `.svg`.
3. Update the screenshot definitions in `frontend/components/portfolio/projects.js`: set each `src`, actual pixel `width` and `height`, and descriptive `alt`. The current shared mapping generates SVG filenames and dimensions; replace it with per-project screenshot arrays if exports use different dimensions or filenames.
4. Keep the hero first, four desktop sections next, and mobile last; keep `group: "mobile"` for the mobile image. The overview automatically reuses the first screenshot.
5. Update the placeholder wording in `Portfolio.jsx` and `ProjectDetail.jsx` once real concept screenshots are in place. Retain the AI-assisted concept / not a client engagement disclosure.
6. Check each route and viewer at desktop and mobile sizes. Remove only obsolete concept SVGs when no longer referenced. Leave the NSDO assets in `public/images` untouched.

# gloria chu — portfolio

Live site: https://gloria-chu.github.io · Editor: https://gloria-chu.github.io/admin/

## Day-to-day: editing the site
1. Go to **/admin/** (not linked anywhere on the public site).
2. First time on a browser: paste a GitHub token (steps are shown on the login screen).
3. Edit projects, homepage, CV, or site settings.
4. Press **publish**. The live site updates in about a minute.

When you're logged in, a small **✎ edit** button appears on the public pages (only in your browser).

## How it's built (for reference)
| File | What it does |
|---|---|
| `index.html`, `project.html`, `cv.html` | The three public pages (empty shells) |
| `data/site.json` | **All the content**: text, projects, image list, settings |
| `images/<project>/` | Uploaded photos (resized automatically by the editor) |
| `assets/site.js` / `site.css` | Builds the public pages from `site.json` |
| `assets/admin.js` / `admin.css`, `admin/index.html` | The private editor |
| `assets/common.js` | Shared bits: fonts, colours, banner layout |

No build step: GitHub Pages serves the files as they are.

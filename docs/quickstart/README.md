# Meet Bob. Let's get to work. (quick-start guide)

The default guide customers see in Bob: eight A4 pages, about a five-minute read, for every Bob customer. It works on a phone and prints well.

| File | What it is |
|---|---|
| `Meet-Bob-quick-start.pdf` | The guide. Also copied to `public/guide/meet-bob-quick-start.pdf`, which Bob opens from Help. |
| `build.cjs` | The words and layout, page by page. Edit, then rebuild. It warns if a page overflows. |
| `capture.cjs` | Retakes the screenshots from a running Bob (fictional Ridgeway demo business; demo labels hidden). |
| `images/` | The screenshots. |

The full reference manual (`docs/manual`) stays available in **Settings → Help & support → Guides**.

## Updating

1. Start the current build with demo data, for example `npm run build && BOB_DB_PATH=/tmp/demo.sqlite npx next start -p 3100`.
2. `BASE=http://localhost:3100 node docs/quickstart/capture.cjs`
3. `node docs/quickstart/build.cjs`
4. Raise `VERSION` and `PUBLISHED` at the top of `build.cjs`.

Keep the "Working now" and "Coming soon" lists on page 7 true. Before adding something to say to Bob, try it in Ask Bob first.

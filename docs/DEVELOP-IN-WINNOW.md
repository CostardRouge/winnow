# Develop in Winnow — editing where the culling happens

Brief, 2026-12-25. **Nothing here is built, and every choice in §4–§6 is the
maintainer's (§10).** It answers a change of philosophy he stated himself:
Winnow was "cull here, edit elsewhere"; he is now ready to edit a picture
*inside* Winnow, with what Atelier already has, provided the two projects can
keep moving without one breaking the other. The variants of §4 and §6 are
drawn on the "Winnow — Develop in Winnow" canvas (seven artboards: A, B, C and
A on a phone; S1, S2, S3).

The ask, in his words: "extract a component, an inspector and a photo editor
into Winnow"; he does not know whether Atelier's modal is a better fit than
Develop's full inspector, "which may be heavy"; he wants "to use both projects
at the same time" without having to update one each time the other moves,
"unless we create a contract and an update mechanism, or maybe packages"; and
the save flow is open — "an export? saved in a session? saved in the final
gallery?".

Read in both repositories at Winnow `071e800` (1.4.0) and Atelier `c77d41f`
(1.19.0). Nothing was run in Atelier; its numbers below are read from its code
and docs, and the two closure sizes are a static-import scan, not a bundle.

---

## 1. What exists today

**Atelier has two editing surfaces, and they are different contracts.**

| | The sheet — `DevelopSheet` (`src/shared/develop/DevelopSheet.tsx`) | The instrument — `PictureWorkbench` (`src/tools/develop/`) |
| --- | --- | --- |
| Opened by | Recap, Trips, the Studio (a modal over their own editor) | the Develop tool, on a roll |
| Takes | a `File`, the settings so far, the host's look stack | a `RollPicture` and ~80 props |
| Gives back | **settings** (`onDone(develop)`), never pixels; the host stores them and renders its own output | writes through to the roll document; no Done |
| Edits | white balance, light, saturation/vibrance, curve, levels, mixer / B&W, colour grading, looks (LUTs, film stocks, grain), Auto, presets, before/after | all of that plus Kelvin on RAW, texture/clarity/dehaze, camera profile, detail, repair, layers and masks, **crop**, border, keystone, lens, history, export |
| Phone | full screen under 820 px, the picture on top | a docked drawer under the picture |

The split is a recorded Atelier decision (its `docs/photo-editor.md` §4.2: "the
Develop tool grows; the modals keep the simple sheet"), and so is its reason
for not building a third editor ("stopped being cheap at the third copy").

**The engine is a browser.** WebGL2, float16, one render graph
(`createRenderGraph`), the develop baked into a 3D LUT and the spatial edits as
passes. `renderRollPicture` creates canvases and calls `toBlob`: it needs a DOM
and a GPU context. The only precedent for rendering without a person is
Atelier's own pixel checks, which drive Playwright's Chromium on SwiftShader.

**What it reads and writes.** Develop works from Winnow's 2048 px proxy and
fetches the original only when asked (a RAW is ~50 MB, decoded in the browser
by `libraw-wasm`). It exports JPEG or 16-bit PNG, Ultra HDR JPEG for a RAW,
with the *original's* EXIF copied in. Edits live in a **roll** document
(`RollDoc` v8, one per account in Winnow's `app_documents` bucket, etag-guarded);
the three hosts of the sheet keep their `DevelopSettings` in their own
documents instead, and an edit can be *carried* from a roll into a host.
Nothing is keyed by Winnow's asset id except inside a roll's JSON.

**Develop's send-back to Winnow is unplugged** (Atelier's
`docs/memory/develop-roll.md`, 2026-09-20). Two of its three reasons are gone —
`/api/upload` reads `original_asset_id` since 0057, and an export now carries
the capture's EXIF — and the third stands: **the Gallery volume is mounted
read-only on purpose** (`nas`, `ro`, in `docker-compose-optiplex.yml`), so an
upload can only land in the Incoming, as one more frame to cull.

**Winnow already has the other half**: the viewer's *Original ↔ Edit* pair
(`original_asset_id`, `first_edit_id`), the hand-off to Atelier and its *In
Atelier* band (`docs/ATELIER-HANDOFF.md`), and a second user who needs it — a
machine that opens neither RAW nor HIF gets nothing useful from a frame until
someone develops it.

**What extracting the sheet as source would move** (measured, Atelier side):
its static imports close over ~400 modules and ~100k lines, because
`use-develop-picture` reaches into Trips and the preset book reaches into the
sources layer; it relies on Vite (`virtual:luts`, `?url` wasm,
`new Worker(new URL(…))`, `import.meta.env`); it serves 37 MB of LUTs and 17 MB
of models from its own origin; its one stylesheet styles `html`, `body` and
every range input, and its `@theme` names `--color-surface` and
`--color-accent`, as Winnow's does; it is React 18 (19 is a held major there),
Winnow is React 19 on Next 16.

**Both ways of embedding were rejected once**, in Atelier's
`docs/winnow-bridge.md` §8: *A — a module inside Winnow* ("ports the mature,
browser-shaped render pipeline… to solve an asset-resolution problem"), and
*C — an iframe* ("`showDirectoryPicker` is refused in a cross-origin iframe…
an embedded-chrome mode is cheap and worth keeping in reserve for a small
*panel* one day, but not for the editor"). §5 says which of those reasons still
hold.

## 2. The rules this has to keep

1. **The originals are sacred.** An edit is never written into an original, nor
   beside one on a read-only volume. A developed picture is a *new file*.
2. **Winnow stays ignorant of Atelier's nouns.** Whatever describes an edit is
   JSON Winnow stores and never reads, as `app_documents.doc` is.
3. **Lineage beats a status.** "Developed" is said by evidence — an edit row, a
   final with `original_asset_id` — never by a flag someone keeps in sync.
4. **One editor.** No second inspector written in Winnow's own components: two
   copies of forty controls drift, which is the regression he is asking to
   avoid.
5. **A mature tool must not depend on an immature one** (Atelier's
   `features.ts`, about Winnow's Timeline). It cuts both ways here: Winnow's
   cull must work with the editor absent, slow or older than expected — the
   verb hides, nothing else changes — and it ships behind a feature flag (off =
   hidden and 404).
6. **Postgres is the one irreplaceable state** (C18). An edit a person made is
   that kind of state; it cannot live only in a browser's IndexedDB.
7. **Nothing needs SSH**: a bulk render, a re-publish, a repair are buttons.

## 3. Three questions, kept apart

They are independent, and most of the confusion comes from answering them
together: **which surface** a person meets (§4, drawn), **how the code gets
there** (§5, invisible to the person — and the one that decides whether a
project can regress the other), **where an edit goes** (§6, drawn).

## 4. Which surface

- **A — a Develop drawer in the viewer.** `D` turns the viewer's stage into the
  developed picture and opens the sheet's controls beside it; Winnow's own bar
  (♥, verdict, stars) stays, ← → keep stepping, each frame keeps its edit, and
  it saves as the sliders move. Editing becomes a gesture of the cull: pick,
  lift the shadows, next. *Cost*: the sheet has to run without its own header
  and footer, and the keys have to be shared between two owners (§9).
- **B — the sheet, full screen.** Atelier's modal as Recap and Trips open it:
  its own header, its paging, Cancel / Done. *Cost*: almost none — it is the
  existing component and the existing contract. *Trade-off*: it is a visit, not
  a gesture; the verdict bar is behind it, and it looks like Atelier.
- **C — a develop room per session.** A page with a filmstrip and the full
  instrument, tabs and all. *Trade-off*: it is the Develop tool with Winnow's
  rail around it — the heaviest thing to embed (the ~80-prop workbench, the
  roll, undo, sync), to arrive where *Open in Atelier* already lands in one
  click.

**Proposed: B first, A as the destination, C not built.** B proves the
contract with the least new surface; A is the reason to do this at all (C is
what the hand-off is for). On a phone A and B are the same screen: the picture
on top, the sliders under it, the verdict at the bottom.

**The sheet has no crop**, and a crop or a levelled horizon is the first edit
most frames want. It lives in `RollPicture.framing`, outside the sheet's
contract. Adding it to the sheet reopens Atelier's §4.2 for one panel (W7).

## 5. How the code gets there — and what keeps the two in step

| | What it is | When Atelier moves | Work | Verdict |
| --- | --- | --- | --- | --- |
| **P1 — a package** | Atelier publishes `develop` (engine + sheet); Winnow builds it into its bundle | nothing happens until Winnow bumps, rebuilds and redeploys; then anything may break at compile time | large, in Atelier (a library build, a public API, untangling the ~400-module closure, a scoped stylesheet, React 19) and in Winnow (Vite-isms under Next, 54 MB of assets to serve) | the strongest contract (types), the highest standing cost; it is bridge §8 A again |
| **P2 — a remote module** | Atelier ships a second entry, `embed/develop.v1.js`, with its own React; Winnow loads it at run time and calls `mount(el, props)` | Winnow gets it at once, no rebuild | medium, all in Atelier: shadow-DOM styling, portals and `window` key listeners that assume they own the page, workers loaded cross-origin | no build coupling, but the page is shared: every global the sheet touches is a seam |
| **P3 — a panel in a frame** | Atelier gains a chrome-less route for the sheet; Winnow shows it in an `<iframe>` inside its viewer and they talk by `postMessage` | Winnow gets it at once; the *protocol* is the only thing either can break | small: one route in Atelier, one component and one table in Winnow | **proposed** |
| **P4 — Winnow's own inspector** over a shared engine | a package of the render core only, sliders rewritten in Paper | the engine stays in step, the UI does not | medium now, forever after | rejected by rule 4 |

**Why P3, against the two old rejections.** Bridge §8 C refused an iframe for
*the editor* because the local-files door (`showDirectoryPicker`) dies in one;
a panel that only ever opens a Winnow frame has no such door, and the same
paragraph reserved exactly this ("a small panel one day"). §8 A still stands —
it is the argument against P1. And a frame is what makes "neither regresses
the other" true by construction: two React versions, two stylesheets, two sets
of key listeners, workers, wasm and 54 MB of assets never meet.

**The contract is the sheet's own, over messages**: bytes and settings in,
settings and bytes out. Winnow fetches its *own* proxy (and the original when a
final is wanted) and hands the panel a `File`; the panel never calls Winnow, so
no connection, cookie, CORS entry or token is involved, and Atelier's rule that
connecting is the person's act is kept without a new exception.

```
Winnow (viewer)                         Atelier (panel route, in a frame)
  ◄── ready    { protocol: [1], atelier: "1.19.0", can: ["tone","looks","curve"] }
  ──► open     { file, name, edit | null, chrome: "drawer" | "full", theme }
  ◄── change   { edit }                       debounced — Winnow saves it (§6.1)
  ◄── preview  { thumb, proxy, of }           on idle and on close (§6.4)
  ◄── key      { key }                        a key the panel does not use
  ──► render   { file: <the original>, format, size }   ◄── rendered { file, name, of }
  ──► close                                   ◄── done
```

- `edit` is **opaque to Winnow** and versioned by Atelier (`{ v, develop,
  grade }`); Atelier already clamps any input (`normaliseDevelop`) and migrates
  on read, so an older Winnow row opens in a newer Atelier.
- `ready` is the capability handshake, as `GET /api/capabilities` is the other
  way: Winnow offers the verb only for a protocol number it speaks and hides
  what `can` does not list. No version comparison, no guessing.
- **The update mechanism is that there is none to run.** A new Atelier is live
  in Winnow at its next load. What can break is one small protocol, written
  once as a schema file kept *identical in both repositories* (as
  `registry.yml` is across the portfolio) and exercised by a test in each CI: a
  change that breaks v1 is a v2 beside it, never an edit.
- **P5, the pinned variant, in reserve**: if "always the latest" ever bites,
  Winnow's image can carry a pinned Atelier build and frame *that* (bridge
  §8 A: "rejecting A is not rejecting same-origin serving"). Same protocol, a
  version bump Dependabot can raise, and the editor works when the tunnel to
  Atelier's host does not. Not needed to start.

## 6. Where an edit goes

### 6.1 The edit itself

- **R1 — on the frame, in Winnow.** One opaque row per asset (the `edit`
  above, a few KB), shared like a rating, etag-guarded like a document. Winnow
  is then the sheet's fourth *host*, which is how Atelier already works. A roll
  started from Winnow can start from it (the hand-off row carries each frame's
  edit), and stays a branch after that: two copies, each said on the frame.
- **R2 — in the session's roll.** The panel writes into an Atelier roll in the
  account's bucket. One truth for both apps, but per account (a second user
  sees nothing), tens of MB re-sent per save, and Winnow cannot say which
  frames are developed without reading a document it must not read.

**Proposed: R1.**

### 6.2 The pixels

- **S1 — the edit stays a recipe.** Nothing is rendered until asked; the grid
  shows frames as developed and a *Render N…* makes files.
- **S2 — saving makes a file.** Each save renders a JPEG; no recipe is kept, so
  reopening starts from the JPEG.
- **S3 — recipe at once, a final when ready.** The edit autosaves (S1); a
  *Publish* renders a final that knows which edit it shows, and the frame says
  *changed since* when it no longer matches.

**Proposed: S3.** S2 throws away what makes an edit cheap to revisit; S1 alone
leaves the second user and the Gallery with nothing to open.

### 6.3 Where a final lands

- **G1 — a writable finals root** ("Developed"): a folder Winnow may write to,
  registered in `FINALS_DIRS`, so finals appear in the Gallery beside the
  Capture One exports, linked to their original. It needs a place on the NAS — the Gallery mount is read-only on
  purpose — which is a call about the box, not the code (W5).
- **G2 — the Incoming**, through `/api/upload` as Atelier's send-back does
  today: no infrastructure, but a final filed as a capture, to be culled.
- **G3 — an export**: a one-off copy for someone else, nothing linked.

**Proposed: G1 for Publish, G3 offered beside it, G2 dropped.**

### 6.4 Who renders, and what the grid shows

**A browser renders, because nothing else can.** Publishing N frames reads N
originals into the tab that asked and keeps it open; the dialog says so and
counts. A render on the Optiplex (headless Chromium, the precedent of §1) is a
separate brief, and it meets `docs/SCAN-PACING.md` head on.

**The grid can show a frame as developed** only with pixels someone's browser
drew: on idle the panel hands back a thumbnail and a proxy, kept beside the
as-shot ones and named by the edit they show. This is the first derivative the
server cannot regenerate — said in the data statement, and a lost one falls
back to as-shot until the frame is next opened (W6).

## 7. Phases, if §4–§6 are taken as proposed

- **P0 — the panel (Atelier).** The chrome-less route, protocol v1 and its
  schema, the test. Useful to no one alone; it is the contract.
- **P1 — Develop in the viewer (Winnow).** The flag, the edit row (next free
  migration at merge time), variant B, autosave, *Before / After*.
- **P2 — the cull.** Variant A's drawer and keys, developed thumbnails and the
  *Developed / As shot* switch, copy an edit to a selection, the edit in a
  hand-off.
- **P3 — finals.** The Developed root, *Publish* (one, a selection, a session's
  changed ones), the lineage, *changed since*.
- **Later, each its own decision**: crop in the sheet; a render on the box; an
  agent command.

## 8. Rejected

- **Writing the edit as an XMP sidecar beside the original**: a write into the
  originals' tree, impossible on the read-only Gallery, and a format Atelier
  does not read.
- **Replacing the as-shot proxy with the developed one**: the cull must be able
  to see what the camera made, and the ML pass (faces, text, sharpness, the
  similarity hash) reads that derivative.
- **Publishing on every change**: a slider would write files to the NAS.
- **A status column `developed`**: rule 3 — the edit row is the evidence.
- **A Winnow-styled inspector** (P4) and **the instrument in a page** (C): §5,
  §4.

## 9. Traps, before they are discovered

- **Two owners of the keyboard.** Focus inside a frame takes the viewer's
  shortcuts with it. The panel must send back what it does not use (`key`), and
  the two lists have to be written down once: `0`–`5` are stars in Winnow and
  the sheet has its own keys.
- **The first paint.** The stage swaps an `<img>` for a canvas in another
  document; handing the panel the proxy it already shows keeps the swap
  invisible, a blank frame does not.
- **Same site is assumed.** Framed under Winnow, Atelier's storage is its own
  only when both hosts share a site (they do: sibling subdomains). On another
  site the browser gives the frame a partitioned, empty store: the built-in
  looks work, the person's presets and purchased packs do not. The panel should
  say which, not show an empty list.
- **Framing is a permission.** The day the security headers land (C16, audit
  SEC-08), Winnow needs Atelier in `frame-src` and Atelier needs Winnow in
  `frame-ancestors`; and the panel must check the origin it answers to.
- **A RAW+JPEG pair** has one edit or two. Ratings are mirrored across a pair
  (`lib/pairing.ts`); Develop wants the RAW. Proposed: one edit, on the pair,
  rendered from the RAW.
- **Away from home** a Publish pulls each ~50 MB original through the tunnel to
  the browser and pushes a final back.
- **Another session is redrawing Download vs Export** for the second user; a
  "developed JPEG" is a natural download format, and the two briefs should name
  it the same way.

## 10. The maintainer's calls

Each line is a proposal until he answers it.

- **W1 — the surface.** B first, A as the destination, C not built (§4).
- **W2 — how the code is shared.** P3, a framed panel and a versioned message
  contract; P5 in reserve; no package (§5). This one reverses nothing but
  narrows bridge §8 C from "not an iframe" to "not an iframe for the editor".
- **W3 — where the edit lives.** R1, on the frame and shared between accounts;
  a roll is a branch of it (§6.1).
- **W4 — when pixels are made.** S3: autosaved recipe, explicit Publish (§6.2).
- **W5 — where a final lands.** A new writable "Developed" root shown in the
  Gallery. Which share, and under what folder shape (proposed: the session's
  own folder name under the year) (§6.3).
- **W6 — what the grid shows.** Developed by default once a frame has an edit,
  with one switch back to as-shot — or as-shot always while culling.
- **W7 — crop.** Ask Atelier's sheet to take framing (crop, level), or leave
  every crop to the Develop tool.
- **W8 — the Gallery.** May a Capture One final be developed again here?
  Proposed: Incoming only at first; the Gallery stays curation-off.
- **W9 — the name.** *Develop*, key `D`, the same word as Atelier's tool.

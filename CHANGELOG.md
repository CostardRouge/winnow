# Changelog

What each release of Winnow brings to the person culling with it. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html); `.github/workflows/release.yml` turns each section into a
tag and a GitHub Release once it reaches `main` (COMMON-PROJECT-SPEC C13 in `second-brain`). Written in English, like
the code. Codenames are grains, what a winnow sorts from the chaff, in alphabetical order. Versions 0.1.0 to 0.10.0
were given after the fact to the history's turning points.

## [Unreleased]

### Added

- One sign-in for Winnow and Atelier: when you are signed in to Atelier with Sésame, Atelier opens your Winnow session
  by itself, with nothing to type and no second page. It works for an account linked to Sésame, on an instance that
  sets `SESAME_RESOURCE` to its own address (and is declared in Sésame); without it, nothing changes. Signing out of
  Winnow then lasts until Atelier next needs it in the same browser: sign out of Atelier's storage too to stay out.
- Download in the form your computer can open. On any photo, Download now opens a small panel: JPEG at full size (made
  on the spot from the HIF, HEIC or RAW, with its date, camera and place), a light JPEG for mail or WhatsApp, the
  original, or the RAW beside it. On a clip: the ready-made MP4, or the original.
- One Download window for a selection or a whole session: choose the format, see how heavy it is and how long the
  conversion takes, add the RAW files if you want them, then take one ZIP, each file, or a folder. It remembers your
  last format. A file that could not be added is named in a note inside the ZIP instead of going missing.
- Search results can be downloaded from their menu too.

### Changed

- Export says where it goes: « Export to Capture One / Immich… », with a folder for an icon, so it no longer reads as
  another word for Download.
- A viewer account only sees what it can use: Download and Open in Atelier. The verdicts, stars, tags, exports and
  deletes it was refused anyway are gone from its menus, its selection bar and its keyboard.
- Downloading a selection or a session leaves the RAW of a RAW + HIF or JPG pair out unless you tick « Add the RAW
  files ».

### Fixed

- On a phone, the selection bar no longer covers the buttons of the window it opened.

## [1.4.0] - 2026-12-06 — Wild rice

### Added

- Open in Atelier, for a session: choose what travels with Winnow's own culling — the verdict (picks, starred,
  unrated, skipped, rejected), a minimum of stars, only the ♥, photos or clips — each with the folder's count. The
  dialog opens on the folder's picks when it has any, and remembers your last choice on this device.
- Open in Atelier: adding to a document you already started sends only what it does not have yet (« Add 2 to «Noosa
  edits» »), and when it has everything the button simply opens it. Starting a new one says how many of these the
  other already holds and offers to add the new ones there instead. Atelier then says what stayed in Winnow and why.
- Sésame can be the only way into Winnow: set `PASSWORD_LOGIN_ENABLED=false` and opening Winnow takes you straight to
  Sésame's sign-in, with no Winnow page on the way. After you sign out, or when a sign-in through Sésame comes back
  badly, the page shows the Sésame button alone. Passwords are kept, not erased: setting it back to `true` brings the
  form back, for the day Sésame is down. Winnow refuses to start with it off and Sésame not configured, so an instance
  can never be left without a door. Link every account to Sésame (account menu → Link Sésame) before you turn it off.

### Changed

- A calmer sign-in page: no card and no big « Sign in » heading any more. The sieve and « Winnow » sit on the paper,
  one sentence says where you stand (« You are signed out. » after signing out), then the Sésame button. When the
  password is still allowed, it waits behind « use a password instead » rather than filling the page. A failed
  sign-in is shown in a framed note, and the page shows Winnow's version at the foot.
- Open in Atelier: Develop now takes videos too, and the dialog says how — « 7 videos join as clips: colour, look and
  crop » — instead of claiming they stay behind (Atelier already put them on the roll). A selection of videos alone
  can go to Develop. When photos and videos go together, Atelier now asks whether the videos join the roll as clips or
  get a Studio project of their own, and the folder's *In Atelier* list then shows both.
- When Winnow is connected to Sésame, the sign-in page now leads with « Sign in with Sésame », the same button
  every app of the house shows (Sésame's ink plate with its arch; paper in the dark theme). The username and password
  stay below it as « another way in », for the day Sésame is down; an instance without Sésame shows the password
  form as before.
- A sign-in through Sésame that comes back badly now says so in the same words as every other app of the house, right
  under the button.

### Fixed

- Atelier no longer refuses Winnow's thumbnails after you browsed the same folder here: opening a hand-off of a
  folder you had just looked at filled Atelier's console with « blocked by CORS policy » for every thumbnail, and its
  previews took a second try to appear. Pictures your browser already cached before this update may still need that
  second try once.

### Security

- Next.js is updated to 16.4.6, which closes seven moderate security advisories in 16.4.3 (cache entries
  leaking or poisoned across visitors, HttpOnly cookies exposed on Edge routes, an SVG check bypassed in image
  optimisation, responses mixed between clients when forwarded).

## [1.3.0] - 2026-11-29 — Wheat

### Added

- Open in Atelier: a photo or a video in the viewer (⋯ More), or a selection from the selection bar of the Gallery
  and of a session, can be handed to Atelier, the editing app, in a new tab. A dialog says what will travel, suggests
  Develop, Studio, Trips or "let Atelier ask" (a tool that cannot take these media is greyed with the reason), and
  checks what Winnow can know first: that Atelier may call this instance back, whether a finished edit can come back
  from your account, and which media have no proxy yet. The link names this instance and the hand-off, never a file
  or a folder. Offered once the instance sets `ATELIER_URL`; Atelier needs its own update to open these links.
- Open a whole session in Atelier from its ⋯ menu — all of it, its picks or its ♥ — and add to a document already
  started from that session ("Add to «Noosa edits»", with how many media it does not have yet) instead of starting a
  new one.
- An "In Atelier" band on a session lists what it became in Atelier: each document with how many media were sent and
  how many finished edits came back, a link to open it, hand-offs not opened yet (which can be forgotten), and how
  many documents other people made from it. The viewer lists the Atelier documents a frame is in.
- Open in Atelier from a folder's card in the Incoming list, and from a day of the calendar (the corner button that
  appears on a day with media). Documents started in Atelier itself also show in a session's "In Atelier" band once
  Atelier reports them, and a document made from several folders shows on each of them.
- Agents: `atelier.handoff` hands media, or a folder's all / picks / ♥, to Atelier and answers the link to open (the
  agent bridge is now v3).

### Fixed

- Culling a burst frame by frame: in the viewer, a pick, reject, stars, ♥ or tag given to a frame chosen in the
  burst's filmstrip now goes to that frame alone. It used to land on the frame the viewer had opened on (the pile's
  cover), so every frame seemed to share one verdict. The filmstrip marks each frame picked (✓) or rejected (✕), and
  in a session "Keep this one" from the viewer's right-click menu keeps the frame on screen.

## [1.2.0] - 2026-11-25 — Teff

### Added

- Correct capture time: when a camera's clock was wrong (its zone left at home, a summer-time change missed), its
  media can be moved to the right time from the viewer (⋯ or the T key), a right-click on a tile, the selection bar
  of the Gallery and of a session, or a session's ⋯ for the whole folder. Shift them by hours and minutes, or type the
  time one frame was really taken and the others keep their gaps; untick the body whose clock was right (the phone)
  and it stays put. A preview shows the days before and after, burst piles and RAW+JPEG pairs move whole, and
  nothing is written into the files. The viewer's Date row says "corrected +9 h — file says …" and can revert it; a
  new Day row says which time zone filed the day and where that zone came from. Every correction is listed, and can
  be undone, under Settings › Pipeline › Dates & places.
- Correct capture time has two more ways to state the right time. *Match a frame*: pick, among the photos another
  camera took within a day, the one of the same moment — the most alike come first — and the gap between them is the
  correction. *Time zone*: say which zone the camera was on and where you were; a file that wrote its zone keeps its
  moment and is filed on the right day, a file without one is moved by the difference, summer time included. A
  position a GPS track gave a frame at its wrong time follows it to the right one, and the copies already sent to
  Immich get the corrected date there too.
- Clocks that look wrong: a session whose two cameras' look-alike photos keep disagreeing by the same amount, or whose
  camera positions sit away from your GPS track until shifted, shows a suggestion under its toolbar — Review opens the
  correction already filled in, Not a mistake hides it for good. Settings › Pipeline › Dates & places can look over the
  most recent sessions at once.
- A session can be filtered like the library: the panel button at the start of its toolbar opens the Gallery's
  filters — type, extension, camera, lens, places, people, faces, text, tags, stars, dates, bursts… — listing and
  counting only what that folder holds, and leaving out what every file in it shares. The filters combine with the
  verdict tabs, sit in the address bar (a filtered session is a link and survives a reload), and Select all then
  takes only what the filters show. The panel starts closed and, on a computer, remembers being opened.
- Sign in with Sésame, the portfolio's own sign-in with passkeys: once an account has linked its Sésame from the
  account menu (Sésame › Link, while signed in with its password), /login offers Sign in with Sésame beside the
  password, which keeps working. Whether someone may enter is decided in Sésame, and so is their role: each Sésame
  sign-in gives the account the role (viewer, editor or admin) chosen for that person in Sésame. With no role chosen
  there, the role in Winnow stays as it is, and the last administrator is never demoted this way. The same row says
  when it is linked and offers to unlink it, after a confirmation.
- Users shows where each role comes from: "From Sésame" on a linked account — a change made there lasts until that
  person's next Sésame sign-in — and who last set it (Sésame or an administrator, and when).
- Favourites: a ♥ marks the pictures you want to show, without sorting the folder first. Set it with F in the
  viewer, the heart on a tile, or ♥ Favourite on a selection — in Incoming and in the Gallery alike, where it is the
  one mark allowed. It moves no verdict or star and leaves a folder's progress as it was; a RAW+JPEG pair or a Live
  Photo is one favourite. A folder's ♥ tab and the ♥ Favourites only filter list them, and Atelier can rank them
  first in a recap.
- The favourites pass: a folder's ♥ Pass shows it as moments — a burst, a run of near-identical frames, one tile
  each — and a tap marks one ♥ without rejecting or skipping anything else. A counter aims at the ten to twenty
  pictures a recap needs, ×N opens a moment's frames to choose another, and Suggest outlines a few moments worth a
  first look (a pick, stars, faces, the sharpest) without marking them.
- The Gallery offers its maintenance actions where you see the media: Download original, Regenerate derivatives,
  Resolve location and Detect faces & text, from the viewer's ⋯ More, a right-click on a tile, or a multi-selection.
  Curation stays off there — no rating, tag, export or delete.
- Atelier can keep a Storytelling series' script and a Mosaic on your Winnow, so another device opens the same
  one.
- Search by description can hand over far more than 200 pictures: Atelier's Mosaic now gathers every picture close
  to a description across your whole library, page after page.

### Changed

- The account menu is grouped: Settings and Users, then how you sign in (Password, Sésame with whether it is
  linked), then Sign out on its own. Unlinking Sésame asks first and is no longer a row beside Sign out.
- Red and vermillion now mean something: Pause scan and Remove from history are plain buttons, and sliders,
  checkboxes and the selection count are drawn in ink instead of the accent colour.
- Buttons, fields, tabs and toggles come in three heights instead of nine, and on a phone every one of them is
  44 px tall — tabs no longer shrink on a narrow screen, and filter chips keep their size with a larger touch area.
- The Timeline starts from the present and scrolls back in time. Newest first / Oldest first switches the direction —
  the chapters and the month rail together — and the choice is remembered on the device and kept in the link.
- Placing a Timeline chapter's media opens the same dialog as Unplaced: the map and the media in one window, folder
  by folder, with the positions already placed around those dates one click away. A spot that was itself an accepted
  suggestion stays a suggestion, and screenshots, saved files and graded exports are left out, as on Unplaced.

### Fixed

- Naming, locating or merging a chapter the Timeline cut by itself no longer fails with «Invalid span», and chapter
  dates read correctly in Safari.

- An edit sent back from Atelier is linked to the photo or clip it was made from as soon as it is indexed, whoever sent
  it — no admin reconcile needed. An unknown or trashed source is ignored with its reason, and the edit is still
  uploaded.
- Search says when the machine-learning container did not answer, and where to look, instead of failing with
  «Unexpected token '<'»; it gives up after 20 seconds rather than hanging until the connection is cut.

## [1.1.0] - 2026-10-22 — Sorghum

### Changed

- Atelier's galleries list documents by a small summary instead of downloading each one whole, so a Develop gallery of
  big rolls opens in a few kilobytes.
- Atelier's documents (trips, projects, Develop rolls…) are no longer held to 1 MB: a roll of hundreds of edited
  pictures saves whole, up to 96 MB, the tunnel's own limit.

## [1.0.0] - 2026-10-17 — Rye

The first numbered release: Winnow as it runs on the Optiplex today, over the whole NAS library.

### Added

- Screenshots and files saved from other apps are set aside from Unplaced in bulk; a graded export takes its source
  clip's position.
- Each Unplaced frame is placed by the located frames around its own minute, and cards are rated by distance.
- Atelier keeps its flight atlases in Winnow's document bucket.
- The account menu shows the version the instance runs.

## [0.10.0] - 2026-10-15 — Quinoa
<!-- commit: 6251fa54c2dc5f69c0d15a0317c7e72aff749846 -->

### Added

- Frames are filed on their local capture day, and an imported GPS track (Polarsteps, GPX) places frames that have no
  position, with a preview and an undo.
- The gallery map shows every located media, one marker per spot.
- Duplicate triage reworked: a suggested survivor, a plan by rule, folder pairs, a keyboard review and your own
  strategies, in Settings › Pipeline › Duplicates.
- Claude can drive the library through an MCP server: find, look at, rate, trash and name the people in the media.
- A camera body a file got wrong can be corrected by hand, named, or set aside; a DJI clip names its camera from its
  own metadata; each body can be claimed as mine, someone else's or not a camera.
- Unplaced cards carry stops, can follow a track, flag impossible journeys and can be reviewed from the keyboard.

### Fixed

- Screens that showed part of the library as all of it now say what they show; manual positions written west or south
  of Greenwich are no longer mirrored.
- Migrations apply when the worker starts, so a deploy carries them.
- RAW files with no preview and files that lie about their type get derivatives; a GPS write into an original is
  never cut halfway.

## [0.9.0] - 2026-10-05 — Oat
<!-- commit: daf28592e32db1b378b7425d066b7f4359798e06 -->

### Added

- Unplaced: the media with no position, grouped one folder per card, placed in bulk from a suggestion or a map,
  never written into the originals.
- Media whose file never named a camera get one, voted on per folder, from the pipeline page or the grids.
- App tokens, for client apps that cannot hold the session cookie.

### Changed

- The grid scrolls at 60 fps with hundreds of tiles on screen.

### Security

- Six findings of a whole-codebase audit fixed.

## [0.8.0] - 2026-09-17 — Millet
<!-- commit: 5761fc800d7897cba0cd9754a3b962b4e26a6804 -->

### Added

- A Timeline that reads the library as chapters, and a Heatmap of when and where, both behind feature flags.
- A trusted client app (Atelier) can call the API across origins and keep its documents and files in Winnow.
- The Gear page as eight layouts.
- Settings › Instance shows the configuration, read-only, with each value's source.

### Changed

- The sieve replaces the feather as Winnow's mark.
- Duplicate triage stays usable at five thousand entries; originals moved on disk can be repaired from Missing files.

## [0.7.0] - 2026-08-29 — Kamut
<!-- commit: 3380401f45f4bdb5eca97e80cbf002fb17da0e93 -->

### Added

- People: detected faces clustered into named persons, with merges, suggestions and repairs, a People filter in the
  gallery and the faces in the viewer.
- Exposure brackets told apart from action bursts.
- An Incoming / Gallery / All switch on People and Search.
- A shutter count per camera body on the gear shelf.

## [0.6.0] - 2026-08-02 — Fonio
<!-- commit: 3d9398a99f668f8b1fc8323fafdc860c31f483c6 -->

### Added

- Accounts: sign-in, roles (admin, editor, viewer), invitations and a Users page.
- Settings: pipeline, volumes and import, the pipeline's Faces & text and Search index stages, and a Database page
  with backups to download.
- Culled keepers can be exported to Immich.
- The selection in the gallery downloads as a ZIP, one by one or as a folder.

### Changed

- Final and export copies are protected from deduplication.

## [0.5.0] - 2026-07-28 — Einkorn
<!-- commit: 2255bc472cab0da3eab172dff9910c75318ea222 -->

### Added

- Set the capture location of photos and videos by hand, one by one or for a whole session.
- A Gear page: the camera bodies and lenses that shot the library.
- Burst and bracket stacks: collapsed to a cover in the grid, with pile actions, restacking and keep-the-sharpest.
- Richer DJI drone metadata from the video telemetry and the photos.

## [0.4.0] - 2026-07-19 — Durum
<!-- commit: 72a72c91bd657b249ba6db81bc1139f1592cd36a -->

### Added

- Semantic search: find media by describing them.
- File integrity: missing originals detected by a periodic rescan, with their own triage tab.
- DJI telemetry sidecars read end to end.
- A near-duplicates filter in the gallery.
- A dark theme.

## [0.3.0] - 2026-07-12 — Corn
<!-- commit: e0b42763d132e309560270cef724987df240cb5d -->

### Added

- Bursts and brackets detected at scan time.
- Finals paired with the sources they came from.
- Positions turned into place names.
- ML triage: faces, text, a blur score and near-duplicate detection.
- Live Photo motion previews in the grid, in Sift and in the viewer.

### Changed

- The grid loads media faster.

## [0.2.0] - 2026-06-23 — Barley
<!-- commit: a92b77733c1759dcef07cfcb098e750f8a52bcf2 -->

### Added

- The Library: Incoming sessions, the Gallery of finals, Exports and Trash, with filters, a map and a calendar.
- Sift: cull by swiping through a session's media.
- A media viewer with swipe, zoom and an info panel.
- Volumes: the NAS folders to index, picked from a browser of the NAS.
- RAW + JPEG pairs, Live Photos and Sony sidecars treated as one media.
- Duplicate triage, a recycle bin and a confirmed purge of the rejects.
- An installable app on phones and computers.

## [0.1.0] - 2026-06-19 — Amaranth
<!-- commit: eaecb9d60b7d531c568f7e99a4a80d30d97fe195 -->

### Added

- Index the RAW photos and videos on the NAS, read once, cull them on lightweight proxies and export the keepers.

<div align="center">

<img src="public/icons/icon.svg" width="88" alt="">

# Winnow

**Sort thousands of photos, and keep only the good ones.**<br>
Winnow runs at home, next to your photo storage. You go through a shoot from your phone or your computer, swipe to keep or reject, and export what is left.

[**Run it yourself**](#run-it-yourself) · [**What you can do**](#what-you-can-do) · [**About the project**](https://steevepommier.com/projects/winnow/) · [**Full guide**](GUIDE.md)

<img src=".github/readme/demo.webp" width="100%" alt="Recording of Winnow: photos of Sydney are swiped right to keep or left to reject, then the sorted session opens and its seven picks are ready to export">

</div>

## What is it for?

You come home with hundreds of photos and clips, from a camera, a drone and a phone. They land on a
[NAS](https://en.wikipedia.org/wiki/Network-attached_storage), the storage box at home, and stay there: the files are
heavy, and choosing means sitting at the desk.

**Winnow makes the choosing quick.** It reads each file once, prepares a light copy of it, and lets you sort from
any screen.

<table>
  <tr>
    <td width="33%"><img src=".github/readme/step-index.webp" alt="The library: one card per folder, with its photos and how many are left to sort"></td>
    <td width="33%"><img src=".github/readme/step-sift.webp" alt="A photo of a cockatoo swiped to the right, stamped Pick"></td>
    <td width="33%"><img src=".github/readme/step-export.webp" alt="The export window: seven picks, and the rejects to move to the trash"></td>
  </tr>
  <tr>
    <td valign="top"><b>1. Point.</b> Choose your photo folders. Each one becomes a session to sort.</td>
    <td valign="top"><b>2. Sift.</b> Swipe right to keep, left to reject. Undo whenever you like.</td>
    <td valign="top"><b>3. Export.</b> Send the picks to a folder for Capture One or Lightroom, or to <a href="https://immich.app">Immich</a>.</td>
  </tr>
</table>

**Your originals are safe.** Sorting never changes them, and a rejected photo stays where it is. To free the space, you
move the rejects to the trash, then empty it: two separate steps, and the second asks for confirmation.

## What you can do

### Settle a burst in one gesture

Photos taken in a quick run are stacked into one pile. Open it, choose the best frame, and the others are rejected
together.

<img src=".github/readme/burst.webp" width="100%" alt="A burst of five koala photos opened in the grid, with the menu Keep this one, reject the rest">

### Find a photo by its day or its place

The calendar shows what you shot each day. On the map, draw a box around an area to pick, reject or export everything
taken there.

<table>
  <tr>
    <td width="50%"><img src=".github/readme/calendar.webp" alt="April 2025 in the calendar, each day with its cover photo and its count"></td>
    <td width="50%"><img src=".github/readme/map.webp" alt="The map of Australia with a box drawn around its east coast: 33 photos in the zone"></td>
  </tr>
</table>

### And also

- **Search with words**: "sunset over the sea" finds the photos that show one. It can also read the text in a picture and group faces by person ([needs Immich's machine-learning container](GUIDE.md#faces--text-ml-analysis-who-and-what-is-in-frame)).
- **Bring in new files** from a phone, a memory card or the camera's Wi-Fi: they are checked, sorted into folders and never imported twice.
- **RAW, HEIC, JPEG and video** in the same grid. A RAW and its JPEG count as one photo.
- **Before and after**: an edited photo is linked back to the original it came from.
- **Share the library**: each person has an account, to look only or to sort too.
- **Put it on your home screen**: it installs like an app, on a phone or a computer.
- **Edit in [Atelier](https://github.com/CostardRouge/atelier)**: open a photo or a whole session there.
- **Let Claude help**: an AI assistant can look through the library and sort with you ([how](GUIDE.md#driving-winnow-from-claude-mcp)).

## Run it yourself

You need [Docker](https://docs.docker.com/get-docker/), and a folder of photos.

```bash
git clone https://github.com/CostardRouge/winnow.git
cd winnow
cp .env.dist .env
```

In `.env`, set three folders: `NAS_MOUNT` is your photos (Winnow can only read it), `NAS_INCOMING` receives new
imports, and `NAS_FINAL` holds your finished edits. Then start it:

```bash
docker compose up -d --build
```

1. Open `http://localhost:3000` and create your account.
2. Go to **Settings › Volumes**, click **Add folder** and choose your photos. They appear under `/nas`.
3. Open **Sift** and start swiping. The previews arrive as they are made.

To use it away from home, put it behind HTTPS and never open its ports directly to the Internet
([access and accounts](GUIDE.md#authentication--access)).

## Go further

- [**Guide**](GUIDE.md): every feature, setting and API route, in detail
- [**Backups**](docs/BACKUP.md): what to save, and how to restore it
- [**Changelog**](CHANGELOG.md): what each release brings
- [**Contributing**](CONTRIBUTING.md): the code, the full setup, the checks
- [**Issues**](https://github.com/CostardRouge/winnow/issues): a question, a bug or an idea

## License

[MIT](LICENSE) © [Steeve Pommier](https://steevepommier.com), for the code.

The pictures show the real application on a demonstration library. The photographs in them are by Steeve Pommier, all
rights reserved; their positions on the map are approximate. Map data ©
[OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.

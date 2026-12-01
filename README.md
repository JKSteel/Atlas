# Atlas

A personal interactive 3D globe for browsing geotagged travel photos and videos. Media is organised into categories, pinned to their GPS coordinates on the globe, and viewable in a full-screen panel.

---

## Requirements

- [Node.js](https://nodejs.org/) 20.19+ or 22.12+ (required by the build tooling)

The EXIF tool used to read GPS data from your media (`exiftool-vendored`) is bundled automatically by npm.

---

## Setup

### 1. Clone and install

```bash
git clone https://github.com/JKSteel/atlas.git
cd atlas
npm install
```

### 2. Add globe textures

Create `assets/textures/` and add the following JPEGs, using exactly these filenames. They are not included in the repo due to size.

| Theme | Low-res (shown first) | High-res (swapped in when loaded) | Source |
| --- | --- | --- | --- |
| Light | `earth-day-4k.jpg` | `earth-day-8k-scaled.jpg` | [NASA Visible Earth](https://visibleearth.nasa.gov/collection/1484/blue-marble): "Blue Marble" |
| Dark | `earth-night-4k.jpg` | `earth-night-8k.jpg` | [NASA Visible Earth](https://visibleearth.nasa.gov/images/55167): "Earth at Night" |

Any of these can be missing: the app uses whichever loads, and shows a plain sphere if a theme has neither. High-res images larger than the GPU's texture limit (usually 16,384 px wide) are scaled down when loaded, so there's no benefit in going bigger.

### 3. Add the cities dataset (for reverse geocoding)

Download `cities500.zip` from [GeoNames](https://download.geonames.org/export/dump/cities500.zip), extract it, and place `cities500.txt` at:

```
EXTRA/cities500.txt
```

Without this file the scanner still works, but pins won't show city or country names.

### 4. Add your media

Create a `media/` folder in the project root. Organise your files into subfolders — each subfolder becomes a category on the globe:

```
media/
  Landscape/
    photo1.jpg
    clip.mp4
  Fauna/
    ...
  My Category/
    ...
```

**Media must have GPS EXIF data** embedded (most smartphone photos do by default). Files without GPS coordinates are skipped by the scanner. If you need to add GPS data manually, tools like [ExifTool](https://exiftool.org/) or [GeoSetter](https://www.geosetter.de/) can do this.

Supported formats: JPEG, PNG, and common video formats (MP4, MOV, etc.).

---

## Running the app

```bash
npm run dev
```

### Desktop shortcut

```powershell
powershell -File scripts\make-shortcuts.ps1
```

This creates an **Atlas** shortcut with a globe icon on the desktop and in `shortcut/` (git-ignored). It runs the built app directly, with no terminal, rebuilding first only if the code has changed since the last build. The icon is `resources/atlas.ico`; regenerate it from your day texture with `node_modules\electron\dist\electron.exe scripts\make-icon.js`.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `1`–`9` | Show/hide the category with that number in the index (I, II, III, …) |
| `0` | Show/hide all categories |
| `←` / `→` | Previous/next media (while media is open) |
| `Esc` | Close the media panel or settings |

On first run, or whenever you add new media, click the **Rescan** button inside the app. This reads the EXIF data from all files in `media/` and writes the results to `data/pins.json`.

---

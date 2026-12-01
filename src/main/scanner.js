import { ExifTool } from 'exiftool-vendored'
import { readdirSync, statSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'fs'
import { readFile } from 'fs/promises'
import { cpus } from 'os'
import { join, extname, basename } from 'path'
import COUNTRY_NAMES from '../renderer/src/shared/countries.js'
import { MEDIA_DIR, DATA_DIR, PINS_PATH, CITIES_PATH } from './paths'

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.m4v'])
const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.heic', '.dng'])

// How many files to read EXIF from at once. Each runs in its own exiftool process.
const READ_CONCURRENCY = Math.max(1, Math.min(4, cpus().length))
const exiftool = new ExifTool({ maxProcs: READ_CONCURRENCY })

// cities500.txt (GeoNames): tab-delimited
//   col 1 = city name, 4 = lat, 5 = lng, 8 = ISO 3166-1 alpha-2 country code
// Loaded once per scan into typed arrays for fast nearest-neighbour search.
async function loadCities() {
  if (!existsSync(CITIES_PATH)) return null
  const lines = (await readFile(CITIES_PATH, 'utf-8')).split('\n')
  const names = [], countries = [], lats = [], lngs = []
  for (const line of lines) {
    if (!line) continue
    const cols = line.split('\t', 9)
    if (cols.length < 9) continue
    const lat = parseFloat(cols[4]), lng = parseFloat(cols[5])
    if (isNaN(lat) || isNaN(lng)) continue
    names.push(cols[1])
    countries.push(cols[8])
    lats.push(lat)
    lngs.push(lng)
  }
  return {
    names, countries,
    lats: new Float32Array(lats),
    lngs: new Float32Array(lngs)
  }
}

function nearestCity(cities, lat, lng) {
  if (!cities) return { city: null, country: null }
  const { names, countries, lats, lngs } = cities
  const cosLat = Math.cos(lat * Math.PI / 180)
  let bestIdx = -1, bestDist = Infinity
  for (let i = 0; i < lats.length; i++) {
    const dlat = lats[i] - lat
    // Wrap to [-180, 180) so cities just across the date line count as close
    const dlng = (((lngs[i] - lng + 540) % 360) - 180) * cosLat
    const d = dlat * dlat + dlng * dlng
    if (d < bestDist) { bestDist = d; bestIdx = i }
  }
  if (bestIdx < 0) return { city: null, country: null }
  const code = countries[bestIdx]
  return { city: names[bestIdx], country: COUNTRY_NAMES[code] ?? code }
}

// Only one scan runs at a time. A second request while one is in flight joins it rather
// than starting a competing job that would race it to write pins.json.
let activeScan = null

export function scanMedia(onProgress) {
  if (!activeScan) {
    activeScan = runScan(onProgress).finally(() => { activeScan = null })
  }
  return activeScan
}

export function isScanning() {
  return activeScan !== null
}

// Read one file's tags and turn them into a pin, or null if it has no GPS position.
async function readPin({ category, file, ext }, cities) {
  const tags = await exiftool.read(join(MEDIA_DIR, category, file))
  const lat = extractLat(tags)
  const lng = extractLng(tags)
  if (lat === null || lng === null) {
    console.warn(`  Skipping ${file} — no GPS data`)
    return null
  }

  // The local calendar date the photo was taken, as recorded by the camera
  const exifDate = tags.DateTimeOriginal ?? tags.CreateDate ?? tags.MediaCreateDate
  let date = null
  if (exifDate?.year && exifDate?.month && exifDate?.day) {
    date = `${exifDate.year}-${String(exifDate.month).padStart(2, '0')}-${String(exifDate.day).padStart(2, '0')}`
  }

  const { city, country } = nearestCity(cities, lat, lng)
  const mediaPath = `media/${category}/${file}`
  console.log(`  ${file} → (${lat.toFixed(4)}, ${lng.toFixed(4)}) — ${city ?? '?'}, ${country ?? '?'}`)

  return {
    // The relative path is unique; the filename stem isn't (e.g. a Live Photo's
    // IMG_1234.HEIC and IMG_1234.MOV).
    id: mediaPath,
    lat, lng,
    label: basename(file, ext),
    category,
    date,
    city,
    country,
    mediaPath
  }
}

// Always scans everything. Date filtering happens in the renderer on each pin's stored
// date, so changing the filter never rewrites the index.
// Resolves to { pins, failed } where failed counts files that couldn't be read.
// Throws (leaving the existing index untouched) if there's nothing usable to write.
async function runScan(onProgress) {
  if (!existsSync(MEDIA_DIR)) {
    throw new Error(`No media folder found at ${MEDIA_DIR}`)
  }

  // Collect all valid media files upfront so we can report progress
  const categories = readdirSync(MEDIA_DIR).filter(name =>
    statSync(join(MEDIA_DIR, name)).isDirectory()
  )
  const queue = []
  for (const category of categories) {
    for (const file of readdirSync(join(MEDIA_DIR, category))) {
      const ext = extname(file).toLowerCase()
      if (VIDEO_EXTS.has(ext) || PHOTO_EXTS.has(ext)) queue.push({ category, file, ext })
    }
  }

  console.log('Loading cities dataset…')
  const cities = await loadCities()
  if (cities) {
    console.log(`  ${cities.lats.length} cities loaded`)
  } else {
    console.warn('  cities500.txt not found — city/country fields will be empty')
  }

  // A small pool of workers, each taking the next file off the queue until it's empty
  const pins = []
  let failed = 0, done = 0, next = 0
  const worker = async () => {
    while (next < queue.length) {
      const item = queue[next++]
      try {
        const pin = await readPin(item, cities)
        if (pin) pins.push(pin)
      } catch (err) {
        failed++
        console.error(`  Failed to read ${item.file}: ${err.message}`)
      }
      onProgress?.(++done, queue.length)
    }
  }
  await Promise.all(Array.from({ length: READ_CONCURRENCY }, worker))

  // Every read failing means something is wrong (e.g. exiftool broken, drive offline),
  // not that the library is empty, so keep the last good index.
  if (queue.length > 0 && failed === queue.length) {
    throw new Error(`Couldn't read any of ${queue.length} media files; kept the previous index`)
  }

  // Workers finish in any order; sort so the index file is stable between scans
  pins.sort((a, b) => a.id.localeCompare(b.id))

  // Write to a temp file and rename, so an interrupted write can't leave a truncated index
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR)
  const tmpPath = `${PINS_PATH}.tmp`
  writeFileSync(tmpPath, JSON.stringify(pins, null, 2))
  renameSync(tmpPath, PINS_PATH)
  console.log(`Scan complete: ${pins.length} pin(s), ${failed} unreadable → data/pins.json`)

  return { pins, failed }
}

// Extract signed decimal latitude from exiftool tags
function extractLat(tags) {
  const lat = tags.GPSLatitude
  if (lat == null) return null
  return tags.GPSLatitudeRef === 'S' ? -Math.abs(lat) : Math.abs(lat)
}

// Extract signed decimal longitude from exiftool tags
function extractLng(tags) {
  const lng = tags.GPSLongitude
  if (lng == null) return null
  return tags.GPSLongitudeRef === 'W' ? -Math.abs(lng) : Math.abs(lng)
}

// Call this on app quit to clean up the exiftool child processes
export function closeExiftool() {
  exiftool.end()
}

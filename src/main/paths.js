import { app } from 'electron'
import { join } from 'path'

// Single source of truth for where Atlas's data lives. app.getAppPath() is the folder
// holding package.json (the repo root), whatever directory the app was launched from.
export const ROOT = app.getAppPath()
export const MEDIA_DIR = join(ROOT, 'media')
export const DATA_DIR = join(ROOT, 'data')
export const PINS_PATH = join(DATA_DIR, 'pins.json')
export const CITIES_PATH = join(ROOT, 'EXTRA', 'cities500.txt')

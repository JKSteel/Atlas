import { useState, useEffect, useRef } from 'react'

export const DEFAULT_SETTINGS = {
  theme: 'light',
  startMuted: false,
  loopVideo: true,
  pinSize: 1.0,        // base pin width in screen pixels × 28 (0.3 – 2.5)
  minAltitude: 0.02,   // fraction of globe radius (0.01 – 0.5)
  clusterRadius: 40,   // cluster density 1–100
  splitPins: false,    // fan apart co-located pins when zoomed in close
  cycleSort: 'date',   // sort order when cycling pins: 'date' | 'name'
  cycleScope: 'category', // whether cycling stays within one category or spans all active: 'category' | 'all'
  dateFrom: null,      // ISO date string YYYY-MM-DD or null (no lower bound)
  dateTo: null         // ISO date string YYYY-MM-DD or null (no upper bound)
}

// Wait this long after the last change before writing settings to disk, so dragging a
// slider doesn't write on every tick.
const SAVE_DELAY_MS = 400

export function useSettings() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const pendingSave = useRef(null)   // settings waiting to be written, or null
  const saveTimer = useRef(null)
  const justLoaded = useRef(false)

  const flushSave = () => {
    clearTimeout(saveTimer.current)
    if (pendingSave.current) window.api.saveSettings(pendingSave.current)
    pendingSave.current = null
  }

  // Load persisted settings from userData on mount
  useEffect(() => {
    window.api.getSettings().then(stored => {
      justLoaded.current = true
      setSettings({ ...DEFAULT_SETTINGS, ...stored })
      setLoaded(true)
    })
  }, [])

  // Persist after changes settle. The change that applies the loaded settings is skipped,
  // since it would just write back what was read.
  useEffect(() => {
    if (!loaded) return
    if (justLoaded.current) { justLoaded.current = false; return }
    pendingSave.current = settings
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flushSave, SAVE_DELAY_MS)
  }, [settings, loaded])

  // Write anything still pending if the window closes mid-delay
  useEffect(() => {
    window.addEventListener('beforeunload', flushSave)
    return () => window.removeEventListener('beforeunload', flushSave)
  }, [])

  const updateSetting = (key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }))
  }

  const resetSettings = () => setSettings(DEFAULT_SETTINGS)

  return { settings, updateSetting, resetSettings }
}

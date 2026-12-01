import { useState, useEffect, useMemo, useRef } from 'react'
import Globe from './components/Globe'
import MediaPanel from './components/MediaPanel'
import LayerControls from './components/LayerControls'
import SettingsPanel from './components/SettingsPanel'
import { useSettings } from './hooks/useSettings'
import { THEMES, GRAIN_TEXTURE } from './shared/themes'

// Sort order for prev/next cycling: by date (undated last) or by name.
function sortPins(pool, cycleSort) {
  return [...pool].sort((a, b) => {
    if (cycleSort === 'date') {
      if (!a.date && !b.date) return 0
      if (!a.date) return 1
      if (!b.date) return -1
      return a.date.localeCompare(b.date)
    }
    return (a.label ?? '').localeCompare(b.label ?? '', undefined, { sensitivity: 'base' })
  })
}

export default function App() {
  const { settings, updateSetting, resetSettings } = useSettings()
  const [pins, setPins] = useState([])
  const [selectedPin, setSelectedPin] = useState(null)
  const [closingPin, setClosingPin] = useState(null)
  // Members of a cluster opened directly (one that can't be split by zooming).
  // While set, prev/next cycles through just these.
  const [groupPins, setGroupPins] = useState(null)
  const [activeLayers, setActiveLayers] = useState(new Set())
  const globeFlyRef = useRef()
  const [settingsOpen, setSettingsOpen] = useState(false)

  const t = THEMES[settings.theme]

  const showPins = (data) => {
    setPins(data)
    setActiveLayers(new Set(data.map(p => p.category).filter(Boolean)))
  }

  // Scan state is driven entirely by events from the main process, which owns the scan.
  // This covers both a manual rescan and the automatic one at first launch.
  const [scanning, setScanning] = useState(false)
  const [scanProgress, setScanProgress] = useState(null)
  const [scanError, setScanError] = useState(null)

  const rescan = () => {
    setScanning(true)
    setScanProgress(null)
    setScanError(null)
    window.api.scanMedia()
  }

  useEffect(() => {
    window.api.getPins().then(showPins).catch(err => setScanError(`Couldn't read pin index: ${err.message}`))
    window.api.isScanning().then(active => { if (active) setScanning(true) })

    const unsubscribers = [
      window.api.onScanProgress(progress => {
        setScanning(true)
        setScanProgress(progress)
      }),
      window.api.onScanComplete(({ pins: scanned, failed }) => {
        showPins(scanned)
        setScanning(false)
        setScanProgress(null)
        if (failed) setScanError(`${failed} file(s) couldn't be read; see the terminal for details`)
      }),
      window.api.onScanFailed(message => {
        setScanError(`Scan failed: ${message}`)
        setScanning(false)
        setScanProgress(null)
      })
    ]
    return () => unsubscribers.forEach(unsubscribe => unsubscribe())
  }, [])

  // Date filter is a view filter on each pin's capture date (the local calendar date
  // the photo was taken). Pins with no date are always shown.
  const { dateFrom, dateTo } = settings
  const shownPins = useMemo(
    () => pins.filter(p => !p.date || ((!dateFrom || p.date >= dateFrom) && (!dateTo || p.date <= dateTo))),
    [pins, dateFrom, dateTo]
  )

  const categories = useMemo(
    () => [...new Set(pins.map(p => p.category).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })),
    [pins]
  )

  // Stable category → colour map (assigned by sorted order) shared by the globe pins,
  // the layer index, and the media panel so a category reads the same colour everywhere.
  const categoryColors = useMemo(() => {
    const palette = t.categoryPalette
    const map = new Map()
    categories.forEach((c, i) => map.set(c, palette[i % palette.length]))
    return map
  }, [categories, t])

  // Sorted pins for prev/next cycling: an opened cluster's members if there is one,
  // otherwise the open pin's category or all active layers (cycleScope setting).
  const categoryPins = useMemo(() => {
    const pin = selectedPin ?? closingPin
    if (!pin) return []
    const pool = groupPins
      ?? (settings.cycleScope === 'all'
        ? shownPins.filter(p => activeLayers.has(p.category))
        : shownPins.filter(p => p.category === pin.category))
    return sortPins(pool, settings.cycleSort)
  }, [selectedPin?.id, closingPin?.id, groupPins, shownPins, activeLayers, settings.cycleSort, settings.cycleScope])

  const handleNavigate = (pin) => {
    setSelectedPin(pin)
    setClosingPin(null)
    globeFlyRef.current?.(pin.lat, pin.lng)
  }

  const openPin = (pin) => {
    setGroupPins(null)
    setSelectedPin(pin)
  }

  const openGroup = (members) => {
    setGroupPins(members)
    handleNavigate(sortPins(members, settings.cycleSort)[0])
  }

  // Hide everything if all categories are showing, otherwise show everything
  const toggleAllLayers = () => {
    setActiveLayers(prev =>
      categories.every(c => prev.has(c)) ? new Set() : new Set(categories)
    )
  }

  // Keyboard: 1–9 toggle categories (matching the I, II, … numerals in the index),
  // 0 shows/hides all, Escape closes settings. While media is open its own keys apply
  // (arrows cycle, Escape closes), so these are ignored then, as they are when typing.
  useEffect(() => {
    const handleKey = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (selectedPin) return

      if (e.key === 'Escape' && settingsOpen) {
        setSettingsOpen(false)
      } else if (e.key === '0') {
        toggleAllLayers()
      } else if (/^[1-9]$/.test(e.key)) {
        const category = categories[Number(e.key) - 1]
        if (category) toggleLayer(category)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [categories, selectedPin, settingsOpen])

  const toggleLayer = (category) => {
    setActiveLayers(prev => {
      const next = new Set(prev)
      next.has(category) ? next.delete(category) : next.add(category)
      return next
    })
  }

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', background: t.appBackground }}>
      {/* Film-grain overlay — sits behind the globe so it only textures the empty canvas */}
      <div style={{
        position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none',
        backgroundImage: GRAIN_TEXTURE, backgroundSize: '180px 180px',
        opacity: t.grainOpacity, mixBlendMode: t.grainBlend
      }} />

      <div style={{ position: 'absolute', inset: 0, zIndex: 1 }}>
        <Globe
          pins={shownPins}
          activeLayers={activeLayers}
          onPinClick={openPin}
          onGroupOpen={openGroup}
          settings={settings}
          categoryColors={categoryColors}
          flyToRef={globeFlyRef}
        />
      </div>

      {/* Settings button — top right */}
      <button
        onClick={() => setSettingsOpen(v => !v)}
        style={{
          position: 'fixed', top: 24, right: 24, zIndex: 400,
          background: t.panelBg, border: `1px solid ${t.panelBorder}`,
          borderRadius: 3, padding: '7px 14px',
          color: t.textDim, fontSize: 9, letterSpacing: '0.3em',
          textTransform: 'uppercase', fontFamily: 'system-ui, sans-serif',
          cursor: 'pointer', backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)'
        }}
      >
        Settings
      </button>

      {settingsOpen && (
        <SettingsPanel
          settings={settings}
          updateSetting={updateSetting}
          resetSettings={resetSettings}
          onRescan={rescan}
          scanning={scanning}
          scanProgress={scanProgress}
          scanError={scanError}
          pinCounts={{ shown: shownPins.length, total: pins.length }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {(selectedPin || closingPin) && (
        <MediaPanel
          pin={selectedPin ?? closingPin}
          isClosing={!selectedPin && !!closingPin}
          categoryPins={categoryPins}
          settings={settings}
          categoryColors={categoryColors}
          onNavigate={handleNavigate}
          onClose={() => {
            setClosingPin(selectedPin)
            setSelectedPin(null)
            setGroupPins(null)
            setTimeout(() => setClosingPin(null), 380)
          }}
        />
      )}

      {categories.length > 0 && (
        <LayerControls
          categories={categories}
          activeLayers={activeLayers}
          onToggle={toggleLayer}
          onToggleAll={toggleAllLayers}
          settings={settings}
          categoryColors={categoryColors}
        />
      )}
    </div>
  )
}

import { useState } from 'react'
import { THEMES } from '../shared/themes'

// Globe altitude is stored as a fraction of the globe radius; the radius represents
// Earth's mean radius, so multiplying by this gives the camera height above the surface.
const EARTH_RADIUS_KM = 6371

const FONT = 'system-ui, sans-serif'

// Small tracked capitals, as used for the panel and index headings
const capsStyle = { fontSize: 9, letterSpacing: '0.25em', textTransform: 'uppercase', fontFamily: FONT }

// ── Sub-components ──────────────────────────────────────────────────────────

// Label + control on one line, separated from the next row by a hairline
function Row({ label, children, t }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  gap: 12, padding: '11px 0', borderBottom: `1px solid ${t.panelBorder}` }}>
      <span style={{ fontSize: 12, letterSpacing: '0.06em', color: t.text, fontFamily: FONT }}>
        {label}
      </span>
      {children}
    </div>
  )
}

// Choice between a few options. The selected one is underlined in the accent colour.
function Segmented({ options, value, onChange, t }) {
  return (
    <div style={{ display: 'flex', gap: 14 }} role="radiogroup">
      {options.map(opt => {
        const selected = value === opt
        return (
          <button
            key={opt}
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt)}
            style={{
              ...capsStyle, letterSpacing: '0.15em',
              background: 'none', cursor: 'pointer',
              padding: '3px 0 4px',
              color: selected ? t.accent : t.textDim,
              // Underline only; longhands so React can update the colour cleanly
              borderStyle: 'none none solid',
              borderWidth: '0 0 1.5px',
              borderColor: selected ? t.accent : 'transparent',
              transition: 'color 0.15s, border-color 0.15s'
            }}
          >{opt}</button>
        )
      })}
    </div>
  )
}

// On/off switch: outlined track, knob slides right and takes the accent colour when on.
// `label` names it for screen readers (the visible label is a sibling).
function Toggle({ value, onChange, label, t }) {
  return (
    <button
      onClick={() => onChange(!value)}
      role="switch"
      aria-checked={value}
      aria-label={label}
      style={{
        width: 32, height: 18, borderRadius: 9, flexShrink: 0,
        position: 'relative', cursor: 'pointer',
        background: 'transparent',
        border: `1px solid ${value ? t.accent : t.inputBorder}`,
        transition: 'border-color 0.2s'
      }}
    >
      <span style={{
        position: 'absolute', top: 2, left: value ? 16 : 2,
        width: 12, height: 12, borderRadius: '50%',
        background: value ? t.accent : t.textDim,
        transition: 'left 0.2s, background 0.2s'
      }} />
    </button>
  )
}

// "?" that reveals an explanation, shown across the full width of its setting
// (so it never runs off the panel edge). Works on hover and keyboard focus.
function HintIcon({ open, setOpen, text, t }) {
  return (
    <span
      tabIndex={0}
      role="button"
      aria-label={text}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 13, height: 13, marginLeft: 7, borderRadius: '50%',
        border: `1px solid ${open ? t.accent : t.inputBorder}`,
        color: open ? t.accent : t.textDim,
        fontSize: 8, fontFamily: FONT, cursor: 'help', verticalAlign: 1,
        transition: 'color 0.15s, border-color 0.15s', outline: 'none'
      }}
    >?</span>
  )
}

function Tooltip({ text, t }) {
  return (
    <div role="tooltip" style={{
      position: 'absolute', left: 0, right: 0, top: 30, zIndex: 2,
      padding: '8px 10px', borderRadius: 3,
      background: t.overlayBg, border: `1px solid ${t.panelBorder}`,
      boxShadow: '0 4px 14px rgba(0,0,0,0.18)',
      fontSize: 10.5, lineHeight: 1.5, color: t.text, fontFamily: FONT,
      animation: 'atlas-overlay-in 0.15s ease-out both'
    }}>
      {text}
    </div>
  )
}

// Slider with its current value shown beside the label, and an optional hint tooltip
function SliderSetting({ label, value, min, max, step, onChange, format, hint, divider = true, t }) {
  const [hintOpen, setHintOpen] = useState(false)
  const fill = `${((value - min) / (max - min)) * 100}%`

  return (
    <div style={{ position: 'relative', padding: '11px 0 9px',
                  borderBottom: divider ? `1px solid ${t.panelBorder}` : 'none' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <span style={{ fontSize: 12, letterSpacing: '0.06em', color: t.text, fontFamily: FONT }}>
          {label}
          {hint && <HintIcon open={hintOpen} setOpen={setHintOpen} text={hint} t={t} />}
        </span>
        <span style={{ fontSize: 11, color: t.textDim, fontFamily: FONT,
                       fontVariantNumeric: 'tabular-nums', letterSpacing: '0.04em' }}>
          {format(value)}
        </span>
      </div>
      <input
        type="range" className="atlas-range"
        min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        aria-label={label}
        style={{ '--fill': fill }}
      />
      {hintOpen && <Tooltip text={hint} t={t} />}
    </div>
  )
}

function Chevron({ open }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
         style={{ transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

// ── Main panel ───────────────────────────────────────────────────────────────

export default function SettingsPanel({ settings, updateSetting, resetSettings, onRescan, scanning, scanProgress, scanError, pinCounts, onClose }) {
  const [showAdvanced, setShowAdvanced] = useState(false)
  const t = THEMES[settings.theme]

  // Theme colours for the CSS-styled controls (sliders, date fields, scrollbar)
  const cssVars = {
    '--accent': t.accent,
    '--line': t.inputBorder,
    '--ring': t.overlayBg,
    '--dim': t.textDim
  }

  const anyDate = settings.dateFrom || settings.dateTo

  return (
    <div className="atlas-scroll"
         style={{ ...styles.panel, ...cssVars, background: t.panelBg, borderColor: t.panelBorder }}>

      {/* Header */}
      <div style={{ ...styles.header, borderColor: t.panelBorder }}>
        <span style={{ ...styles.headerLabel, color: t.textDim }}>SETTINGS</span>
        <button style={{ ...styles.closeBtn, color: t.textDim }} onClick={onClose} aria-label="Close settings">✕</button>
      </div>

      <div style={styles.body}>
        <Row label="Theme" t={t}>
          <Segmented options={['light', 'dark']} value={settings.theme}
                     onChange={v => updateSetting('theme', v)} t={t} />
        </Row>

        <Row label="Cycle media by" t={t}>
          <Segmented options={['date', 'name']} value={settings.cycleSort}
                     onChange={v => updateSetting('cycleSort', v)} t={t} />
        </Row>

        <Row label="Cycle scope" t={t}>
          <Segmented options={['category', 'all']} value={settings.cycleScope}
                     onChange={v => updateSetting('cycleScope', v)} t={t} />
        </Row>

        {/* Advanced toggle */}
        <button
          onClick={() => setShowAdvanced(v => !v)}
          aria-expanded={showAdvanced}
          style={{ ...styles.advancedToggle, color: t.textDim, borderColor: t.panelBorder }}
        >
          <span style={{ ...capsStyle }}>Advanced</span>
          <Chevron open={showAdvanced} />
        </button>

        {showAdvanced && (
          // Indented behind a hairline so it reads as a subsection
          <div style={{ ...styles.advanced, borderColor: t.panelBorder }}>

            {/* Date filter */}
            <div style={{ padding: '11px 0 10px', borderBottom: `1px solid ${t.panelBorder}` }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 12, letterSpacing: '0.06em', color: t.text, fontFamily: FONT }}>
                  Date filter
                </span>
                {anyDate && (
                  <button
                    onClick={() => { updateSetting('dateFrom', null); updateSetting('dateTo', null) }}
                    style={{ ...styles.textLink, ...capsStyle, letterSpacing: '0.15em', color: t.textDim }}
                  >Clear</button>
                )}
              </div>
              {/* One row each: two native date fields don't fit side by side at this width */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, color: t.text, fontFamily: FONT }}>
                {[['From', 'dateFrom'], ['To', 'dateTo']].map(([label, key]) => (
                  <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ ...capsStyle, letterSpacing: '0.15em', color: t.textDim, width: 34, flexShrink: 0 }}>
                      {label}
                    </span>
                    <input
                      type="date" className="atlas-date" required
                      value={settings[key] ?? ''}
                      onChange={e => updateSetting(key, e.target.value || null)}
                      style={{ colorScheme: settings.theme === 'dark' ? 'dark' : 'light' }}
                    />
                  </label>
                ))}
              </div>
              <p style={{ margin: '8px 0 0', fontSize: 10, color: t.textDim, fontFamily: FONT }}>
                {anyDate
                  ? `Showing ${pinCounts.shown} of ${pinCounts.total} pins · undated always shown`
                  : 'All dates included'}
              </p>
            </div>

            <Row label="Start videos muted" t={t}>
              <Toggle value={settings.startMuted} onChange={v => updateSetting('startMuted', v)}
                      label="Start videos muted" t={t} />
            </Row>

            <Row label="Loop videos" t={t}>
              <Toggle value={settings.loopVideo} onChange={v => updateSetting('loopVideo', v)}
                      label="Loop videos" t={t} />
            </Row>

            <Row label="Split overlapping pins" t={t}>
              <Toggle value={settings.splitPins} onChange={v => updateSetting('splitPins', v)}
                      label="Split overlapping pins" t={t} />
            </Row>

            <SliderSetting
              label="Pin size"
              value={settings.pinSize}
              min={0.3} max={2.5} step={0.05}
              onChange={v => updateSetting('pinSize', v)}
              format={v => `${v.toFixed(2)}×`}
              hint="Size of map pins on screen. They stay the same size at every zoom level."
              t={t}
            />

            <SliderSetting
              label="Min zoom altitude"
              value={Math.round(settings.minAltitude * EARTH_RADIUS_KM)}
              min={50} max={3000} step={10}
              onChange={km => updateSetting('minAltitude', km / EARTH_RADIUS_KM)}
              format={km => `${km.toLocaleString()} km`}
              hint="How close the camera can get to the ground. Lower lets you zoom in further."
              t={t}
            />

            <SliderSetting
              label="Cluster density"
              value={settings.clusterRadius}
              min={1} max={100} step={1}
              onChange={v => updateSetting('clusterRadius', v)}
              format={v => String(v)}
              hint="How readily nearby pins merge into numbered clusters. Clusters still split apart as you zoom in."
              divider={false}
              t={t}
            />
          </div>
        )}

        {/* Rescan / Reset */}
        <div style={{ paddingTop: 18, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <button
            onClick={onRescan}
            disabled={scanning}
            style={{ ...styles.rescanBtn, color: t.accent, borderColor: t.accent,
                     cursor: scanning ? 'default' : 'pointer' }}
          >
            {scanning && (
              <span style={{
                position: 'absolute', inset: 0,
                background: t.accent, opacity: 0.15,
                width: scanProgress ? `${(scanProgress.current / scanProgress.total) * 100}%` : '0%',
                transition: 'width 0.1s linear'
              }} />
            )}
            <span style={{ position: 'relative' }}>
              {scanning ? 'SCANNING…' : 'RESCAN MEDIA'}
            </span>
          </button>
          {scanError && (
            <p style={{ margin: 0, fontSize: 10, color: t.danger, fontFamily: FONT, alignSelf: 'stretch' }}>
              {scanError}
            </p>
          )}
          <ResetLink onReset={resetSettings} t={t} />
        </div>
      </div>
    </div>
  )
}

// Quiet text link; turns the danger colour on hover so it doesn't compete with Rescan
function ResetLink({ onReset, t }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onReset}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      style={{ ...styles.textLink, ...capsStyle, letterSpacing: '0.2em',
               color: hover ? t.danger : t.textDim, transition: 'color 0.15s' }}
    >
      Reset to defaults
    </button>
  )
}

const styles = {
  // Floating card, matching the index panel on the left
  panel: {
    position: 'fixed',
    top: 24,
    right: 24,
    width: 300,
    maxHeight: 'calc(100vh - 48px)',
    borderStyle: 'solid',
    borderWidth: 1,
    borderRadius: 4,
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    boxShadow: '0 8px 28px rgba(0,0,0,0.12)',
    zIndex: 500,
    display: 'flex',
    flexDirection: 'column',
    overflowY: 'auto',
    animation: 'atlas-overlay-in 0.2s ease-out both'
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '16px 20px 12px',
    borderStyle: 'none none solid',
    borderWidth: '0 0 1px'
  },
  headerLabel: {
    fontSize: 9,
    letterSpacing: '0.35em',
    fontFamily: FONT
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    fontSize: 14,
    cursor: 'pointer',
    lineHeight: 1,
    padding: 4
  },
  body: {
    padding: '4px 20px 20px'
  },
  advancedToggle: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    background: 'none',
    borderStyle: 'none none solid',
    borderWidth: '0 0 1px',
    padding: '12px 0',
    cursor: 'pointer'
  },
  // Left and bottom rules frame the subsection; both line up with the full-width rule
  // under the ADVANCED header (the last setting inside draws no divider of its own).
  advanced: {
    paddingLeft: 14,
    borderStyle: 'none none solid solid',
    borderWidth: '0 0 1px 1px'
  },
  rescanBtn: {
    position: 'relative',
    overflow: 'hidden',
    width: '100%',
    background: 'none',
    borderStyle: 'solid',
    borderWidth: 1,
    borderRadius: 3,
    padding: '9px 0',
    fontSize: 10,
    letterSpacing: '0.2em',
    fontFamily: FONT
  },
  textLink: {
    background: 'none',
    border: 'none',
    padding: 2,
    cursor: 'pointer'
  }
}

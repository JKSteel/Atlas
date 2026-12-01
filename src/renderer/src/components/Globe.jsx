import { useRef, useCallback, useState, useEffect, useMemo } from 'react'
import GlobeGL from 'react-globe.gl'
import Supercluster from 'supercluster'
import { MeshPhongMaterial, Texture, SRGBColorSpace } from 'three'
import { THEMES, GLOBE_TEXTURES, GLOBE_TEXTURES_LORES } from '../shared/themes'

const MAX_ALT = 3.0
const MAX_ZOOM = 14

const GLOBE_RADIUS = 100        // globe.gl's world-space globe radius
const DEFAULT_ALT = 2.5         // globe.gl's default camera altitude on load
const MAX_ZOOM_OUT_FACTOR = 1.5   // cap zoom-out at this multiple of the default distance
const INTRO_ANIMATION_MS = 1200   // length of globe.gl's spin-in when the globe first appears

// When the "split overlapping pins" setting is on, this is the "zoom in close enough to
// split" threshold: below it, near-identical GPS points stay merged in a cluster badge;
// past it, supercluster (capped at this maxZoom) yields individual points that
// fanOverlapping then spreads apart. Tune to taste.
const SPLIT_ZOOM = 10

// Desired on-screen spacing between fanned pins, as a multiple of pin width. ~1.4
// roughly matches the teardrop height so stacked pins don't cover each other's tips.
const FAN_SPACING = 1.4

function altToZoom(altitude, minAlt) {
  const logRange = Math.log(MAX_ALT / minAlt)
  const logAlt = Math.log(MAX_ALT / Math.max(altitude, minAlt))
  return Math.max(0, Math.min(MAX_ZOOM, Math.round(logAlt / logRange * MAX_ZOOM)))
}

function zoomToAlt(zoom, minAlt) {
  return MAX_ALT * Math.exp(-zoom / MAX_ZOOM * Math.log(MAX_ALT / minAlt))
}

// Never decode textures larger than this, even if the GPU allows more. A 16k × 8k RGBA
// bitmap is already 512 MiB; anything above the GPU's limit gets shrunk by three.js anyway.
const TEXTURE_SIZE_CAP = 16384

// Module-level cache of fetch+decode promises, keyed by URL. Low-res bitmaps (~32 MiB
// each) stay cached for instant theme switches; high-res ones are evicted once they're
// no longer on screen (see releaseBitmap), since each can be hundreds of MiB.
const bitmapCache = new Map()
const resolvedBitmaps = new Map()  // url -> ImageBitmap, for eviction by bitmap identity

// Read width/height from a JPEG's SOF header without decoding the image.
// Returns null for non-JPEGs or if the header isn't in the first 512 KiB.
async function jpegSize(blob) {
  const b = new Uint8Array(await blob.slice(0, 512 * 1024).arrayBuffer())
  if (b[0] !== 0xFF || b[1] !== 0xD8) return null
  let i = 2
  while (i + 9 < b.length && b[i] === 0xFF) {
    const marker = b[i + 1]
    // SOF0–SOF15, excluding DHT (C4), JPG (C8) and DAC (CC), hold the frame size
    if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] }
    }
    i += 2 + ((b[i + 2] << 8) | b[i + 3])
  }
  return null
}

function getCachedBitmap(url, maxSize) {
  if (!bitmapCache.has(url)) {
    const promise = fetch(url)
      .then(r => {
        if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
        return r.blob()
      })
      .then(async blob => {
        // flipY matches what Three.js TextureLoader does for HTMLImageElement sources;
        // ImageBitmap bypasses that internal flip so we pre-flip at decode time instead.
        const opts = { imageOrientation: 'flipY' }
        const size = await jpegSize(blob)
        const scale = size ? Math.min(1, maxSize / size.width, maxSize / size.height) : 1
        if (scale < 1) {
          opts.resizeWidth = Math.floor(size.width * scale)
          opts.resizeHeight = Math.floor(size.height * scale)
          opts.resizeQuality = 'high'
        }
        const bitmap = await createImageBitmap(blob, opts)
        resolvedBitmaps.set(url, bitmap)
        return bitmap
      })
    // Don't cache failures, so a later attempt can retry
    promise.catch(() => bitmapCache.delete(url))
    bitmapCache.set(url, promise)
  }
  return bitmapCache.get(url)
}

// Free a high-res bitmap's memory and drop it from the cache. Low-res ones are kept.
function releaseBitmap(bitmap) {
  for (const [url, bmp] of resolvedBitmaps) {
    if (bmp !== bitmap) continue
    if (Object.values(GLOBE_TEXTURES_LORES).includes(url)) return
    bmp.close()
    resolvedBitmaps.delete(url)
    bitmapCache.delete(url)
    return
  }
}

// Camera field of view used by globe.gl (degrees, vertical).
const CAMERA_FOV = 50

// Approximate surface arc (degrees) covered by one screen pixel at the point directly
// below the camera. Depends only on altitude, not on where the camera is looking.
function degreesPerPixel(altitude, viewportHeight) {
  const arcRadPerPx = (2 * altitude * Math.tan((CAMERA_FOV / 2) * Math.PI / 180)) / viewportHeight
  return arcRadPerPx * 180 / Math.PI
}

// Longitude difference wrapped to [-180, 180) so neighbours across the date line are close.
function lngDelta(a, b) {
  return ((a - b + 540) % 360) - 180
}

// Spread overlapping individual pins apart so each stays clickable.
//
// Groups are formed geographically (points closer than thresholdDeg), so the grouping
// doesn't depend on camera rotation and points on opposite sides of the globe can
// never be merged. Each group is anchored at its geographic centre and its members are
// fanned out by a fixed *pixel* offset applied to the marker element. Pixel offsets look
// the same from any viewing angle, so nothing needs recomputing as the globe rotates.
// Sets lat/lng (to the group centre) and offset {dx, dy} on each member.
function fanOverlapping(points, thresholdDeg, sepPx) {
  const assigned = new Array(points.length).fill(false)

  for (let i = 0; i < points.length; i++) {
    if (assigned[i]) continue
    assigned[i] = true
    const group = [i]
    const cosLat = Math.cos(points[i].lat * Math.PI / 180)

    for (let j = i + 1; j < points.length; j++) {
      if (assigned[j]) continue
      const dLat = points[j].lat - points[i].lat
      const dLng = lngDelta(points[j].lng, points[i].lng) * cosLat
      if (dLat * dLat + dLng * dLng < thresholdDeg * thresholdDeg) {
        assigned[j] = true
        group.push(j)
      }
    }
    if (group.length < 2) continue

    // Centre relative to the first member so longitudes straddling ±180 average correctly.
    const ref = points[i]
    const n = group.length
    const lat0 = group.reduce((s, k) => s + points[k].lat, 0) / n
    const lng0 = ref.lng + group.reduce((s, k) => s + lngDelta(points[k].lng, ref.lng), 0) / n

    group.forEach((k, idx) => {
      points[k].lat = lat0
      points[k].lng = ((lng0 + 540) % 360) - 180
      points[k].offset = fanOffset(idx, n, sepPx)
    })
  }
}

// Pixel offset for member idx of n: a ring for small groups, a sunflower spiral for
// large ones (a ring of 30 would be enormous; the spiral packs them evenly).
function fanOffset(idx, n, sepPx) {
  if (n <= 8) {
    const r = sepPx / (2 * Math.sin(Math.PI / n))  // ring radius giving sepPx between neighbours
    const theta = (2 * Math.PI * idx) / n - Math.PI / 2
    return { dx: r * Math.cos(theta), dy: r * Math.sin(theta) }
  }
  // Sunflower packing: nearest-neighbour spacing ≈ 1.9 × c
  const c = sepPx / 1.9
  const r = c * Math.sqrt(idx + 0.5)
  const theta = idx * 2.39996  // golden angle (radians)
  return { dx: r * Math.cos(theta), dy: r * Math.sin(theta) }
}

// globe.gl positions each marker with three.js's CSS2DRenderer, which overwrites the
// element's style.transform every frame (centring it on the point). So the element we
// hand over is a zero-size anchor sitting exactly on the point, and the visible marker
// is a child whose own transform sets its anchor (e.g. pin tip) and any fan offset.
//
// Globe.gl sets pointer-events:none on its HTML layer so the globe stays interactive;
// every marker re-enables pointer-events so it can be clicked independently. Wheel
// events are forwarded to the canvas (via onWheel) so scroll-zoom works over a marker.
function buildMarkerEl({ html, transform, title, onClick, onWheel }) {
  const anchor = document.createElement('div')
  anchor.style.cssText = 'width:0; height:0; position:relative; pointer-events:none;'

  const el = document.createElement('div')
  el.title = title
  el.style.cssText = 'position:absolute; left:0; top:0; cursor:pointer; user-select:none; pointer-events:auto;'
  el.style.transform = transform
  el.innerHTML = html
  el.addEventListener('click', e => { e.stopPropagation(); onClick() })
  el.addEventListener('wheel', e => { e.preventDefault(); onWheel(e) }, { passive: false })

  anchor.appendChild(el)
  return anchor
}

// SVG map-pin teardrop, anchored at its bottom tip to the lat/lng point (plus any fan offset)
function buildPinEl(color, pxWidth, label, offset, onClick, onWheel) {
  const h = Math.round(pxWidth * 1.45)
  const { dx = 0, dy = 0 } = offset ?? {}
  return buildMarkerEl({
    title: label,
    transform: `translate(${dx}px, ${dy}px) translate(-50%, -100%)`,
    onClick, onWheel,
    html: `
      <svg width="${pxWidth}" height="${h}" viewBox="0 0 40 58"
           style="display:block; filter:drop-shadow(0 2px 5px rgba(0,0,0,0.35));">
        <path d="M20 0C9 0 0 9 0 20C0 35 20 58 20 58C20 58 40 35 40 20C40 9 31 0 20 0Z"
              fill="${color}"/>
        <circle cx="20" cy="20" r="8" fill="rgba(255,255,255,0.7)"/>
      </svg>`
  })
}

// Circular cluster badge showing the contained-point count
function buildClusterEl(count, terminal, color, pxBase, onClick, onWheel) {
  const s = Math.round(Math.min(pxBase * 1.9, pxBase + Math.log2(count) * pxBase * 0.28))
  return buildMarkerEl({
    title: terminal ? `${count} items at this spot — click to browse` : `${count} locations`,
    transform: 'translate(-50%, -50%)',
    onClick, onWheel,
    html: `
      <div style="
        width:${s}px; height:${s}px; border-radius:50%;
        background:${color}; opacity:0.7; border:2.5px solid rgba(255,255,255,0.6);
        display:flex; align-items:center; justify-content:center;
        color:#fff; font-size:${Math.round(s * 0.36)}px;
        font-family:system-ui,sans-serif; font-weight:600; letter-spacing:-0.02em;
        box-shadow:0 2px 8px rgba(0,0,0,0.3);">${count}</div>`
  })
}

export default function Globe({ pins, activeLayers, onPinClick, onGroupOpen, settings, categoryColors, flyToRef }) {
  const globeRef = useRef()
  const containerRef = useRef()
  // We own the globe's material and set its texture ourselves (globe.gl is never given a
  // globeImageUrl). With no image URL globe.gl shows the globe immediately, so a missing
  // texture file can't leave it invisible. Until a texture arrives it's a plain sphere.
  const globeMaterial = useMemo(
    () => new MeshPhongMaterial({ color: THEMES[settings.theme].globeFallbackColor }),
    []  // eslint-disable-line react-hooks/exhaustive-deps -- one material for the globe's lifetime
  )
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const [dims, setDims] = useState({ width: window.innerWidth, height: window.innerHeight })
  const [texturesLoading, setTexturesLoading] = useState(true)

  // Stable ref so HTML element click handlers always call the current handler
  // without needing to recreate the DOM elements every render
  const onClickRef = useRef()

  const t = THEMES[settings.theme]
  const { theme, minAltitude, clusterRadius, pinSize, splitPins } = settings
  const pxWidth = Math.round(pinSize * 28)

  const themeRef = useRef(settings.theme)
  themeRef.current = settings.theme

  // Largest texture worth decoding: the GPU's limit, capped at TEXTURE_SIZE_CAP.
  const maxTextureSize = () => Math.min(
    TEXTURE_SIZE_CAP,
    globeRef.current?.renderer().capabilities.maxTextureSize ?? TEXTURE_SIZE_CAP
  )

  // Pre-fetch the low-res bitmaps for every theme so a switch shows something instantly.
  // High-res ones load on demand for the active theme only.
  useEffect(() => {
    Object.values(GLOBE_TEXTURES_LORES).forEach(url => getCachedBitmap(url, maxTextureSize()))
  }, [])

  // Texture sequence per theme: low-res first (fast), then high-res. Either file may be
  // missing: we use whichever loads, and fall back to a plain theme-coloured sphere.
  useEffect(() => {
    setTexturesLoading(true)
    let cancelled = false

    // Swap the material's texture for `bitmap`, or remove it (plain sphere) if null.
    const setTexture = (bitmap) => {
      const oldMap = globeMaterial.map
      if (oldMap?.image === bitmap) return
      if (bitmap) {
        // three.js allocates immutable GPU storage per texture; use a new object each time.
        const texture = new Texture(bitmap)
        texture.colorSpace = SRGBColorSpace
        texture.needsUpdate = true
        globeMaterial.map = texture
        globeMaterial.color.set(0xffffff)  // don't tint the texture
      } else {
        globeMaterial.map = null
        globeMaterial.color.set(THEMES[theme].globeFallbackColor)
      }
      globeMaterial.needsUpdate = true
      if (oldMap) {
        oldMap.dispose()
        // The old texture is off screen now; free its bitmap if it was a high-res one.
        if (oldMap.image instanceof ImageBitmap) releaseBitmap(oldMap.image)
      }
    }

    const load = (url) => getCachedBitmap(url, maxTextureSize()).catch(err => {
      console.warn(`Globe texture unavailable (${url}): ${err.message}`)
      return null
    })

    load(GLOBE_TEXTURES_LORES[theme]).then(loBitmap => {
      if (cancelled) return
      if (loBitmap) setTexture(loBitmap)
      load(GLOBE_TEXTURES[theme]).then(hiBitmap => {
        if (cancelled) {
          // Theme changed while this was decoding: free it rather than keep it cached.
          // (Same theme means a StrictMode re-run that still wants this bitmap.)
          if (hiBitmap && themeRef.current !== theme) releaseBitmap(hiBitmap)
          return
        }
        if (hiBitmap) setTexture(hiBitmap)
        else if (!loBitmap) setTexture(null)
        setTexturesLoading(false)
      })
    })

    return () => { cancelled = true }
  }, [theme, globeMaterial])
  // clusterRadius is 1–100 density scale; maps to supercluster's zoom-0 pixel radius
  const clusterRadiusPx = clusterRadius * 0.5

  // globe.gl decides which markers are behind the globe (and hides them) only when the
  // camera moves. Its intro animation spins the globe afterwards without moving the
  // camera, so until the user first touches the globe some far-side pins show through
  // and some front-side ones are hidden. Re-apply the camera position once the spin
  // has finished to force a fresh visibility pass.
  const handleGlobeReady = useCallback(() => {
    setTimeout(() => {
      const globe = globeRef.current
      if (globe) globe.pointOfView(globe.pointOfView(), 0)
    }, INTRO_ANIMATION_MS + 100)
  }, [])

  // Render at the display's full physical resolution
  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return
    globe.renderer().setPixelRatio(window.devicePixelRatio)
  }, [])

  // Expose a flyTo(lat, lng) function to the parent via ref, preserving current altitude
  useEffect(() => {
    if (!flyToRef) return
    flyToRef.current = (lat, lng) => {
      const globe = globeRef.current
      if (!globe) return
      const { altitude } = globe.pointOfView()
      globe.pointOfView({ lat, lng, altitude }, 800)
    }
  }, [flyToRef])

  // Keep the globe filling its container when the window is resized
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect
      setDims({ width, height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const globe = globeRef.current
    if (!globe) return
    const controls = globe.controls()
    controls.minDistance = GLOBE_RADIUS * (1 + minAltitude)
    // Cap how far the camera can pull back: 2× the default load distance.
    controls.maxDistance = MAX_ZOOM_OUT_FACTOR * GLOBE_RADIUS * (1 + DEFAULT_ALT)
  }, [minAltitude])

  // Cluster on the pins' true coordinates — overlap is resolved later in screen space
  // (deOverlapIndividuals) rather than by pre-shifting coordinates.
  const filteredPins = useMemo(
    () => pins.filter(p => activeLayers.has(p.category)),
    [pins, activeLayers]
  )

  const supercluster = useMemo(() => {
    if (!filteredPins.length) return null
    // When splitting is on we cap clustering at SPLIT_ZOOM so that, once the user zooms
    // past it, getClusters returns raw individual points — co-located pins never separate
    // by pixel distance, so this is the only way they can surface to be fanned apart.
    const sc = new Supercluster({
      radius: clusterRadiusPx,
      maxZoom: splitPins ? SPLIT_ZOOM : MAX_ZOOM
    })
    sc.load(filteredPins.map(pin => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] },
      properties: pin
    })))
    return sc
  }, [filteredPins, clusterRadiusPx, splitPins])

  const pointsData = useMemo(() => {
    if (!supercluster) return []
    const clusters = []
    const individuals = []
    for (const c of supercluster.getClusters([-180, -90, 180, 90], zoom)) {
      const [lng, lat] = c.geometry.coordinates
      if (c.properties?.cluster) {
        const clusterId = c.properties.cluster_id
        clusters.push({
          lat, lng, isCluster: true,
          count: c.properties.point_count,
          clusterId,
          // Terminal: the camera can't zoom in far enough for this cluster to split,
          // so clicking it opens its members directly instead of zooming.
          terminal: supercluster.getClusterExpansionZoom(clusterId) > MAX_ZOOM
        })
      } else {
        individuals.push({
          lat, lng, isCluster: false,
          pin: c.properties,
          label: c.properties?.label ?? ''
        })
      }
    }
    // Fan apart individual pins that would overlap on screen (e.g. near-identical GPS).
    // Pins closer than one fan spacing (converted to degrees at the current zoom) overlap.
    if (splitPins && individuals.length > 1) {
      const sepPx = pxWidth * FAN_SPACING
      const thresholdDeg = sepPx * degreesPerPixel(zoomToAlt(zoom, minAltitude), dims.height)
      fanOverlapping(individuals, thresholdDeg, sepPx)
    }
    return [...clusters, ...individuals]
  }, [supercluster, zoom, pxWidth, splitPins, minAltitude, dims.height])

  // Keep click handler current without recreating HTML elements
  onClickRef.current = useCallback((point) => {
    if (point.isCluster) {
      if (point.terminal) {
        const members = supercluster.getLeaves(point.clusterId, Infinity).map(f => f.properties)
        onGroupOpen(members)
        return
      }
      const expansionZoom = Math.min(
        supercluster.getClusterExpansionZoom(point.clusterId) + 1,
        MAX_ZOOM
      )
      globeRef.current?.pointOfView(
        { lat: point.lat, lng: point.lng, altitude: zoomToAlt(expansionZoom, minAltitude) },
        600
      )
    } else {
      onPinClick(point.pin)
    }
  }, [supercluster, onPinClick, onGroupOpen, minAltitude])

  const handleZoom = useCallback(({ altitude }) => {
    const z = altToZoom(altitude, minAltitude)
    if (z !== zoomRef.current) {
      zoomRef.current = z
      setZoom(z)
    }
  }, [minAltitude])

  // Forward wheel events from pin elements to the WebGL canvas so scroll-to-zoom
  // works even when the cursor is over a pin.
  const forwardWheel = useCallback((e) => {
    const canvas = globeRef.current?.renderer().domElement
    if (!canvas) return
    canvas.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, deltaX: e.deltaX, deltaY: e.deltaY,
      deltaZ: e.deltaZ, deltaMode: e.deltaMode,
      clientX: e.clientX, clientY: e.clientY
    }))
  }, [])

  // Recreate HTML elements when theme, pin size, or data changes.
  // Click calls onClickRef.current so the element doesn't need recreating on handler changes.
  const htmlElementFn = useCallback((point) => {
    if (point.isCluster) {
      return buildClusterEl(point.count, point.terminal, t.clusterColor, pxWidth,
                            () => onClickRef.current(point), forwardWheel)
    }
    const color = categoryColors?.get(point.pin?.category) ?? t.pinColor
    return buildPinEl(color, pxWidth, point.label, point.offset,
                      () => onClickRef.current(point), forwardWheel)
  }, [t, pxWidth, forwardWheel, categoryColors])

  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%', position: 'relative' }}>
      <GlobeGL
        ref={globeRef}
        width={dims.width}
        height={dims.height}
        globeMaterial={globeMaterial}
        backgroundColor="rgba(0,0,0,0)"
        atmosphereColor={t.atmosphereColor}
        atmosphereAltitude={0.12}
        htmlElementsData={pointsData}
        htmlLat="lat"
        htmlLng="lng"
        htmlAltitude={0}
        htmlElement={htmlElementFn}
        onZoom={handleZoom}
        onGlobeReady={handleGlobeReady}
      />
      {texturesLoading && (
        <div style={{
          position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)',
          color: t.textDim, fontSize: 9, letterSpacing: '0.25em', textTransform: 'uppercase',
          fontFamily: 'system-ui, sans-serif', pointerEvents: 'none',
          animation: 'atlas-overlay-in 1s ease-out both'
        }}>
          Loading high-res textures
        </div>
      )}
    </div>
  )
}

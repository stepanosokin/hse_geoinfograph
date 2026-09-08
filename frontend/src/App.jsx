import { useEffect, useMemo, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  buildFeatureCollection,
  calculateJenksBreaks,
  classifyByBreaks,
  createTypeColorMap,
  formatEmployees,
  getVisibleFeatures,
  parseFactoriesData,
} from './data-utils'

const DATA_URL = './data/factories_rf.json'
const MAP_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': '#0b1220',
      },
    },
    {
      id: 'osm',
      type: 'raster',
      source: 'osm',
    },
  ],
}

const PIE_COLORS = ['#60a5fa', '#a78bfa', '#f472b6', '#34d399', '#fbbf24', '#fb7185', '#2dd4bf', '#c084fc', '#38bdf8', '#f97316']

function App() {
  const mapContainerRef = useRef(null)
  const mapRef = useRef(null)
  const featuresRef = useRef([])
  const popupRef = useRef(null)
  const [allFeatures, setAllFeatures] = useState([])
  const [visibleFeatures, setVisibleFeatures] = useState([])
  const [selectedIds, setSelectedIds] = useState([])
  const [hoveredId, setHoveredId] = useState(null)
  const [isReady, setIsReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let isMounted = true

    fetch(DATA_URL)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Не удалось загрузить данные: ${response.status}`)
        }
        return response.text()
      })
      .then((text) => {
        if (!isMounted) {
          return
        }
        const parsed = parseFactoriesData(text)
        setAllFeatures(parsed)
      })
      .catch((loadError) => {
        setError(loadError.message)
      })

    return () => {
      isMounted = false
    }
  }, [])

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) {
      return
    }

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLE,
      center: [90, 60],
      zoom: 2.6,
      minZoom: 2,
      maxZoom: 18,
      attributionControl: true,
    })

    popupRef.current = new maplibregl.Popup({
      anchor: 'left',
      closeButton: true,
      closeOnClick: false,
      maxWidth: '340px',
      className: 'factory-popup',
      offset: [18, 0],
    })

    const handleResize = () => {
      map.resize()
    }

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left')
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left')

    map.on('load', () => {
      map.resize()

      map.addSource('factories', {
        type: 'geojson',
        data: buildFeatureCollection([]),
      })

      map.addLayer({
        id: 'factories-halo',
        type: 'circle',
        source: 'factories',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 7, 8, 10, 12, 14],
          'circle-color': ['coalesce', ['get', 'color'], '#60a5fa'],
          'circle-opacity': 0.2,
          'circle-blur': 0.4,
          'circle-stroke-width': 0,
        },
      })

      map.addLayer({
        id: 'factories-points',
        type: 'circle',
        source: 'factories',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 4.5, 8, 7, 12, 9],
          'circle-color': ['coalesce', ['get', 'color'], '#60a5fa'],
          'circle-stroke-color': '#0f172a',
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'selected'], false], 3, 1.2],
          'circle-opacity': 0.9,
        },
      })

      map.on('moveend', () => {
        setVisibleFeatures(getVisibleFeatures(map, featuresRef.current))
      })

      map.on('click', 'factories-points', (event) => {
        const feature = event.features?.[0]
        if (!feature) {
          return
        }
        const gid = feature.properties?.gid
        if (gid == null) {
          return
        }
        setSelectedIds([Number(gid)])

        const properties = feature.properties ?? {}
        const site = properties.site && properties.site !== 'null' ? properties.site : ''
        const popupHtml = `
          <div class="popup-card">
            <div class="popup-eyebrow">Заводы РФ</div>
            <h3>${properties.name || 'Без названия'}</h3>
            <div class="popup-grid">
              <div><span>Отрасль</span><strong>${properties.type_gen || 'Не указано'}</strong></div>
              <div><span>Сотрудники</span><strong>${formatEmployees(properties.empl_cnt)}</strong></div>
              <div><span>Адрес</span><strong>${properties.address || '—'}</strong></div>
              <div><span>Сайт</span><strong>${site ? `<a href="${site}" target="_blank" rel="noreferrer">Открыть</a>` : '—'}</strong></div>
            </div>
            ${properties.text ? `<p>${properties.text}</p>` : ''}
          </div>
        `

        popupRef.current
          ?.setLngLat(feature.geometry.coordinates)
          .setHTML(popupHtml)
          .addTo(map)
      })

      map.on('mouseenter', 'factories-points', (event) => {
        map.getCanvas().style.cursor = 'pointer'
        const feature = event.features?.[0]
        if (feature?.properties?.gid != null) {
          setHoveredId(Number(feature.properties.gid))
        }
      })

      map.on('mouseleave', 'factories-points', () => {
        map.getCanvas().style.cursor = ''
        setHoveredId(null)
      })

      setIsReady(true)
      mapRef.current = map
    })

    map.on('error', (event) => {
      const message = event?.error?.message || event?.sourceId || 'Не удалось загрузить слои карты'
      setError(message)
    })

    window.addEventListener('resize', handleResize)

    return () => {
      popupRef.current?.remove()
      window.removeEventListener('resize', handleResize)
      map.remove()
      mapRef.current = null
    }
  }, [])

  const featuresWithColors = useMemo(() => {
    const colorMap = createTypeColorMap(allFeatures)
    return allFeatures.map((feature) => ({
      ...feature,
      properties: {
        ...feature.properties,
        color: colorMap.get(feature.properties.type_gen) ?? '#60a5fa',
      },
    }))
  }, [allFeatures])

  useEffect(() => {
    featuresRef.current = featuresWithColors
  }, [featuresWithColors])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !isReady) {
      return
    }

    const source = map.getSource('factories')
    if (!source) {
      return
    }

    source.setData(buildFeatureCollection(featuresWithColors))
    const nextVisible = getVisibleFeatures(map, featuresWithColors)
    setVisibleFeatures(nextVisible)

    if (featuresWithColors.length > 0) {
      const bounds = new maplibregl.LngLatBounds()
      featuresWithColors.forEach((feature) => {
        bounds.extend(feature.geometry.coordinates)
      })
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, { padding: 60, duration: 0, maxZoom: 5.5 })
      }
    }
  }, [featuresWithColors, isReady])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !isReady) {
      return
    }

    featuresWithColors.forEach((feature) => {
      const gid = feature.properties.gid
      map.setFeatureState({ source: 'factories', id: gid }, { selected: selectedIds.includes(gid) })
    })
  }, [featuresWithColors, isReady, selectedIds])

  const pieData = useMemo(() => {
    const grouped = new Map()
    visibleFeatures.forEach((feature) => {
      const type = feature.properties.type_gen || 'Не указано'
      grouped.set(type, (grouped.get(type) ?? 0) + 1)
    })
    return [...grouped.entries()]
      .map(([name, value], index) => ({ name, value, fill: PIE_COLORS[index % PIE_COLORS.length] }))
      .sort((a, b) => b.value - a.value)
  }, [visibleFeatures])

  const barData = useMemo(() => {
    const values = visibleFeatures
      .map((feature) => Number(feature.properties.empl_cnt ?? 0))
      .filter((value) => Number.isFinite(value) && value >= 0)

    if (values.length === 0) {
      return []
    }

    const breaks = calculateJenksBreaks(values, 10)
    return classifyByBreaks(values, breaks)
  }, [visibleFeatures])

  const visibleCount = visibleFeatures.length

  const handleRowSelect = (feature) => {
    const gid = feature.properties.gid
    setSelectedIds([gid])

    if (!mapRef.current) {
      return
    }

    mapRef.current.flyTo({
      center: feature.geometry.coordinates,
      zoom: 11,
      duration: 700,
      essential: true,
    })
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">MapLibre · OpenStreetMap · Dashboard</p>
          <h1>Карта заводов РФ</h1>
        </div>
        <div className="stats-pill">
          <span>Видимые объекты</span>
          <strong>{visibleCount}</strong>
        </div>
      </header>

      <main className="content-grid">
        <section className="map-panel glass-card">
          {error ? <div className="status-banner error">{error}</div> : null}
          <div ref={mapContainerRef} className="map-container" />
          <div className="map-overlay">
            <div className="layer-card">
              <span className="legend-dot" />
              <div>
                <strong>Заводы РФ</strong>
                <p>Классификация по `type_gen`</p>
              </div>
            </div>
            {hoveredId ? <div className="hover-card">Выбран объект #{hoveredId}</div> : null}
          </div>
        </section>

        <aside className="dashboard-panel glass-card">
          <section className="chart-card">
            <div className="section-header">
              <h2>Отрасль</h2>
              <span>{pieData.length} категорий</span>
            </div>
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={65} outerRadius={95} paddingAngle={2}>
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => [`${value}`, 'Количество']} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="legend-list">
              {pieData.slice(0, 8).map((item) => (
                <div key={item.name} className="legend-item">
                  <span className="legend-swatch" style={{ backgroundColor: item.fill }} />
                  <span className="legend-name">{item.name}</span>
                  <strong>{item.value}</strong>
                </div>
              ))}
            </div>
          </section>

          <section className="chart-card">
            <div className="section-header">
              <h2>Количество сотрудников</h2>
              <span>Natural breaks, 10 классов</span>
            </div>
            <div className="chart-wrap bar-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 10, right: 8, left: -20, bottom: 45 }}>
                  <CartesianGrid stroke="rgba(148, 163, 184, 0.18)" vertical={false} />
                  <XAxis dataKey="label" angle={-24} textAnchor="end" interval={0} height={70} tick={{ fill: '#cbd5e1', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#cbd5e1', fontSize: 11 }} />
                  <Tooltip formatter={(value) => [`${value}`, 'Количество заводов']} />
                  <Bar dataKey="count" radius={[8, 8, 0, 0]} fill="#60a5fa" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </aside>

        <section className="table-panel glass-card">
          <div className="section-header">
            <h2>Заводы РФ</h2>
            <span>Только объекты в текущем экстенте карты</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Название</th>
                  <th>Отрасль</th>
                  <th>Сотрудники</th>
                  <th>Адрес</th>
                </tr>
              </thead>
              <tbody>
                {visibleFeatures.map((feature) => {
                  const gid = feature.properties.gid
                  const isSelected = selectedIds.includes(gid)
                  return (
                    <tr
                      key={gid}
                      className={isSelected ? 'selected-row' : ''}
                      onClick={() => handleRowSelect(feature)}
                    >
                      <td>{feature.properties.name || 'Без названия'}</td>
                      <td>{feature.properties.type_gen || 'Не указано'}</td>
                      <td>{formatEmployees(feature.properties.empl_cnt)}</td>
                      <td>{feature.properties.address || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {visibleFeatures.length === 0 ? <div className="empty-state">В текущем экстенте карты нет объектов.</div> : null}
          </div>
        </section>
      </main>
    </div>
  )
}

export default App

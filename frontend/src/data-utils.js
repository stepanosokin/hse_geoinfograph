const TYPE_COLORS = [
  '#60a5fa',
  '#a78bfa',
  '#34d399',
  '#f472b6',
  '#fbbf24',
  '#22d3ee',
  '#fb7185',
  '#818cf8',
  '#4ade80',
  '#f97316',
  '#2dd4bf',
  '#c084fc',
]

export function parseFactoriesData(text) {
  const trimmed = text.trim()
  if (!trimmed) {
    return []
  }

  let parsed
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    const normalized = `[${trimmed.replace(/}\s*\n\s*{/g, '},{')}]`
    parsed = JSON.parse(normalized)
  }

  const items = Array.isArray(parsed)
    ? parsed
    : parsed.type === 'FeatureCollection'
      ? parsed.features
      : [parsed]

  return items
    .filter((item) => item?.geometry?.type === 'Point' && Array.isArray(item.geometry.coordinates))
    .map((item, index) => ({
      ...item,
      id: item.properties?.gid ?? index + 1,
      properties: {
        ...item.properties,
        gid: Number(item.properties?.gid ?? index + 1),
        empl_cnt: Number(item.properties?.empl_cnt ?? 0),
        type_gen: item.properties?.type_gen || 'Не указано',
      },
    }))
}

export function buildFeatureCollection(features) {
  return {
    type: 'FeatureCollection',
    features: features.map((feature) => ({
      ...feature,
      id: feature.properties.gid,
    })),
  }
}

export function createTypeColorMap(features) {
  const uniqueTypes = [...new Set(features.map((feature) => feature.properties.type_gen || 'Не указано'))].sort((a, b) => a.localeCompare(b, 'ru'))
  return new Map(uniqueTypes.map((type, index) => [type, TYPE_COLORS[index % TYPE_COLORS.length]]))
}

export function getVisibleFeatures(map, features) {
  const bounds = map.getBounds()
  return features.filter((feature) => {
    const [lng, lat] = feature.geometry.coordinates
    return bounds.contains([lng, lat])
  })
}

export function formatEmployees(value) {
  const count = Number(value ?? 0)
  if (!Number.isFinite(count) || count <= 0) {
    return '0'
  }
  return new Intl.NumberFormat('ru-RU').format(count)
}

export function calculateJenksBreaks(values, classes) {
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length === 0) {
    return []
  }

  const classCount = Math.max(1, Math.min(classes, sorted.length))
  const lower = Array.from({ length: sorted.length + 1 }, () => Array(classCount + 1).fill(0))
  const variance = Array.from({ length: sorted.length + 1 }, () => Array(classCount + 1).fill(Infinity))

  for (let i = 1; i <= classCount; i += 1) {
    lower[1][i] = 1
    variance[1][i] = 0
    for (let j = 2; j <= sorted.length; j += 1) {
      variance[j][i] = Infinity
    }
  }

  for (let l = 2; l <= sorted.length; l += 1) {
    let sum = 0
    let sumSquares = 0
    let weight = 0

    for (let m = 1; m <= l; m += 1) {
      const lowerClassLimit = l - m + 1
      const value = sorted[lowerClassLimit - 1]
      weight += 1
      sum += value
      sumSquares += value * value
      const currentVariance = sumSquares - (sum * sum) / weight
      const previousIndex = lowerClassLimit - 1

      if (previousIndex !== 0) {
        for (let j = 2; j <= classCount; j += 1) {
          if (variance[l][j] >= currentVariance + variance[previousIndex][j - 1]) {
            lower[l][j] = lowerClassLimit
            variance[l][j] = currentVariance + variance[previousIndex][j - 1]
          }
        }
      }
    }

    lower[l][1] = 1
    variance[l][1] = sumSquares - (sum * sum) / weight
  }

  const breaks = Array(classCount + 1).fill(0)
  breaks[classCount] = sorted[sorted.length - 1]
  breaks[0] = sorted[0]

  let count = sorted.length
  for (let j = classCount; j >= 2; j -= 1) {
    const idx = lower[count][j] - 2
    breaks[j - 1] = sorted[Math.max(0, idx)]
    count = lower[count][j] - 1
  }

  return [...new Set(breaks)].sort((a, b) => a - b)
}

export function classifyByBreaks(values, breaks) {
  if (breaks.length < 2) {
    return [{ label: `${formatEmployees(breaks[0] ?? 0)}`, count: values.length }]
  }

  const bins = []
  for (let i = 0; i < breaks.length - 1; i += 1) {
    const min = breaks[i]
    const max = breaks[i + 1]
    const count = values.filter((value) => {
      if (i === breaks.length - 2) {
        return value >= min && value <= max
      }
      return value >= min && value < max
    }).length
    bins.push({
      label: `${formatEmployees(min)}–${formatEmployees(max)}`,
      count,
    })
  }
  return bins
}

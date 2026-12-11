// A small orthographic model. Ground geometry stays in local metres, so the
// flood surface stays inside its own road bed as the camera turns.
// Both the original street and its detour are visible from this approach to the ER.
const START_ANGLE = 152
const ELEVATION = 36 * Math.PI / 180
const VERTICAL = Math.cos(ELEVATION)
const GROUND = Math.sin(ELEVATION)
const WATER = ['#a0c8c6', '#65adb6', '#328eab', '#187695', '#176583']
const ROUTE = '#a2441c'

function addPolygon(path, points) {
  path.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) path.lineTo(...points[i])
  path.closePath()
}

function linesPath(lines) {
  const path = new Path2D()
  for (const points of lines) {
    if (points.length < 2) continue
    path.moveTo(...points[0])
    for (let i = 1; i < points.length; i++) path.lineTo(...points[i])
  }
  return path
}

function prepareBuilding({ ring, height }, shadow) {
  let area = 0
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i]
    const [nextX, nextY] = ring[(i + 1) % ring.length]
    area += x * nextY - nextX * y
  }
  const corners = area > 0 ? ring : [...ring].reverse()
  const top = new Path2D()
  addPolygon(top, corners)
  // Ground shadows share one mask, so overlapping buildings cast one tone.
  const dx = -height * 0.48
  const dy = -height * 0.31
  addPolygon(shadow, corners.map(([x, y]) => [x + dx, y + dy]))
  const sides = []
  let centerX = 0
  let centerY = 0
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % corners.length]
    centerX += a[0]
    centerY += a[1]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (length < 0.01) continue
    const nx = (b[1] - a[1]) / length
    const ny = (a[0] - b[0]) / length
    if (nx * dx + ny * dy < 0) {
      addPolygon(shadow, [a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy]])
    }
    const light = Math.max(0, nx * 0.78 + ny * 0.62)
    const shade = Math.round(light * 44)
    sides.push({ a, b, nx, ny, color: `rgb(${158 + shade},${160 + shade},${145 + shade})` })
  }
  return { corners, top, sides, height, centerX: centerX / corners.length, centerY: centerY / corners.length }
}

function stroke(ctx, path, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke(path)
}

// Etch a few short ripples across broad, submerged lanes. This second cue
// keeps the deeper water recognizable alongside the colored ambulance line.
function wetSurface(path, width) {
  const ripples = new Path2D()
  let offset = 10
  let count = 0
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i - 1]
    const dx = path[i][0] - x
    const dy = path[i][1] - y
    const length = Math.hypot(dx, dy)
    for (; offset < length; offset += 19) {
      const t = offset / length
      const left = (count++ % 2 === 0 ? -0.30 : -0.04) * width
      const right = left + width * 0.34
      const bx = x + t * dx
      const by = y + t * dy
      ripples.moveTo(bx - left * dy / length, by + left * dx / length)
      ripples.lineTo(bx - right * dy / length, by + right * dx / length)
    }
    offset -= length
  }
  return ripples
}

function drawRoads(ctx, roads, step, scale) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const road of roads) stroke(ctx, road.line, '#f3eee1', road.width + 3.6)
  for (const road of roads) stroke(ctx, road.line, '#a9afa6', road.width)
  for (const road of roads) {
    const depth = road.depthCm[step]
    if (!(depth > 0) && !road.closed?.[step]) continue
    const band = road.closed?.[step] ? 4 : depth >= 20 ? 3 : depth >= 10 ? 2 : depth >= 4 ? 1 : 0
    stroke(ctx, road.line, WATER[band], road.width)
  }
  for (const road of roads) {
    if (road.width * scale > 4 && road.depthCm[step] >= 15) {
      stroke(ctx, road.ripples, 'rgba(211, 244, 239, .62)', Math.max(0.65, 0.85 / scale))
    }
  }
}

function drawRoute(ctx, dryRoute, route, blocked, scale) {
  const line = blocked ? dryRoute : route
  const width = Math.max(4.4, 2.85 / scale)
  if (blocked) ctx.setLineDash([width * 2, width * 1.7])
  stroke(ctx, line, '#fff4dc', width + Math.max(2, 1.4 / scale))
  stroke(ctx, line, ROUTE, width)
  ctx.setLineDash([])
}

function drawBuilding(ctx, building, camera) {
  const { scale, cos, sin, project } = camera
  const rise = building.height * scale * VERTICAL
  for (const side of building.sides) {
    if (side.nx * sin - side.ny * cos <= 0) continue
    const [ax, ay] = project(...side.a)
    const [bx, by] = project(...side.b)
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.lineTo(bx, by - rise)
    ctx.lineTo(ax, ay - rise)
    ctx.closePath()
    ctx.fillStyle = side.color
    ctx.fill()
    // Fine bands articulate tall facades without turning small homes into lines.
    if (rise > 15 && Math.abs(bx - ax) > 12) {
      ctx.beginPath()
      const spacing = Math.max(4.2, scale * VERTICAL * 4.3)
      for (let h = spacing; h < rise - 2; h += spacing) {
        ctx.moveTo(ax, ay - h)
        ctx.lineTo(bx, by - h)
      }
      ctx.strokeStyle = 'rgba(82, 91, 83, .26)'
      ctx.lineWidth = 0.65
      ctx.stroke()
    }
  }
  ctx.save()
  camera.groundTransform(ctx, rise)
  ctx.fillStyle = '#f8f3e5'
  ctx.fill(building.top)
  stroke(ctx, building.top, '#c1beb0', Math.min(1.4, 0.65 / scale))
  ctx.restore()
}

function drawMarker(ctx, point, hospital, project) {
  if (!point) return
  const [x, y] = project(...point)
  const h = hospital ? 17 : 10
  ctx.strokeStyle = '#4b4b3e'
  ctx.lineWidth = 1.25
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x, y - h)
  ctx.stroke()
  const radius = hospital ? 7.5 : 4.5
  ctx.beginPath()
  ctx.arc(x, y - h, radius, 0, Math.PI * 2)
  ctx.fillStyle = hospital ? '#244b4a' : ROUTE
  ctx.fill()
  ctx.strokeStyle = '#fffaed'
  ctx.lineWidth = 1.75
  ctx.stroke()
  if (hospital) {
    ctx.fillStyle = '#fff9e9'
    ctx.fillRect(x - 3.7, y - h - 1, 7.4, 2)
    ctx.fillRect(x - 1, y - h - 3.7, 2, 7.4)
  }
}

function makeCamera(width, height, angle, corners, buildings, thickness) {
  const sin = Math.sin(angle * Math.PI / 180)
  const cos = Math.cos(angle * Math.PI / 180)
  const u = (x, y) => cos * x + sin * y
  const v = (x, y) => GROUND * (sin * x - cos * y)
  const left = Math.min(...corners.map(([x, y]) => u(x, y)))
  const right = Math.max(...corners.map(([x, y]) => u(x, y)))
  let top = Math.min(...corners.map(([x, y]) => v(x, y)))
  const bottom = Math.max(...corners.map(([x, y]) => v(x, y))) + thickness * VERTICAL
  for (const building of buildings) {
    for (const [x, y] of building.corners) top = Math.min(top, v(x, y) - building.height * VERTICAL)
  }
  const padX = Math.max(12, Math.min(35, width * 0.038))
  const padY = Math.max(15, Math.min(28, height * 0.05))
  const scale = Math.min((width - padX * 2) / (right - left), (height - padY * 2) / (bottom - top))
  const tx = (width - (right + left) * scale) / 2
  const ty = (height - (bottom + top) * scale) / 2
  return {
    sin, cos, scale,
    project: (x, y) => [tx + scale * u(x, y), ty + scale * v(x, y)],
    groundTransform: (ctx, rise = 0) => ctx.transform(scale * cos, scale * GROUND * sin, scale * sin, -scale * GROUND * cos, tx, ty - rise),
  }
}

function drawBase(ctx, corners, camera, thickness) {
  const surface = corners.map(([x, y]) => camera.project(x, y))
  const drop = camera.scale * VERTICAL * thickness
  const base = new Path2D()
  addPolygon(base, surface.map(([x, y]) => [x, y + drop]))
  ctx.save()
  ctx.shadowColor = 'rgba(56, 58, 40, .20)'
  ctx.shadowBlur = 13
  ctx.shadowOffsetY = 5
  ctx.fillStyle = '#b8b5a4'
  ctx.fill(base)
  ctx.restore()

  for (let i = 0; i < corners.length; i++) {
    const j = (i + 1) % corners.length
    const [x1, y1] = surface[i]
    const [x2, y2] = surface[j]
    if (x2 < x1) continue // Forward-facing edges of the counterclockwise base.
    const side = new Path2D()
    addPolygon(side, [[x1, y1], [x2, y2], [x2, y2 + drop], [x1, y1 + drop]])
    ctx.fillStyle = i % 2 === 0 ? '#b9ad94' : '#c7bda6'
    ctx.fill(side)
  }
  const top = new Path2D()
  addPolygon(top, surface)
  ctx.fillStyle = '#e4decf'
  ctx.fill(top)
  return top
}

export function createScene(canvas, data) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The 3D street model needs a canvas drawing context.')
  const [x0, y0, x1, y1] = data.bounds
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  const thickness = Math.min(x1 - x0, y1 - y0) * 0.022
  const shadow = new Path2D()
  const buildings = data.buildings.filter(b => b.ring.length >= 3 && b.height > 0).map(b => prepareBuilding(b, shadow))
  const roads = data.roads.map(road => ({
    ...road, line: linesPath([road.path]), ripples: wetSurface(road.path, road.width),
  }))
  const routes = data.frames.map(frame => linesPath(frame.route))
  const dryRoute = linesPath(data.dryRoute)
  let angle = START_ANGLE
  let step = 0
  let raf = 0

  function draw() {
    raf = 0
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width < 32 || height < 32) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pixelWidth = Math.round(width * dpr)
    const pixelHeight = Math.round(height * dpr)
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const camera = makeCamera(width, height, angle, corners, buildings, thickness)
    const surface = drawBase(ctx, corners, camera, thickness)
    ctx.save()
    ctx.clip(surface)
    camera.groundTransform(ctx)
    drawRoads(ctx, roads, step, camera.scale)
    ctx.fillStyle = 'rgba(83, 81, 64, .17)'
    ctx.fill(shadow)
    drawRoute(ctx, dryRoute, routes[step], data.frames[step].routeStatus === 'blocked', camera.scale)
    ctx.restore()
    const depth = b => camera.sin * b.centerX - camera.cos * b.centerY
    const ordered = [...buildings].sort((a, b) => depth(a) - depth(b))
    for (const building of ordered) drawBuilding(ctx, building, camera)
    drawMarker(ctx, data.pin, false, camera.project)
    drawMarker(ctx, data.hospital, true, camera.project)
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(draw)
  }
  const observer = new ResizeObserver(schedule)
  observer.observe(canvas)
  draw()
  return {
    setFrame(index) {
      if (!Number.isInteger(index) || index < 0 || index >= data.frames.length || index === step) return
      step = index
      schedule()
    },
    orbit(deltaDegrees) {
      if (!Number.isFinite(deltaDegrees)) return
      angle = (angle + deltaDegrees) % 360
      schedule()
    },
    reset() {
      angle = START_ANGLE
      schedule()
    },
    dispose() {
      observer.disconnect()
      cancelAnimationFrame(raf)
    },
  }
}

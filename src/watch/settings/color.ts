export type Hsv = { h: number; s: number; v: number }
export type Point = { x: number; y: number }

export type WheelGeometry = {
    cx: number
    cy: number
    outer: number
    inner: number
    triangle: number
}

export type Triangle = { hue: Point; white: Point; black: Point }

export const wheelGeometry = (size: number): WheelGeometry => ({
    cx: size / 2,
    cy: size / 2,
    outer: size / 2,
    inner: size * 0.4,
    triangle: size * 0.37,
})

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Turns `#rrggbb` or `rrggbb`, in any case, into lowercase `#rrggbb`; anything else gives null. */
export const normalizeHex = (text: string): string | null => {
    const match = /^#?([0-9a-f]{6})$/i.exec(text.trim())
    return match ? `#${(match[1] ?? '').toLowerCase()}` : null
}

export const hexToHsv = (hex: string): Hsv => {
    const normal = normalizeHex(hex)
    if (!normal) throw new Error(`Not a colour: ${hex}`)
    const r = parseInt(normal.slice(1, 3), 16) / 255
    const g = parseInt(normal.slice(3, 5), 16) / 255
    const b = parseInt(normal.slice(5, 7), 16) / 255

    const max = Math.max(r, g, b)
    const delta = max - Math.min(r, g, b)

    let h = 0
    if (delta > 0) {
        if (max === r) h = ((g - b) / delta) % 6
        else if (max === g) h = (b - r) / delta + 2
        else h = (r - g) / delta + 4
        h = (h * 60 + 360) % 360
    }
    return { h, s: max === 0 ? 0 : delta / max, v: max }
}

export const hsvToRgb = ({ h, s, v }: Hsv): [number, number, number] => {
    const hue = (((h % 360) + 360) % 360) / 60
    const sat = clamp(s, 0, 1)
    const val = clamp(v, 0, 1)
    const channel = (n: number) => {
        const k = (n + hue) % 6
        return Math.round((val - val * sat * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
    }
    return [channel(5), channel(3), channel(1)]
}

export const hsvToHex = (hsv: Hsv): string =>
    `#${hsvToRgb(hsv)
        .map((c) => c.toString(16).padStart(2, '0'))
        .join('')}`

const polar = ({ cx, cy }: WheelGeometry, radius: number, degrees: number): Point => ({
    x: cx + radius * Math.cos((degrees * Math.PI) / 180),
    y: cy + radius * Math.sin((degrees * Math.PI) / 180),
})

/** The triangle turns with the hue: its pure colour corner points where the ring's hue is. */
export const triangleOf = (geometry: WheelGeometry, hue: number): Triangle => ({
    hue: polar(geometry, geometry.triangle, hue),
    white: polar(geometry, geometry.triangle, hue + 120),
    black: polar(geometry, geometry.triangle, hue + 240),
})

/** Hue in degrees, from the right and clockwise on a screen, of a point around the centre. */
export const pointToHue = ({ x, y }: Point, { cx, cy }: WheelGeometry): number =>
    ((((Math.atan2(y - cy, x - cx) * 180) / Math.PI) % 360) + 360) % 360

export const hueToPoint = (hue: number, geometry: WheelGeometry): Point =>
    polar(geometry, (geometry.outer + geometry.inner) / 2, hue)

export type Weights = { a: number; b: number; c: number }

export const barycentric = (p: Point, { hue, white, black }: Triangle): Weights => {
    const d = (white.y - black.y) * (hue.x - black.x) + (black.x - white.x) * (hue.y - black.y)
    const a = ((white.y - black.y) * (p.x - black.x) + (black.x - white.x) * (p.y - black.y)) / d
    const b = ((black.y - hue.y) * (p.x - black.x) + (hue.x - black.x) * (p.y - black.y)) / d
    return { a, b, c: 1 - a - b }
}

export const isInTriangle = (p: Point, triangle: Triangle): boolean => {
    const { a, b, c } = barycentric(p, triangle)
    return a >= 0 && b >= 0 && c >= 0
}

const nearOnSegment = (p: Point, from: Point, to: Point): Point => {
    const dx = to.x - from.x
    const dy = to.y - from.y
    const t = clamp(((p.x - from.x) * dx + (p.y - from.y) * dy) / (dx * dx + dy * dy), 0, 1)
    return { x: from.x + t * dx, y: from.y + t * dy }
}

const nearInTriangle = (p: Point, triangle: Triangle): Point => {
    if (isInTriangle(p, triangle)) return p
    const { hue, white, black } = triangle
    return [
        nearOnSegment(p, hue, white),
        nearOnSegment(p, white, black),
        nearOnSegment(p, black, hue),
    ].reduce((best, point) =>
        Math.hypot(point.x - p.x, point.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y)
            ? point
            : best,
    )
}

/** Saturation and brightness at a point of the triangle; a point outside counts as its nearest edge. */
export const pointToSv = (p: Point, triangle: Triangle): { s: number; v: number } => {
    const { a, b } = barycentric(nearInTriangle(p, triangle), triangle)
    const v = clamp(a + b, 0, 1)
    return { s: v > 0 ? clamp(a / v, 0, 1) : 0, v }
}

export const svToPoint = (s: number, v: number, { hue, white, black }: Triangle): Point => {
    const a = s * v
    const b = v * (1 - s)
    const c = 1 - v
    return {
        x: a * hue.x + b * white.x + c * black.x,
        y: a * hue.y + b * white.y + c * black.y,
    }
}

/** Which control a point belongs to: the ring, or (within the ring) the triangle. */
export const hitTest = (p: Point, geometry: WheelGeometry): 'ring' | 'triangle' | null => {
    const distance = Math.hypot(p.x - geometry.cx, p.y - geometry.cy)
    if (distance > geometry.outer) return null
    return distance >= geometry.inner ? 'ring' : 'triangle'
}

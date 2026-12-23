import { describe, expect, it } from 'vitest'
import {
    hexToHsv,
    hitTest,
    hsvToHex,
    hueToPoint,
    isInTriangle,
    normalizeHex,
    pointToHue,
    pointToSv,
    svToPoint,
    triangleOf,
    wheelGeometry,
} from '../settings/color'

const geometry = wheelGeometry(200)

describe('normalizeHex', () => {
    it('lowercases, adds the hash, and rejects anything but six digits', () => {
        expect(normalizeHex('#FF8800')).toBe('#ff8800')
        expect(normalizeHex('ff8800')).toBe('#ff8800')
        expect(normalizeHex(' #ff8800 ')).toBe('#ff8800')
        for (const bad of ['', '#', '#fff', '#ff880', '#ff88000', '#gg0000', 'red'])
            expect(normalizeHex(bad)).toBeNull()
    })
})

describe('hexToHsv and hsvToHex', () => {
    it('knows the primaries and their edges', () => {
        expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 })
        expect(hexToHsv('#00ff00')).toEqual({ h: 120, s: 1, v: 1 })
        expect(hexToHsv('#0000ff')).toEqual({ h: 240, s: 1, v: 1 })
        expect(hexToHsv('#000000')).toEqual({ h: 0, s: 0, v: 0 })
        expect(hexToHsv('#ffffff')).toEqual({ h: 0, s: 0, v: 1 })
        expect(hexToHsv('#808080').s).toBe(0)
        expect(hexToHsv('#808080').v).toBeCloseTo(128 / 255)
        expect(hsvToHex({ h: 0, s: 0, v: 0 })).toBe('#000000')
        expect(hsvToHex({ h: 200, s: 0, v: 1 })).toBe('#ffffff')
        expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe('#ff0000')
        expect(hsvToHex({ h: 60, s: 1, v: 1 })).toBe('#ffff00')
    })

    it('round-trips every colour on a grid, and the greys', () => {
        for (let r = 0; r < 256; r += 15)
            for (let g = 0; g < 256; g += 17)
                for (let b = 0; b < 256; b += 5) {
                    const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
                    expect(hsvToHex(hexToHsv(hex))).toBe(hex)
                }
        for (let grey = 0; grey < 256; grey++) {
            const hex = `#${grey.toString(16).padStart(2, '0').repeat(3)}`
            expect(hsvToHex(hexToHsv(hex))).toBe(hex)
        }
    })

    it('refuses a text that is not a colour', () => {
        expect(() => hexToHsv('nope')).toThrow()
    })
})

describe('the ring', () => {
    it('reads a hue from the angle, from the right and clockwise', () => {
        const { cx, cy } = geometry
        expect(pointToHue({ x: cx + 50, y: cy }, geometry)).toBeCloseTo(0)
        expect(pointToHue({ x: cx, y: cy + 50 }, geometry)).toBeCloseTo(90)
        expect(pointToHue({ x: cx - 50, y: cy }, geometry)).toBeCloseTo(180)
        expect(pointToHue({ x: cx, y: cy - 50 }, geometry)).toBeCloseTo(270)
    })

    it('puts a hue back on the middle of the ring', () => {
        for (const hue of [0, 45, 200, 359]) {
            const point = hueToPoint(hue, geometry)
            expect(pointToHue(point, geometry)).toBeCloseTo(hue)
            expect(hitTest(point, geometry)).toBe('ring')
        }
    })

    it('tells the ring, the inside and the outside apart', () => {
        const { cx, cy, outer, inner } = geometry
        expect(hitTest({ x: cx + outer - 1, y: cy }, geometry)).toBe('ring')
        expect(hitTest({ x: cx + inner + 1, y: cy }, geometry)).toBe('ring')
        expect(hitTest({ x: cx + inner - 1, y: cy }, geometry)).toBe('triangle')
        expect(hitTest({ x: cx, y: cy }, geometry)).toBe('triangle')
        expect(hitTest({ x: cx + outer + 1, y: cy }, geometry)).toBeNull()
    })
})

describe('the triangle', () => {
    const triangle = triangleOf(geometry, 30)

    it('turns with the hue, with the colour, white and black corners', () => {
        expect(pointToHue(triangle.hue, geometry)).toBeCloseTo(30)
        expect(pointToHue(triangle.white, geometry)).toBeCloseTo(150)
        expect(pointToHue(triangle.black, geometry)).toBeCloseTo(270)
    })

    it('maps the corners to saturation and brightness', () => {
        expect(pointToSv(triangle.hue, triangle)).toEqual({ s: 1, v: 1 })
        const white = pointToSv(triangle.white, triangle)
        expect(white.s).toBeCloseTo(0)
        expect(white.v).toBeCloseTo(1)
        expect(pointToSv(triangle.black, triangle).v).toBeCloseTo(0)
    })

    it('round-trips saturation and brightness through a point', () => {
        for (const [s, v] of [
            [0.2, 0.9],
            [0.5, 0.5],
            [1, 0.3],
            [0, 0.6],
        ] as const) {
            const point = svToPoint(s, v, triangle)
            expect(isInTriangle(point, triangle)).toBe(true)
            const back = pointToSv(point, triangle)
            expect(back.s).toBeCloseTo(s)
            expect(back.v).toBeCloseTo(v)
        }
    })

    it('clamps a point outside to the nearest edge', () => {
        const far = { x: triangle.hue.x * 3 - 200, y: triangle.hue.y * 3 - 200 }
        expect(isInTriangle(far, triangle)).toBe(false)
        const { s, v } = pointToSv(far, triangle)
        expect(s).toBeGreaterThanOrEqual(0)
        expect(s).toBeLessThanOrEqual(1)
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
        expect(pointToSv({ x: geometry.cx, y: geometry.cy + 100 }, triangle).v).toBeLessThanOrEqual(
            1,
        )
    })
})

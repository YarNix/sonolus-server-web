import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import ColorField from '../settings/ColorField.vue'
import {
    hexToHsv,
    hsvToHex,
    hueToPoint,
    svToPoint,
    triangleOf,
    wheelGeometry,
    type Point,
} from '../settings/color'

const SIZE = 240
const geometry = wheelGeometry(SIZE)

const field = (modelValue = '#ff0000') => {
    const wrapper = mount(ColorField, {
        props: {
            name: 'Color',
            defaultValue: '#ffffff',
            modelValue,
            'onUpdate:modelValue': (value: string) => wrapper.setProps({ modelValue: value }),
        },
        attachTo: document.body,
    })
    const wheel = wrapper.get('[data-wheel]')
    wheel.element.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: SIZE, height: SIZE, right: SIZE, bottom: SIZE }) as DOMRect
    return wrapper
}

const press = (target: Element, type: string, point: Point) =>
    target.dispatchEvent(
        new PointerEvent(type, {
            bubbles: true,
            clientX: point.x,
            clientY: point.y,
            pointerId: 1,
            pointerType: 'touch',
        }),
    )

describe('ColorField', () => {
    it('picks a hue on the ring and saturation and brightness in the triangle', async () => {
        const wrapper = field('#ff0000')
        const wheel = wrapper.get('[data-wheel]').element

        press(wheel, 'pointerdown', hueToPoint(120, geometry))
        press(wheel, 'pointerup', hueToPoint(120, geometry))
        await nextTick()
        expect(wrapper.props('modelValue')).toBe('#00ff00')

        const triangle = triangleOf(geometry, 120)
        press(wheel, 'pointerdown', svToPoint(0.5, 0.5, triangle))
        await nextTick()
        const picked = hexToHsv(wrapper.props('modelValue'))
        expect(picked.h).toBeCloseTo(120, 0)
        expect(picked.s).toBeCloseTo(0.5, 1)
        expect(picked.v).toBeCloseTo(0.5, 1)

        // a drag that began in the triangle stays a triangle drag, even out over the ring
        press(wheel, 'pointermove', svToPoint(1, 1, triangle))
        await nextTick()
        expect(wrapper.props('modelValue')).toBe('#00ff00')
        const ring = wrapper.get('[data-ring-marker]').attributes('style')
        press(wheel, 'pointermove', hueToPoint(240, geometry))
        press(wheel, 'pointerup', hueToPoint(240, geometry))
        await nextTick()
        expect(wrapper.get('[data-ring-marker]').attributes('style')).toBe(ring)

        // a move with no press does nothing
        const before = wrapper.props('modelValue')
        press(wheel, 'pointermove', hueToPoint(300, geometry))
        expect(wrapper.props('modelValue')).toBe(before)

        expect(wrapper.find('[data-ring-marker]').exists()).toBe(true)
        expect(wrapper.find('[data-triangle-marker]').exists()).toBe(true)
        wrapper.unmount()
    })

    it('keeps the hue when the triangle drags down to black or across grey', async () => {
        const wrapper = field('#ff0000')
        const wheel = wrapper.get('[data-wheel]').element
        press(wheel, 'pointerdown', hueToPoint(200, geometry))
        press(wheel, 'pointerup', hueToPoint(200, geometry))
        const triangle = triangleOf(geometry, 200)
        press(wheel, 'pointerdown', svToPoint(0, 0.5, triangle))
        press(wheel, 'pointerup', svToPoint(0, 0.5, triangle))
        await nextTick()
        expect(wrapper.props('modelValue')).toBe(hsvToHex({ h: 0, s: 0, v: 0.5 }))
        press(wheel, 'pointerdown', svToPoint(1, 1, triangle))
        await nextTick()
        expect(hexToHsv(wrapper.props('modelValue') as string).h).toBeCloseTo(200, 0)
        wrapper.unmount()
    })

    it("shows the colour over black and over white in the row's swatch", () => {
        const wrapper = field('#ff8800')
        const black = wrapper.get('[data-swatch-black]')
        const white = wrapper.get('[data-swatch-white]')
        expect(black.classes()).toContain('bg-surface')
        expect(white.classes()).toContain('bg-glow')
        for (const half of [black, white])
            expect(half.get('[data-swatch-color]').attributes('style')).toMatch(
                /ff8800|255, 136, 0/,
            )

        const swatch = wrapper.get('[data-swatch]').element
        expect(swatch.firstElementChild).toBe(black.element)
        expect(swatch.lastElementChild).toBe(white.element)
        wrapper.unmount()
    })

    it('accepts a typed hex only once it is valid', async () => {
        const wrapper = field('#ff0000')
        const box = wrapper.get('[data-hex] input[type="text"]')
        expect((box.element as HTMLInputElement).value).toBe('#ff0000')

        await box.setValue('#00ff0')
        expect(wrapper.props('modelValue')).toBe('#ff0000')
        await box.setValue('#00FF00')
        expect(wrapper.props('modelValue')).toBe('#00ff00')
        expect((box.element as HTMLInputElement).value).toBe('#00FF00')
        await box.setValue('0000ff')
        expect(wrapper.props('modelValue')).toBe('#0000ff')

        await box.setValue('#zzzzzz')
        expect(wrapper.props('modelValue')).toBe('#0000ff')

        // a change from the wheel shows in the box
        press(wrapper.get('[data-wheel]').element, 'pointerdown', hueToPoint(0, geometry))
        await nextTick()
        expect((box.element as HTMLInputElement).value).toBe(wrapper.props('modelValue'))
        wrapper.unmount()
    })

    it('clears the box without changing the colour, and undoes to the default', async () => {
        const wrapper = field('#ff0000')
        const box = wrapper.get('[data-hex] input[type="text"]')
        const buttons = wrapper.findAll('[data-hex] button')
        await buttons[buttons.length - 1]?.trigger('click')
        expect((box.element as HTMLInputElement).value).toBe('')
        expect(wrapper.props('modelValue')).toBe('#ff0000')

        await wrapper.get('[data-undo]').trigger('click')
        expect(wrapper.props('modelValue')).toBe('#ffffff')
        expect((box.element as HTMLInputElement).value).toBe('#ffffff')
        expect(wrapper.get('[data-undo]').attributes('inert')).toBeDefined()
        wrapper.unmount()
    })
})

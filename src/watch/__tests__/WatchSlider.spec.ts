import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WatchSlider from '../settings/WatchSlider.vue'

const slider = (value: number, props: Record<string, unknown> = {}) =>
    mount(WatchSlider, { props: { modelValue: value, min: 0, max: 1, step: 0.1, ...props } })

const updates = (wrapper: ReturnType<typeof slider>) =>
    (wrapper.emitted('update:modelValue') ?? []).map(([value]) => value as number)

describe('WatchSlider', () => {
    beforeEach(() => {
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('has no step arrows unless asked for', () => {
        const wrapper = slider(0.5)
        expect(wrapper.find('[data-slider-step]').exists()).toBe(false)
    })

    it('steps down and up with the arrows at its sides, by its step', async () => {
        const wrapper = slider(0.5, { arrows: true })
        const [down, up] = wrapper.findAll('[data-slider-step]')
        await down?.trigger('pointerdown')
        await down?.trigger('pointerup')
        await up?.trigger('pointerdown')
        await up?.trigger('pointerup')
        expect(updates(wrapper)).toEqual([0.4, 0.5])
        expect(wrapper.emitted('change')).toHaveLength(2)
    })

    it('stops at its ends and lands on its steps', async () => {
        const low = slider(0.05, { arrows: true })
        await low.findAll('[data-slider-step]')[0]?.trigger('pointerdown')
        await low.findAll('[data-slider-step]')[0]?.trigger('pointerup')
        expect(updates(low)).toEqual([0])

        const high = slider(1, { arrows: true })
        await high.findAll('[data-slider-step]')[1]?.trigger('pointerdown')
        await high.findAll('[data-slider-step]')[1]?.trigger('pointerup')
        expect(updates(high)).toEqual([])
    })

    it('repeats while an arrow is held', async () => {
        const wrapper = slider(0, { arrows: true, max: 10, step: 1 })
        const up = wrapper.findAll('[data-slider-step]')[1]
        await up?.trigger('pointerdown')
        vi.advanceTimersByTime(400 + 3 * 100)
        await up?.trigger('pointerup')
        vi.advanceTimersByTime(1000)
        expect(updates(wrapper)).toHaveLength(4)
    })

    it('steps once for a keyboard press on an arrow', async () => {
        const wrapper = slider(0.5, { arrows: true })
        await wrapper.findAll('[data-slider-step]')[1]?.trigger('click', { detail: 0 })
        expect(updates(wrapper)).toEqual([0.6])
    })

    it('does nothing while disabled', async () => {
        const wrapper = slider(0.5, { arrows: true, disabled: true })
        await wrapper.findAll('[data-slider-step]')[1]?.trigger('pointerdown')
        expect(updates(wrapper)).toEqual([])
    })
})

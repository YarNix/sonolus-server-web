import type { WatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, KeepAlive, nextTick, ref, shallowRef } from 'vue'
import { watchContextKey } from '../context'
import SeekShortcuts from '../SeekShortcuts.vue'
import { DEFAULT_WATCH_SETTINGS } from '../settings'

class FakePlayer extends EventTarget {
    currentTime = -2
    duration = 108
    paused = true
    seek = vi.fn((time: number) => {
        this.currentTime = time
        return Promise.resolve()
    })
}

type Page = {
    root: HTMLElement
    picture: HTMLElement
    bar: HTMLElement
    wrapper: VueWrapper
    player: FakePlayer
}

const provided = (player: FakePlayer | null) => ({
    [watchContextKey as symbol]: {
        player: shallowRef(player as unknown as WatchPreview | null),
        settings: ref({ ...DEFAULT_WATCH_SETTINGS }),
        applyOptions: () => Promise.resolve(),
        remount: () => Promise.resolve(),
    },
})

const page = (player = new FakePlayer()): Page => {
    const root = document.createElement('div')
    root.setAttribute('data-watch-root', '')
    const picture = document.createElement('div')
    picture.setAttribute('data-watch-area', '')
    picture.tabIndex = 0
    picture.getBoundingClientRect = () => ({ left: 100, width: 900 }) as DOMRect
    const bar = document.createElement('div')
    bar.setAttribute('data-controls', '')
    const slider = document.createElement('input')
    slider.type = 'range'
    bar.append(slider)
    root.append(picture, bar)
    document.body.append(root)
    const wrapper = mount(SeekShortcuts, {
        global: { provide: provided(player) },
        attachTo: root,
    })
    return { root, picture, bar, wrapper, player }
}

const LEFT = 150
const MIDDLE = 550
const RIGHT = 950

const tap = (target: Element, clientX: number, pointerType = 'touch') =>
    target.dispatchEvent(
        Object.assign(new Event('pointerup', { bubbles: true }), {
            clientX,
            pointerType,
            isPrimary: true,
        }),
    )

const key = (target: Element, name: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...init,
    })
    target.dispatchEvent(event)
    return event
}

const toast = (wrapper: VueWrapper) => wrapper.find('[data-seek-toast]')

enableAutoUnmount(afterEach)

afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
})

describe('SeekShortcuts', () => {
    it('uses the outer 20% for jumps and ignores touches while inactive', async () => {
        vi.useFakeTimers()
        const { picture, wrapper, player } = page()
        player.currentTime = 30

        tap(picture, 300)
        tap(picture, 300)
        tap(picture, 810)
        tap(picture, 810)
        expect(player.seek).not.toHaveBeenCalled()
        tap(picture, 270)
        tap(picture, 270)
        expect(player.seek).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(2000)
        await wrapper.setProps({ inactive: true })
        tap(picture, LEFT)
        tap(picture, LEFT)
        expect(player.seek).toHaveBeenCalledTimes(1)
        expect(toast(wrapper).exists()).toBe(false)

        key(picture, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(2)
    })

    it('jumps on a double tap at the sides, never in the middle', () => {
        vi.useFakeTimers()
        const { picture, bar, player } = page()
        player.currentTime = 30

        tap(picture, MIDDLE)
        vi.advanceTimersByTime(100)
        tap(picture, MIDDLE)
        expect(player.seek).not.toHaveBeenCalled()

        tap(picture, LEFT)
        expect(player.seek).not.toHaveBeenCalled()
        vi.advanceTimersByTime(100)
        tap(picture, LEFT)
        expect(player.seek).toHaveBeenLastCalledWith(25)

        // taps on the same side within 0.7 s of the jump keep jumping
        vi.advanceTimersByTime(600)
        tap(picture, LEFT)
        expect(player.seek).toHaveBeenLastCalledWith(20)

        // the other side starts again with a double tap
        vi.advanceTimersByTime(100)
        tap(picture, RIGHT)
        expect(player.seek).toHaveBeenCalledTimes(2)
        vi.advanceTimersByTime(100)
        tap(picture, RIGHT)
        expect(player.seek).toHaveBeenLastCalledWith(25)

        // too slow for a double tap, a mouse, and the bar, do nothing
        vi.advanceTimersByTime(2000)
        tap(picture, RIGHT)
        vi.advanceTimersByTime(400)
        tap(picture, RIGHT)
        vi.advanceTimersByTime(100)
        tap(picture, RIGHT, 'mouse')
        tap(picture, RIGHT, 'mouse')
        tap(bar, RIGHT)
        tap(bar, RIGHT)
        expect(player.seek).toHaveBeenCalledTimes(3)

        // jumps stay inside the timeline
        vi.advanceTimersByTime(2000)
        player.currentTime = 106
        tap(picture, RIGHT)
        vi.advanceTimersByTime(100)
        tap(picture, RIGHT)
        expect(player.seek).toHaveBeenLastCalledWith(108)
        vi.advanceTimersByTime(2000)
        player.currentTime = -1
        tap(picture, LEFT)
        vi.advanceTimersByTime(100)
        tap(picture, LEFT)
        expect(player.seek).toHaveBeenLastCalledWith(-2)
    })

    it('jumps with the arrow keys', () => {
        const { picture, bar, player } = page()
        player.currentTime = 30

        expect(key(picture, 'ArrowLeft').defaultPrevented).toBe(true)
        expect(player.seek).toHaveBeenLastCalledWith(25)
        key(picture, 'ArrowRight')
        key(bar, 'ArrowRight')
        expect(player.seek).toHaveBeenLastCalledWith(35)
        expect(player.seek).toHaveBeenCalledTimes(3)

        key(picture, 'ArrowRight', { shiftKey: true })
        key(picture, 'ArrowRight', { ctrlKey: true })
        key(picture, 'ArrowRight', { altKey: true })
        key(picture, 'ArrowRight', { metaKey: true })
        key(picture, 'a')
        key(bar.querySelector('input') as Element, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(3)
    })

    it("keeps the chart's start as the backward limit after a resource swap", async () => {
        const first = new FakePlayer()
        const current = shallowRef(first as unknown as WatchPreview | null)
        const root = document.createElement('div')
        root.setAttribute('data-watch-root', '')
        document.body.append(root)
        mount(SeekShortcuts, {
            global: {
                provide: {
                    [watchContextKey as symbol]: {
                        player: current,
                        settings: ref({ ...DEFAULT_WATCH_SETTINGS }),
                        applyOptions: () => Promise.resolve(),
                        remount: () => Promise.resolve(),
                    },
                },
            },
            attachTo: root,
        })

        const next = new FakePlayer()
        next.currentTime = 90
        current.value = next as unknown as WatchPreview
        await nextTick()
        next.currentTime = 91
        key(document.body, 'ArrowLeft')
        expect(next.seek).toHaveBeenLastCalledWith(86)

        next.currentTime = 1
        key(document.body, 'ArrowLeft')
        expect(next.seek).toHaveBeenLastCalledWith(-2)
    })

    it('jumps with the arrow keys as soon as the page is active, with nothing focused', () => {
        const { player } = page()
        player.currentTime = 30
        expect(key(document.body, 'ArrowRight').defaultPrevented).toBe(true)
        expect(player.seek).toHaveBeenLastCalledWith(35)

        for (const tag of ['input', 'select', 'textarea']) {
            const field = document.createElement(tag)
            document.body.append(field)
            key(field, 'ArrowLeft')
        }
        expect(player.seek).toHaveBeenCalledTimes(1)
    })

    it('ignores the arrow keys while a popup is open', async () => {
        const { wrapper, player } = page()
        await wrapper.setProps({ popup: true })
        key(document.body, 'ArrowRight')
        expect(player.seek).not.toHaveBeenCalled()
        await wrapper.setProps({ popup: false })
        key(document.body, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(1)
    })

    it('works on the first activation of shortcuts mounted after the page was activated', async () => {
        const player = new FakePlayer()
        const shown = ref<'page' | 'other'>('page')
        const loaded = ref(false)
        const root = document.createElement('div')
        root.setAttribute('data-watch-root', '')
        document.body.append(root)
        const Page = { render: () => h('div', loaded.value ? [h(SeekShortcuts)] : []) }
        mount(() => h(KeepAlive, null, shown.value === 'page' ? h(Page) : h('div')), {
            global: { provide: provided(player) },
            attachTo: root,
        })
        await nextTick()
        loaded.value = true
        await nextTick()
        key(document.body, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(1)

        shown.value = 'other'
        await nextTick()
        key(document.body, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(1)
        shown.value = 'page'
        await nextTick()
        key(document.body, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(2)
    })

    it('shows the jump so far upright on its side', async () => {
        vi.useFakeTimers()
        const { picture, wrapper, player } = page()
        player.currentTime = 50
        expect(toast(wrapper).exists()).toBe(false)

        tap(picture, LEFT)
        vi.advanceTimersByTime(100)
        tap(picture, LEFT)
        await nextTick()
        expect(toast(wrapper).text()).toBe('-5s')
        expect(toast(wrapper).attributes('data-side')).toBe('back')

        vi.advanceTimersByTime(300)
        tap(picture, LEFT)
        await nextTick()
        expect(toast(wrapper).text()).toBe('-10s')
        expect(toast(wrapper).attributes('style') ?? '').not.toContain('rotate')
        expect(picture.contains(toast(wrapper).element)).toBe(false)

        vi.advanceTimersByTime(700)
        await nextTick()
        expect(toast(wrapper).exists()).toBe(false)

        key(picture, 'ArrowRight')
        await nextTick()
        expect(toast(wrapper).text()).toBe('+5s')
        expect(toast(wrapper).attributes('data-side')).toBe('forward')
    })

    it('lets go of its page listeners and timer while the page is kept alive in the background', async () => {
        vi.useFakeTimers()
        const player = new FakePlayer()
        const shown = ref(true)
        const root = document.createElement('div')
        root.setAttribute('data-watch-root', '')
        const picture = document.createElement('div')
        picture.setAttribute('data-watch-area', '')
        picture.getBoundingClientRect = () => ({ left: 0, width: 900 }) as DOMRect
        root.append(picture)
        document.body.append(root)
        const Host = defineComponent({
            render: () => h(KeepAlive, null, shown.value ? h(SeekShortcuts) : h('div')),
        })
        mount(Host, { global: { provide: provided(player) }, attachTo: root })
        await nextTick()

        key(picture, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(1)
        expect(vi.getTimerCount()).toBeGreaterThan(0)

        shown.value = false
        await nextTick()
        expect(vi.getTimerCount()).toBe(0)
        key(picture, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(1)

        shown.value = true
        await nextTick()
        key(picture, 'ArrowRight')
        expect(player.seek).toHaveBeenCalledTimes(2)
    })
})

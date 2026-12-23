import type { WatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, KeepAlive, nextTick, ref, shallowRef } from 'vue'
import ControlsBar from '../ControlsBar.vue'
import { watchContextKey } from '../context'
import { DEFAULT_WATCH_SETTINGS } from '../settings'

class FakePlayer extends EventTarget {
    currentTime = -2
    duration = 108
    paused = true
    play = vi.fn(() => {
        this.paused = false
        this.dispatchEvent(new Event('play'))
        return Promise.resolve()
    })
    pause = vi.fn(() => {
        this.paused = true
        this.dispatchEvent(new Event('pause'))
    })
    seek = vi.fn((time: number) => {
        this.currentTime = time
        this.dispatchEvent(new Event('timeupdate'))
        return Promise.resolve()
    })

    moveTo(time: number) {
        this.currentTime = time
        this.dispatchEvent(new Event('timeupdate'))
    }
}

const holder = (player: FakePlayer | null) => shallowRef(player as unknown as WatchPreview | null)

const bar = (
    player: FakePlayer | null = new FakePlayer(),
    current = holder(player),
    keep = false,
    to: HTMLElement = document.body,
) =>
    mount(ControlsBar, {
        props: { keep },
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
        attachTo: to,
    })

const time = (wrapper: VueWrapper) => wrapper.get('[data-time]').text()
const seekButtons = (wrapper: VueWrapper) =>
    wrapper.findAll('[data-seek]').map((button) => button.text())

afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
})

const hidden = (wrapper: VueWrapper) => wrapper.get('[data-controls]').attributes('data-hidden')
const over = (wrapper: VueWrapper) => {
    const area = (wrapper.element as HTMLElement).parentElement
    if (!area) throw new Error('The bar is not in the document')
    return area
}
const idle = async (ms = 3000) => {
    await nextTick()
    vi.advanceTimersByTime(ms)
    await nextTick()
}

describe('ControlsBar', () => {
    it("shows the time and the duration as the player's bar did", async () => {
        const player = new FakePlayer()
        player.currentTime = -1
        player.duration = 108
        const wrapper = bar(player)
        expect(time(wrapper)).toBe('-0:01 / 1:48')

        player.moveTo(5)
        await nextTick()
        expect(time(wrapper)).toBe('0:05 / 1:48')
        player.moveTo(-0.2)
        await nextTick()
        expect(time(wrapper)).toBe('-0:01 / 1:48')
    })

    it('stops back to the start, paused', async () => {
        const player = new FakePlayer()
        const wrapper = bar(player)
        player.moveTo(30)

        await wrapper.get('[data-stop]').trigger('click')

        expect(player.pause).toHaveBeenCalled()
        expect(player.seek).toHaveBeenCalledWith(-2)
    })

    it('plays and pauses, following the player', async () => {
        const player = new FakePlayer()
        const wrapper = bar(player)
        const toggle = wrapper.get('[data-play-toggle]')
        expect(toggle.attributes('aria-label')).toBe('Play')

        await toggle.trigger('click')
        expect(player.play).toHaveBeenCalled()
        expect(toggle.attributes('aria-label')).toBe('Pause')

        await toggle.trigger('click')
        expect(player.pause).toHaveBeenCalled()
        expect(toggle.attributes('aria-label')).toBe('Play')

        player.paused = false
        player.dispatchEvent(new Event('play'))
        await nextTick()
        expect(toggle.attributes('aria-label')).toBe('Pause')
    })

    it('seeks with the slider', async () => {
        const player = new FakePlayer()
        const wrapper = bar(player)
        expect(wrapper.find('[data-slider]').exists()).toBe(true)

        const range = wrapper.get('input[type="range"]')
        expect(range.attributes('min')).toBe('-2')
        expect(range.attributes('max')).toBe('108')
        await range.setValue('42.5')

        expect(player.seek).toHaveBeenCalledWith(42.5)
    })

    it('swaps the slider for eight seek buttons and back', async () => {
        const player = new FakePlayer()
        const wrapper = bar(player)
        player.moveTo(10)

        await wrapper.get('[data-seek-mode]').trigger('click')
        expect(wrapper.find('[data-slider]').exists()).toBe(false)
        expect(seekButtons(wrapper)).toEqual([
            '-1 s',
            '-100 ms',
            '-10 ms',
            '-1 ms',
            '+1 ms',
            '+10 ms',
            '+100 ms',
            '+1 s',
        ])

        const steps: [string, number][] = [
            ['-1', 9],
            ['-0.1', 9.9],
            ['-0.01', 9.99],
            ['-0.001', 9.999],
            ['0.001', 10.001],
            ['0.01', 10.01],
            ['0.1', 10.1],
            ['1', 11],
        ]
        for (const [step, expected] of steps) {
            player.moveTo(10)
            await wrapper.get(`[data-seek="${step}"]`).trigger('click')
            expect(player.seek).toHaveBeenLastCalledWith(expect.closeTo(expected, 6))
        }

        await wrapper.get('[data-seek-mode]').trigger('click')
        expect(wrapper.find('[data-slider]').exists()).toBe(true)
        expect(wrapper.find('[data-seek]').exists()).toBe(false)
    })

    it('keeps the seek buttons inside the timeline', async () => {
        const player = new FakePlayer()
        const wrapper = bar(player)
        await wrapper.get('[data-seek-mode]').trigger('click')

        player.moveTo(-1.5)
        await wrapper.get('[data-seek="-1"]').trigger('click')
        expect(player.seek).toHaveBeenLastCalledWith(-2)

        player.moveTo(107.5)
        await wrapper.get('[data-seek="1"]').trigger('click')
        expect(player.seek).toHaveBeenLastCalledWith(108)
    })

    it('always starts on the slider', async () => {
        const first = bar()
        await first.get('[data-seek-mode]').trigger('click')
        expect(first.find('[data-slider]').exists()).toBe(false)
        first.unmount()

        const second = bar()
        expect(second.find('[data-slider]').exists()).toBe(true)
    })

    it("opens General Settings from the bar's settings button", async () => {
        const wrapper = bar()
        const buttons = wrapper.findAll('button, [data-slider]')
        const toggle = wrapper.get('[data-play-toggle]').element
        const settings = wrapper.get('[data-settings-button]')
        const order = buttons.map((button) => button.element)
        expect(order.indexOf(settings.element)).toBe(order.length - 1)
        expect(order.indexOf(settings.element)).toBeGreaterThan(order.indexOf(toggle))

        await settings.trigger('click')
        expect(wrapper.emitted('open-settings')).toHaveLength(1)
    })

    it('is disabled while there is no player', async () => {
        const wrapper = bar(null)
        for (const button of wrapper.findAll('button'))
            expect(button.element.closest('[inert]')).not.toBeNull()
        expect(wrapper.get('input[type="range"]').attributes('disabled')).toBeDefined()
        await wrapper.get('[data-settings-button]').trigger('click')
        expect(wrapper.emitted('open-settings')).toBeUndefined()
    })

    it('follows a new player and lets go of the old one', async () => {
        const first = new FakePlayer()
        const second = new FakePlayer()
        second.currentTime = -3
        second.duration = 200
        const current = holder(first)
        const added = vi.spyOn(first, 'addEventListener')
        const removed = vi.spyOn(first, 'removeEventListener')
        const wrapper = bar(first, current)
        const events = added.mock.calls.map(([type]) => type)
        expect(events.sort()).toEqual(['pause', 'play', 'timeupdate'])

        current.value = second as unknown as WatchPreview
        await nextTick()

        expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(events)
        expect(time(wrapper)).toBe('-0:03 / 3:20')
        first.moveTo(50)
        await nextTick()
        expect(time(wrapper)).toBe('-0:03 / 3:20')

        second.moveTo(65)
        await nextTick()
        expect(time(wrapper)).toBe('1:05 / 3:20')

        // A player that takes over from another plays the same chart, already seeked to where the
        // old one was, so the start stays the old one's.
        expect(wrapper.get('input[type="range"]').attributes('min')).toBe('-2')
        await wrapper.get('[data-stop]').trigger('click')
        expect(second.seek).toHaveBeenLastCalledWith(-2)
        expect(first.seek).not.toHaveBeenCalled()
    })

    it('lets go of the player when it goes away or the bar unmounts', async () => {
        const player = new FakePlayer()
        const current = holder(player)
        const removed = vi.spyOn(player, 'removeEventListener')
        const wrapper = bar(player, current)

        current.value = null
        await nextTick()
        expect(removed).toHaveBeenCalledTimes(3)

        const other = new FakePlayer()
        const gone = vi.spyOn(other, 'removeEventListener')
        const second = bar(other)
        second.unmount()
        expect(gone.mock.calls.map(([type]) => type).sort()).toEqual([
            'pause',
            'play',
            'timeupdate',
        ])
        wrapper.unmount()
    })

    it('lays the bar out as play, Stop, time, progress, precise seek, settings', () => {
        const wrapper = bar()
        const order = wrapper
            .findAll('[data-time], [data-slider], button')
            .map((item) => item.element)
        const selectors = [
            '[data-play-toggle]',
            '[data-stop]',
            '[data-time]',
            '[data-slider]',
            '[data-seek-mode]',
            '[data-settings-button]',
        ]
        expect(selectors.map((selector) => order.indexOf(wrapper.get(selector).element))).toEqual([
            0, 1, 2, 3, 4, 5,
        ])
    })

    describe('layout by width', () => {
        let observers: Set<FakeResizeObserver>
        let width = 1000

        class FakeResizeObserver {
            constructor(private callback: ResizeObserverCallback) {
                observers.add(this)
            }
            observe(target: Element) {
                this.report(target)
            }
            report(target?: Element) {
                const size = width
                this.callback(
                    [
                        {
                            target,
                            contentRect: { width: size },
                            borderBoxSize: [{ inlineSize: size }],
                        } as unknown as ResizeObserverEntry,
                    ],
                    this,
                )
            }
            unobserve() {
                // Nothing is kept per target.
            }
            disconnect() {
                observers.delete(this)
            }
        }

        beforeEach(() => {
            observers = new Set()
            width = 1000
            vi.stubGlobal('ResizeObserver', FakeResizeObserver)
        })

        afterEach(() => {
            vi.unstubAllGlobals()
        })

        const resize = async (next: number) => {
            width = next
            for (const observer of observers) observer.report()
            await nextTick()
        }
        const within = (wrapper: VueWrapper, area: string, selector: string) =>
            wrapper.get(area).element.contains(wrapper.get(selector).element)

        it('uses one row on a wide bar', () => {
            const wrapper = bar()
            const classes = wrapper.get('[data-controls]').classes()
            expect(classes).toContain('flex')
            expect(classes).not.toContain('grid')
            expect(classes).not.toContain('flex-col')
            expect(wrapper.get('[data-bar-start]').classes()).toContain('contents')
            expect(wrapper.get('[data-bar-end]').classes()).toContain('contents')
            expect(wrapper.get('[data-top-row]').classes()).not.toContain('order-first')
        })

        it('splits into a full-width top row and a controls row on a narrow bar', async () => {
            width = 639
            const wrapper = bar()
            await nextTick()
            const classes = wrapper.get('[data-controls]').classes()
            expect(classes).toContain('grid')
            expect(classes).not.toContain('flex-wrap')
            const top = wrapper.get('[data-top-row]').classes()
            expect(top).toEqual(expect.arrayContaining(['order-first', 'col-span-2']))
            expect(within(wrapper, '[data-top-row]', '[data-slider]')).toBe(true)

            for (const selector of ['[data-play-toggle]', '[data-stop]', '[data-time]'])
                expect(within(wrapper, '[data-bar-start]', selector)).toBe(true)
            for (const selector of ['[data-seek-mode]', '[data-settings-button]'])
                expect(within(wrapper, '[data-bar-end]', selector)).toBe(true)
            expect(wrapper.get('[data-bar-start]').classes()).not.toContain('contents')
            expect(wrapper.get('[data-bar-end]').classes()).toContain('justify-self-end')

            await resize(640)
            expect(wrapper.get('[data-controls]').classes()).not.toContain('grid')
        })

        it('keeps the fullscreen button on the right of a narrow bar', async () => {
            const { root } = (() => {
                Object.defineProperty(document, 'fullscreenEnabled', {
                    value: true,
                    configurable: true,
                })
                const area = document.createElement('div')
                document.body.append(area)
                return { root: area }
            })()
            width = 500
            const wrapper = bar(new FakePlayer(), undefined, false, root)
            await nextTick()
            expect(within(wrapper, '[data-bar-end]', '[data-fullscreen]')).toBe(true)
            Reflect.deleteProperty(document, 'fullscreenEnabled')
        })

        it('shows the eight seek buttons in eight equal columns with short labels when narrow', async () => {
            width = 500
            const wrapper = bar()
            await wrapper.get('[data-seek-mode]').trigger('click')

            const grid = wrapper.get('[data-seek-grid]')
            expect(grid.classes()).toEqual(expect.arrayContaining(['grid', 'grid-cols-8']))
            expect(seekButtons(wrapper)).toEqual([
                '-1s',
                '-100',
                '-10',
                '-1',
                '+1',
                '+10',
                '+100',
                '+1s',
            ])
            expect(wrapper.findAll('[data-seek]').map((b) => b.attributes('aria-label'))).toEqual([
                '\u22121 s',
                '\u2212100 ms',
                '\u221210 ms',
                '\u22121 ms',
                '+1 ms',
                '+10 ms',
                '+100 ms',
                '+1 s',
            ])
            expect(within(wrapper, '[data-top-row]', '[data-seek-grid]')).toBe(true)

            await resize(1000)
            expect(wrapper.get('[data-seek-grid]').classes()).not.toContain('grid-cols-8')
            expect(seekButtons(wrapper)[0]).toBe('-1 s')
        })

        it('puts the seek buttons on two rows of four when very narrow', async () => {
            width = 359
            const wrapper = bar()
            await wrapper.get('[data-seek-mode]').trigger('click')

            const grid = wrapper.get('[data-seek-grid]')
            expect(grid.classes()).toEqual(expect.arrayContaining(['grid', 'grid-cols-4']))
            expect(grid.classes()).not.toContain('grid-cols-8')
            expect(seekButtons(wrapper)).toEqual([
                '-1s',
                '-100',
                '-10',
                '-1',
                '+1',
                '+10',
                '+100',
                '+1s',
            ])

            await resize(360)
            expect(wrapper.get('[data-seek-grid]').classes()).toContain('grid-cols-8')
        })

        it('stops watching the width when the bar unmounts or is deactivated', async () => {
            const wrapper = bar()
            expect(observers.size).toBe(1)
            wrapper.unmount()
            expect(observers.size).toBe(0)

            const shown = ref(true)
            const Host = defineComponent({
                render: () => h(KeepAlive, null, shown.value ? h(ControlsBar) : h('div')),
            })
            const host = mount(Host, {
                global: {
                    provide: {
                        [watchContextKey as symbol]: {
                            player: holder(new FakePlayer()),
                            settings: ref({ ...DEFAULT_WATCH_SETTINGS }),
                            applyOptions: () => Promise.resolve(),
                            remount: () => Promise.resolve(),
                        },
                    },
                },
                attachTo: document.body,
            })
            await nextTick()
            expect(observers.size).toBe(1)
            shown.value = false
            await nextTick()
            expect(observers.size).toBe(0)
            shown.value = true
            await nextTick()
            expect(observers.size).toBe(1)
            host.unmount()
            expect(observers.size).toBe(0)
        })
    })

    describe('fading', () => {
        const playing = () => {
            vi.useFakeTimers()
            const player = new FakePlayer()
            const wrapper = bar(player)
            player.paused = false
            player.dispatchEvent(new Event('play'))
            return { player, wrapper }
        }

        it('fades the bar while playing and brings it back on movement', async () => {
            const { wrapper } = playing()
            await nextTick()
            expect(hidden(wrapper)).toBeUndefined()

            await idle(2900)
            expect(hidden(wrapper)).toBeUndefined()
            await idle(200)
            expect(hidden(wrapper)).toBe('true')

            over(wrapper).dispatchEvent(new Event('pointermove', { bubbles: true }))
            await nextTick()
            expect(hidden(wrapper)).toBeUndefined()

            await idle()
            expect(hidden(wrapper)).toBe('true')
            over(wrapper).dispatchEvent(new Event('pointerdown', { bubbles: true }))
            await nextTick()
            expect(hidden(wrapper)).toBeUndefined()
        })

        it('keeps moving the fade back while the pointer moves', async () => {
            const { wrapper } = playing()
            await idle(2000)
            over(wrapper).dispatchEvent(new Event('pointermove', { bubbles: true }))
            await idle(2000)
            expect(hidden(wrapper)).toBeUndefined()
            await idle(1100)
            expect(hidden(wrapper)).toBe('true')
        })

        it('never hides while paused', async () => {
            vi.useFakeTimers()
            const wrapper = bar()
            await idle(10000)
            expect(hidden(wrapper)).toBeUndefined()
        })

        it('does not hide while the pointer is over the bar, and fades after it leaves', async () => {
            const { wrapper } = playing()
            const controls = wrapper.get('[data-controls]')
            await controls.trigger('pointerenter')
            await idle(10000)
            expect(hidden(wrapper)).toBeUndefined()

            await controls.trigger('pointerleave')
            await idle()
            expect(hidden(wrapper)).toBe('true')
        })

        it('does not hide while a slider is dragged', async () => {
            const { wrapper } = playing()
            await wrapper.get('input[type="range"]').trigger('pointerdown')
            await idle(10000)
            expect(hidden(wrapper)).toBeUndefined()

            document.dispatchEvent(new Event('pointerup'))
            await idle()
            expect(hidden(wrapper)).toBe('true')
        })

        it('does not hide while keyboard focus is in the bar', async () => {
            const { wrapper } = playing()
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
            await wrapper.get('[data-stop]').trigger('focusin')
            await idle(10000)
            expect(hidden(wrapper)).toBeUndefined()

            await wrapper.get('[data-stop]').trigger('focusout')
            await idle()
            expect(hidden(wrapper)).toBe('true')
        })

        it('does not hide while a settings popup is open', async () => {
            vi.useFakeTimers()
            const player = new FakePlayer()
            player.paused = false
            const wrapper = bar(player, holder(player), true)
            await idle(10000)
            expect(hidden(wrapper)).toBeUndefined()

            await wrapper.setProps({ keep: false })
            await idle()
            expect(hidden(wrapper)).toBe('true')
        })

        it('lets clicks through to the picture while hidden', async () => {
            const { wrapper } = playing()
            await idle()
            expect(wrapper.get('[data-controls]').classes()).toContain('pointer-events-none')
        })
    })

    it('lets go of its page listeners while the page is kept alive in the background', async () => {
        vi.useFakeTimers()
        const player = new FakePlayer()
        player.paused = false
        const shown = ref(true)
        const Host = defineComponent({
            render: () => h(KeepAlive, null, shown.value ? h(ControlsBar) : h('div')),
        })
        const added = vi.spyOn(document, 'addEventListener')
        const removed = vi.spyOn(document, 'removeEventListener')
        const calls = (spy: typeof added, type: string) =>
            spy.mock.calls.filter(([name]) => name === type).length
        const types = ['keydown', 'pointerup', 'pointercancel']

        const wrapper = mount(Host, {
            global: {
                provide: {
                    [watchContextKey as symbol]: {
                        player: holder(player),
                        settings: ref({ ...DEFAULT_WATCH_SETTINGS }),
                        applyOptions: () => Promise.resolve(),
                        remount: () => Promise.resolve(),
                    },
                },
            },
            attachTo: document.body,
        })
        await nextTick()
        for (const type of types) expect(calls(added, type)).toBe(1)
        const timers = vi.getTimerCount()
        expect(timers).toBeGreaterThan(0)

        shown.value = false
        await nextTick()
        for (const type of types) expect(calls(removed, type)).toBe(1)
        expect(vi.getTimerCount()).toBe(timers - 1)

        shown.value = true
        await nextTick()
        for (const type of types) expect(calls(added, type)).toBe(2)
        expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBeUndefined()

        shown.value = false
        await nextTick()
        for (const type of types) expect(calls(removed, type)).toBe(2)
        added.mockRestore()
        removed.mockRestore()
    })

    const pictureOf = () => {
        const root = document.createElement('div')
        root.setAttribute('data-watch-root', '')
        const picture = document.createElement('div')
        picture.setAttribute('data-watch-area', '')
        picture.getBoundingClientRect = () => ({ left: 100, width: 900 }) as DOMRect
        root.append(picture)
        document.body.append(root)
        return { root, picture }
    }
    const pointer = (target: Element, type: string, pointerType: string, clientX = 550) =>
        target.dispatchEvent(
            Object.assign(new Event(type, { bubbles: true }), { clientX, pointerType }),
        )

    it('uses the middle 60% for pause and resume', () => {
        const { root, picture } = pictureOf()
        const player = new FakePlayer()
        bar(player, holder(player), false, root)
        const click = (clientX: number) =>
            picture.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX }))

        click(270)
        click(830)
        expect(player.play).not.toHaveBeenCalled()
        click(290)
        expect(player.play).toHaveBeenCalledTimes(1)
        click(810)
        expect(player.pause).toHaveBeenCalledTimes(1)
    })

    it('ignores touches on the picture while the bar is hidden', async () => {
        vi.useFakeTimers()
        const { root, picture } = pictureOf()
        const player = new FakePlayer()
        player.paused = false
        const wrapper = bar(player, holder(player), false, root)
        await idle(3500)
        expect(hidden(wrapper)).toBe('true')

        for (const kind of ['touch', 'pen']) {
            pointer(picture, 'pointerdown', kind)
            pointer(picture, 'pointermove', kind)
            picture.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 550 }))
            await nextTick()
        }
        expect(hidden(wrapper)).toBe('true')
        expect(player.pause).not.toHaveBeenCalled()
        expect(wrapper.emitted('toggled')).toBeUndefined()

        pointer(picture, 'pointerdown', 'touch')
        picture.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 550 }))
        expect(player.pause).not.toHaveBeenCalled()
    })

    it('still wakes the bar on mouse movement and taps while visible', async () => {
        vi.useFakeTimers()
        const { root, picture } = pictureOf()
        const player = new FakePlayer()
        player.paused = false
        const wrapper = bar(player, holder(player), false, root)
        await idle(3500)
        expect(hidden(wrapper)).toBe('true')

        pointer(picture, 'pointermove', 'mouse')
        await nextTick()
        expect(hidden(wrapper)).toBeUndefined()

        await idle(2000)
        pointer(picture, 'pointerdown', 'touch')
        await idle(2000)
        expect(hidden(wrapper)).toBeUndefined()
    })

    it('pauses or resumes on a click in the middle of the picture', async () => {
        vi.useFakeTimers()
        const root = document.createElement('div')
        root.setAttribute('data-watch-root', '')
        const picture = document.createElement('div')
        picture.setAttribute('data-watch-area', '')
        picture.getBoundingClientRect = () => ({ left: 100, width: 900 }) as DOMRect
        root.append(picture)
        document.body.append(root)
        const player = new FakePlayer()
        const wrapper = bar(player, holder(player), false, root)
        const click = (target: Element, clientX: number) =>
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX }))

        click(picture, 550)
        await nextTick()
        expect(player.play).toHaveBeenCalledTimes(1)
        await nextTick()
        vi.advanceTimersByTime(3500)
        await nextTick()
        expect(hidden(wrapper)).toBe('true')

        click(picture, 550)
        await nextTick()
        expect(player.pause).toHaveBeenCalledTimes(1)
        expect(hidden(wrapper)).toBeUndefined()

        click(picture, 150)
        click(picture, 950)
        click(wrapper.get('[data-controls]').element, 550)
        expect(player.play).toHaveBeenCalledTimes(1)
        expect(player.pause).toHaveBeenCalledTimes(1)
    })

    it('repeats a held seek button', async () => {
        vi.useFakeTimers()
        const player = new FakePlayer()
        player.moveTo(10)
        const wrapper = bar(player)
        await wrapper.get('[data-seek-mode]').trigger('click')
        const button = wrapper.get('[data-seek="1"]')

        await button.trigger('pointerdown')
        expect(player.seek).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(399)
        expect(player.seek).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(1)
        expect(player.seek).toHaveBeenCalledTimes(2)
        vi.advanceTimersByTime(200)
        expect(player.seek).toHaveBeenCalledTimes(4)

        await button.trigger('pointerup')
        vi.advanceTimersByTime(1000)
        expect(player.seek).toHaveBeenCalledTimes(4)

        await button.trigger('pointerdown')
        await button.trigger('pointerleave')
        vi.advanceTimersByTime(1000)
        expect(player.seek).toHaveBeenCalledTimes(5)

        await button.trigger('pointerdown')
        await button.trigger('pointercancel')
        vi.advanceTimersByTime(1000)
        expect(player.seek).toHaveBeenCalledTimes(6)

        await button.trigger('pointerdown')
        await button.trigger('click', { detail: 1 })
        expect(player.seek).toHaveBeenCalledTimes(7)
        await button.trigger('pointerup')
    })

    it('moves the progress slider with the drag at once', async () => {
        const player = new FakePlayer()
        const wrapper = bar(player)
        const fill = () => wrapper.get('[data-slider-fill]').attributes('style') ?? ''
        const width = () => parseFloat(/width: ([\d.]+)%/.exec(fill())?.[1] ?? 'NaN')

        const range = wrapper.get('input[type="range"]')
        await range.trigger('pointerdown')
        await range.setValue('50')
        expect(width()).toBeCloseTo((52 / 110) * 100, 3)
        expect(time(wrapper)).toBe('0:50 / 1:48')

        player.moveTo(10)
        await nextTick()
        expect(width()).toBeCloseTo((52 / 110) * 100, 3)

        document.dispatchEvent(new Event('pointerup'))
        await nextTick()
        expect(width()).toBeCloseTo((12 / 110) * 100, 3)
        expect(wrapper.get('[data-slider-fill]').classes()).not.toContain('transition-[width]')
    })

    it("doesn't seek again when the drag ends", async () => {
        const player = new FakePlayer()
        player.paused = false
        const wrapper = bar(player)
        const range = wrapper.get('input[type="range"]')
        const width = () =>
            parseFloat(
                /width: ([\d.]+)%/.exec(
                    wrapper.get('[data-slider-fill]').attributes('style') ?? '',
                )?.[1] ?? 'NaN',
            )

        await range.trigger('pointerdown')
        await range.setValue('50')
        expect(player.seek).toHaveBeenCalledTimes(1)
        expect(player.seek).toHaveBeenLastCalledWith(50)

        player.currentTime = 70
        player.dispatchEvent(new Event('timeupdate'))
        await nextTick()

        // Some browsers send one more input as the finger lifts, with the value already seeked to.
        await range.setValue('50')
        document.dispatchEvent(new Event('pointerup'))
        await range.trigger('change')
        await range.setValue('50')
        await nextTick()

        expect(player.seek).toHaveBeenCalledTimes(1)
        expect(width()).toBeCloseTo((72 / 110) * 100, 3)

        await range.trigger('pointerdown')
        await range.setValue('50')
        expect(player.seek).toHaveBeenCalledTimes(2)
        await range.setValue('60')
        expect(player.seek).toHaveBeenCalledTimes(3)
    })

    it("keeps the bar's labels from being selected on a long press", async () => {
        vi.useFakeTimers()
        const player = new FakePlayer()
        player.moveTo(10)
        const wrapper = bar(player)
        await wrapper.get('[data-seek-mode]').trigger('click')

        const noSelect = ['select-none', '[-webkit-touch-callout:none]']
        expect(wrapper.get('[data-controls]').classes()).toEqual(expect.arrayContaining(noSelect))
        for (const button of wrapper.findAll('[data-seek]'))
            expect(button.classes()).toEqual(expect.arrayContaining(noSelect))

        const button = wrapper.get('[data-seek="1"]')
        const menu = new Event('contextmenu', { bubbles: true, cancelable: true })
        button.element.dispatchEvent(menu)
        expect(menu.defaultPrevented).toBe(true)

        await button.trigger('pointerdown')
        vi.advanceTimersByTime(600)
        expect(player.seek.mock.calls.length).toBeGreaterThan(1)
        await button.trigger('pointerup')
    })

    describe('fullscreen', () => {
        const setup = (enabled = true) => {
            const state: { element: Element | null } = { element: null }
            Object.defineProperty(document, 'fullscreenEnabled', {
                value: enabled,
                configurable: true,
            })
            Object.defineProperty(document, 'fullscreenElement', {
                get: () => state.element,
                configurable: true,
            })
            const exit = vi.fn(() => {
                state.element = null
                document.dispatchEvent(new Event('fullscreenchange'))
                return Promise.resolve()
            })
            Object.defineProperty(document, 'exitFullscreen', { value: exit, configurable: true })
            const root = document.createElement('div')
            root.setAttribute('data-watch-root', '')
            const request = vi.fn(() => {
                state.element = root
                document.dispatchEvent(new Event('fullscreenchange'))
                return Promise.resolve()
            })
            root.requestFullscreen = request
            document.body.append(root)
            return { state, exit, request, root }
        }

        afterEach(() => {
            for (const name of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen'])
                Reflect.deleteProperty(document, name)
        })

        it('goes fullscreen and back', async () => {
            const { exit, request, root } = setup()
            const player = new FakePlayer()
            const wrapper = bar(player, holder(player), false, root)
            const button = wrapper.get('[data-fullscreen]')
            const order = wrapper.findAll('button').map((item): Element => item.element)
            expect(order.indexOf(button.element)).toBe(order.length - 1)
            expect(order.indexOf(wrapper.get('[data-settings-button]').element)).toBe(
                order.length - 2,
            )
            expect(button.attributes('data-active')).toBeUndefined()

            await button.trigger('click')
            expect(request).toHaveBeenCalledTimes(1)
            await nextTick()
            expect(button.attributes('data-active')).toBe('true')

            await button.trigger('click')
            expect(exit).toHaveBeenCalledTimes(1)
            await nextTick()
            expect(button.attributes('data-active')).toBeUndefined()

            await button.trigger('click')
            wrapper.unmount()
            expect(exit).toHaveBeenCalledTimes(2)
        })

        it('hides the button where fullscreen is not possible', () => {
            const { root } = setup(false)
            const wrapper = bar(new FakePlayer(), undefined, false, root)
            expect(wrapper.find('[data-fullscreen]').exists()).toBe(false)
        })

        it('removes its fullscreen listener with the others', () => {
            const { root } = setup()
            const removed = vi.spyOn(document, 'removeEventListener')
            const wrapper = bar(new FakePlayer(), undefined, false, root)
            wrapper.unmount()
            expect(removed.mock.calls.some(([type]) => type === 'fullscreenchange')).toBe(true)
            removed.mockRestore()
        })
    })
})

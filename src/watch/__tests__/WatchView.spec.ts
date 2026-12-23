import { mountWatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, KeepAlive, nextTick, ref, type Component } from 'vue'
import { createOptionApplier } from '../options'
import { fetchResources } from '../resources'
import { BREAKDOWN_OPTION } from '../settings'
import WatchView from '../WatchView.vue'

vi.mock('@untitledcharts/sonolus-next-rush-preview', () => ({ mountWatchPreview: vi.fn() }))

vi.mock('@/components/AppLink.vue', () => ({
    default: {
        props: ['to'],
        template: '<a class="item-link" :data-to="JSON.stringify(to)"><slot /></a>',
    },
}))

vi.mock('@/components/headers/ItemHeader.vue', () => ({
    default: {
        name: 'ItemHeader',
        props: ['type', 'item'],
        template: '<div data-item-header>{{ item.title }}</div>',
    },
}))

vi.mock('@/components/thumbnails/ItemThumbnail.vue', () => ({
    default: {
        name: 'ItemThumbnail',
        props: { type: String, item: Object, fullSize: Boolean },
        template: '<div data-item-thumbnail />',
    },
}))

let realWrap = false

vi.mock('../loading', async (importOriginal) => {
    const original = await importOriginal<typeof import('../loading')>()
    return {
        ...original,
        createLoadingTracker: (...args: Parameters<typeof original.createLoadingTracker>) => {
            const tracker = original.createLoadingTracker(...args)
            const wrap = tracker.wrap
            return { ...tracker, wrap: (source: never) => (realWrap ? wrap(source) : source) }
        },
    }
})

vi.mock('../options', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../options')>()),
    createOptionApplier: vi.fn(),
}))

vi.mock('../resources', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../resources')>()),
    fetchResources: vi.fn(),
}))

const file = (path: string) => ({ hash: path, url: path })

const levelItem = (name = 'level-one') => ({
    name,
    title: 'Test Level',
    engine: {
        name: 'engine-one',
        configuration: file('engine-configuration'),
        watchData: file('engine-watch'),
    },
    data: file(`${name}-data`),
})

const replayItem = (name = 'replay-one') => ({
    name,
    title: 'Test Replay',
    level: levelItem(),
    data: file(`${name}-data`),
    configuration: file(`${name}-configuration`),
})

const levelProps = (name = 'level-one') => ({
    type: 'level' as const,
    name,
    data: { item: levelItem(name) },
})

const replayProps = () => ({
    type: 'replay' as const,
    name: 'replay-one',
    data: { item: replayItem() },
})

type FakePlayer = ReturnType<typeof fakePlayer>

const fakePlayer = (over: Record<string, unknown> = {}) => ({
    dispose: vi.fn(),
    getOptions: vi.fn(() => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 })),
    getWatchOptions: vi.fn(() => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 })),
    getRecordedOptions: vi.fn(() => null),
    engineOptions: [],
    isReplay: false,
    overrideReplayOptions: false,
    setOptions: vi.fn(() => Promise.resolve()),
    setOverrideReplayOptions: vi.fn(() => Promise.resolve()),
    setTouchTransform: vi.fn(() => Promise.resolve()),
    currentTime: 0,
    paused: true,
    seek: vi.fn(() => Promise.resolve()),
    play: vi.fn(() => Promise.resolve()),
    frameRate: 0,
    duration: 100,
    pause: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    ...over,
})

let observers: { callback: ResizeObserverCallback; disconnect: () => void }[] = []

class FakeResizeObserver {
    disconnect = vi.fn()
    constructor(callback: ResizeObserverCallback) {
        observers.push({ callback, disconnect: this.disconnect })
    }
    observe = vi.fn()
    unobserve = vi.fn()
}

const resize = (width = 800, height = 600) => {
    for (const { callback } of observers)
        callback([{ contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver)
}

const applier = vi.fn<(changes: Record<string, number>) => Promise<void>>(() => Promise.resolve())

const mounted = (props: object = levelProps()) =>
    mount(WatchView, { props: props as never, attachTo: document.body })

const startedWith = async (props: object = levelProps()) => {
    const wrapper = mounted(props)
    await flushPromises()
    resize()
    await flushPromises()
    return wrapper
}

const lastSource = () => vi.mocked(mountWatchPreview).mock.calls.at(-1)?.[1]

const keepingPicture = (wrapper: VueWrapper) =>
    (
        wrapper.vm as unknown as {
            remount: (how?: { keepPicture?: boolean }) => Promise<void>
        }
    ).remount({ keepPicture: true })

describe('WatchView', () => {
    let players: FakePlayer[]

    beforeEach(() => {
        localStorage.clear()
        realWrap = false
        observers = []
        players = []
        applier.mockReset().mockImplementation(() => Promise.resolve())
        vi.mocked(createOptionApplier).mockReset().mockReturnValue(applier)
        vi.mocked(fetchResources).mockReset()
        vi.mocked(mountWatchPreview)
            .mockReset()
            .mockImplementation(() => {
                const player = fakePlayer()
                players.push(player)
                return Promise.resolve(player as never)
            })
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    })

    afterEach(() => {
        document.body.innerHTML = ''
        vi.unstubAllGlobals()
        vi.useRealTimers()
    })

    it('mounts the player once its area has a size, with the agreed options', async () => {
        localStorage.setItem('watchSettings', JSON.stringify({ tapIndicators: { size: 3 } }))
        mounted()
        await flushPromises()
        expect(mountWatchPreview).not.toHaveBeenCalled()

        resize()
        await flushPromises()

        expect(mountWatchPreview).toHaveBeenCalledTimes(1)
        const [container, source, options] = vi.mocked(mountWatchPreview).mock.calls[0] ?? []
        expect(container).toBeInstanceOf(HTMLElement)
        expect(source).toMatchObject({ watch: 'engine-watch', level: 'level-one-data' })
        expect(options).toEqual({
            controls: false,
            settings: false,
            exportVideo: false,
            reuseEngine: false,
            overrideReplayOptions: false,
            rememberReplayOverride: false,
            tapIndicators: { size: 3 },
            bgmVolume: 1,
            sfxVolume: 1,
            relayout: true,
            onProgress: expect.any(Function) as unknown,
        })
    })

    it('lays the bar over the bottom of the picture, which fills the player area', async () => {
        const wrapper = await startedWith()
        const area = wrapper.get('[data-watch-area]')
        const controls = wrapper.get('[data-controls]')
        const overlay = wrapper.get('[data-overlay]')
        expect(area.classes()).toContain('absolute')
        expect(area.classes()).toContain('inset-0')
        expect(overlay.classes()).toContain('absolute')
        expect(overlay.element.contains(controls.element)).toBe(true)
        expect(controls.element.parentElement).toBe(overlay.element)
        expect(overlay.element.parentElement).toBe(area.element.parentElement)
        expect(controls.element.nextElementSibling).toBe(overlay.get('[data-popup-region]').element)
        expect(controls.classes()).toContain('mt-auto')
        expect(controls.classes()).not.toContain('absolute')
    })

    it('fills the whole window over the navbar', async () => {
        const wrapper = await startedWith()
        const classes = wrapper.get('[data-watch-root]').classes()
        expect(classes).toEqual(expect.arrayContaining(['fixed', 'inset-0']))
        const z = classes.find((name) => /^z-\d+$/.test(name))
        expect(Number(z?.slice(2))).toBeGreaterThan(30)
        expect(classes.some((name) => name.startsWith('top-'))).toBe(false)
    })

    describe('with a playing player', () => {
        const playing = async (paused = false) => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            const events = new EventTarget()
            const player = fakePlayer({
                paused,
                addEventListener: events.addEventListener.bind(events),
                removeEventListener: events.removeEventListener.bind(events),
            })
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
            const wrapper = await startedWith()
            await flushPromises()
            return { wrapper, player, events }
        }

        it('shows a top strip with back and the title, with the bar', async () => {
            const { wrapper, player, events } = await playing(false)
            const strip = wrapper.get('[data-top-strip]')
            const overlay = wrapper.get('[data-overlay]')
            expect(strip.element.parentElement).toBe(overlay.element)
            expect(overlay.element.firstElementChild).toBe(strip.element)
            expect(strip.text()).toContain('Test Level')
            expect(strip.find('[data-back]').exists()).toBe(true)
            expect(strip.attributes('data-hidden')).toBeUndefined()

            events.dispatchEvent(new Event('play'))
            await nextTick()
            vi.advanceTimersByTime(3500)
            await nextTick()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBe('true')
            expect(strip.attributes('data-hidden')).toBe('true')
            expect(strip.classes()).toContain('pointer-events-none')

            wrapper
                .get('[data-watch-root]')
                .element.dispatchEvent(new Event('pointermove', { bubbles: true }))
            await nextTick()
            expect(strip.attributes('data-hidden')).toBeUndefined()
            expect(player.paused).toBe(false)
        })

        it('lays the strip out like the navbar: home left, title centred, back right', async () => {
            const { wrapper } = await playing(false)
            const strip = wrapper.get('[data-top-strip]')
            const children = Array.from(strip.element.children)
            const [, home, title, back] = children
            expect(home?.hasAttribute('data-home')).toBe(true)
            expect(home?.getAttribute('data-to')).toContain('home')
            expect(title?.textContent).toContain('Test Level')
            expect(title?.className).toContain('text-center')
            expect(title?.className).toContain('flex-grow')
            expect(back?.hasAttribute('data-back')).toBe(true)
        })

        it('goes back in the history, as the navbar does', async () => {
            const historyBack = vi.spyOn(window.history, 'back').mockImplementation(() => undefined)
            const { wrapper } = await playing(true)
            await wrapper.get('[data-back]').trigger('click')
            expect(historyBack).toHaveBeenCalledTimes(1)
            historyBack.mockRestore()
        })

        const input = (wrapper: VueWrapper, pointerType: string) =>
            wrapper
                .get('[data-watch-root]')
                .element.dispatchEvent(
                    Object.assign(new Event('pointermove', { bubbles: true }), { pointerType }),
                )

        const hideBar = async (wrapper: VueWrapper, events: EventTarget) => {
            events.dispatchEvent(new Event('play'))
            await nextTick()
            vi.advanceTimersByTime(3500)
            await nextTick()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBe('true')
        }

        it('reveals the controls on release, so the release never lands on back', async () => {
            const { wrapper, events } = await playing(false)
            input(wrapper, 'touch')
            await hideBar(wrapper, events)
            const strip = wrapper.get('[data-top-strip]')
            const button = strip.get('[data-show-controls]').element
            const touch = (target: Element, type: string) =>
                target.dispatchEvent(
                    Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
                        pointerType: 'touch',
                        isPrimary: true,
                    }),
                )
            const reached = vi.fn()
            wrapper.get('[data-watch-root]').element.addEventListener('pointerdown', reached)

            touch(button, 'pointerdown')
            await nextTick()
            expect(reached).not.toHaveBeenCalled()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBe('true')
            expect(strip.find('[data-back]').exists()).toBe(false)

            vi.advanceTimersByTime(800)
            const followed = vi.fn()
            strip.element.addEventListener('click', followed)
            touch(button, 'pointerup')
            button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
            await nextTick()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBeUndefined()
            const back = strip.get('[data-back]').element
            const navigated = vi.fn()
            back.addEventListener('click', navigated)
            expect(navigated).not.toHaveBeenCalled()

            touch(back, 'pointerdown')
            touch(back, 'pointerup')
            back.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
            expect(navigated).toHaveBeenCalledTimes(1)
        })

        it("doesn't unhide the bar when a touch enters the strip before pressing the video button", async () => {
            const { wrapper, events } = await playing(false)
            input(wrapper, 'touch')
            await hideBar(wrapper, events)
            const strip = wrapper.get('[data-top-strip]')
            const button = strip.get('[data-show-controls]').element
            const touch = (target: Element, type: string, bubbles = true) =>
                target.dispatchEvent(
                    Object.assign(new Event(type, { bubbles, cancelable: true }), {
                        pointerType: 'touch',
                        isPrimary: true,
                    }),
                )

            // a touch enters the button, and so its strip, before it presses
            touch(button, 'pointerover')
            touch(strip.element, 'pointerenter', false)
            touch(button, 'pointerenter', false)
            await nextTick()
            touch(button, 'pointerdown')
            await nextTick()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBe('true')
            expect(strip.attributes('data-hidden')).toBe('true')
            expect(strip.find('[data-show-controls]').exists()).toBe(true)
            expect(strip.find('[data-back]').exists()).toBe(false)

            const navigated = vi.fn()
            strip.element.addEventListener('click', (event) => {
                if ((event.target as Element).closest('[data-back]')) navigated()
            })
            touch(button, 'pointerup')
            await nextTick()
            const shown = strip.get('[data-show-controls]').element
            shown.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
            await nextTick()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBeUndefined()
            expect(strip.find('[data-back]').exists()).toBe(true)
            expect(navigated).not.toHaveBeenCalled()
        })

        it("gives the video button the same look as the bar's buttons", async () => {
            const { wrapper, events } = await playing(false)
            const barButton = wrapper.get('[data-settings-button]').classes()
            input(wrapper, 'touch')
            await hideBar(wrapper, events)
            const video = wrapper.get('[data-show-controls]').classes()
            for (const name of [
                'bg-button-normal',
                'hover:bg-button-highlighted',
                'active:bg-button-pressed',
            ]) {
                expect(barButton).toContain(name)
                expect(video).toContain(name)
            }
            expect(video.some((name) => name.startsWith('bg-[rgba'))).toBe(false)
        })

        it('keeps the video button for touch users', async () => {
            const { wrapper, events } = await playing(false)
            const strip = wrapper.get('[data-top-strip]')
            expect(wrapper.find('[data-show-controls]').exists()).toBe(false)
            input(wrapper, 'touch')
            await hideBar(wrapper, events)

            expect(strip.find('[data-back]').exists()).toBe(false)
            const button = strip.get('[data-show-controls]')
            expect(button.attributes('aria-label')).toBe('Show controls')
            expect(button.classes()).toContain('pointer-events-auto')

            await button.trigger('click')
            expect(strip.attributes('data-hidden')).toBeUndefined()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBeUndefined()
            expect(strip.find('[data-show-controls]').exists()).toBe(false)
            expect(strip.find('[data-back]').exists()).toBe(true)
        })

        it('fades the whole strip for mouse users, with no video button', async () => {
            const { wrapper, events } = await playing(false)
            const strip = wrapper.get('[data-top-strip]')
            input(wrapper, 'mouse')
            await hideBar(wrapper, events)

            expect(strip.find('[data-show-controls]').exists()).toBe(false)
            expect(strip.get('[data-back]').classes()).toContain('opacity-0')
            expect(strip.classes()).toContain('pointer-events-none')

            input(wrapper, 'mouse')
            await nextTick()
            expect(strip.attributes('data-hidden')).toBeUndefined()

            // the latest input decides, as on a touchscreen laptop
            await hideBar(wrapper, events)
            input(wrapper, 'pen')
            await nextTick()
            await nextTick()
            await hideBar(wrapper, events)
            expect(strip.find('[data-show-controls]').exists()).toBe(true)
        })

        it('stops the side jumps while the bar is hidden', async () => {
            const { wrapper, events } = await playing(false)
            const shortcuts = wrapper.findComponent({ name: 'SeekShortcuts' })
            expect(shortcuts.props('inactive')).toBe(false)
            input(wrapper, 'touch')
            await hideBar(wrapper, events)
            expect(shortcuts.props('inactive')).toBe(true)
        })

        it('stops the arrow keys while a popup is open', async () => {
            const { wrapper } = await playing(true)
            const shortcuts = wrapper.findComponent({ name: 'SeekShortcuts' })
            expect(shortcuts.props('popup')).toBe(false)
            await wrapper.get('[data-settings-button]').trigger('click')
            expect(shortcuts.props('popup')).toBe(true)
        })

        it('keeps the page from zooming or scrolling while tapping along', async () => {
            const { wrapper, events } = await playing(false)
            const area = () => wrapper.get('[data-watch-area]').classes()
            expect(area()).toContain('touch-manipulation')
            input(wrapper, 'touch')
            await hideBar(wrapper, events)
            expect(area()).toContain('touch-none')
            expect(area()).not.toContain('touch-manipulation')

            input(wrapper, 'mouse')
            await hideBar(wrapper, events)
            expect(area()).toContain('touch-manipulation')
            expect(area()).not.toContain('touch-none')
        })

        it('holds the bar and strip open while the pointer is over the strip', async () => {
            const { wrapper, events } = await playing(false)
            const strip = wrapper.get('[data-top-strip]')
            events.dispatchEvent(new Event('play'))
            await nextTick()

            const mouse = (type: string) =>
                strip.element.dispatchEvent(
                    Object.assign(new Event(type), { pointerType: 'mouse' }),
                )

            mouse('pointerenter')
            await nextTick()
            vi.advanceTimersByTime(3500)
            await nextTick()
            expect(strip.attributes('data-hidden')).toBeUndefined()
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBeUndefined()

            mouse('pointerleave')
            await nextTick()
            vi.advanceTimersByTime(3500)
            await nextTick()
            expect(strip.attributes('data-hidden')).toBe('true')
            expect(wrapper.get('[data-controls]').attributes('data-hidden')).toBe('true')
        })

        it('shows the seek and pause toasts at the same height', async () => {
            const { wrapper } = await playing(true)
            await wrapper.get('[data-play-toggle]').trigger('click')
            wrapper
                .get('[data-watch-area]')
                .element.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
                )
            await nextTick()

            const pause = wrapper.get('[data-pause-toast]')
            const seek = wrapper.get('[data-seek-toast]')
            const vertical = (classes: string[]) =>
                classes.filter((name) => /^(top|bottom)-|translate-y/.test(name)).sort()
            expect(vertical(seek.classes())).toEqual(['-translate-y-1/2', 'top-1/2'])
            expect(vertical(pause.classes())).toEqual(vertical(seek.classes()))
            const region = wrapper.get('[data-popup-region]').element
            expect(region.contains(seek.element)).toBe(true)
            expect(region.contains(pause.element)).toBe(true)
        })

        it('shows a toast when pausing or resuming', async () => {
            const { wrapper, player, events } = await playing(true)
            expect(wrapper.find('[data-pause-toast]').exists()).toBe(false)

            await wrapper.get('[data-play-toggle]').trigger('click')
            expect(wrapper.get('[data-pause-toast]').attributes('data-kind')).toBe('play')
            vi.advanceTimersByTime(600)
            await nextTick()
            expect(wrapper.find('[data-pause-toast]').exists()).toBe(false)

            player.paused = false
            events.dispatchEvent(new Event('play'))
            await wrapper.get('[data-play-toggle]').trigger('click')
            expect(wrapper.get('[data-pause-toast]').attributes('data-kind')).toBe('pause')
            expect(wrapper.get('[data-pause-toast]').attributes('style') ?? '').not.toContain(
                'rotate',
            )
            vi.advanceTimersByTime(600)
            await nextTick()
            expect(wrapper.find('[data-pause-toast]').exists()).toBe(false)
        })
    })

    describe('layout before mounting', () => {
        const styleAtMount: { width: string; height: string; transform: string }[] = []
        const recordLayout = () => {
            const previous = vi.mocked(mountWatchPreview).getMockImplementation()
            vi.mocked(mountWatchPreview).mockImplementation((host, source, options) => {
                const { width, height, transform } = host.style
                styleAtMount.push({ width, height, transform })
                return previous ? previous(host, source, options) : Promise.reject(new Error())
            })
        }
        const runtimeOptions = (call: number) =>
            vi.mocked(mountWatchPreview).mock.calls[call]?.[1].runtime?.options

        beforeEach(() => {
            styleAtMount.length = 0
        })

        it('lays the element out for the target Orientation before mounting, and asks for it', async () => {
            localStorage.setItem('watchSettings', JSON.stringify({ levelOptions: { Speed: 2 } }))
            vi.mocked(mountWatchPreview).mockImplementation(() => {
                const player = fakePlayer({
                    getOptions: vi.fn(() => ({ Orientation: 2, [BREAKDOWN_OPTION]: 1, Speed: 2 })),
                })
                players.push(player)
                return Promise.resolve(player as never)
            })
            recordLayout()
            mounted()
            await flushPromises()
            resize(600, 800)
            await flushPromises()
            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expect(styleAtMount[0]).toEqual({
                width: '800px',
                height: '600px',
                transform: 'translate(-50%, -50%) rotate(90deg)',
            })
            expect(runtimeOptions(0)).toEqual({ Speed: 2, Orientation: 2 })
        })

        const hostStyle = () => {
            const { width, height, transform } =
                vi.mocked(mountWatchPreview).mock.calls.at(-1)?.[0].style ?? {}
            return { width, height, transform }
        }

        it('turns a replay back for its recorded Orientation without loading again', async () => {
            const recorded = { Orientation: 0, '#MIRROR': 0, [BREAKDOWN_OPTION]: 1 }
            vi.mocked(mountWatchPreview).mockImplementation(() => {
                const player = fakePlayer({
                    isReplay: true,
                    getOptions: vi.fn(() => ({ ...recorded })),
                    getRecordedOptions: vi.fn(() => ({ ...recorded })),
                })
                players.push(player)
                return Promise.resolve(player as never)
            })
            recordLayout()
            const wrapper = mounted(replayProps())
            await flushPromises()
            resize(600, 800)
            await flushPromises()

            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expect(styleAtMount[0]?.transform).toContain('rotate(90deg)')
            expect(runtimeOptions(0)?.Orientation).toBe(2)
            expect(hostStyle()).toEqual({
                width: '600px',
                height: '450px',
                transform: 'translate(-50%, -50%)',
            })
            expect(players[0]?.dispose).not.toHaveBeenCalled()
            expect(wrapper.get('[data-watch-root]').classes()).not.toContain('invisible')
        })

        it.each([
            [0, 800, 600, { width: '800px', height: '600px', turn: '' }],
            [0, 600, 800, { width: '600px', height: '450px', turn: '' }],
            [2, 600, 800, { width: '800px', height: '600px', turn: ' rotate(90deg)' }],
            [2, 800, 600, { width: '600px', height: '450px', turn: ' rotate(90deg)' }],
        ])(
            'keeps the canvas landscape, as minimai expects, for Orientation %i in a %ix%i area',
            async (orientation, width, height, expected) => {
                const recorded = { Orientation: orientation, [BREAKDOWN_OPTION]: 1 }
                vi.mocked(mountWatchPreview).mockImplementation(() => {
                    const player = fakePlayer({ isReplay: true, getOptions: vi.fn(() => recorded) })
                    players.push(player)
                    return Promise.resolve(player as never)
                })
                mounted(replayProps())
                await flushPromises()
                resize(width, height)
                await flushPromises()
                expect(hostStyle()).toEqual({
                    width: expected.width,
                    height: expected.height,
                    transform: `translate(-50%, -50%)${expected.turn}`,
                })
            },
        )

        it.each([
            [
                1,
                {
                    width: '800px',
                    height: '600px',
                    transform: 'translate(-50%, -50%) rotate(180deg)',
                },
            ],
            [
                3,
                {
                    width: '600px',
                    height: '450px',
                    transform: 'translate(-50%, -50%) rotate(-90deg)',
                },
            ],
        ])('turns the element for a recorded Orientation of %i', async (orientation, style) => {
            const recorded = { Orientation: orientation, [BREAKDOWN_OPTION]: 1 }
            vi.mocked(mountWatchPreview).mockImplementation(() => {
                const player = fakePlayer({ isReplay: true, getOptions: vi.fn(() => recorded) })
                players.push(player)
                return Promise.resolve(player as never)
            })
            mounted(replayProps())
            await flushPromises()
            resize(800, 600)
            await flushPromises()
            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expect(hostStyle()).toEqual(style)
        })
    })

    describe('following the area', () => {
        const host = () => {
            const container = vi.mocked(mountWatchPreview).mock.calls.at(-1)?.[0]
            if (!(container instanceof HTMLElement)) throw new Error('The player was not mounted')
            return container
        }

        // Behaves like the package: an Orientation change is refused while a re-layout runs.
        const turningPlayer = () => {
            const events = new EventTarget()
            const state = { orientation: 0 }
            const player = fakePlayer({
                currentTime: 20,
                paused: false,
                getOptions: vi.fn(() => ({
                    Orientation: state.orientation,
                    [BREAKDOWN_OPTION]: 1,
                })),
                addEventListener: events.addEventListener.bind(events),
                removeEventListener: events.removeEventListener.bind(events),
            })
            applier.mockImplementation((changes: Record<string, number>) => {
                if (changes.Orientation !== undefined) {
                    state.orientation = changes.Orientation
                    events.dispatchEvent(new Event('optionschange'))
                }
                return Promise.resolve()
            })
            vi.mocked(mountWatchPreview).mockImplementation(() => {
                players.push(player)
                return Promise.resolve(player as never)
            })
            return { player, state }
        }

        const settle = async () => {
            await flushPromises()
            await vi.advanceTimersByTimeAsync(1000)
            await flushPromises()
        }

        it("mounts with relayout and lets the player follow the area's size", async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            await startedWith()
            expect(vi.mocked(mountWatchPreview).mock.calls[0]?.[2]).toMatchObject({
                relayout: true,
            })
            expect(host().style.width).toBe('800px')
            expect(host().style.height).toBe('600px')
            expect(host().style.transform).not.toContain('scale')

            resize(800, 500)
            await settle()
            expect(host().style.width).toBe('800px')
            expect(host().style.height).toBe('500px')
            expect(host().style.transform).toBe('translate(-50%, -50%)')

            resize(300, 200)
            await settle()
            expect(host().style.width).toBe('300px')
            expect(host().style.height).toBe('200px')
            expect(host().style.transform).not.toContain('scale')
            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
        })

        it('sizes a turned player by the area with its sides swapped', async () => {
            vi.mocked(mountWatchPreview).mockImplementation(() => {
                const player = fakePlayer({
                    getOptions: vi.fn(() => ({ Orientation: 2, [BREAKDOWN_OPTION]: 1 })),
                })
                players.push(player)
                return Promise.resolve(player as never)
            })
            mounted()
            await flushPromises()
            resize(600, 800)
            await flushPromises()
            resize(600, 700)
            await flushPromises()
            expect(host().style.width).toBe('700px')
            expect(host().style.height).toBe('600px')
            expect(host().style.transform).toBe('translate(-50%, -50%) rotate(90deg)')
        })

        it('changes Orientation on a shape crossing without remounting', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            const { player } = turningPlayer()
            mounted()
            await flushPromises()
            resize(600, 800)
            await settle()
            expect(host().style.transform).toContain('rotate(90deg)')
            applier.mockClear()

            resize(800, 600)
            await settle()
            expect(host().style.width).toBe('800px')
            expect(host().style.transform).not.toContain('rotate')

            resize(600, 800)
            await settle()
            expect(host().style.width).toBe('800px')
            expect(host().style.height).toBe('600px')
            expect(host().style.transform).toContain('rotate(90deg)')

            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expect(applier.mock.calls.map(([changes]) => changes)).toEqual([
                { Orientation: 0 },
                { Orientation: 2 },
            ])
            expect(player.dispose).not.toHaveBeenCalled()
            expect(player.seek).not.toHaveBeenCalled()
        })

        it('retries the Orientation change when the player is busy re-laying out', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            const { state } = turningPlayer()
            const wrapper = await startedWith()
            const apply = applier.getMockImplementation()
            let refusals = 2
            applier.mockImplementation((changes) => {
                if (changes.Orientation !== undefined && refusals > 0) {
                    refusals -= 1
                    return Promise.reject(new Error('Engine settings are being applied'))
                }
                return apply ? apply(changes) : Promise.resolve()
            })

            resize(600, 800)
            await flushPromises()
            expect(state.orientation).toBe(0)
            await settle()

            expect(applier).toHaveBeenCalledTimes(3)
            expect(applier).toHaveBeenLastCalledWith({ Orientation: 2 })
            expect(state.orientation).toBe(2)
            expect(host().style.transform).toContain('rotate(90deg)')
            expect(wrapper.find('[data-watch-area]').exists()).toBe(true)
            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
        })

        it('never shows the loading view when the phone turns', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            turningPlayer()
            const wrapper = await startedWith()
            await flushPromises()
            const root = wrapper.get('[data-watch-root]')
            expect(wrapper.find('[data-loading]').exists()).toBe(false)

            for (const [width, height] of [
                [600, 800],
                [800, 600],
                [600, 800],
            ] as const) {
                resize(width, height)
                await flushPromises()
                expect(wrapper.find('[data-loading]').exists()).toBe(false)
                expect(root.classes()).not.toContain('invisible')
                await settle()
                expect(wrapper.find('[data-loading]').exists()).toBe(false)
                expect(root.classes()).not.toContain('invisible')
            }
            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
        })

        it('counts the letterbox as part of the picture for taps', async () => {
            const wrapper = await startedWith()
            const area = wrapper.get('[data-watch-area]').element
            expect(area).not.toBe(host())
            expect(area.contains(host())).toBe(true)
            expect(wrapper.get('[data-watch-area]').classes()).toContain('inset-0')
        })
    })

    describe('orientation', () => {
        const shapedPlayer = () => {
            const state = { orientation: 0 }
            const player = fakePlayer({
                getOptions: vi.fn(() => ({
                    Orientation: state.orientation,
                    [BREAKDOWN_OPTION]: 1,
                })),
            })
            applier.mockImplementation((changes: Record<string, number>) => {
                state.orientation = Number(changes.Orientation)
                return Promise.resolve()
            })
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
            return state
        }
        const hostStyle = () => {
            const container = vi.mocked(mountWatchPreview).mock.calls[0]?.[0]
            if (!(container instanceof HTMLElement)) throw new Error('The player was not mounted')
            return container.style
        }

        it('mounts into a tall area already turned and in portrait', async () => {
            shapedPlayer()
            mounted()
            await flushPromises()
            resize(600, 800)
            await flushPromises()
            expect(hostStyle().width).toBe('800px')
            expect(hostStyle().transform).toContain('rotate(90deg)')
            expect(applier).toHaveBeenCalledWith({ Orientation: 2 })
        })

        it('keeps a replay as recorded when the shape already matches', async () => {
            const player = fakePlayer({ isReplay: true })
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
            await startedWith(replayProps())
            await flushPromises()
            expect(applier).not.toHaveBeenCalled()
            expect(player.setOptions).not.toHaveBeenCalled()
        })

        it("turns a replay's recorded touches with its chart when it plays in another Orientation", async () => {
            const state = { orientation: 0 }
            const recorded = { Orientation: 0, '#MIRROR': 0, [BREAKDOWN_OPTION]: 1 }
            const player = fakePlayer({
                isReplay: true,
                getRecordedOptions: vi.fn(() => recorded),
                getOptions: vi.fn(() => ({ ...recorded, Orientation: state.orientation })),
            })
            applier.mockImplementation((changes: Record<string, number>) => {
                if ('Orientation' in changes) state.orientation = changes.Orientation
                return Promise.resolve()
            })
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
            mounted(replayProps())
            await flushPromises()
            resize(600, 800)
            await flushPromises()
            expect(applier).toHaveBeenCalledWith({ Orientation: 2 })
            expect(player.setTouchTransform).toHaveBeenLastCalledWith([0, 1, -1, 0, 0, 0])
        })

        it("follows a replay's options as they change, back to no transform when they match the recording", async () => {
            const state = { orientation: 0 }
            const recorded = { Orientation: 0, '#MIRROR': 0, [BREAKDOWN_OPTION]: 1 }
            const player = fakePlayer({
                isReplay: true,
                getRecordedOptions: vi.fn(() => recorded),
                getOptions: vi.fn(() => ({ ...recorded, Orientation: state.orientation })),
            })
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
            await startedWith(replayProps())
            await flushPromises()
            const changed = (orientation: number) => {
                state.orientation = orientation
                for (const [name, listener] of vi.mocked(player.addEventListener).mock.calls)
                    if (name === 'optionschange') (listener as () => void)()
            }
            changed(2)
            expect(player.setTouchTransform).toHaveBeenLastCalledWith([0, 1, -1, 0, 0, 0])
            changed(0)
            expect(player.setTouchTransform).toHaveBeenLastCalledWith(null)
        })

        it('never sets a touch transform for a level', async () => {
            const player = fakePlayer()
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
            await startedWith()
            await flushPromises()
            expect(player.setTouchTransform).not.toHaveBeenCalled()
        })

        it('turns the element at once for an Orientation that changes while it plays', async () => {
            const events = new EventTarget()
            const state = { orientation: 0 }
            vi.mocked(mountWatchPreview).mockImplementation(() => {
                const player = fakePlayer({
                    getOptions: vi.fn(() => ({
                        Orientation: state.orientation,
                        [BREAKDOWN_OPTION]: 1,
                    })),
                    addEventListener: vi.fn(events.addEventListener.bind(events)),
                    removeEventListener: vi.fn(events.removeEventListener.bind(events)),
                })
                players.push(player)
                return Promise.resolve(player as never)
            })
            const wrapper = await startedWith()
            expect(hostStyle().transform).not.toContain('rotate')

            state.orientation = 3
            events.dispatchEvent(new Event('optionschange'))
            await nextTick()

            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expect(players[0]?.dispose).not.toHaveBeenCalled()
            expect(hostStyle().width).toBe('600px')
            expect(hostStyle().height).toBe('450px')
            expect(hostStyle().transform).toContain('rotate(-90deg)')

            wrapper.unmount()
            expect(players[0]?.removeEventListener).toHaveBeenCalledWith(
                'optionschange',
                expect.any(Function),
            )
        })

        it('never turns the bar, popups or FPS readout', async () => {
            localStorage.setItem('watchSettings', JSON.stringify({ showFps: true }))
            shapedPlayer()
            const wrapper = mounted()
            await flushPromises()
            resize(600, 800)
            await flushPromises()

            const overlay = wrapper.get('[data-overlay]')
            const style = overlay.attributes('style') ?? ''
            expect(style).not.toContain('rotate')
            expect(style).not.toContain('transform')
            expect(overlay.element.contains(wrapper.get('[data-controls]').element)).toBe(true)
            expect(overlay.element.contains(wrapper.get('[data-fps]').element)).toBe(true)
            expect(wrapper.get('[data-watch-area]').element.contains(overlay.element)).toBe(false)
        })
    })

    it('mounts with the saved volumes', async () => {
        localStorage.setItem('watchSettings', JSON.stringify({ volume: { music: 0.4, sfx: 0.7 } }))
        await startedWith()
        const options = vi.mocked(mountWatchPreview).mock.calls[0]?.[2]
        expect(options).toMatchObject({ bgmVolume: 0.4, sfxVolume: 0.7 })
    })

    it('keeps taps on the picture from selecting text', async () => {
        const wrapper = await startedWith()
        expect(wrapper.get('[data-watch-area]').classes()).toContain('select-none')
    })

    it('starts playing once the player has loaded', async () => {
        await startedWith()
        await flushPromises()
        expect(players[0]?.play).toHaveBeenCalledTimes(1)
    })

    describe('before the visitor has tapped the page', () => {
        beforeEach(() => {
            Object.defineProperty(navigator, 'userActivation', {
                configurable: true,
                value: { hasBeenActive: false, isActive: false },
            })
        })

        afterEach(() => {
            Reflect.deleteProperty(navigator, 'userActivation')
        })

        it('waits paused, as the browser holds sound back until a tap', async () => {
            const wrapper = await startedWith()
            await flushPromises()
            expect(players[0]?.play).not.toHaveBeenCalled()
            expect(wrapper.find('[data-watch-area]').exists()).toBe(true)
        })
    })

    it('never waits on the first play, which the browser can hold back', async () => {
        const player = fakePlayer({ play: vi.fn(() => new Promise<void>(() => undefined)) })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
        const wrapper = await startedWith()
        await flushPromises()
        expect(player.play).toHaveBeenCalledTimes(1)

        const view = wrapper.vm as unknown as { remount: () => Promise<void> }
        await view.remount()
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(2)
    })

    it('mounts the player without its own controls', async () => {
        await startedWith()
        expect(vi.mocked(mountWatchPreview).mock.calls[0]?.[2]).toMatchObject({ controls: false })
        const source = (await import('../WatchView.vue?raw')).default
        expect(source).not.toContain('::part(controls)')
    })

    it('does not mount while the area has no size', async () => {
        mounted()
        resize(0, 0)
        await flushPromises()
        expect(mountWatchPreview).not.toHaveBeenCalled()
    })

    it('disposes the player when the page unmounts', async () => {
        const wrapper = await startedWith()
        await flushPromises()
        wrapper.unmount()
        expect(players[0]?.dispose).toHaveBeenCalledTimes(1)
    })

    it('disposes a player that finishes loading after the page has gone', async () => {
        let finish: (player: never) => void = () => undefined
        vi.mocked(mountWatchPreview).mockImplementation(
            () => new Promise((resolve) => (finish = resolve)),
        )
        const wrapper = await startedWith()
        await flushPromises()
        wrapper.unmount()

        const late = fakePlayer()
        finish(late as never)
        await flushPromises()

        expect(late.dispose).toHaveBeenCalledTimes(1)
        expect(applier).not.toHaveBeenCalled()
    })

    it('disposes the old player before starting the next when the route changes', async () => {
        const wrapper = await startedWith()
        await flushPromises()

        await wrapper.setProps(levelProps('level-two') as never)
        await flushPromises()

        expect(mountWatchPreview).toHaveBeenCalledTimes(2)
        expect(players[0]?.dispose).toHaveBeenCalledTimes(1)
        const disposed = players[0]?.dispose.mock.invocationCallOrder[0] ?? Infinity
        const started = vi.mocked(mountWatchPreview).mock.invocationCallOrder[1] ?? 0
        expect(disposed).toBeLessThan(started)
        expect(lastSource()).toMatchObject({ level: 'level-two-data' })
    })

    it('starts no second player while one is loading', async () => {
        vi.mocked(mountWatchPreview).mockImplementation(() => new Promise(() => undefined))
        await startedWith()
        await flushPromises()
        resize(900, 700)
        resize(1000, 800)
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(1)
    })

    it('applies only saved values that differ from what is playing', async () => {
        const matching = fakePlayer({
            isReplay: true,
            getOptions: () => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 }),
            getRecordedOptions: () => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 }),
        })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(matching as never)
        await startedWith(replayProps())
        await flushPromises()
        expect(applier).not.toHaveBeenCalled()
        expect(matching.setOptions).not.toHaveBeenCalled()
        expect(matching.setOverrideReplayOptions).not.toHaveBeenCalled()
    })

    it('applies the area-shaped orientation that differs from the replay', async () => {
        const landscape = fakePlayer({
            isReplay: true,
            getOptions: () => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 }),
            getRecordedOptions: () => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 }),
        })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(landscape as never)
        const wrapper = mounted(replayProps())
        await flushPromises()
        resize(600, 800)
        await flushPromises()
        expect(applier).toHaveBeenCalledTimes(1)
        expect(applier).toHaveBeenCalledWith({ Orientation: 2 })
        wrapper.unmount()
    })

    it('applies a differing saved breakdown', async () => {
        localStorage.setItem(
            'watchSettings',
            JSON.stringify({ breakdown: { enabled: true, opacity: 0.5 } }),
        )
        await startedWith()
        await flushPromises()
        expect(applier).toHaveBeenCalledWith({ [BREAKDOWN_OPTION]: 0.5 })
    })

    it("applies a level watch's saved options", async () => {
        localStorage.setItem('watchSettings', JSON.stringify({ levelOptions: { Speed: 2 } }))
        await startedWith()
        await flushPromises()
        expect(applier).toHaveBeenCalledWith({ Speed: 2 })
    })

    it('never applies the saved level options to a replay', async () => {
        localStorage.setItem('watchSettings', JSON.stringify({ levelOptions: { Speed: 2 } }))
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(fakePlayer({ isReplay: true }) as never)
        await startedWith(replayProps())
        await flushPromises()
        expect(applier).not.toHaveBeenCalled()
    })

    it('mounts with the saved resources', async () => {
        localStorage.setItem('watchSettings', JSON.stringify({ resources: { skin: 'skin-two' } }))
        vi.mocked(fetchResources).mockResolvedValue({
            skin: [
                { name: 'skin-two', data: file('skin-two-data'), texture: file('skin-two-tex') },
            ],
            effect: [],
            particle: [],
        } as never)
        await startedWith()
        await flushPromises()
        expect(lastSource()).toMatchObject({
            skin: { data: 'skin-two-data', texture: 'skin-two-tex' },
        })
    })

    it("doesn't fetch the resource lists when every saved resource is null", async () => {
        await startedWith()
        await flushPromises()
        expect(fetchResources).not.toHaveBeenCalled()
    })

    it("shows the error state when the item can't make a player", async () => {
        const broken = { ...levelProps(), data: { item: { ...levelItem(), data: null } } }
        const wrapper = await startedWith(broken)
        await flushPromises()

        expect(wrapper.text()).toContain('Failed to create the player for "Test Level".')
        expect(wrapper.find('.item-link').exists()).toBe(false)
        expect(mountWatchPreview).not.toHaveBeenCalled()
        expect(wrapper.find('[data-watch-area]').exists()).toBe(false)
    })

    it('shows the item card, the current file and its progress while loading, then Preparing', async () => {
        realWrap = true
        const body = (chunks: number[]) =>
            new ReadableStream<Uint8Array>({
                start(controller) {
                    for (const size of chunks) controller.enqueue(new Uint8Array(size))
                    controller.close()
                },
            })
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(body([5, 5]), { headers: { 'Content-Length': '10' } }),
                ),
            ),
        )
        let report: (value: number) => void = () => undefined
        let finish: (player: never) => void = () => undefined
        vi.mocked(mountWatchPreview).mockImplementation(async (_host, source, options) => {
            report = options?.onProgress ?? report
            await (source.level as () => Promise<unknown>)()
            return new Promise((resolve) => {
                finish = resolve
            })
        })

        const wrapper = await startedWith()
        await flushPromises()

        expect(wrapper.find('[data-loading]').exists()).toBe(true)
        expect(wrapper.find('[data-watch-root]').classes()).toContain('invisible')
        expect(wrapper.find('[data-watch-root]').classes()).toContain('pointer-events-none')
        expect(wrapper.findComponent({ name: 'ItemHeader' }).props('item')).toMatchObject({
            name: 'level-one',
        })
        expect(wrapper.findComponent({ name: 'ItemThumbnail' }).props('fullSize')).toBe(true)
        expect(wrapper.find('[data-loading-line]').text()).toBe('Loading level data...')

        report(0.5)
        await nextTick()
        expect(wrapper.find('[data-loading-line]').text()).toBe('Preparing...')
        expect(wrapper.find('[data-loading-fill]').attributes('style')).toContain('width: 50%')

        const player = fakePlayer()
        players.push(player)
        finish(player as never)
        await flushPromises()
        expect(wrapper.find('[data-loading]').exists()).toBe(false)
        expect(wrapper.find('[data-watch-root]').classes()).not.toContain('invisible')

        vi.mocked(mountWatchPreview).mockImplementation(() => new Promise(() => undefined))
        void (wrapper.vm as unknown as { remount: () => Promise<void> }).remount()
        await flushPromises()
        expect(wrapper.find('[data-loading]').exists()).toBe(true)
        expect(wrapper.find('[data-watch-root]').classes()).toContain('invisible')
    })

    it("fails like any load when a file can't be fetched", async () => {
        realWrap = true
        const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
            Promise.resolve(new Response('', { status: 404 })),
        )
        vi.stubGlobal('fetch', fetchMock)
        let caught: unknown
        vi.mocked(mountWatchPreview).mockImplementation(async (_host, source) => {
            await (source.level as () => Promise<unknown>)().catch((error: unknown) => {
                caught = error
                throw error
            })
            return fakePlayer() as never
        })
        const wrapper = await startedWith()
        await flushPromises()
        expect(fetchMock).toHaveBeenCalledWith('level-one-data', expect.anything())
        expect(caught).toBeInstanceOf(Error)
        expect((caught as Error).message).toMatch(/level-one-data.*404/)
        expect(wrapper.text()).toContain('Failed to load level data of "Test Level".')
        expect(wrapper.find('[data-loading]').exists()).toBe(false)
    })

    it('names the file still downloading while the player reports progress', async () => {
        realWrap = true
        const pending: ReadableStreamDefaultController<Uint8Array>[] = []
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                if (url !== 'level-one-data')
                    return Promise.resolve(new Response(new Uint8Array(4)))
                const body = new ReadableStream<Uint8Array>({
                    start: (controller) => void pending.push(controller),
                })
                return Promise.resolve(new Response(body, { headers: { 'Content-Length': '8' } }))
            }),
        )
        let report: (value: number) => void = () => undefined
        let level: Promise<unknown> = Promise.resolve()
        vi.mocked(mountWatchPreview).mockImplementation(async (_host, source, options) => {
            report = options?.onProgress ?? report
            level = (source.level as () => Promise<unknown>)()
            await (source.watch as () => Promise<unknown>)()
            return new Promise(() => undefined)
        })
        const wrapper = await startedWith()
        await flushPromises()
        const line = () => wrapper.get('[data-loading-line]').text()
        const width = () => wrapper.get('[data-loading-fill]').attributes('style')

        pending[0]?.enqueue(new Uint8Array(2))
        await flushPromises()
        report(0.6)
        await nextTick()
        expect(line()).toBe('Loading level data...')
        expect(width()).toContain('width: 25%')

        pending[0]?.enqueue(new Uint8Array(6))
        pending[0]?.close()
        await level
        await flushPromises()
        expect(line()).toBe('Preparing...')
        expect(width()).toContain('width: 60%')
    })

    it('keeps the player hidden until its saved options are applied', async () => {
        localStorage.setItem(
            'watchSettings',
            JSON.stringify({ breakdown: { enabled: true, opacity: 0.5 } }),
        )
        let release: () => void = () => undefined
        applier.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)))
        const wrapper = await startedWith()
        await flushPromises()
        expect(applier).toHaveBeenCalledTimes(1)
        expect(wrapper.get('[data-watch-root]').classes()).toContain('invisible')
        expect(wrapper.find('[data-loading]').exists()).toBe(true)

        release()
        await flushPromises()
        expect(wrapper.get('[data-watch-root]').classes()).not.toContain('invisible')
        expect(wrapper.find('[data-loading]').exists()).toBe(false)
    })

    it('keeps a remounted player hidden until it is back where it was', async () => {
        const first = fakePlayer({ currentTime: 12, paused: false })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(first as never)
        const wrapper = await startedWith()
        await flushPromises()

        let release: () => void = () => undefined
        const second = fakePlayer({
            seek: vi.fn(() => new Promise<void>((resolve) => (release = resolve))),
        })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(second as never)
        const done = (wrapper.vm as unknown as { remount: () => Promise<void> }).remount()
        await flushPromises()
        expect(second.seek).toHaveBeenCalledWith(12)
        expect(wrapper.get('[data-watch-root]').classes()).toContain('invisible')
        expect(second.play).not.toHaveBeenCalled()

        release()
        await done
        await flushPromises()
        expect(wrapper.get('[data-watch-root]').classes()).not.toContain('invisible')
        expect(second.play).toHaveBeenCalledTimes(1)
    })

    it('aborts the downloads of a load it leaves behind', async () => {
        realWrap = true
        const signals: (AbortSignal | undefined)[] = []
        vi.stubGlobal(
            'fetch',
            vi.fn((_url: string, init?: RequestInit) => {
                signals.push(init?.signal ?? undefined)
                return new Promise(() => undefined)
            }),
        )
        const finishes: ((player: never) => void)[] = []
        vi.mocked(mountWatchPreview).mockImplementation((_host, source) => {
            void (source.level as () => Promise<unknown>)().catch(() => undefined)
            return new Promise((resolve) => finishes.push(resolve))
        })
        const wrapper = await startedWith()
        await flushPromises()
        expect(signals).toHaveLength(1)
        expect(signals[0]?.aborted).toBe(false)

        await wrapper.setProps(levelProps('level-two') as never)
        await flushPromises()
        expect(signals).toHaveLength(2)
        expect(signals[0]?.aborted).toBe(true)
        expect(signals[1]?.aborted).toBe(false)

        const late = fakePlayer()
        finishes[0]?.(late as never)
        await flushPromises()
        expect(late.dispose).toHaveBeenCalledTimes(1)
        expect(wrapper.find('[data-loading]').exists()).toBe(true)
        expect(wrapper.get('[data-watch-root]').classes()).toContain('invisible')

        wrapper.unmount()
        expect(signals[1]?.aborted).toBe(true)
    })

    it('shows the error state when the mount rejects', async () => {
        vi.mocked(mountWatchPreview).mockRejectedValue(new Error('no'))
        const wrapper = await startedWith(replayProps())
        await flushPromises()
        expect(wrapper.text()).toContain('Failed to create the player for "Test Replay".')
        expect(wrapper.find('.item-link').exists()).toBe(false)
        expect(wrapper.find('[data-watch-area]').exists()).toBe(false)
    })

    it("says the player couldn't be created when the player refuses", async () => {
        vi.mocked(mountWatchPreview).mockRejectedValue(new Error('no'))
        const wrapper = await startedWith()
        await flushPromises()
        expect(wrapper.text()).toContain('Failed to create the player for "Test Level".')
        expect(wrapper.text()).not.toContain('Failed to load')
    })

    it('shows no link in the error state', async () => {
        vi.mocked(mountWatchPreview).mockRejectedValue(new Error('no'))
        const wrapper = await startedWith(replayProps())
        await flushPromises()
        expect(wrapper.text()).toContain('Failed to create the player')
        expect(wrapper.find('.item-link').exists()).toBe(false)
        expect(wrapper.find('a').exists()).toBe(false)
    })

    it('names the file that failed to load, and the item', async () => {
        realWrap = true
        vi.stubGlobal(
            'fetch',
            vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
                Promise.resolve(new Response('', { status: 404 })),
            ),
        )
        vi.mocked(mountWatchPreview).mockImplementation(async (_host, source) => {
            await (source.skin as { texture: () => Promise<unknown> }).texture()
            return fakePlayer() as never
        })
        const props = levelProps()
        const wrapper = await startedWith({
            ...props,
            data: {
                item: {
                    ...props.data.item,
                    engine: {
                        ...props.data.item.engine,
                        skin: { data: file('skin-data'), texture: file('skin-tex') },
                    },
                },
            },
        })
        await flushPromises()
        expect(wrapper.text()).toContain('Failed to load skin texture of "Test Level".')
        expect(wrapper.text()).not.toContain('Failed to create the player')
        expect(wrapper.find('a').exists()).toBe(false)
    })

    it('shows the frame rate while Show FPS is on', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
        localStorage.setItem('watchSettings', JSON.stringify({ showFps: true }))
        const player = fakePlayer({ frameRate: 58 })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
        const wrapper = await startedWith()
        await flushPromises()
        expect(wrapper.find('[data-fps]').text()).toContain('58')

        player.frameRate = 30
        vi.advanceTimersByTime(500)
        await flushPromises()
        expect(wrapper.find('[data-fps]').text()).toContain('30')
    })

    it('shows no frame rate while Show FPS is off', async () => {
        const wrapper = await startedWith()
        await flushPromises()
        expect(wrapper.find('[data-fps]').exists()).toBe(false)
    })

    it('survives a settings save that fails', async () => {
        const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('full')
        })
        try {
            const wrapper = await startedWith()
            await flushPromises()
            const context = wrapper.vm as unknown as {
                settings: { showFps: boolean }
            }
            context.settings.showFps = true
            await flushPromises()
            expect(wrapper.find('[data-watch-area]').exists()).toBe(true)
        } finally {
            spy.mockRestore()
        }
    })

    it('remounts where it was, with the same options', async () => {
        const first = fakePlayer({
            currentTime: 12,
            paused: false,
            getWatchOptions: () => ({ Speed: 2 }),
        })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(first as never)
        const wrapper = await startedWith()
        await flushPromises()

        const second = fakePlayer()
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(second as never)
        await (wrapper.vm as unknown as { remount: () => Promise<void> }).remount()

        expect(first.dispose).toHaveBeenCalledTimes(1)
        expect(second.seek).toHaveBeenCalledWith(12)
        expect(applier).toHaveBeenLastCalledWith({ Speed: 2 })
        expect(second.play).toHaveBeenCalledTimes(1)
    })

    it('remounts a replay on its recorded options without overriding them', async () => {
        const first = fakePlayer({ isReplay: true, currentTime: 3, getWatchOptions: () => ({}) })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(first as never)
        const wrapper = await startedWith(replayProps())
        await flushPromises()

        const second = fakePlayer({ isReplay: true })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(second as never)
        applier.mockClear()
        await (wrapper.vm as unknown as { remount: () => Promise<void> }).remount()

        expect(applier).not.toHaveBeenCalled()
        expect(second.seek).toHaveBeenCalledWith(3)
        expect(second.setOptions).not.toHaveBeenCalled()
        expect(second.setOverrideReplayOptions).not.toHaveBeenCalled()
        expect(second.play).not.toHaveBeenCalled()
    })

    it('remounts an overriding replay on the viewer options again', async () => {
        const first = fakePlayer({
            isReplay: true,
            overrideReplayOptions: true,
            getWatchOptions: () => ({ Speed: 1 }),
        })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(first as never)
        const wrapper = await startedWith(replayProps())
        await flushPromises()

        const second = fakePlayer({ isReplay: true })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(second as never)
        applier.mockClear()
        await (wrapper.vm as unknown as { remount: () => Promise<void> }).remount()

        expect(applier).toHaveBeenCalledExactlyOnceWith({ Speed: 1, Orientation: 0 })
    })

    it('remounts at the same moment and keeps playing', async () => {
        const first = fakePlayer({
            currentTime: 12,
            paused: false,
            getWatchOptions: () => ({ Speed: 2 }),
        })
        first.pause.mockImplementation(() => (first.paused = true))
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(first as never)
        const wrapper = await startedWith()
        await flushPromises()

        const second = fakePlayer()
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(second as never)
        await keepingPicture(wrapper)
        await flushPromises()

        expect(second.seek).toHaveBeenCalledWith(12)
        expect(applier).toHaveBeenLastCalledWith({ Speed: 2 })
        expect(first.dispose).toHaveBeenCalledTimes(1)
        expect(second.play).toHaveBeenCalledTimes(1)
        expect(first.dispose.mock.invocationCallOrder[0]).toBeLessThan(
            second.play.mock.invocationCallOrder[0] ?? 0,
        )
        expect(second.dispose).not.toHaveBeenCalled()
        wrapper.unmount()

        const replay = fakePlayer({
            isReplay: true,
            overrideReplayOptions: true,
            currentTime: 4,
            getWatchOptions: () => ({ Speed: 1 }),
        })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(replay as never)
        const replayWrapper = await startedWith(replayProps())
        await flushPromises()

        const next = fakePlayer({ isReplay: true })
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(next as never)
        applier.mockClear()
        await keepingPicture(replayWrapper)
        await flushPromises()

        expect(next.seek).toHaveBeenCalledWith(4)
        expect(applier).toHaveBeenCalledExactlyOnceWith({ Speed: 1, Orientation: 0 })
        expect(replay.dispose).toHaveBeenCalledTimes(1)
        expect(next.play).not.toHaveBeenCalled()
    })

    it('keeps the old picture with a spinner while the new resources load, then swaps', async () => {
        realWrap = true
        const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
            Promise.resolve(new Response(new Uint8Array(4))),
        )
        vi.stubGlobal('fetch', fetchMock)
        vi.mocked(fetchResources).mockResolvedValue({
            skin: [
                { name: 'skin-two', data: file('skin-two-data'), texture: file('skin-two-tex') },
            ],
            effect: [],
            particle: [],
        } as never)
        let finish: () => void = () => undefined
        vi.mocked(mountWatchPreview).mockImplementation(async (_host, source) => {
            const skin = source.skin as
                Record<'data' | 'texture', () => Promise<unknown>> | undefined
            for (const part of [source.level, source.watch, source.configuration])
                await (part as () => Promise<unknown>)()
            if (skin) for (const part of [skin.data, skin.texture]) await part()
            const player = fakePlayer(
                players.length === 0 ? { currentTime: 12, paused: false } : {},
            )
            player.pause.mockImplementation(() => (player.paused = true))
            players.push(player)
            if (players.length === 1) return player as never
            return new Promise(
                (resolve) =>
                    (finish = () => {
                        resolve(player as never)
                    }),
            )
        })
        const wrapper = await startedWith()
        await flushPromises()
        const first = players[0]
        if (!first) throw new Error('The player was not mounted')

        const view = wrapper.vm as unknown as { settings: { resources: { skin: string | null } } }
        view.settings.resources.skin = 'skin-two'
        const done = keepingPicture(wrapper)
        await flushPromises()

        expect(mountWatchPreview).toHaveBeenCalledTimes(2)
        expect(first.pause).toHaveBeenCalled()
        expect(first.dispose).not.toHaveBeenCalled()
        expect(wrapper.find('[data-loading]').exists()).toBe(false)
        expect(wrapper.get('[data-watch-root]').classes()).not.toContain('invisible')
        expect(wrapper.find('[data-swap-spinner]').exists()).toBe(true)
        const [oldHost, newHost] = vi.mocked(mountWatchPreview).mock.calls.map(([host]) => host)
        expect(newHost).not.toBe(oldHost)
        expect(oldHost?.classList.contains('invisible')).toBe(false)
        expect(newHost?.classList.contains('invisible')).toBe(true)
        expect(fetchMock.mock.calls.map(([url]) => url).slice(3)).toEqual([
            'skin-two-data',
            'skin-two-tex',
        ])

        finish()
        await done
        await flushPromises()
        const second = players[1]
        expect(second?.seek).toHaveBeenCalledWith(12)
        expect(first.dispose).toHaveBeenCalledTimes(1)
        expect(second?.play).toHaveBeenCalledTimes(1)
        expect(second?.dispose).not.toHaveBeenCalled()
        expect(wrapper.find('[data-swap-spinner]').exists()).toBe(false)
        expect(oldHost?.classList.contains('invisible')).toBe(true)
        expect(newHost?.classList.contains('invisible')).toBe(false)
        expect(wrapper.find('[data-loading]').exists()).toBe(false)
    })

    it('takes over from where the viewer moved the old picture while the new one loaded', async () => {
        const first = fakePlayer({ currentTime: 12, paused: false })
        first.pause.mockImplementation(() => (first.paused = true))
        vi.mocked(mountWatchPreview).mockResolvedValueOnce(first as never)
        const wrapper = await startedWith()
        await flushPromises()

        let finish: () => void = () => undefined
        const second = fakePlayer()
        vi.mocked(mountWatchPreview).mockImplementationOnce(
            () =>
                new Promise(
                    (resolve) =>
                        (finish = () => {
                            resolve(second as never)
                        }),
                ),
        )
        const done = keepingPicture(wrapper)
        await flushPromises()
        first.currentTime = 30
        finish()
        await done

        expect(second.seek).toHaveBeenNthCalledWith(1, 12)
        expect(second.seek).toHaveBeenLastCalledWith(30)
        expect(second.play).not.toHaveBeenCalled()
        expect(first.dispose).toHaveBeenCalledTimes(1)
    })

    describe('restoring a replay that played on the viewer options', () => {
        // Behaves like the package: a replay plays its recorded options until overridden, and then
        // the viewer's options at the recorded speed, which it refuses to change.
        const replayLikePackage = (recorded: Record<string, number>, orientation: number) => {
            const state = {
                user: {
                    Orientation: orientation,
                    '#MIRROR': 0,
                    [BREAKDOWN_OPTION]: 1,
                    '#SPEED': 1,
                },
                override: false,
            }
            const playing = (): Record<string, number> => {
                if (!state.override) return { ...recorded }
                const values: Record<string, number> = { ...state.user }
                if (recorded['#SPEED'] !== undefined) values['#SPEED'] = recorded['#SPEED']
                return values
            }
            const player = fakePlayer({
                isReplay: true,
                currentTime: 7,
                engineOptions: Object.keys(state.user).map((name) => ({ name })),
                getOptions: vi.fn(playing),
                getWatchOptions: vi.fn(() => ({ ...state.user })),
                getRecordedOptions: vi.fn(() => ({ ...recorded })),
                setOptions: vi.fn((options: Record<string, number>) => {
                    const speed = options['#SPEED']
                    if (speed !== undefined && speed !== playing()['#SPEED'])
                        return Promise.reject(new Error('A replay plays at its recorded speed'))
                    const rest = Object.entries(options).filter(([name]) => name !== '#SPEED')
                    state.user = { ...state.user, ...Object.fromEntries(rest) }
                    return Promise.resolve()
                }),
                setOverrideReplayOptions: vi.fn((enabled: boolean) => {
                    state.override = enabled
                    return Promise.resolve()
                }),
            })
            Object.defineProperty(player, 'overrideReplayOptions', { get: () => state.override })
            return player
        }

        const overriding = async (recorded: Record<string, number>) => {
            const actual = await vi.importActual<typeof import('../options')>('../options')
            vi.mocked(createOptionApplier).mockImplementation(actual.createOptionApplier)
            vi.mocked(mountWatchPreview).mockImplementation((_host, source) => {
                const player = replayLikePackage(
                    recorded,
                    source.runtime?.options?.Orientation ?? 0,
                )
                players.push(player)
                return Promise.resolve(player as never)
            })
            const wrapper = await startedWith(replayProps())
            await flushPromises()
            const view = wrapper.vm as unknown as {
                applyOptions: (changes: Record<string, number>) => Promise<void>
                remount: () => Promise<void>
            }
            await view.applyOptions({ [BREAKDOWN_OPTION]: 0.5 })
            expect(players[0]?.overrideReplayOptions).toBe(true)
            return { wrapper, view }
        }

        it("keeps an overriding replay's touches on its notes when the phone turns", async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            const { wrapper } = await overriding({
                Orientation: 0,
                '#MIRROR': 0,
                [BREAKDOWN_OPTION]: 1,
            })

            resize(600, 800)
            await flushPromises()
            vi.advanceTimersByTime(400)
            await flushPromises()

            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            const player = players[0]
            for (const [options] of (player?.setOptions.mock.calls ?? []) as unknown as [object][])
                expect(options).not.toHaveProperty('#SPEED')
            expect(player?.getOptions()).toMatchObject({
                Orientation: 2,
                '#MIRROR': 0,
                [BREAKDOWN_OPTION]: 0.5,
            })
            expect(player?.setTouchTransform).toHaveBeenLastCalledWith([0, 1, -1, 0, 0, 0])
            expect(player?.dispose).not.toHaveBeenCalled()
            expect(wrapper.find('[data-watch-area]').exists()).toBe(true)
        })

        it('never sends the speed when restoring a replay after a remount', async () => {
            const { wrapper, view } = await overriding({
                Orientation: 0,
                '#MIRROR': 0,
                [BREAKDOWN_OPTION]: 1,
                '#SPEED': 1.2,
            })

            await view.remount()
            await flushPromises()

            const second = players[1]
            expect(mountWatchPreview).toHaveBeenCalledTimes(2)
            const calls = (second?.setOptions.mock.calls ?? []) as unknown as [object][]
            expect(calls.length).toBeGreaterThan(0)
            for (const [options] of calls) expect(options).not.toHaveProperty('#SPEED')
            expect(second?.getOptions()).toMatchObject({ [BREAKDOWN_OPTION]: 0.5, '#SPEED': 1.2 })
            expect(wrapper.text()).not.toContain('Failed to create the player')
            expect(wrapper.find('[data-watch-area]').exists()).toBe(true)
        })

        const settle = async () => {
            await flushPromises()
            vi.advanceTimersByTime(400)
            await flushPromises()
        }

        const roundTrip = async () => {
            resize(800, 600)
            await settle()
            resize(600, 800)
            await settle()
        }

        const expectTallPlayer = () => {
            const last = players.at(-1)
            expect(last?.getOptions()).toMatchObject({ Orientation: 2, '#MIRROR': 0 })
            expect(last?.setTouchTransform).toHaveBeenLastCalledWith([0, 1, -1, 0, 0, 0])
            const host = vi.mocked(mountWatchPreview).mock.calls.at(-1)?.[0]
            expect(host?.style.transform).toContain('rotate(90deg)')
        }

        it("asks for the area's Orientation on each turn after a replay played as recorded", async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            const actual = await vi.importActual<typeof import('../options')>('../options')
            vi.mocked(createOptionApplier).mockImplementation(actual.createOptionApplier)
            vi.mocked(mountWatchPreview).mockImplementation((_host, source) => {
                const player = replayLikePackage(
                    { Orientation: 0, '#MIRROR': 0, [BREAKDOWN_OPTION]: 1 },
                    source.runtime?.options?.Orientation ?? 0,
                )
                players.push(player)
                return Promise.resolve(player as never)
            })
            mounted(replayProps())
            await flushPromises()
            resize(600, 800)
            await settle()
            expect(players[0]?.overrideReplayOptions).toBe(true)
            expectTallPlayer()

            await roundTrip()

            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expectTallPlayer()
        })

        it("keeps a replay's Orientation request across a round trip of shapes", async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            await overriding({ Orientation: 0, '#MIRROR': 0, [BREAKDOWN_OPTION]: 1 })
            resize(600, 800)
            await settle()
            expectTallPlayer()

            await roundTrip()

            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expectTallPlayer()
            expect(players.at(-1)?.getOptions()).toMatchObject({ [BREAKDOWN_OPTION]: 0.5 })
            expect(players.at(-1)?.overrideReplayOptions).toBe(true)
        })
    })

    describe('fullscreen', () => {
        let element: Element | null = null

        beforeEach(() => {
            element = null
            Object.defineProperty(document, 'fullscreenElement', {
                configurable: true,
                get: () => element,
            })
        })

        afterEach(() => {
            Reflect.deleteProperty(document, 'fullscreenElement')
        })

        it('follows the area while fullscreen without reloading', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
            const wrapper = await startedWith()
            const root = wrapper.get('[data-watch-root]')
            element = root.element
            document.dispatchEvent(new Event('fullscreenchange'))
            resize(2000, 1500)
            await flushPromises()
            vi.advanceTimersByTime(1000)
            await flushPromises()

            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expect(root.classes()).not.toContain('invisible')
            const host = vi.mocked(mountWatchPreview).mock.calls[0]?.[0]
            expect(host?.style.width).toBe('2000px')
            expect(host?.style.height).toBe('1500px')
            expect(host?.style.transform).not.toContain('scale')

            element = null
            document.dispatchEvent(new Event('fullscreenchange'))
            resize(800, 600)
            await flushPromises()
            vi.advanceTimersByTime(1000)
            await flushPromises()
            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
            expect(host?.style.width).toBe('800px')
        })
    })

    describe('kept alive', () => {
        const keptAlive = (first: object = levelProps()) => {
            const shown = ref<'first' | 'second' | 'other'>('first')
            const second = levelProps('level-two')
            const Host = defineComponent({
                setup: () => () =>
                    h(KeepAlive, null, () =>
                        shown.value === 'other'
                            ? h('div', { key: 'other' }, 'elsewhere')
                            : h(WatchView as Component, {
                                  key: shown.value,
                                  ...(shown.value === 'first' ? first : second),
                              }),
                    ),
            })
            const wrapper = mount(Host, { attachTo: document.body })
            return { wrapper, shown }
        }

        const timers = () => {
            const set = vi.spyOn(globalThis, 'setInterval')
            const clear = vi.spyOn(globalThis, 'clearInterval')
            return { set, clear }
        }

        it('stops the player when the page is left but kept alive', async () => {
            localStorage.setItem('watchSettings', JSON.stringify({ showFps: true }))
            const { set, clear } = timers()
            const { shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()
            expect(players).toHaveLength(1)
            const started = set.mock.results.length

            shown.value = 'other'
            await flushPromises()

            expect(players[0]?.dispose).toHaveBeenCalledTimes(1)
            expect(started).toBeGreaterThan(0)
            expect(clear).toHaveBeenCalled()
        })

        it('starts a fresh player when a kept-alive page comes back', async () => {
            const { shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()

            shown.value = 'other'
            await flushPromises()
            shown.value = 'first'
            await flushPromises()
            resize()
            await flushPromises()

            expect(mountWatchPreview).toHaveBeenCalledTimes(2)
            expect(players[0]?.dispose).toHaveBeenCalledTimes(1)
            expect(players[1]?.dispose).not.toHaveBeenCalled()
        })

        it('starts straight away when the area already has a size on return', async () => {
            const { shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()
            shown.value = 'other'
            await flushPromises()

            const size = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
            const height = vi
                .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
                .mockReturnValue(600)
            shown.value = 'first'
            await flushPromises()
            size.mockRestore()
            height.mockRestore()

            expect(mountWatchPreview).toHaveBeenCalledTimes(2)
        })

        it('does not start a second player on the first activation', async () => {
            keptAlive()
            await flushPromises()
            resize()
            await flushPromises()
            expect(mountWatchPreview).toHaveBeenCalledTimes(1)
        })

        it('runs one player at a time across two kept-alive watch pages', async () => {
            const { shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()

            shown.value = 'second'
            await flushPromises()
            resize()
            await flushPromises()

            expect(players).toHaveLength(2)
            expect(players[0]?.dispose).toHaveBeenCalledTimes(1)
            expect(players[1]?.dispose).not.toHaveBeenCalled()
            const disposed = players[0]?.dispose.mock.invocationCallOrder[0] ?? Infinity
            const started = vi.mocked(mountWatchPreview).mock.invocationCallOrder[1] ?? 0
            expect(disposed).toBeLessThan(started)
        })

        it('disposes a player that finishes loading after the page was left', async () => {
            let finish: (player: never) => void = () => undefined
            vi.mocked(mountWatchPreview).mockImplementation(
                () => new Promise((resolve) => (finish = resolve)),
            )
            const { shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()
            shown.value = 'other'
            await flushPromises()

            const late = fakePlayer()
            finish(late as never)
            await flushPromises()

            expect(late.dispose).toHaveBeenCalledTimes(1)
            expect(applier).not.toHaveBeenCalled()
        })

        it('aborts the downloads when the page is left during a load', async () => {
            realWrap = true
            const signals: (AbortSignal | undefined)[] = []
            vi.stubGlobal(
                'fetch',
                vi.fn((_url: string, init?: RequestInit) => {
                    signals.push(init?.signal ?? undefined)
                    return new Promise(() => undefined)
                }),
            )
            vi.mocked(mountWatchPreview).mockImplementation((_host, source) => {
                void (source.level as () => Promise<unknown>)().catch(() => undefined)
                return new Promise(() => undefined)
            })
            const { shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()
            expect(signals[0]?.aborted).toBe(false)

            shown.value = 'other'
            await flushPromises()
            expect(signals[0]?.aborted).toBe(true)
        })

        it('lets go of the strip when the page is left under the pointer', async () => {
            const { wrapper, shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()
            await wrapper.get('[data-top-strip]').trigger('pointerenter', { pointerType: 'mouse' })
            expect(wrapper.findComponent({ name: 'ControlsBar' }).props('keep')).toBe(true)

            shown.value = 'other'
            await flushPromises()
            shown.value = 'first'
            await flushPromises()
            resize()
            await flushPromises()
            expect(wrapper.findComponent({ name: 'ControlsBar' }).props('keep')).toBe(false)
        })

        it('lets go of the strip when the pointer is cancelled', async () => {
            const wrapper = await startedWith()
            await flushPromises()
            const strip = wrapper.get('[data-top-strip]')
            await strip.trigger('pointerenter', { pointerType: 'mouse' })
            expect(wrapper.findComponent({ name: 'ControlsBar' }).props('keep')).toBe(true)
            await strip.trigger('pointercancel')
            expect(wrapper.findComponent({ name: 'ControlsBar' }).props('keep')).toBe(false)
        })

        describe('after a failed load', () => {
            const fullscreen: { element: Element | null } = { element: null }

            beforeEach(() => {
                fullscreen.element = null
                Object.defineProperty(document, 'fullscreenEnabled', {
                    value: true,
                    configurable: true,
                })
                Object.defineProperty(document, 'fullscreenElement', {
                    get: () => fullscreen.element,
                    configurable: true,
                })
            })

            afterEach(() => {
                for (const name of ['fullscreenEnabled', 'fullscreenElement'])
                    Reflect.deleteProperty(document, name)
            })

            it('keeps every control working on each return', async () => {
                vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
                const targets: EventTarget[] = []
                vi.mocked(mountWatchPreview).mockImplementation(() => {
                    const events = new EventTarget()
                    const player = fakePlayer({
                        paused: false,
                        currentTime: 30,
                        addEventListener: events.addEventListener.bind(events),
                        removeEventListener: events.removeEventListener.bind(events),
                    })
                    players.push(player)
                    targets.push(events)
                    return Promise.resolve(player as never)
                })
                vi.mocked(mountWatchPreview).mockRejectedValueOnce(new Error('offline'))
                const { wrapper, shown } = keptAlive()
                await flushPromises()
                resize()
                await flushPromises()
                expect(wrapper.text()).toContain('Failed to create the player for "Test Level".')

                const visit = async () => {
                    shown.value = 'other'
                    await flushPromises()
                    shown.value = 'first'
                    await flushPromises()
                    resize()
                    await flushPromises()
                }

                const works = async () => {
                    const player = players.at(-1)
                    const events = targets.at(-1)
                    if (!player || !events) throw new Error('No player was mounted')
                    const root = wrapper.get('[data-watch-root]').element
                    const area = wrapper.get('[data-watch-area]').element as HTMLElement
                    area.getBoundingClientRect = () => ({ left: 0, width: 1000 }) as DOMRect
                    const controls = () => wrapper.get('[data-controls]')

                    events.dispatchEvent(new Event('play'))
                    await nextTick()
                    vi.advanceTimersByTime(3500)
                    await nextTick()
                    expect(controls().attributes('data-hidden')).toBe('true')
                    root.dispatchEvent(
                        Object.assign(new Event('pointermove', { bubbles: true }), {
                            pointerType: 'mouse',
                        }),
                    )
                    await nextTick()
                    expect(controls().attributes('data-hidden')).toBeUndefined()

                    area.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 500 }))
                    expect(player.pause).toHaveBeenCalledTimes(1)

                    const tap = () =>
                        area.dispatchEvent(
                            Object.assign(new Event('pointerup', { bubbles: true }), {
                                clientX: 950,
                                pointerType: 'touch',
                                isPrimary: true,
                            }),
                        )
                    tap()
                    tap()
                    expect(player.seek).toHaveBeenCalledTimes(1)

                    vi.advanceTimersByTime(1000)
                    area.dispatchEvent(
                        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
                    )
                    expect(player.seek).toHaveBeenCalledTimes(2)

                    fullscreen.element = root
                    document.dispatchEvent(new Event('fullscreenchange'))
                    await nextTick()
                    expect(wrapper.get('[data-fullscreen]').attributes('data-active')).toBe('true')
                    fullscreen.element = null
                    document.dispatchEvent(new Event('fullscreenchange'))
                    await nextTick()
                }

                await visit()
                await works()
                await visit()
                await works()
            })
        })

        it('stops restoring a remount once the page is left', async () => {
            const first = fakePlayer({ currentTime: 5, getWatchOptions: () => ({ Speed: 2 }) })
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(first as never)
            const { wrapper, shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()

            let release: () => void = () => undefined
            const second = fakePlayer({
                seek: vi.fn(() => new Promise<void>((resolve) => (release = resolve))),
            })
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(second as never)
            const view = wrapper.findComponent(WatchView).vm as unknown as {
                remount: () => Promise<void>
            }
            const done = view.remount()
            await flushPromises()
            shown.value = 'other'
            await flushPromises()
            release()
            await done

            expect(second.dispose).toHaveBeenCalledTimes(1)
            expect(second.setOptions).not.toHaveBeenCalled()
        })

        it('disposes the old player on every path when a resource remount is abandoned', async () => {
            const hangingSeek = () => {
                let release: () => void = () => undefined
                const player = fakePlayer({
                    seek: vi.fn(() => new Promise<void>((resolve) => (release = resolve))),
                })
                return {
                    player,
                    release: () => {
                        release()
                    },
                }
            }

            // the route changes while the new player downloads
            const routeOld = fakePlayer()
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(routeOld as never)
            const routed = await startedWith()
            let finishLate: (player: never) => void = () => undefined
            vi.mocked(mountWatchPreview).mockImplementationOnce(
                () => new Promise((resolve) => (finishLate = resolve)),
            )
            void keepingPicture(routed)
            await flushPromises()
            const routeNext = fakePlayer()
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(routeNext as never)
            await routed.setProps(levelProps('level-two') as never)
            await flushPromises()
            expect(routeOld.dispose).toHaveBeenCalledTimes(1)
            const late = fakePlayer()
            finishLate(late as never)
            await flushPromises()
            expect(late.dispose).toHaveBeenCalledTimes(1)
            expect(routeNext.dispose).not.toHaveBeenCalled()
            routed.unmount()
            expect(routeNext.dispose).toHaveBeenCalledTimes(1)

            // the page is left while the new player seeks back
            const leftOld = fakePlayer()
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(leftOld as never)
            const { wrapper, shown } = keptAlive()
            await flushPromises()
            resize()
            await flushPromises()
            const leftNext = hangingSeek()
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(leftNext.player as never)
            const view = wrapper.findComponent(WatchView).vm as unknown as {
                remount: (how?: { keepPicture?: boolean }) => Promise<void>
            }
            const done = view.remount({ keepPicture: true })
            await flushPromises()
            expect(leftOld.dispose).not.toHaveBeenCalled()
            shown.value = 'other'
            await flushPromises()
            expect(leftOld.dispose).toHaveBeenCalledTimes(1)
            expect(leftNext.player.dispose).toHaveBeenCalledTimes(1)
            leftNext.release()
            await done
            expect(leftNext.player.play).not.toHaveBeenCalled()
            expect(leftNext.player.dispose).toHaveBeenCalledTimes(1)
            wrapper.unmount()

            // the page unmounts while the new player seeks back
            const goneOld = fakePlayer()
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(goneOld as never)
            const gone = await startedWith()
            const goneNext = hangingSeek()
            vi.mocked(mountWatchPreview).mockResolvedValueOnce(goneNext.player as never)
            void keepingPicture(gone)
            await flushPromises()
            gone.unmount()
            expect(goneOld.dispose).toHaveBeenCalledTimes(1)
            expect(goneNext.player.dispose).toHaveBeenCalledTimes(1)

            // the new player fails to mount, or fails once mounted
            for (const fail of ['mount', 'seek'] as const) {
                const failOld = fakePlayer()
                vi.mocked(mountWatchPreview).mockResolvedValueOnce(failOld as never)
                const failing = await startedWith()
                const failNext = fakePlayer({ seek: vi.fn(() => Promise.reject(new Error())) })
                if (fail === 'mount')
                    vi.mocked(mountWatchPreview).mockRejectedValueOnce(new Error('broken'))
                else vi.mocked(mountWatchPreview).mockResolvedValueOnce(failNext as never)
                await keepingPicture(failing)
                await flushPromises()
                expect(failing.text()).toContain('Failed to create the player for "Test Level".')
                expect(failOld.dispose).toHaveBeenCalledTimes(1)
                if (fail === 'seek') expect(failNext.dispose).toHaveBeenCalledTimes(1)
                failing.unmount()
            }
        })
    })
})

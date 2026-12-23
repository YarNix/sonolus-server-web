import SelectField from '@/components/fields/SelectField.vue'
import ToggleField from '@/components/fields/ToggleField.vue'
import UndoButton from '@/components/fields/UndoButton.vue'
import { mountWatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOptionApplier } from '../options'
import { fetchResources } from '../resources'
import { BREAKDOWN_OPTION, type WatchSettings } from '../settings'
import ColorField from '../settings/ColorField.vue'
import WatchSliderField from '../settings/WatchSliderField.vue'
import WatchView from '../WatchView.vue'

vi.mock('@untitledcharts/sonolus-next-rush-preview', () => ({
    mountWatchPreview: vi.fn(),
    defaultTapIndicators: {
        enabled: true,
        skin: 'sonolus',
        size: 1,
        opacity: 0.5,
        color: '#ffffff',
        outline: '#000000',
        motion: 'recorded',
        trail: 0,
        trailStyle: 'even',
        release: 'none',
    },
    tapIndicatorChoices: {
        skin: ['sonolus', 'thin', 'glow', 'filled', 'dot', 'solid'],
        motion: ['recorded', 'smooth'],
        trailStyle: ['even', 'taper', 'fade', 'taperFade', 'off'],
        release: ['none', 'fade', 'shrink', 'expand'],
    },
}))

vi.mock('@/components/AppLink.vue', () => ({
    default: { props: ['to'], template: '<a><slot /></a>' },
}))

vi.mock('@/components/headers/ItemHeader.vue', () => ({ default: { template: '<div />' } }))

vi.mock('@/components/thumbnails/ItemThumbnail.vue', () => ({
    default: { template: '<div />' },
}))

vi.mock('../options', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../options')>()),
    createOptionApplier: vi.fn(),
}))

vi.mock('../resources', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../resources')>()),
    fetchResources: vi.fn(),
}))

const file = (path: string) => ({ hash: path, url: path })

const levelItem = {
    name: 'level-one',
    title: 'Test Level',
    engine: {
        name: 'engine-one',
        configuration: file('engine-configuration'),
        watchData: file('engine-watch'),
    },
    data: file('level-data'),
}

const levelProps = { type: 'level' as const, name: 'level-one', data: { item: levelItem } }

const replayProps = {
    type: 'replay' as const,
    name: 'replay-one',
    data: {
        item: {
            name: 'replay-one',
            title: 'Test Replay',
            level: levelItem,
            data: file('replay-data'),
            configuration: file('replay-configuration'),
        },
    },
}

const engineOptions = [
    { name: 'Orientation', type: 'select', values: ['a', 'b', 'c', 'd'], def: 0, category: 'view' },
    { name: '#SPEED', type: 'slider', min: 0.5, max: 2, step: 0.05, def: 1, category: 'view' },
    { name: '#MIRROR', type: 'select', values: ['off', 'on'], def: 0, category: 'view' },
    {
        name: 'Note Speed',
        type: 'slider',
        min: 1,
        max: 10,
        step: 1,
        def: 5,
        category: 'view',
        description: 'How fast the notes come.',
    },
    { name: 'Note Scale', type: 'slider', min: 0.5, max: 2, step: 0.05, def: 1, category: 'view' },
    { name: 'Show touch input.', type: 'toggle', def: 0, category: 'view' },
    { name: 'Strict Slide Judgment', type: 'toggle', def: 0 },
    { name: 'Note Radius', type: 'slider', min: 1, max: 2, step: 0.1, def: 1 },
    { name: 'Sound Effect', type: 'toggle', def: 1, category: 'sound' },
    { name: 'Not Here', type: 'toggle', def: 0, category: 'view' },
    { name: 'Unused', type: 'slider', min: 0, max: 1, step: 0.1, def: 0, category: 'sound' },
    { name: BREAKDOWN_OPTION, type: 'slider', min: 0, max: 1, step: 0.01, def: 1 },
]

const tapDefaults = {
    enabled: true,
    skin: 'sonolus',
    size: 1,
    opacity: 0.5,
    color: '#ffffff',
    outline: '#000000',
    motion: 'recorded',
    trail: 0,
    trailStyle: 'even',
    release: 'none',
}

const fakePlayer = (over: Record<string, unknown> = {}) => ({
    dispose: vi.fn(),
    getOptions: vi.fn(() => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 })),
    getWatchOptions: vi.fn(() => ({})),
    getRecordedOptions: vi.fn(() => null),
    engineOptions,
    optionCategories: [
        { name: 'view', title: 'View' },
        { name: 'sound', title: 'Sound' },
    ],
    isOptionShown: vi.fn((name: string) => name !== 'Not Here'),
    isOptionAvailable: vi.fn((name: string) => name !== 'Unused'),
    isReplay: false,
    overrideReplayOptions: false,
    hasTouches: true,
    tapIndicators: { ...tapDefaults },
    setTapIndicators: vi.fn(() => Promise.resolve()),
    setOptions: vi.fn(() => Promise.resolve()),
    setOverrideReplayOptions: vi.fn(() => Promise.resolve()),
    setTouchTransform: vi.fn(() => Promise.resolve()),
    currentTime: 0,
    paused: true,
    frameRate: 0,
    duration: 100,
    pause: vi.fn(),
    seek: vi.fn(() => Promise.resolve()),
    play: vi.fn(() => Promise.resolve()),
    bgmVolume: 1,
    sfxVolume: 1,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    ...over,
})

type FakePlayer = ReturnType<typeof fakePlayer>

let observers: ResizeObserverCallback[] = []

class FakeResizeObserver {
    constructor(callback: ResizeObserverCallback) {
        observers.push(callback)
    }
    observe = vi.fn()
    disconnect = vi.fn()
    unobserve = vi.fn()
}

const applier = vi.fn<(changes: Record<string, number>) => Promise<void>>(() => Promise.resolve())

const saved = () =>
    JSON.parse(localStorage.getItem('watchSettings') ?? '{}') as Partial<WatchSettings>

const start = async (player: FakePlayer = fakePlayer(), props: object = levelProps) => {
    vi.mocked(mountWatchPreview).mockResolvedValue(player as never)
    const wrapper = mount(WatchView, { props: props as never, attachTo: document.body })
    await flushPromises()
    for (const callback of observers)
        callback(
            [{ contentRect: { width: 800, height: 600 } } as ResizeObserverEntry],
            {} as ResizeObserver,
        )
    await flushPromises()
    return wrapper
}

const popup = (wrapper: VueWrapper, name: string) => wrapper.find(`[data-popup="${name}"]`)

const openGeneral = async (wrapper: VueWrapper) => {
    await wrapper.get('[data-settings-button]').trigger('click')
    return popup(wrapper, 'general')
}

const openSub = async (wrapper: VueWrapper, entry: string) => {
    await openGeneral(wrapper)
    await wrapper.get(`[data-entry="${entry}"] button`).trigger('click')
    return popup(wrapper, entry)
}

const setRange = async (root: ReturnType<typeof popup>, selector: string, value: string) => {
    const input = root.get(selector)
    await input.setValue(value)
    await input.trigger('change')
}

describe('settings popups', () => {
    beforeEach(() => {
        localStorage.clear()
        observers = []
        applier.mockClear()
        vi.mocked(createOptionApplier).mockReset().mockReturnValue(applier)
        vi.mocked(fetchResources).mockReset()
        vi.mocked(mountWatchPreview).mockReset()
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    })

    afterEach(() => {
        document.body.innerHTML = ''
        vi.unstubAllGlobals()
    })

    it('opens General Settings from the settings button, as a popup over the player', async () => {
        const wrapper = await start()
        expect(popup(wrapper, 'general').exists()).toBe(false)

        const general = await openGeneral(wrapper)

        expect(general.exists()).toBe(true)
        expect(general.text()).toContain('General Settings')
        expect(
            wrapper.get('[data-watch-area]').element.parentElement?.contains(general.element),
        ).toBe(true)
        await general.get('[data-popup-close]').trigger('click')
        expect(popup(wrapper, 'general').exists()).toBe(false)
    })

    it('disables the settings button while there is no player', async () => {
        vi.mocked(mountWatchPreview).mockImplementation(() => new Promise(() => undefined))
        const wrapper = mount(WatchView, { props: levelProps as never, attachTo: document.body })
        await flushPromises()
        expect(wrapper.get('[data-settings-button]').attributes('inert')).toBeDefined()
    })

    it('lists the entries, with the two volumes under Show FPS', async () => {
        const wrapper = await start()
        const general = await openGeneral(wrapper)
        const entries = general.findAll('[data-entry]').map((row) => row.attributes('data-entry'))
        expect(entries).toEqual([
            'showFps',
            'musicVolume',
            'sfxVolume',
            'resources',
            'options',
            'tapIndicator',
            'breakdown',
        ])
        expect(general.text()).toContain('Show FPS')
        expect(general.text()).toContain('Engine resources')
        expect(general.text()).toContain('Judgment breakdown')
    })

    it('switches Show FPS at once, and saves it', async () => {
        const wrapper = await start()
        const general = await openGeneral(wrapper)

        await general.get('[data-entry="showFps"] [role="switch"]').trigger('click')
        expect(wrapper.find('[data-fps]').exists()).toBe(true)
        expect(saved().showFps).toBe(true)
    })

    it('sets the music and SFX volumes as their sliders move, and saves them', async () => {
        const player = fakePlayer()
        const wrapper = await start(player)
        const general = await openGeneral(wrapper)

        const music = general.get('[data-entry="musicVolume"] input[type="range"]')
        await music.setValue('0.8')
        expect(player.bgmVolume).toBe(0.8)
        expect(player.sfxVolume).toBe(1)
        expect(general.get('[data-entry="musicVolume"]').text()).toContain('80%')

        await general.get('[data-entry="sfxVolume"] input[type="range"]').setValue('0.3')
        expect(player.sfxVolume).toBe(0.3)
        expect(saved().volume).toEqual({ music: 0.8, sfx: 0.3 })
    })

    it('drives the judgment breakdown with its switch and slider', async () => {
        const wrapper = await start()
        const general = await openGeneral(wrapper)
        const slider = '[data-entry="breakdown"] input[type="range"]'
        const toggle = general.get('[data-entry="breakdown"] [role="switch"]')

        await setRange(general, slider, '0.5')
        expect(applier).toHaveBeenLastCalledWith({ [BREAKDOWN_OPTION]: 0.5 })

        await toggle.trigger('click')
        expect(applier).toHaveBeenLastCalledWith({ [BREAKDOWN_OPTION]: 0 })
        expect(saved().breakdown).toEqual({ enabled: false, opacity: 0.5 })

        await toggle.trigger('click')
        expect(applier).toHaveBeenLastCalledWith({ [BREAKDOWN_OPTION]: 0.5 })
        expect(saved().breakdown).toEqual({ enabled: true, opacity: 0.5 })
    })

    it('reads the breakdown opacity from the player when it opens', async () => {
        const player = fakePlayer({
            getOptions: () => ({ Orientation: 0, [BREAKDOWN_OPTION]: 0.3 }),
        })
        const wrapper = await start(player)
        const general = await openGeneral(wrapper)
        const slider = general.get('[data-entry="breakdown"] input[type="range"]')
        expect((slider.element as HTMLInputElement).value).toBe('0.3')
    })

    it('shows a submenu in place of General Settings, and General Settings again when it closes', async () => {
        const wrapper = await start()
        const options = await openSub(wrapper, 'options')
        expect(options.exists()).toBe(true)
        expect(popup(wrapper, 'general').exists()).toBe(false)
        expect(options.find('[data-popup-apply]').exists()).toBe(true)
        expect(options.find('[data-popup-cancel]').exists()).toBe(true)

        await options.get('[data-popup-cancel]').trigger('click')
        expect(popup(wrapper, 'options').exists()).toBe(false)
        expect(popup(wrapper, 'general').exists()).toBe(true)

        await wrapper.get('[data-entry="tapIndicator"] button').trigger('click')
        expect(popup(wrapper, 'tapIndicator').exists()).toBe(true)
        expect(popup(wrapper, 'general').exists()).toBe(false)
        await popup(wrapper, 'tapIndicator').get('[data-popup-close]').trigger('click')
        expect(popup(wrapper, 'general').exists()).toBe(true)

        await wrapper.get('[data-entry="options"] button').trigger('click')
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await flushPromises()
        expect(popup(wrapper, 'options').exists()).toBe(false)
        expect(popup(wrapper, 'general').exists()).toBe(true)

        await wrapper.get('[data-entry="options"] button').trigger('click')
        await popup(wrapper, 'options').get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(popup(wrapper, 'general').exists()).toBe(true)
    })

    it('draws popup panels on the same black base as the bar', async () => {
        const wrapper = await start()
        const bar = wrapper.get('[data-controls]').classes()
        expect(bar).toContain('bg-[rgba(0,0,0,0.4)]')
        const barButton = wrapper.get('[data-settings-button]').classes()
        expect(barButton).toContain('bg-button-normal')

        for (const name of ['general', 'options', 'tapIndicator']) {
            const opened =
                name === 'general' ? await openGeneral(wrapper) : await openSub(wrapper, name)
            const panel = opened.get('[role="dialog"]')
            expect(panel.classes()).toContain('bg-overlay-surface')
            expect(panel.classes()).not.toContain('bg-overlay-main')
            expect(opened.html()).not.toContain('bg-overlay-main')
            const row = opened.find('.bg-button-normal')
            expect(row.exists()).toBe(true)
            await opened.get('[data-popup-close]').trigger('click')
            if (name !== 'general')
                await popup(wrapper, 'general').get('[data-popup-close]').trigger('click')
        }
    })

    it('keeps popups and their backdrop above the bar', async () => {
        const wrapper = await start()
        const general = await openGeneral(wrapper)
        const region = wrapper.get('[data-popup-region]').element
        const controls = wrapper.get('[data-controls]').element

        expect(region.contains(general.element)).toBe(true)
        expect(region.contains(controls)).toBe(false)
        expect(region.parentElement).toBe(controls.parentElement)
        expect(controls.nextElementSibling).toBe(region)
    })

    it('keeps popups and their backdrop out of the layout between the strip and the bar', async () => {
        const wrapper = await start()
        const general = await openGeneral(wrapper)
        const region = wrapper.get('[data-popup-region]')
        const strip = wrapper.get('[data-top-strip]').element
        const controls = wrapper.get('[data-controls]').element

        expect(region.element.contains(strip)).toBe(false)
        expect(region.element.contains(general.element)).toBe(true)
        expect(strip.nextElementSibling).toBe(controls)
        expect(region.classes()).not.toContain('flex-grow')
    })

    it('lets popups cover the whole watch area, strip and bar included', async () => {
        const wrapper = await start()
        const general = await openGeneral(wrapper)
        const region = wrapper.get('[data-popup-region]')
        const strip = wrapper.get('[data-top-strip]').element
        const controls = wrapper.get('[data-controls]').element

        expect(region.classes()).toContain('absolute')
        expect(region.classes()).toContain('inset-0')
        // Later in the overlay than the strip and the bar, so it paints over both.
        const siblings = Array.from(region.element.parentElement?.children ?? [])
        expect(siblings.indexOf(region.element)).toBeGreaterThan(siblings.indexOf(controls))
        expect(siblings.indexOf(controls)).toBeGreaterThan(siblings.indexOf(strip))

        // The backdrop takes the pointer, so the strip and the bar can't be used underneath.
        const backdrop = general.element
        expect(backdrop.classList.contains('pointer-events-auto')).toBe(true)
        expect(backdrop.classList.contains('absolute')).toBe(true)
        expect(backdrop.classList.contains('inset-0')).toBe(true)
        // A margin from the screen edges, and the panel scrolls inside when it is taller.
        expect(backdrop.classList.contains('p-10')).toBe(true)
        expect(general.get('[role="dialog"]').classes()).toContain('max-h-full')
        expect(general.html()).toContain('overflow-y-auto')
        // The bar and the strip stay shown underneath.
        expect(strip.hasAttribute('data-hidden')).toBe(false)
        expect(controls.hasAttribute('data-hidden')).toBe(false)
    })

    it('closes only the top popup on Escape', async () => {
        const wrapper = await start()
        await openSub(wrapper, 'options')

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await flushPromises()
        expect(popup(wrapper, 'options').exists()).toBe(false)
        expect(popup(wrapper, 'general').exists()).toBe(true)

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await flushPromises()
        expect(popup(wrapper, 'general').exists()).toBe(false)
    })

    it('applies an engine option only on Apply, and only what changed', async () => {
        const wrapper = await start()
        const options = await openSub(wrapper, 'options')

        await options.get('[data-option="Note Speed"] input[type="range"]').setValue('8')
        await options.get('[data-option="#SPEED"] input[type="range"]').setValue('1.5')
        expect(applier).not.toHaveBeenCalled()

        await options.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(applier).toHaveBeenCalledTimes(1)
        expect(applier).toHaveBeenCalledWith({ 'Note Speed': 8, '#SPEED': 1.5 })
        expect(popup(wrapper, 'options').exists()).toBe(false)
    })

    it('applies nothing on Cancel or the close button', async () => {
        const wrapper = await start()
        let options = await openSub(wrapper, 'options')
        await options.get('[data-option="Note Speed"] input[type="range"]').setValue('8')
        await options.get('[data-popup-cancel]').trigger('click')

        options = await openSub(wrapper, 'options')
        expect(
            (
                options.get('[data-option="Note Speed"] input[type="range"]')
                    .element as HTMLInputElement
            ).value,
        ).toBe('5')
        await options.get('[data-option="Note Speed"] input[type="range"]').setValue('8')
        await options.get('[data-popup-close]').trigger('click')

        expect(applier).not.toHaveBeenCalled()
    })

    it('lists engine options by category, greying out and hiding as the rules say', async () => {
        const wrapper = await start()
        const options = await openSub(wrapper, 'options')
        const state = (name: string) => options.find(`[data-option="${name}"]`)

        for (const hidden of ['Strict Slide Judgment', 'Note Radius', 'Show touch input.'])
            expect(state(hidden).exists()).toBe(false)

        expect(state('Orientation').attributes('data-state')).toBe('greyed')
        expect(state('Unused').attributes('data-state')).toBe('greyed')
        expect(state('Note Speed').attributes('data-state')).toBe('shown')
        expect(state('#MIRROR').attributes('data-state')).toBe('shown')

        const groups = options.findAll('[data-category]').map((g) => g.attributes('data-category'))
        expect(groups).toEqual(['view', 'sound'])
        expect(options.text()).toContain('Sound')
    })

    it("leaves out options the player says don't apply here", async () => {
        const wrapper = await start()
        const options = await openSub(wrapper, 'options')
        expect(options.find('[data-option="Not Here"]').exists()).toBe(false)
        expect(options.find('[data-option="Note Speed"]').exists()).toBe(true)
    })

    it('leaves the judgment breakdown to General Settings', async () => {
        const wrapper = await start()
        const options = await openSub(wrapper, 'options')
        expect(options.find(`[data-option="${BREAKDOWN_OPTION}"]`).exists()).toBe(false)
    })

    it('has no Lock orientation, and always greys out Orientation', async () => {
        localStorage.setItem('watchSettings', JSON.stringify({ lockOrientation: false }))
        const wrapper = await start()
        const general = await openGeneral(wrapper)
        expect(general.find('[data-entry="lockOrientation"]').exists()).toBe(false)
        expect(general.text()).not.toContain('Lock orientation')

        await general.get('[data-entry="showFps"] [role="switch"]').trigger('click')
        expect('lockOrientation' in saved()).toBe(false)

        await wrapper.get('[data-entry="options"] button').trigger('click')
        const options = popup(wrapper, 'options')
        expect(options.get('[data-option="Orientation"]').attributes('data-state')).toBe('greyed')
    })

    it('greys out Level speed in a replay, leaves Mirror free, and shows touch input', async () => {
        const replay = fakePlayer({
            isReplay: true,
            getRecordedOptions: () => ({ Orientation: 0, 'Record touch input': 1 }),
        })
        const wrapper = await start(replay, replayProps)
        const options = await openSub(wrapper, 'options')
        expect(options.get('[data-option="#MIRROR"]').attributes('data-state')).toBe('shown')
        expect(options.get('[data-option="#SPEED"]').attributes('data-state')).toBe('greyed')
        expect(options.get('[data-option="Show touch input."]').attributes('data-state')).toBe(
            'shown',
        )
    })

    it("shows each engine option's description", async () => {
        const options = await openSub(await start(), 'options')
        expect(options.get('[data-option="Note Speed"]').text()).toContain(
            'How fast the notes come.',
        )
    })

    it('snaps slider values to their step', async () => {
        const player = fakePlayer({
            getOptions: vi.fn(() => ({ Orientation: 0, 'Note Scale': 1.1500001 })),
        })
        const options = await openSub(await start(player), 'options')
        const row = options.get('[data-option="Note Scale"]')
        expect(row.text()).toContain('1.15')
        expect(row.text()).not.toContain('1.1500001')
    })

    it("treats a replay's recorded options as its defaults, for the undo button too", async () => {
        const recorded = { Orientation: 0, 'Note Speed': 8 }
        const player = fakePlayer({
            isReplay: true,
            getRecordedOptions: vi.fn(() => recorded),
            getOptions: vi.fn(() => recorded),
        })
        const options = await openSub(await start(player, replayProps), 'options')
        const row = options.get('[data-option="Note Speed"]')
        expect(row.findComponent(UndoButton).attributes('inert')).toBeDefined()
        await row.get('input[type="range"]').setValue('9')
        expect(row.findComponent(UndoButton).attributes('inert')).toBeUndefined()
        await row.findComponent(UndoButton).trigger('click')
        expect((row.get('input[type="range"]').element as HTMLInputElement).value).toBe('8')
    })

    it('puts Reset all with Cancel and Apply', async () => {
        const options = await openSub(await start(), 'options')
        const footer = options.get('[data-popup-apply]').element.parentElement
        expect(footer?.querySelector('[data-reset-all]')).not.toBeNull()
    })

    it('leaves what the list greys out or leaves out as it is on Reset all', async () => {
        const level = fakePlayer({
            getOptions: vi.fn(() => ({
                Orientation: 2,
                'Note Speed': 8,
                [BREAKDOWN_OPTION]: 0,
                'Strict Slide Judgment': 1,
                'Not Here': 1,
            })),
        })
        const options = await openSub(await start(level), 'options')
        await options.get('[data-reset-all]').trigger('click')
        await options.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(applier).toHaveBeenLastCalledWith({ 'Note Speed': 5 })
    })

    it('resets every option with Reset all, a replay to its recording', async () => {
        const level = fakePlayer({ getOptions: vi.fn(() => ({ Orientation: 0, 'Note Speed': 8 })) })
        let options = await openSub(await start(level), 'options')
        await options.get('[data-reset-all]').trigger('click')
        await options.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(applier).toHaveBeenLastCalledWith({ 'Note Speed': 5 })

        const recorded = { Orientation: 0, 'Note Speed': 8 }
        const replay = fakePlayer({
            isReplay: true,
            getRecordedOptions: vi.fn(() => recorded),
            getOptions: vi.fn(() => ({ ...recorded, 'Note Speed': 9 })),
        })
        options = await openSub(await start(replay, replayProps), 'options')
        await options.get('[data-reset-all]').trigger('click')
        await options.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(applier).toHaveBeenLastCalledWith({ 'Note Speed': 8 })
    })

    it("greys out touch input for a replay that didn't record it", async () => {
        const without = fakePlayer({
            isReplay: true,
            getRecordedOptions: vi.fn(() => ({ Orientation: 0, 'Record touch input': 0 })),
        })
        let options = await openSub(await start(without, replayProps), 'options')
        expect(options.get('[data-option="Show touch input."]').attributes('data-state')).toBe(
            'greyed',
        )

        const recording = fakePlayer({
            isReplay: true,
            getRecordedOptions: vi.fn(() => ({ Orientation: 0, 'Record touch input': 1 })),
        })
        options = await openSub(await start(recording, replayProps), 'options')
        expect(options.get('[data-option="Show touch input."]').attributes('data-state')).toBe(
            'shown',
        )
    })

    it("saves a level watch's applied options, never a replay's", async () => {
        let wrapper = await start()
        let options = await openSub(wrapper, 'options')
        await options.get('[data-option="Note Speed"] input[type="range"]').setValue('8')
        await options.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(saved().levelOptions).toEqual({ 'Note Speed': 8 })
        wrapper.unmount()

        localStorage.clear()
        wrapper = await start(fakePlayer({ isReplay: true }), replayProps)
        options = await openSub(wrapper, 'options')
        await options.get('[data-option="Note Speed"] input[type="range"]').setValue('8')
        await options.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(applier).toHaveBeenLastCalledWith({ 'Note Speed': 8 })
        expect(saved().levelOptions ?? {}).toEqual({})
    })

    it('applies tap indicators on Apply and saves them', async () => {
        const player = fakePlayer()
        const wrapper = await start(player)
        const tap = await openSub(wrapper, 'tapIndicator')

        await tap.get('[data-tap="size"] input').setValue('2')
        const glow = tap
            .findAll('[data-tap="skin"] button')
            .find((button) => button.text() === 'Glow')
        await glow?.trigger('click')
        expect(player.setTapIndicators).not.toHaveBeenCalled()

        await tap.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(player.setTapIndicators).toHaveBeenCalledTimes(1)
        expect(player.setTapIndicators).toHaveBeenCalledWith({ size: 2, skin: 'glow' })
        expect(saved().tapIndicators).toEqual({ size: 2, skin: 'glow' })
        expect(popup(wrapper, 'tapIndicator').exists()).toBe(false)
    })

    it("draws every slider in the web UI's slider look", async () => {
        const wrapper = await start()
        const general = await openGeneral(wrapper)
        const breakdown = general.get('[data-entry="breakdown"]')
        expect(breakdown.find('.bg-slider-background').exists()).toBe(true)
        expect(breakdown.get('[data-slider-fill]').classes()).toContain('bg-text-normal')
        expect(breakdown.get('[data-slider-fill]').attributes('style')).toContain('width: 100%')
        expect(breakdown.get('input[type="range"]').classes()).toContain('opacity-0')

        await general.get('[data-popup-close]').trigger('click')
        const tap = await openSub(wrapper, 'tapIndicator')
        expect(tap.findAll('.bg-slider-background')).toHaveLength(3)
        for (const key of ['size', 'opacity', 'trail']) {
            const row = tap.get(`[data-tap="${key}"]`)
            expect(row.get('input[type="range"]').classes()).toContain('opacity-0')
            expect(row.get('.bg-slider-background > div').classes()).toContain('bg-text-normal')
        }
        expect(
            tap.get('[data-tap="opacity"] .bg-slider-background > div').attributes('style'),
        ).toContain('width: 50%')
    })

    it('gives every slider option the step arrows, as Sonolus does', async () => {
        const options = await openSub(await start(), 'options')
        expect(
            options.get('[data-option="Note Speed"]').findAll('[data-slider-step]'),
        ).toHaveLength(2)

        const tap = await openSub(await start(), 'tapIndicator')
        for (const key of ['size', 'opacity', 'trail'])
            expect(tap.get(`[data-tap="${key}"]`).findAll('[data-slider-step]'), key).toHaveLength(
                2,
            )

        const general = await openGeneral(await start())
        for (const entry of ['musicVolume', 'sfxVolume'])
            expect(
                general.get(`[data-entry="${entry}"]`).findAll('[data-slider-step]'),
                entry,
            ).toHaveLength(2)
    })

    it("draws the tap indicator rows in the web UI's field style", async () => {
        const wrapper = await start()
        const tap = await openSub(wrapper, 'tapIndicator')

        expect(tap.findAllComponents(ToggleField)).toHaveLength(1)
        expect(tap.findAllComponents(SelectField)).toHaveLength(4)
        expect(tap.findAllComponents(WatchSliderField)).toHaveLength(3)
        expect(tap.findAllComponents(ColorField)).toHaveLength(2)

        expect(tap.find('input[type="checkbox"]').exists()).toBe(false)
        expect(tap.find('select').exists()).toBe(false)
        expect(tap.find('input[type="color"]').exists()).toBe(false)
        // The only range inputs are the ones inside the web UI's slider fields.
        expect(tap.findAll('input[type="range"]')).toHaveLength(3)

        for (const key of [
            'enabled',
            'skin',
            'motion',
            'trailStyle',
            'release',
            'size',
            'opacity',
            'trail',
            'color',
            'outline',
        ])
            expect(tap.find(`[data-tap="${key}"]`).exists()).toBe(true)
        expect(tap.get('[data-tap="skin"]').text()).toContain('Sonolus')
        expect(tap.get('[data-tap="trailStyle"]').text()).toContain('Taper and fade')
    })

    it('sends a flipped toggle and a typed colour on Apply', async () => {
        const player = fakePlayer()
        const wrapper = await start(player)
        const tap = await openSub(wrapper, 'tapIndicator')

        const flip = tap
            .findAll('[data-tap="enabled"] button')
            .find((b) => b.classes().includes('w-60'))
        await flip?.trigger('click')
        const hex = tap.get('[data-tap="color"] input[type="text"]')
        await hex.setValue('#00ff00')
        expect(tap.get('[data-tap="color"] [data-swatch-color]').attributes('style')).toMatch(
            /00ff00|0, 255, 0/,
        )
        await tap.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(player.setTapIndicators).toHaveBeenCalledWith({ enabled: false, color: '#00ff00' })
    })

    it('drops tap indicator changes on Cancel', async () => {
        const player = fakePlayer()
        const wrapper = await start(player)
        const tap = await openSub(wrapper, 'tapIndicator')
        await tap.get('[data-tap="size"] input').setValue('2')
        await tap.get('[data-popup-cancel]').trigger('click')
        expect(player.setTapIndicators).not.toHaveBeenCalled()
    })

    it('disables the tap indicator entry without touches', async () => {
        const wrapper = await start(fakePlayer({ hasTouches: false }))
        const general = await openGeneral(wrapper)
        expect(
            general.get('[data-entry="tapIndicator"] button').attributes('disabled'),
        ).toBeDefined()
        await general.get('[data-entry="tapIndicator"] button').trigger('click')
        expect(popup(wrapper, 'tapIndicator').exists()).toBe(false)
    })
})

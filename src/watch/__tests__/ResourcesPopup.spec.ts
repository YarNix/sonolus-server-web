import { mountWatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOptionApplier } from '../options'
import { fetchResources } from '../resources'
import { BREAKDOWN_OPTION, type WatchSettings } from '../settings'
import WatchView from '../WatchView.vue'

vi.mock('@untitledcharts/sonolus-next-rush-preview', () => ({ mountWatchPreview: vi.fn() }))

vi.mock('@/components/AppLink.vue', () => ({
    default: { props: ['to'], template: '<a><slot /></a>' },
}))

vi.mock('@/components/headers/ItemHeader.vue', () => ({ default: { template: '<div />' } }))

vi.mock('@/components/thumbnails/ItemThumbnail.vue', () => ({
    default: { template: '<div />' },
}))

vi.mock('@/components/thumbnails/SimpleItemThumbnail.vue', () => ({
    default: {
        props: ['type', 'item'],
        template: '<div data-thumbnail :data-type="type" :data-name="item.name" />',
    },
}))

vi.mock('../loading', async (importOriginal) => {
    const original = await importOriginal<typeof import('../loading')>()
    return {
        ...original,
        createLoadingTracker: (...args: Parameters<typeof original.createLoadingTracker>) => ({
            ...original.createLoadingTracker(...args),
            wrap: (source: never) => source,
        }),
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

const levelItem = {
    name: 'level-one',
    title: 'Test Level',
    engine: {
        name: 'engine-one',
        configuration: file('engine-configuration'),
        watchData: file('engine-watch'),
        skin: { name: 'skin-engine', title: 'Engine Skin' },
        effect: { name: 'effect-a', title: 'Effect A' },
        particle: { name: 'particle-engine', title: 'Engine Particle' },
    },
    // The skin and effect the level uses are among the server's; its particle isn't.
    useSkin: { useDefault: false, item: { name: 'skin-b', title: 'Skin B' } },
    useEffect: { useDefault: true },
    useParticle: { useDefault: true },
    data: file('level-data'),
}

const levelProps = { type: 'level' as const, name: 'level-one', data: { item: levelItem } }

const lists = {
    skin: [
        { name: 'skin-a', title: 'Skin A', data: file('skin-a-data'), texture: file('skin-a-tex') },
        { name: 'skin-b', title: 'Skin B', data: file('skin-b-data'), texture: file('skin-b-tex') },
    ],
    effect: [
        {
            name: 'effect-a',
            title: 'Effect A',
            data: file('effect-a-data'),
            audio: file('effect-a-audio'),
        },
    ],
    particle: [
        {
            name: 'particle-a',
            title: 'Particle A',
            data: file('particle-a-data'),
            texture: file('particle-a-tex'),
        },
    ],
}

const fakePlayer = (over: Record<string, unknown> = {}) => ({
    dispose: vi.fn(),
    getOptions: vi.fn(() => ({ Orientation: 0, [BREAKDOWN_OPTION]: 1 })),
    getWatchOptions: vi.fn(() => ({})),
    getRecordedOptions: vi.fn(() => null),
    engineOptions: [],
    optionCategories: [],
    isOptionShown: vi.fn(() => true),
    isOptionAvailable: vi.fn(() => true),
    isReplay: false,
    overrideReplayOptions: false,
    hasTouches: false,
    tapIndicators: {},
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
    vi.mocked(mountWatchPreview).mockResolvedValueOnce(player as never)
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

const openResources = async (wrapper: VueWrapper) => {
    await wrapper.get('[data-settings-button]').trigger('click')
    await wrapper.get('[data-entry="resources"] button').trigger('click')
    await flushPromises()
    return popup(wrapper, 'resources')
}

const choice = (root: ReturnType<typeof popup>, kind: string, name: string) =>
    root.get(`[data-resource-kind="${kind}"] [data-choice="${name}"]`)

const checked = (root: ReturnType<typeof popup>, kind: string) =>
    root
        .findAll(`[data-resource-kind="${kind}"] [role="radio"]`)
        .filter((button) => button.attributes('aria-checked') === 'true')
        .map((button) => button.attributes('data-choice'))

const mountsLater = () => {
    let finish: (player: FakePlayer) => void = () => undefined
    vi.mocked(mountWatchPreview).mockImplementationOnce(
        () =>
            new Promise(
                (resolve) =>
                    (finish = (player) => {
                        resolve(player as never)
                    }),
            ),
    )
    return (player: FakePlayer) => {
        finish(player)
    }
}

describe('engine resources popup', () => {
    beforeEach(() => {
        localStorage.clear()
        observers = []
        applier.mockClear()
        vi.mocked(createOptionApplier).mockReset().mockReturnValue(applier)
        vi.mocked(fetchResources)
            .mockReset()
            .mockResolvedValue(lists as never)
        vi.mocked(mountWatchPreview).mockReset()
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    })

    afterEach(() => {
        document.body.innerHTML = ''
        vi.unstubAllGlobals()
    })

    it('shows a row per kind, each choice with its thumbnail and name', async () => {
        const wrapper = await start()
        const resources = await openResources(wrapper)
        expect(popup(wrapper, 'general').exists()).toBe(false)

        const rows = resources.findAll('[data-resource-kind]')
        expect(rows.map((row) => row.attributes('data-resource-kind'))).toEqual([
            'skin',
            'effect',
            'particle',
        ])
        const skins = rows[0]?.findAll('[role="radio"]') ?? []
        expect(skins.map((button) => button.text())).toEqual(['Skin A', 'Skin B'])
        expect(
            skins.map((button) => button.get('[data-thumbnail]').attributes('data-name')),
        ).toEqual(['skin-a', 'skin-b'])
        expect(skins[0]?.get('[data-thumbnail]').attributes('data-type')).toBe('skin')
        const effects = rows[1]?.findAll('[role="radio"]') ?? []
        expect(effects.map((button) => button.text())).toEqual(['Effect A'])

        await resources.get('[data-popup-close]').trigger('click')
        expect(popup(wrapper, 'general').exists()).toBe(true)
        await wrapper.get('[data-entry="resources"] button').trigger('click')
        await flushPromises()
        expect(popup(wrapper, 'resources').findAll('[data-resource-kind]')).toHaveLength(3)
        expect(fetchResources).toHaveBeenCalledTimes(1)
    })

    it("lays the choices out as one-line radio buttons with a small thumbnail, like the web UI's select options", async () => {
        const wrapper = await start()
        const resources = await openResources(wrapper)
        const row = resources.get('[data-resource-kind="skin"]')

        // a collapsible field row, showing the picked item's title
        const header = row.get('button')
        expect(header.text()).toContain('Skin')
        expect(header.text()).toContain('Skin B')
        expect(header.attributes('role')).toBeUndefined()

        const group = row.get('[role="radiogroup"]')
        expect(group.classes()).toEqual(
            expect.arrayContaining([
                'mt-10',
                'flex',
                'flex-wrap',
                'gap-10',
                'sm:mt-12',
                'sm:gap-12',
            ]),
        )
        const buttons = group.findAll('[role="radio"]')
        expect(buttons).toHaveLength(2)
        for (const button of buttons) {
            expect(button.classes()).toEqual(expect.arrayContaining(['flex', 'items-center']))
            expect(button.classes()).not.toContain('flex-col')
            expect(button.classes().some((name) => /^(min-)?w-/.test(name))).toBe(false)
            const thumbnail = button.get('[data-thumbnail]').element.parentElement
            expect(thumbnail?.className).toContain('size-20')
            expect(thumbnail?.className).toContain('sm:size-24')
            // the radio icon, then the thumbnail, then the title
            const icon = button.element.firstElementChild
            expect(icon?.tagName.toLowerCase()).toBe('svg')
            expect(icon?.contains(thumbnail ?? null)).toBe(false)
        }
        expect(resources.find('.aspect-square').exists()).toBe(false)
    })

    it("resets a row to the level's own with its undo button", async () => {
        localStorage.setItem(
            'watchSettings',
            JSON.stringify({ resources: { skin: 'skin-a', effect: null, particle: null } }),
        )
        vi.mocked(mountWatchPreview).mockResolvedValue(fakePlayer() as never)
        const wrapper = await start()
        const resources = await openResources(wrapper)
        const undo = (kind: string) => resources.get(`[data-resource-kind="${kind}"] [data-undo]`)

        expect(undo('effect').attributes('inert')).toBeDefined()
        expect(undo('particle').attributes('inert')).toBeDefined()
        expect(undo('skin').attributes('inert')).toBeUndefined()
        expect(resources.get('[data-resource-kind="skin"] button').classes()).toContain(
            'bg-button-normal',
        )

        await undo('skin').trigger('click')
        expect(checked(resources, 'skin')).toEqual(['skin-b'])
        expect(undo('skin').attributes('inert')).toBeDefined()
        expect(saved().resources?.skin).toBe('skin-a')

        await choice(resources, 'effect', 'effect-a').trigger('click')
        expect(undo('effect').attributes('inert')).toBeDefined()

        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(saved().resources?.skin).toBeNull()
        expect(mountWatchPreview).toHaveBeenCalledTimes(2)
    })

    it('opens with every row expanded', async () => {
        const wrapper = await start()
        const resources = await openResources(wrapper)
        const rows = resources.findAll('[data-resource-kind]')
        expect(rows).toHaveLength(3)
        for (const row of rows) {
            expect(row.get('button').attributes('aria-expanded')).toBe('true')
            expect(row.get('[data-field-body]').attributes('inert')).toBeUndefined()
        }

        const skin = resources.get('[data-resource-kind="skin"]')
        await skin.get('button').trigger('click')
        expect(skin.get('button').attributes('aria-expanded')).toBe('false')
        expect(skin.get('[data-field-body]').attributes('inert')).toBeDefined()
    })

    it("pre-selects the level's own item among the server's, with no separate button", async () => {
        const wrapper = await start()
        const resources = await openResources(wrapper)
        expect(checked(resources, 'skin')).toEqual(['skin-b'])
        expect(checked(resources, 'effect')).toEqual(['effect-a'])
        expect(resources.get('[data-resource-kind="skin"]').text()).not.toContain("Level's own")
        expect(resources.get('[data-resource-kind="effect"]').text()).not.toContain("Level's own")
    })

    it("pre-selects the replay's level's own item the same way", async () => {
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
        const wrapper = await start(fakePlayer({ isReplay: true }), replayProps)
        const resources = await openResources(wrapper)
        expect(checked(resources, 'skin')).toEqual(['skin-b'])
        expect(checked(resources, 'effect')).toEqual(['effect-a'])
    })

    it('picks one choice per row, like radio buttons', async () => {
        localStorage.setItem(
            'watchSettings',
            JSON.stringify({ resources: { skin: 'skin-a', effect: null, particle: 'particle-a' } }),
        )
        vi.mocked(mountWatchPreview).mockResolvedValue(fakePlayer() as never)
        const wrapper = await start()
        const resources = await openResources(wrapper)
        expect(checked(resources, 'skin')).toEqual(['skin-a'])
        expect(checked(resources, 'effect')).toEqual(['effect-a'])
        expect(checked(resources, 'particle')).toEqual(['particle-a'])

        await choice(resources, 'skin', 'skin-b').trigger('click')
        expect(checked(resources, 'skin')).toEqual(['skin-b'])
        expect(checked(resources, 'effect')).toEqual(['effect-a'])
        expect(checked(resources, 'particle')).toEqual(['particle-a'])

        await choice(resources, 'particle', 'particle-engine').trigger('click')
        expect(checked(resources, 'particle')).toEqual(['particle-engine'])
        expect(checked(resources, 'skin')).toEqual(['skin-b'])
    })

    it("saves null when the level's own item is picked, and its name otherwise", async () => {
        localStorage.setItem(
            'watchSettings',
            JSON.stringify({ resources: { skin: 'skin-a', effect: null, particle: null } }),
        )
        vi.mocked(mountWatchPreview).mockResolvedValue(fakePlayer() as never)
        const wrapper = await start()
        let resources = await openResources(wrapper)
        await choice(resources, 'skin', 'skin-b').trigger('click')
        await choice(resources, 'particle', 'particle-a').trigger('click')
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(saved().resources).toEqual({ skin: null, effect: null, particle: 'particle-a' })

        resources = await openResources(wrapper)
        await choice(resources, 'particle', 'particle-engine').trigger('click')
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(saved().resources).toEqual({ skin: null, effect: null, particle: null })
    })

    it("adds the level's item as an extra choice only when the server doesn't offer it", async () => {
        const wrapper = await start()
        const resources = await openResources(wrapper)
        const particles = resources.findAll('[data-resource-kind="particle"] [role="radio"]')
        expect(particles.map((button) => button.attributes('data-choice'))).toEqual([
            'particle-engine',
            'particle-a',
        ])
        expect(particles[0]?.get('[data-thumbnail]').attributes('data-name')).toBe(
            'particle-engine',
        )
        expect(particles[0]?.text()).toContain('Engine Particle')
        expect(particles[0]?.get('[data-level-own]').text()).toBe("Level's own")
        expect(particles[1]?.find('[data-level-own]').exists()).toBe(false)
        expect(checked(resources, 'particle')).toEqual(['particle-engine'])
        expect(resources.findAll('[data-level-own]')).toHaveLength(1)
    })

    it("doesn't remount when the effective choice is unchanged", async () => {
        localStorage.setItem(
            'watchSettings',
            JSON.stringify({ resources: { skin: 'skin-gone', effect: null, particle: null } }),
        )
        const wrapper = await start()
        let resources = await openResources(wrapper)
        // The vanished skin plays the level's own, so that is the one shown picked.
        expect(checked(resources, 'skin')).toEqual(['skin-b'])
        await choice(resources, 'skin', 'skin-b').trigger('click')
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(1)
        expect(saved().resources?.skin).toBeNull()

        resources = await openResources(wrapper)
        await choice(resources, 'skin', 'skin-a').trigger('click')
        await choice(resources, 'skin', 'skin-b').trigger('click')
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(1)
    })

    it('saves and remounts on Apply, and does nothing on Cancel', async () => {
        const wrapper = await start()
        let resources = await openResources(wrapper)
        await choice(resources, 'skin', 'skin-a').trigger('click')
        await resources.get('[data-popup-cancel]').trigger('click')
        await flushPromises()
        expect(popup(wrapper, 'resources').exists()).toBe(false)
        expect(saved().resources?.skin ?? null).toBeNull()

        await wrapper.get('[data-entry="resources"] button').trigger('click')
        resources = popup(wrapper, 'resources')
        expect(checked(resources, 'skin')).toEqual(['skin-b'])
        await choice(resources, 'skin', 'skin-a').trigger('click')
        await resources.get('[data-popup-close]').trigger('click')
        await flushPromises()
        expect(saved().resources?.skin ?? null).toBeNull()

        await wrapper.get('[data-settings-button]').trigger('click')
        await wrapper.get('[data-entry="resources"] button').trigger('click')
        await popup(wrapper, 'resources').get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(1)

        vi.mocked(mountWatchPreview).mockResolvedValueOnce(fakePlayer() as never)
        await wrapper.get('[data-settings-button]').trigger('click')
        resources = await openResources(wrapper)
        await choice(resources, 'skin', 'skin-a').trigger('click')
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()

        expect(popup(wrapper, 'resources').exists()).toBe(false)
        expect(saved().resources).toEqual({ skin: 'skin-a', effect: null, particle: null })
        expect(mountWatchPreview).toHaveBeenCalledTimes(2)
        expect(vi.mocked(mountWatchPreview).mock.calls[1]?.[1]).toMatchObject({
            skin: { data: 'skin-a-data', texture: 'skin-a-tex' },
        })
    })

    it('ignores Apply while a remount is loading', async () => {
        const wrapper = await start()
        let resources = await openResources(wrapper)
        await choice(resources, 'skin', 'skin-a').trigger('click')
        const finish = mountsLater()
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(2)

        resources = await openResources(wrapper)
        await choice(resources, 'skin', 'skin-b').trigger('click')
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(2)
        expect(saved().resources?.skin).toBe('skin-a')

        finish(fakePlayer())
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(2)
    })

    it('disables Apply while the player is loading', async () => {
        const wrapper = await start()
        let resources = await openResources(wrapper)
        expect(resources.get('[data-popup-apply]').attributes('inert')).toBeUndefined()
        await choice(resources, 'skin', 'skin-a').trigger('click')
        const finish = mountsLater()
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()

        resources = await openResources(wrapper)
        expect(resources.get('[data-popup-apply]').attributes('inert')).toBeDefined()
        await resources.get('[data-popup-cancel]').trigger('click')
        await wrapper.get('[data-entry="options"] button').trigger('click')
        expect(
            popup(wrapper, 'options').get('[data-popup-apply]').attributes('inert'),
        ).toBeDefined()
        await popup(wrapper, 'options').get('[data-popup-cancel]').trigger('click')

        finish(fakePlayer())
        await flushPromises()
        resources = await openResources(wrapper)
        expect(resources.get('[data-popup-apply]').attributes('inert')).toBeUndefined()
    })

    it('shows the error state when the remounted player fails', async () => {
        const first = fakePlayer()
        const wrapper = await start(first)
        const resources = await openResources(wrapper)
        await choice(resources, 'particle', 'particle-a').trigger('click')
        vi.mocked(mountWatchPreview).mockRejectedValueOnce(new Error('broken'))
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()

        expect(wrapper.text()).toContain('Failed to create the player for "Test Level".')
        expect(wrapper.find('[data-watch-area]').exists()).toBe(false)
        expect(first.dispose).toHaveBeenCalledTimes(1)
    })

    it("says so when the resource lists can't be read", async () => {
        vi.mocked(fetchResources).mockReset().mockRejectedValue(new Error('offline'))
        const first = fakePlayer()
        const wrapper = await start(first)
        const resources = await openResources(wrapper)

        expect(resources.find('[data-resources-error]').exists()).toBe(true)
        expect(resources.find('[data-resource-kind]').exists()).toBe(false)
        expect(resources.get('[data-popup-apply]').attributes('inert')).toBeDefined()
        await resources.get('[data-popup-apply]').trigger('click')
        await flushPromises()
        expect(mountWatchPreview).toHaveBeenCalledTimes(1)
        expect(first.dispose).not.toHaveBeenCalled()
        expect(first.pause).not.toHaveBeenCalled()
        expect(saved().resources?.skin ?? null).toBeNull()
        expect(wrapper.find('[data-watch-area]').exists()).toBe(true)
    })
})

import { describe, expect, it } from 'vitest'
import {
    createOptionApplier,
    HIDDEN_OPTIONS,
    isIdentity,
    optionState,
    touchTransformFor,
    type OptionsPlayer,
    type TouchTransform,
} from '../options'

const context = { isReplay: false, available: true }

describe('optionState', () => {
    it('hides scoring, input and unused options everywhere', () => {
        for (const name of HIDDEN_OPTIONS)
            for (const isReplay of [false, true])
                expect(optionState(name, { ...context, isReplay }), name).toBe('hidden')
    })

    it('lists touch input in replays only', () => {
        expect(optionState('Show touch input.', context)).toBe('hidden')
        expect(optionState('Show touch input.', { ...context, isReplay: true })).toBe('shown')
    })

    it('greys out, never hides, Orientation always and the speed in replays', () => {
        expect(optionState('Orientation', context)).toBe('greyed')
        expect(optionState('Orientation', { ...context, isReplay: true })).toBe('greyed')
        expect(optionState('#SPEED', { ...context, isReplay: true })).toBe('greyed')
        expect(optionState('#SPEED', context)).toBe('shown')
    })

    it('lets a replay take any Mirror, since its touches follow', () => {
        expect(optionState('#MIRROR', { ...context, isReplay: true })).toBe('shown')
    })

    it("greys out options the engine doesn't read", () => {
        expect(optionState('Anything', { ...context, available: false })).toBe('greyed')
    })
})

// Where minimai draws button `b` (1..8, clockwise from the top right) on the landscape screen: on the ring at its
// angle, mirrored, around the ring's centre at its size, then turned by the Orientation; worked out on its own here.
const DEGREES = [0, 180, 90, -90]
const AXES: Partial<Record<number, number>> = { 1: 90, 2: 0, 4: -45, 5: 45 }
const buttonOnScreen = (options: Record<string, number>, button: number): [number, number] => {
    const view = 67.5 - 45 * (button - 1)
    const axis = AXES[options['#MIRROR'] ?? 0]
    const mirrored =
        axis !== undefined ? 2 * axis - view : options['#MIRROR'] === 3 ? view + 180 : view
    const radius = 0.875 * (options['Ring Size'] ?? 1)
    const radians = (mirrored * Math.PI) / 180
    const x = radius * Math.cos(radians)
    const y = (options['Ring Y Offset'] ?? 0) + radius * Math.sin(radians)
    const turn = ((DEGREES[options.Orientation ?? 0] ?? 0) * Math.PI) / 180
    return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]
}
const moved = ([a, b, c, d, e, f]: TouchTransform, [x, y]: [number, number]) => [
    a * x + c * y + e,
    b * x + d * y + f,
]

describe('touchTransformFor', () => {
    it('leaves the touches alone when the replay plays as recorded', () => {
        const recorded = { Orientation: 2, '#MIRROR': 4, 'Ring Size': 0.9, 'Ring Y Offset': 0.1 }
        expect(isIdentity(touchTransformFor(recorded, recorded))).toBe(true)
    })

    it('puts every recorded touch on its note, whatever plays', () => {
        const rings = [
            { 'Ring Size': 1, 'Ring Y Offset': 0 },
            { 'Ring Size': 0.8, 'Ring Y Offset': -0.2 },
            { 'Ring Size': 1.2, 'Ring Y Offset': 0.35 },
        ]
        for (const recordedOrientation of [0, 1, 2, 3])
            for (const recordedMirror of [0, 1, 2, 3, 4, 5])
                for (const orientation of [0, 1, 2, 3])
                    for (const mirror of [0, 1, 2, 3, 4, 5])
                        for (const [from, to] of [
                            [rings[0], rings[0]],
                            [rings[1], rings[2]],
                        ] as const) {
                            const recorded = {
                                Orientation: recordedOrientation,
                                '#MIRROR': recordedMirror,
                                ...from,
                            }
                            const playing = { Orientation: orientation, '#MIRROR': mirror, ...to }
                            const transform = touchTransformFor(recorded, playing)
                            for (let button = 1; button <= 8; button++) {
                                const [x, y] = moved(transform, buttonOnScreen(recorded, button))
                                const [ex, ey] = buttonOnScreen(playing, button)
                                expect(
                                    x,
                                    JSON.stringify({ recorded, playing, button }),
                                ).toBeCloseTo(ex, 6)
                                expect(
                                    y,
                                    JSON.stringify({ recorded, playing, button }),
                                ).toBeCloseTo(ey, 6)
                            }
                        }
    })

    it('turns the touches a quarter turn for a landscape replay played in portrait', () => {
        expect(touchTransformFor({ Orientation: 0 }, { Orientation: 2 })).toEqual([
            0, 1, -1, 0, 0, 0,
        ])
    })
})

const fakePlayer = (init: {
    isReplay?: boolean
    recorded?: Record<string, number> | null
    override?: boolean
    viewer?: Record<string, number>
    names?: string[]
    standard?: string[]
    setOptions?: (options: Record<string, number>) => Promise<void>
}) => {
    const calls: unknown[][] = []
    const state = { override: init.override ?? false }
    const player: OptionsPlayer = {
        isReplay: init.isReplay ?? false,
        get overrideReplayOptions() {
            return state.override
        },
        engineOptions: [
            ...(init.names ?? ['#SPEED', 'Orientation', '#MIRROR', 'A', 'B']).map((name) => ({
                name,
            })),
            ...(init.standard ?? []).map((name) => ({ name, standard: true })),
        ] as unknown as OptionsPlayer['engineOptions'],
        getOptions: () => init.viewer ?? {},
        getRecordedOptions: () => init.recorded ?? null,
        setOptions: async (options) => {
            calls.push(['setOptions', options])
            await init.setOptions?.(options)
        },
        setOverrideReplayOptions: (enabled) => {
            calls.push(['override', enabled])
            state.override = enabled
            return Promise.resolve()
        },
    }
    return { player, calls }
}

describe('createOptionApplier', () => {
    it("sets a level watch's changes as they are", async () => {
        const { player, calls } = fakePlayer({})
        await createOptionApplier(player)({ '#SPEED': 1.5 })
        expect(calls).toEqual([['setOptions', { '#SPEED': 1.5 }]])
    })

    it("starts a replay's own options from the recorded ones on the first change", async () => {
        const { player, calls } = fakePlayer({
            isReplay: true,
            recorded: { Orientation: 2, '#MIRROR': 0, A: 1 },
        })
        await createOptionApplier(player)({ B: 2 })
        expect(calls).toEqual([
            ['setOptions', { Orientation: 2, '#MIRROR': 0, A: 1, B: 2 }],
            ['override', true],
        ])
    })

    it('turns the override on for a replay with no recorded options', async () => {
        const { player, calls } = fakePlayer({ isReplay: true })
        const apply = createOptionApplier(player)
        await apply({ A: 1 })
        await apply({ A: 2 })
        expect(calls).toEqual([
            ['setOptions', { A: 1 }],
            ['override', true],
            ['setOptions', { A: 2 }],
        ])
    })

    it('never sends the speed in a replay', async () => {
        const { player, calls } = fakePlayer({
            isReplay: true,
            recorded: { '#SPEED': 1.5, A: 1 },
        })
        const apply = createOptionApplier(player)
        await apply({ '#SPEED': 2 })
        expect(calls).toEqual([])
        await apply({ B: 2, '#SPEED': 2 })
        expect(calls).toEqual([
            ['setOptions', { A: 1, B: 2 }],
            ['override', true],
        ])
    })

    it('never changes the options a replay locks, as the player refuses them', async () => {
        const { player, calls } = fakePlayer({
            isReplay: true,
            recorded: { 'Life Challenge': 1, A: 1 },
            standard: ['Life Challenge'],
        })
        const apply = createOptionApplier(player)
        await apply({ 'Life Challenge': 0, B: 2 })
        expect(calls).toEqual([
            ['setOptions', { 'Life Challenge': 1, A: 1, B: 2 }],
            ['override', true],
        ])
        await apply({ 'Life Challenge': 0 })
        expect(calls).toHaveLength(2)
    })

    it("changes a replay's Orientation as asked, leaving its Mirror as recorded", async () => {
        const { player, calls } = fakePlayer({
            isReplay: true,
            recorded: { Orientation: 2, '#MIRROR': 0 },
        })
        await createOptionApplier(player)({ Orientation: 0 })
        expect(calls).toEqual([
            ['setOptions', { Orientation: 0, '#MIRROR': 0 }],
            ['override', true],
        ])
    })

    it('sends nothing to a replay when the change leaves what plays as it is', async () => {
        const recorded = { Orientation: 0, '#MIRROR': 0, A: 1 }
        const { player, calls } = fakePlayer({ isReplay: true, recorded, viewer: recorded })
        await createOptionApplier(player)({ Orientation: 0 })
        expect(calls).toEqual([])
    })

    it("drops options the engine doesn't have", async () => {
        const { player, calls } = fakePlayer({ names: ['A'] })
        const apply = createOptionApplier(player)
        await apply({ Old: 1, A: 2 })
        expect(calls).toEqual([['setOptions', { A: 2 }]])
        calls.length = 0
        await apply({ Old: 1 })
        await apply({})
        expect(calls).toEqual([])
    })

    it('applies one change at a time', async () => {
        let release: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        const { player, calls } = fakePlayer({
            setOptions: (options) => (options.A === 1 ? gate : Promise.resolve()),
        })
        const apply = createOptionApplier(player)
        const first = apply({ A: 1 })
        const second = apply({ A: 2 })
        await Promise.resolve()
        await Promise.resolve()
        expect(calls).toEqual([['setOptions', { A: 1 }]])
        release()
        await Promise.all([first, second])
        expect(calls).toEqual([
            ['setOptions', { A: 1 }],
            ['setOptions', { A: 2 }],
        ])
    })

    it('reports a failed change to its caller and carries on', async () => {
        const { player, calls } = fakePlayer({
            setOptions: (options) =>
                options.A === 1 ? Promise.reject(new Error('boom')) : Promise.resolve(),
        })
        const apply = createOptionApplier(player)
        const first = apply({ A: 1 })
        const second = apply({ A: 2 })
        await expect(first).rejects.toThrow('boom')
        await second
        expect(calls.at(-1)).toEqual(['setOptions', { A: 2 }])
    })
})

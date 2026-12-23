import type { WatchPreview } from '@untitledcharts/sonolus-next-rush-preview'

export const HIDDEN_OPTIONS: readonly string[] = [
    'Strict Slide Judgment',
    'Life Challenge',
    'Critical Perfect Loss',
    'Perfect Loss',
    'Great Loss',
    'Good Loss',
    'Miss Loss',
    'End at 0 Life',
    'Note Radius',
    'Touch Radius',
    'Button Size',
    'Button Angle',
    'Sonolus Judgment',
    'Record touch input',
]

export type OptionState = 'hidden' | 'greyed' | 'shown'

export const optionState = (
    name: string,
    context: { isReplay: boolean; available: boolean },
): OptionState => {
    if (HIDDEN_OPTIONS.includes(name)) return 'hidden'
    if (name === 'Show touch input.' && !context.isReplay) return 'hidden'
    if (!context.available) return 'greyed'
    if (name === 'Orientation') return 'greyed'
    if (name === '#SPEED' && context.isReplay) return 'greyed'
    return 'shown'
}

// A replay's touches are stored in Sonolus's screen, which is always landscape. minimai lays the chart out in its view
// around the ring, at (0, Ring Y Offset) with a radius of Ring Size (`layout_ring_point` in lib/layout.py); the Mirror
// reflects the buttons across an axis through a D sensor, or turns them a half turn (`get_mirror_axis` in lib/game.py);
// and the Orientation turns the view onto the screen, counterclockwise (`get_orientation_angle` in lib/layout.py).
// Played with other options, the recorded touches move the way the chart did: back from the recorded screen into the
// chart, then out through the options playing. The result is an affine transform in the screen's units (y up), in
// DOMMatrix order: x' = a·x + c·y + e, y' = b·x + d·y + f.
export type TouchTransform = [number, number, number, number, number, number]

const ORIENTATION_ANGLES = [0, 180, 90, -90]
const MIRROR_AXES: Partial<Record<number, number>> = { 1: 90, 2: 0, 4: -45, 5: 45 }

// A 2×2 matrix, row by row.
type Matrix = [number, number, number, number]

const multiply = ([a, b, c, d]: Matrix, [e, f, g, h]: Matrix): Matrix => [
    a * e + b * g,
    a * f + b * h,
    c * e + d * g,
    c * f + d * h,
]

const apply = ([a, b, c, d]: Matrix, [x, y]: [number, number]): [number, number] => [
    a * x + b * y,
    c * x + d * y,
]

const turn = (degrees: number): Matrix => {
    const radians = (degrees * Math.PI) / 180
    const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
    return [cos, -sin, sin, cos]
}

// Each Mirror is its own inverse: a reflection, a half turn, or nothing.
const mirrorMatrix = (mirror: number): Matrix => {
    const axis = MIRROR_AXES[mirror]
    if (axis !== undefined) {
        const radians = (2 * axis * Math.PI) / 180
        return [Math.cos(radians), Math.sin(radians), Math.sin(radians), -Math.cos(radians)]
    }
    return mirror === 3 ? [-1, 0, 0, -1] : [1, 0, 0, 1]
}

const layoutOf = (options: Record<string, number>) => ({
    angle: ORIENTATION_ANGLES[options.Orientation ?? 0] ?? 0,
    mirror: mirrorMatrix(options['#MIRROR'] ?? 0),
    center: [0, options['Ring Y Offset'] ?? 0] as [number, number],
    size: options['Ring Size'] ?? 1,
})

const tidy = (value: number) => (Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(9)))

export const touchTransformFor = (
    recorded: Record<string, number>,
    playing: Record<string, number>,
): TouchTransform => {
    const from = layoutOf(recorded)
    const to = layoutOf(playing)
    const scale = to.size / (from.size || 1)
    // screen' = turn(to) · (center(to) + scale · mirror(to) · mirror(from) · (turn(-from) · screen − center(from)))
    const chart = multiply(to.mirror, from.mirror)
    const [m00, m01, m10, m11] = multiply(turn(to.angle), multiply(chart, turn(-from.angle)))
    const shifted = apply(chart, from.center)
    const [e, f] = apply(turn(to.angle), [
        to.center[0] - scale * shifted[0],
        to.center[1] - scale * shifted[1],
    ])
    return [m00 * scale, m10 * scale, m01 * scale, m11 * scale, e, f].map(tidy) as TouchTransform
}

export const isIdentity = (transform: TouchTransform) =>
    transform.every((value, index) => value === [1, 0, 0, 1, 0, 0][index])

export type OptionsPlayer = Pick<
    WatchPreview,
    | 'isReplay'
    | 'overrideReplayOptions'
    | 'engineOptions'
    | 'getOptions'
    | 'getRecordedOptions'
    | 'setOptions'
    | 'setOverrideReplayOptions'
>

const withoutSpeed = (options: Record<string, number> | null) => {
    if (!options) return null
    return Object.fromEntries(Object.entries(options).filter(([name]) => name !== '#SPEED'))
}

export const createOptionApplier = (
    player: OptionsPlayer,
): ((changes: Record<string, number>) => Promise<void>) => {
    let tail: Promise<void> = Promise.resolve()
    let overridden = false

    const known = (options: Record<string, number>) => {
        const names = new Set(player.engineOptions.map((option) => option.name))
        return Object.fromEntries(Object.entries(options).filter(([name]) => names.has(name)))
    }

    // A replay plays the engine's standard options and the speed as recorded, and refuses a change to them.
    const locked = new Set([
        '#SPEED',
        ...player.engineOptions.filter((option) => option.standard).map((option) => option.name),
    ])

    const run = async (changes: Record<string, number>) => {
        const wanted = player.isReplay
            ? Object.fromEntries(
                  Object.entries(known(changes)).filter(([name]) => !locked.has(name)),
              )
            : known(changes)
        if (Object.keys(wanted).length === 0) return

        const recorded = player.isReplay ? withoutSpeed(player.getRecordedOptions()) : null
        const own = overridden || player.overrideReplayOptions

        if (!recorded) {
            await player.setOptions(wanted)
            if (player.isReplay && !own) {
                await player.setOverrideReplayOptions(true)
                overridden = true
            }
            return
        }

        const playing = player.getOptions()
        const unchanged = (options: Record<string, number>) =>
            Object.entries(options).every(([name, value]) => playing[name] === value)

        // The touches follow whatever plays (touchTransformFor), so any option can change.
        if (!own) {
            const options = known({ ...recorded, ...wanted })
            if (unchanged(options)) return
            await player.setOptions(options)
            await player.setOverrideReplayOptions(true)
            overridden = true
            return
        }

        const options = known(wanted)
        if (unchanged(options)) return
        await player.setOptions(options)
    }

    return (changes) => {
        const result = tail.then(() => run(changes))
        tail = result.catch(() => undefined)
        return result
    }
}

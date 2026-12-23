import { describe, expect, it } from 'vitest'
import {
    BREAKDOWN_OPTION,
    breakdownValue,
    DEFAULT_WATCH_SETTINGS,
    loadWatchSettings,
    saveWatchSettings,
    type WatchSettings,
} from '../settings'

const fakeStorage = (initial: Record<string, string> = {}) => {
    const map = new Map(Object.entries(initial))
    return {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => void map.set(key, value),
    }
}

describe('watch settings', () => {
    it('starts from the defaults', () => {
        expect(loadWatchSettings(fakeStorage())).toEqual(DEFAULT_WATCH_SETTINGS)
        expect(DEFAULT_WATCH_SETTINGS).toEqual({
            showFps: false,
            breakdown: { enabled: true, opacity: 1 },
            resources: { skin: null, effect: null, particle: null },
            tapIndicators: {},
            levelOptions: {},
            volume: { music: 1, sfx: 1 },
        })
    })

    it('keeps what was saved', () => {
        const settings: WatchSettings = {
            showFps: true,
            breakdown: { enabled: false, opacity: 0.4 },
            resources: { skin: 'skin-one', effect: null, particle: 'particle-one' },
            tapIndicators: { enabled: true, size: 2, color: '#ffffff' },
            levelOptions: { Speed: 1.5, Mirror: 1 },
            volume: { music: 0.8, sfx: 0 },
        }
        const storage = fakeStorage()
        saveWatchSettings(settings, storage)
        expect(loadWatchSettings(storage)).toEqual(settings)
    })

    it('ignores a broken or wrongly typed value', () => {
        expect(loadWatchSettings(fakeStorage({ watchSettings: '{' }))).toEqual(
            DEFAULT_WATCH_SETTINGS,
        )

        const loaded = loadWatchSettings(
            fakeStorage({
                watchSettings: JSON.stringify({
                    showFps: 'yes',
                    breakdown: { enabled: true, opacity: 3 },
                    resources: { skin: 5, effect: 'effect-one' },
                    tapIndicators: [],
                    levelOptions: { Speed: 'fast' },
                }),
            }),
        )
        expect(loaded).toEqual({
            ...DEFAULT_WATCH_SETTINGS,
            showFps: false,
            resources: { skin: null, effect: 'effect-one', particle: null },
        })
    })

    it('drops saved tap indicator values the player would refuse, keeping the rest', () => {
        const tapIndicators = {
            enabled: 'yes',
            skin: 'gone',
            size: 2,
            opacity: '0.5',
            color: 'white',
            outline: '#000000',
            motion: 'smooth',
            trail: null,
            trailStyle: 'old',
            release: 'fade',
            renamed: 1,
        }
        expect(
            loadWatchSettings(fakeStorage({ watchSettings: JSON.stringify({ tapIndicators }) }))
                .tapIndicators,
        ).toEqual({
            size: 2,
            outline: '#000000',
            motion: 'smooth',
            release: 'fade',
        })
    })

    it('ignores an old stored Lock orientation', () => {
        const loaded = loadWatchSettings(
            fakeStorage({
                watchSettings: JSON.stringify({ showFps: true, lockOrientation: false }),
            }),
        )
        expect(loaded).toEqual({ ...DEFAULT_WATCH_SETTINGS, showFps: true })
        expect('lockOrientation' in loaded).toBe(false)
    })

    it('turns the breakdown off with 0 and keeps its opacity otherwise', () => {
        expect(breakdownValue({ enabled: false, opacity: 0.4 })).toBe(0)
        expect(breakdownValue({ enabled: true, opacity: 0.4 })).toBe(0.4)
        expect(BREAKDOWN_OPTION).toBe('Show judgment breakdown in watch mode')
    })

    it('keeps the volumes as saved, or the default for a broken value', () => {
        const load = (volume: unknown) =>
            loadWatchSettings(fakeStorage({ watchSettings: JSON.stringify({ volume }) })).volume

        expect(load({ music: 0.25, sfx: 0 })).toEqual({ music: 0.25, sfx: 0 })
        expect(load({ music: 2, sfx: 0.5 })).toEqual({ music: 1, sfx: 0.5 })
        expect(load({ music: -1, sfx: 'loud' })).toEqual({ music: 1, sfx: 1 })
        expect(load(5)).toEqual({ music: 1, sfx: 1 })
        expect(load(undefined)).toEqual({ music: 1, sfx: 1 })
    })
})

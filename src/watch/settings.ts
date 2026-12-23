import { tapIndicatorChoices, type TapIndicators } from '@untitledcharts/sonolus-next-rush-preview'
import type { ResourceKind } from './resources'

export type WatchSettings = {
    showFps: boolean
    breakdown: { enabled: boolean; opacity: number }
    resources: Record<ResourceKind, string | null>
    tapIndicators: Partial<TapIndicators>
    levelOptions: Record<string, number>
    volume: { music: number; sfx: number }
}

export const DEFAULT_WATCH_SETTINGS: WatchSettings = {
    showFps: false,
    breakdown: { enabled: true, opacity: 1 },
    resources: { skin: null, effect: null, particle: null },
    tapIndicators: {},
    levelOptions: {},
    volume: { music: 1, sfx: 1 },
}

const KEY = 'watchSettings'

export const BREAKDOWN_OPTION = 'Show judgment breakdown in watch mode'

export const breakdownValue = (breakdown: WatchSettings['breakdown']): number =>
    breakdown.enabled ? breakdown.opacity : 0

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback)

const name = (value: unknown) => (typeof value === 'string' ? value : null)

const parseBreakdown = (value: unknown): WatchSettings['breakdown'] => {
    const fallback = DEFAULT_WATCH_SETTINGS.breakdown
    if (!isRecord(value)) return { ...fallback }
    const { opacity } = value
    return {
        enabled: bool(value.enabled, fallback.enabled),
        opacity:
            typeof opacity === 'number' && opacity >= 0 && opacity <= 1
                ? opacity
                : fallback.opacity,
    }
}

const level = (value: unknown, fallback: number) =>
    typeof value === 'number' && value >= 0 && value <= 1 ? value : fallback

const parseVolume = (value: unknown): WatchSettings['volume'] => {
    const fallback = DEFAULT_WATCH_SETTINGS.volume
    const source = isRecord(value) ? value : {}
    return { music: level(source.music, fallback.music), sfx: level(source.sfx, fallback.sfx) }
}

const parseResources = (value: unknown): WatchSettings['resources'] => {
    const source = isRecord(value) ? value : {}
    return { skin: name(source.skin), effect: name(source.effect), particle: name(source.particle) }
}

// Each saved tap indicator value the player takes: it refuses the whole set over one it doesn't, at every load, so
// one left from an older player version (a renamed choice) is dropped instead.
const tapIndicatorValid: Record<keyof TapIndicators, (value: unknown) => boolean> = {
    enabled: (value) => typeof value === 'boolean',
    skin: (value) => (tapIndicatorChoices.skin as readonly unknown[]).includes(value),
    size: (value) => typeof value === 'number' && Number.isFinite(value),
    opacity: (value) => typeof value === 'number' && Number.isFinite(value),
    color: (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
    outline: (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
    motion: (value) => (tapIndicatorChoices.motion as readonly unknown[]).includes(value),
    trail: (value) => typeof value === 'number' && Number.isFinite(value),
    trailStyle: (value) => (tapIndicatorChoices.trailStyle as readonly unknown[]).includes(value),
    release: (value) => (tapIndicatorChoices.release as readonly unknown[]).includes(value),
}

const parseTapIndicators = (value: unknown): Partial<TapIndicators> => {
    if (!isRecord(value)) return {}
    return Object.fromEntries(
        Object.entries(value).filter(
            ([key, v]) =>
                Object.hasOwn(tapIndicatorValid, key) &&
                tapIndicatorValid[key as keyof TapIndicators](v),
        ),
    )
}

const parseLevelOptions = (value: unknown): Record<string, number> => {
    if (!isRecord(value)) return {}
    const entries = Object.entries(value)
    if (!entries.every(([, v]) => typeof v === 'number' && Number.isFinite(v))) return {}
    return Object.fromEntries(entries) as Record<string, number>
}

export const loadWatchSettings = (
    storage: Pick<Storage, 'getItem'> = localStorage,
): WatchSettings => {
    let parsed: unknown
    try {
        parsed = JSON.parse(storage.getItem(KEY) ?? 'null')
    } catch {
        parsed = null
    }
    const saved = isRecord(parsed) ? parsed : {}
    return {
        showFps: bool(saved.showFps, DEFAULT_WATCH_SETTINGS.showFps),
        breakdown: parseBreakdown(saved.breakdown),
        resources: parseResources(saved.resources),
        tapIndicators: parseTapIndicators(saved.tapIndicators),
        levelOptions: parseLevelOptions(saved.levelOptions),
        volume: parseVolume(saved.volume),
    }
}

export const saveWatchSettings = (
    settings: WatchSettings,
    storage: Pick<Storage, 'setItem'> = localStorage,
): void => {
    storage.setItem(KEY, JSON.stringify(settings))
}

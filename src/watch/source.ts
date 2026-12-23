import type { LevelItem, ReplayItem, Srl, UseItem } from '@sonolus/core'
import type { PreviewSource } from '@untitledcharts/sonolus-next-rush-preview'

export class WatchSourceError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'WatchSourceError'
    }
}

type Files<K extends string> = Partial<Record<K, Srl | null | undefined>>

const address = (file: Srl | null | undefined) => file?.url ?? undefined

const pick = <K extends string>(item: Files<K> | undefined, keys: K[]) => {
    if (!item) return undefined

    const result = {} as Record<K, string>
    for (const key of keys) {
        const url = address(item[key])
        if (!url) return undefined
        result[key] = url
    }
    return result
}

const chosen = <T>(use: UseItem<T> | undefined, fallback: T | undefined) =>
    use && !use.useDefault ? use.item : fallback

export const buildSource = (level: LevelItem, replay?: ReplayItem): PreviewSource => {
    const { engine } = level
    const watch = address(engine.watchData)
    const data = address(level.data)
    const configuration = address(engine.configuration)
    if (!watch) throw new WatchSourceError('The level’s engine has no watch data.')
    if (!data || !configuration) throw new WatchSourceError('The level has no data.')

    const source: PreviewSource = { watch, level: data, configuration }

    const rom = address(engine.rom)
    if (rom) source.rom = rom
    const bgm = address(level.bgm)
    if (bgm) source.bgm = bgm

    const skin = pick(chosen(level.useSkin, engine.skin), ['data', 'texture'])
    if (skin) source.skin = skin

    const effect = pick(chosen(level.useEffect, engine.effect), ['data', 'audio'])
    if (effect) source.effect = effect

    const particle = pick(chosen(level.useParticle, engine.particle), ['data', 'texture'])
    if (particle) source.particle = particle

    const background = pick(chosen(level.useBackground, engine.background), [
        'image',
        'data',
        'configuration',
    ])
    if (background) source.background = background

    if (replay) {
        const replayData = address(replay.data)
        const replayConfiguration = address(replay.configuration)
        if (!replayData || !replayConfiguration)
            throw new WatchSourceError('The replay has no data.')
        source.replay = { data: replayData, configuration: replayConfiguration }
    }

    return source
}

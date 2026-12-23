import type { LevelItem, ReplayItem } from '@sonolus/core'
import { describe, expect, it } from 'vitest'
import { buildSource, WatchSourceError } from '../source'

const file = (path: string) => ({ hash: path, url: path })
const server = (kind: string, name: string) => file(`/sonolus/repository/${kind}/${name}`)

const part = (kind: string, name: string, fields: string[]) => ({
    name,
    version: 1,
    title: 'Test Part',
    subtitle: '',
    author: '',
    tags: [],
    thumbnail: server(kind, `${name}-thumbnail`),
    ...Object.fromEntries(fields.map((field) => [field, server(kind, `${name}-${field}`)])),
})

const engine = () => ({
    name: 'engine-one',
    title: 'Test Engine',
    skin: part('SkinData', 'engine-skin', ['data', 'texture']),
    background: part('BackgroundData', 'engine-background', ['data', 'image', 'configuration']),
    effect: part('EffectData', 'engine-effect', ['data', 'audio']),
    particle: part('ParticleData', 'engine-particle', ['data', 'texture']),
    thumbnail: server('EngineThumbnail', 'engine-one'),
    playData: server('EnginePlayData', 'engine-one'),
    watchData: server('EngineWatchData', 'engine-one'),
    previewData: server('EnginePreviewData', 'engine-one'),
    tutorialData: server('EngineTutorialData', 'engine-one'),
    rom: server('EngineRom', 'engine-one'),
    configuration: server('EngineConfiguration', 'engine-one'),
})

const defaultLevel = () =>
    ({
        name: 'level-one',
        title: 'Test Song',
        engine: engine(),
        useSkin: { useDefault: true },
        useBackground: { useDefault: true },
        useEffect: { useDefault: true },
        useParticle: { useDefault: true },
        cover: server('LevelCover', 'level-one'),
        bgm: server('LevelBgm', 'level-one'),
        data: server('LevelData', 'level-one'),
    }) as unknown as LevelItem

const ownLevel = () =>
    ({
        ...defaultLevel(),
        useSkin: { useDefault: false, item: part('SkinData', 'own-skin', ['data', 'texture']) },
        useBackground: {
            useDefault: false,
            item: part('BackgroundData', 'own-background', ['data', 'image', 'configuration']),
        },
        useEffect: { useDefault: false, item: part('EffectData', 'own-effect', ['data', 'audio']) },
        useParticle: {
            useDefault: false,
            item: part('ParticleData', 'own-particle', ['data', 'texture']),
        },
    }) as unknown as LevelItem

const replayOf = (level: LevelItem) =>
    ({
        name: 'replay-one',
        title: 'Test Replay',
        level,
        data: file('/sonolus/repository/ReplayData/replay-one'),
        configuration: file('/sonolus/repository/ReplayConfiguration/replay-one'),
    }) as unknown as ReplayItem

describe('buildSource', () => {
    it("takes the engine's watch data, configuration and rom, and the level's data and music", () => {
        const level = defaultLevel()
        const source = buildSource(level)

        expect(source.watch).toBe(level.engine.watchData.url)
        expect(source.configuration).toBe(level.engine.configuration.url)
        expect(source.rom).toBe(level.engine.rom?.url)
        expect(source.level).toBe(level.data.url)
        expect(source.bgm).toBe(level.bgm.url)
    })

    it("takes the level's own skin, effect, particle and background over the engine's", () => {
        const level = ownLevel()
        const source = buildSource(level)

        expect(source.skin).toEqual({
            data: '/sonolus/repository/SkinData/own-skin-data',
            texture: '/sonolus/repository/SkinData/own-skin-texture',
        })
        expect(source.effect).toEqual({
            data: '/sonolus/repository/EffectData/own-effect-data',
            audio: '/sonolus/repository/EffectData/own-effect-audio',
        })
        expect(source.particle).toEqual({
            data: '/sonolus/repository/ParticleData/own-particle-data',
            texture: '/sonolus/repository/ParticleData/own-particle-texture',
        })
        expect(source.background).toEqual({
            image: '/sonolus/repository/BackgroundData/own-background-image',
            data: '/sonolus/repository/BackgroundData/own-background-data',
            configuration: '/sonolus/repository/BackgroundData/own-background-configuration',
        })
    })

    it("falls back to the engine's items when the level uses the defaults", () => {
        const source = buildSource(defaultLevel())

        expect(source.skin).toEqual({
            data: '/sonolus/repository/SkinData/engine-skin-data',
            texture: '/sonolus/repository/SkinData/engine-skin-texture',
        })
        expect(source.effect).toEqual({
            data: '/sonolus/repository/EffectData/engine-effect-data',
            audio: '/sonolus/repository/EffectData/engine-effect-audio',
        })
        expect(source.particle).toEqual({
            data: '/sonolus/repository/ParticleData/engine-particle-data',
            texture: '/sonolus/repository/ParticleData/engine-particle-texture',
        })
        expect(source.background).toEqual({
            image: '/sonolus/repository/BackgroundData/engine-background-image',
            data: '/sonolus/repository/BackgroundData/engine-background-data',
            configuration: '/sonolus/repository/BackgroundData/engine-background-configuration',
        })
    })

    it('leaves out a rom, a background or any part the item lacks', () => {
        const level = defaultLevel()
        delete (level.engine as { rom?: unknown }).rom
        delete (level.engine as { background?: unknown }).background
        delete (level.engine as { skin?: unknown }).skin
        const source = buildSource(level)

        expect('rom' in source).toBe(false)
        expect('background' in source).toBe(false)
        expect('skin' in source).toBe(false)
        expect('effect' in source).toBe(true)
    })

    it('keeps relative and absolute addresses as the item gives them', () => {
        const level = defaultLevel()
        level.data = {
            hash: 'abc',
            url: 'https://files.example/level/data/abc',
        }
        const source = buildSource(level)

        expect(source.level).toBe('https://files.example/level/data/abc')
        expect(source.watch).toBe('/sonolus/repository/EngineWatchData/engine-one')
    })

    it("adds a replay's data and configuration, and never a name", () => {
        const replay = replayOf(defaultLevel())
        const source = buildSource(replay.level, replay)

        expect(source.replay).toEqual({
            data: '/sonolus/repository/ReplayData/replay-one',
            configuration: '/sonolus/repository/ReplayConfiguration/replay-one',
        })
        expect('replay' in buildSource(replay.level)).toBe(false)
    })

    it('refuses an engine without watch data', () => {
        const level = defaultLevel()
        delete (level.engine as { watchData?: unknown }).watchData

        expect(() => buildSource(level)).toThrow(WatchSourceError)
    })
})

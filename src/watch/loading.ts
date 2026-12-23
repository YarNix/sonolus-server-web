import { i18n } from '@/i18n'
import type { PreviewSource } from '@untitledcharts/sonolus-next-rush-preview'
import { reactive } from 'vue'

export type LoadingState = {
    label: string | null
    loaded: number
    total: number | null
    phase: 'files' | 'preparing'
    progress: number
}

type Item = keyof ReturnType<typeof items>

const items = () => i18n.value.watchLoading.item

// A file that failed to download, with the label the loading line shows for it.
export class WatchFileError extends Error {
    constructor(
        readonly label: string,
        message: string,
        options?: ErrorOptions,
    ) {
        super(message, options)
        this.name = 'WatchFileError'
    }
}

type Entry = { label: string; loaded: number; total: number | null; done: boolean }

// `cache` keeps the bytes fetched during one visit to the page, so a reload doesn't download them
// again. Each load gets its own copy, since the player may hand its buffer to a worker.
export const createLoadingTracker = (signal?: AbortSignal, cache?: Map<string, Uint8Array>) => {
    const state = reactive<LoadingState>({
        label: null,
        loaded: 0,
        total: null,
        phase: 'files',
        progress: 0,
    })
    const entries: Entry[] = []
    // The player's own progress, which only counts once every file it asked for has arrived.
    let prepared: number | null = null

    const show = () => {
        const current = [...entries].reverse().find((entry) => !entry.done)
        if (!current) {
            if (prepared !== null) {
                state.phase = 'preparing'
                state.progress = prepared
            } else if (entries.length > 0) {
                state.progress = 1
            }
            return
        }
        state.phase = 'files'
        state.label = current.label
        state.loaded = current.loaded
        state.total = current.total
        state.progress = current.total ? Math.min(1, current.loaded / current.total) : 0
    }

    const fetchBytes = async (url: string, item: Item, entry: Entry): Promise<Uint8Array> => {
        const response = await fetch(url, { signal })
        if (!response.ok) throw new Error(`${url} (${item}): HTTP ${response.status}`)

        const length = Number(response.headers.get('Content-Length'))
        entry.total = length > 0 ? length : null
        show()

        if (!response.body) {
            const buffer = new Uint8Array(await response.arrayBuffer())
            entry.loaded = buffer.byteLength
            return buffer
        }

        const chunks: Uint8Array[] = []
        const reader = response.body.getReader()
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(value)
            entry.loaded += value.byteLength
            show()
        }
        const result = new Uint8Array(entry.loaded)
        let offset = 0
        for (const chunk of chunks) {
            result.set(chunk, offset)
            offset += chunk.byteLength
        }
        return result
    }

    const download = async (url: string, item: Item) => {
        const name = items()[item]
        const entry: Entry = {
            label: i18n.value.watchLoading.line.replace('{item}', name),
            loaded: 0,
            total: null,
            done: false,
        }
        entries.push(entry)
        show()
        try {
            const kept = cache?.get(url)
            if (kept) {
                entry.loaded = kept.byteLength
                entry.total = kept.byteLength
                show()
                return kept.slice()
            }
            const result = await fetchBytes(url, item, entry)
            if (!cache) return result
            cache.set(url, result)
            return result.slice()
        } catch (error) {
            if (error instanceof WatchFileError || signal?.aborted) throw error
            const message = error instanceof Error ? error.message : String(error)
            throw new WatchFileError(name, message, { cause: error })
        } finally {
            entry.done = true
            show()
        }
    }

    const fetcher = (url: unknown, item: Item) =>
        typeof url === 'string' ? () => download(url, item) : url

    const wrap = (source: PreviewSource): PreviewSource => {
        const wrapped: PreviewSource = {
            ...source,
            watch: fetcher(source.watch, 'engineWatch') as never,
            level: fetcher(source.level, 'level') as never,
            configuration: fetcher(source.configuration, 'engineConfiguration') as never,
        }
        if (source.rom !== undefined) wrapped.rom = fetcher(source.rom, 'engineRom') as never
        if (source.bgm !== undefined) wrapped.bgm = fetcher(source.bgm, 'music') as never

        const { skin, effect, particle, background, replay } = source
        if (skin && typeof skin === 'object')
            wrapped.skin = {
                ...skin,
                data: fetcher(skin.data, 'skinData'),
                texture: fetcher(skin.texture, 'skinTexture'),
            } as never
        if (effect && typeof effect === 'object')
            wrapped.effect = {
                ...effect,
                data: fetcher(effect.data, 'effectData'),
                audio: fetcher(effect.audio, 'effectAudio'),
            } as never
        if (particle && typeof particle === 'object')
            wrapped.particle = {
                ...particle,
                data: fetcher(particle.data, 'particleData'),
                texture: fetcher(particle.texture, 'particleTexture'),
            } as never
        if (background && typeof background === 'object' && 'image' in background)
            wrapped.background = {
                ...background,
                image: fetcher(background.image, 'backgroundImage'),
                data: fetcher(background.data, 'backgroundData'),
                configuration: fetcher(background.configuration, 'backgroundConfiguration'),
            } as never
        else if (background !== undefined)
            wrapped.background = fetcher(background, 'backgroundImage') as never
        if (replay && typeof replay === 'object' && 'data' in replay && 'configuration' in replay)
            wrapped.replay = {
                ...replay,
                data: fetcher(replay.data, 'replayData'),
                configuration: fetcher(replay.configuration, 'replayConfiguration'),
            } as never
        else if (typeof replay === 'string') wrapped.replay = fetcher(replay, 'replayData') as never

        return wrapped
    }

    const progress = (value: number) => {
        prepared = Math.min(1, Math.max(0, value))
        show()
    }

    return { state, wrap, progress }
}

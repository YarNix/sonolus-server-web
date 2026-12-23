import type { PreviewSource } from '@untitledcharts/sonolus-next-rush-preview'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLoadingTracker } from '../loading'

const stream = (chunks: number[]) => {
    let next = 0
    const controls: { push: () => void } = { push: () => undefined }
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            controls.push = () => {
                const size = chunks[next++]
                if (size === undefined) controller.close()
                else controller.enqueue(new Uint8Array(size))
            }
        },
    })
    return {
        body,
        push: () => {
            controls.push()
        },
    }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

const source: PreviewSource = {
    watch: 'watch-url',
    level: 'level-url',
    configuration: 'configuration-url',
    skin: { data: 'skin-data-url', texture: 'skin-texture-url' },
    effect: { data: 'effect-data-url', audio: 'effect-audio-url' },
    particle: { data: 'particle-data-url', texture: 'particle-texture-url' },
    background: { image: 'image-url', data: 'bg-data-url', configuration: 'bg-config-url' },
    replay: { data: 'replay-data-url', configuration: 'replay-config-url' },
}

describe('createLoadingTracker', () => {
    beforeEach(() => vi.unstubAllGlobals())

    it('fetches each file itself and names it while loading', async () => {
        const wrapped = createLoadingTracker().wrap(source)
        const functions = [
            wrapped.watch,
            wrapped.level,
            wrapped.configuration,
            wrapped.skin?.data,
            wrapped.skin?.texture,
            wrapped.effect?.data,
            wrapped.effect?.audio,
            wrapped.particle?.data,
            wrapped.particle?.texture,
            (wrapped.background as { image: unknown }).image,
            (wrapped.background as { data: unknown }).data,
            (wrapped.background as { configuration: unknown }).configuration,
            (wrapped.replay as { data: unknown }).data,
            (wrapped.replay as { configuration: unknown }).configuration,
        ]
        for (const entry of functions) expect(typeof entry).toBe('function')

        const first = stream([4, 6])
        const second = stream([3])
        const lengths = [{ 'Content-Length': '10' }, undefined]
        const streams = [first, second]
        const fetchMock = vi.fn(() => {
            const { body } = streams.shift() ?? stream([])
            return Promise.resolve(new Response(body, { headers: lengths.shift() }))
        })
        vi.stubGlobal('fetch', fetchMock)

        const tracker = createLoadingTracker()
        const { skin } = tracker.wrap(source)
        const texture = (skin?.texture as () => Promise<Uint8Array>)()
        await tick()
        expect(fetchMock).toHaveBeenCalledWith('skin-texture-url', expect.anything())
        expect(tracker.state).toMatchObject({
            label: 'Loading skin texture...',
            phase: 'files',
            loaded: 0,
            total: 10,
        })

        first.push()
        await tick()
        expect(tracker.state.loaded).toBe(4)
        expect(tracker.state.progress).toBeCloseTo(0.4)

        const data = (skin?.data as () => Promise<Uint8Array>)()
        await tick()
        expect(tracker.state.label).toBe('Loading skin data...')
        expect(tracker.state.total).toBeNull()
        second.push()
        await tick()
        expect(tracker.state.loaded).toBe(3)

        second.push()
        await data
        expect(tracker.state.label).toBe('Loading skin texture...')

        first.push()
        first.push()
        expect((await texture).byteLength).toBe(10)
        expect(tracker.state.phase).toBe('files')

        tracker.progress(0.25)
        expect(tracker.state.phase).toBe('preparing')
        expect(tracker.state.progress).toBe(0.25)
    })

    it('rejects with the file named when the response is not OK', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        )
        const { level } = createLoadingTracker().wrap(source)
        await expect((level as () => Promise<unknown>)()).rejects.toThrow(/level-url.*404/)
    })

    it('passes its signal to every fetch', async () => {
        const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
            Promise.resolve(new Response(new Uint8Array(1))),
        )
        vi.stubGlobal('fetch', fetchMock)
        const controller = new AbortController()
        const { watch, skin } = createLoadingTracker(controller.signal).wrap(source)
        await (watch as () => Promise<unknown>)()
        await (skin?.texture as () => Promise<unknown>)()
        expect(fetchMock).toHaveBeenCalledTimes(2)
        for (const [, init] of fetchMock.mock.calls) expect(init?.signal).toBe(controller.signal)
    })

    it('names the downloading file until every file is done, then shows Preparing', async () => {
        const music = stream([2, 2, 2])
        const fetchMock = vi.fn((url: string) =>
            Promise.resolve(
                url === 'music-url'
                    ? new Response(music.body, { headers: { 'Content-Length': '6' } })
                    : new Response(new Uint8Array(4)),
            ),
        )
        vi.stubGlobal('fetch', fetchMock)
        const tracker = createLoadingTracker()
        const wrapped = tracker.wrap({ ...source, bgm: 'music-url' })
        const bgm = (wrapped.bgm as () => Promise<Uint8Array>)()
        await (wrapped.level as () => Promise<Uint8Array>)()
        await tick()

        music.push()
        await tick()
        tracker.progress(0.3)
        expect(tracker.state).toMatchObject({ phase: 'files', label: 'Loading music...' })
        expect(tracker.state.progress).toBeCloseTo(2 / 6)

        music.push()
        await tick()
        tracker.progress(0.4)
        expect(tracker.state).toMatchObject({ phase: 'files', label: 'Loading music...' })
        expect(tracker.state.progress).toBeCloseTo(4 / 6)

        music.push()
        music.push()
        await bgm
        expect(tracker.state.phase).toBe('preparing')
        expect(tracker.state.progress).toBe(0.4)

        tracker.progress(0.7)
        expect(tracker.state.phase).toBe('preparing')
        expect(tracker.state.progress).toBe(0.7)
    })

    it("keeps the last file's line between downloads", async () => {
        const respond = () => Promise.resolve(new Response(new Uint8Array(4)))
        vi.stubGlobal('fetch', vi.fn(respond))
        const tracker = createLoadingTracker()
        const { skin } = tracker.wrap(source)
        await (skin?.data as () => Promise<Uint8Array>)()
        expect(tracker.state.label).toBe('Loading skin data...')
        expect(tracker.state.phase).toBe('files')

        const next = (skin?.texture as () => Promise<Uint8Array>)()
        expect(tracker.state.label).toBe('Loading skin texture...')
        await next
        expect(tracker.state.label).toBe('Loading skin texture...')

        tracker.progress(0.3)
        expect(tracker.state.phase).toBe('preparing')
        expect(tracker.state.progress).toBe(0.3)
    })

    it('keeps the bytes it fetched for a later load, handing each load its own copy', async () => {
        const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
            Promise.resolve(new Response(new Uint8Array([1, 2, 3]))),
        )
        vi.stubGlobal('fetch', fetchMock)
        const cache = new Map<string, Uint8Array>()
        const first = createLoadingTracker(undefined, cache).wrap(source)
        const bytes = await (first.level as () => Promise<Uint8Array>)()
        bytes.fill(0)

        const tracker = createLoadingTracker(undefined, cache)
        const again = await (tracker.wrap(source).level as () => Promise<Uint8Array>)()
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(Array.from(again)).toEqual([1, 2, 3])
        expect(tracker.state).toMatchObject({ label: 'Loading level data...', loaded: 3, total: 3 })
    })
})

import { sonolusGet } from '@/client'
import type { EffectItem, ParticleItem, SkinItem } from '@sonolus/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { chosenResources, fetchResources, resourceParts, type ResourceLists } from '../resources'

vi.mock('@/client', () => ({ sonolusGet: vi.fn() }))

const file = (path: string) => ({ hash: path, url: path })

const skin = (name: string) =>
    ({ name, data: file(`${name}-data`), texture: file(`${name}-texture`) }) as unknown as SkinItem
const effect = (name: string) =>
    ({ name, data: file(`${name}-data`), audio: file(`${name}-audio`) }) as unknown as EffectItem
const particle = (name: string) =>
    ({
        name,
        data: file(`${name}-data`),
        texture: file(`${name}-texture`),
    }) as unknown as ParticleItem

const none = { skin: null, effect: null, particle: null }

describe('watch resources', () => {
    beforeEach(() => {
        vi.mocked(sonolusGet).mockReset()
    })

    it('reads every page of each kind', async () => {
        vi.mocked(sonolusGet).mockImplementation(
            ({ url, query }: { url: string; query?: Record<string, string> }) => {
                const page = Number(query?.page)
                if (url === '/skins/list')
                    return Promise.resolve({ pageCount: 2, items: [skin(`skin-${page}`)] })
                if (url === '/effects/list')
                    return Promise.resolve({ pageCount: 1, items: [effect('effect-0')] })
                return Promise.resolve({ pageCount: 1, items: [particle('particle-0')] })
            },
        )

        const lists = await fetchResources()

        expect(lists.skin.map((item) => item.name)).toEqual(['skin-0', 'skin-1'])
        expect(lists.effect.map((item) => item.name)).toEqual(['effect-0'])
        expect(lists.particle.map((item) => item.name)).toEqual(['particle-0'])
        const skinCalls = vi.mocked(sonolusGet).mock.calls.filter(([o]) => o.url === '/skins/list')
        expect(skinCalls).toHaveLength(2)
        expect(skinCalls.map(([o]) => o.query)).toEqual([{ page: '0' }, { page: '1' }])
    })

    it("picks saved items by name, and the level's own for null or a name no longer offered", () => {
        const lists: ResourceLists = {
            skin: [skin('skin-one'), skin('skin-two')],
            effect: [effect('effect-one')],
            particle: [particle('particle-one')],
        }

        const chosen = chosenResources(lists, {
            skin: 'skin-two',
            effect: 'effect-gone',
            particle: null,
        })

        expect(chosen.skin?.name).toBe('skin-two')
        expect(chosen).not.toHaveProperty('effect')
        expect(chosen).not.toHaveProperty('particle')
        expect(chosenResources(lists, none)).toEqual({})
    })

    it("turns items into the player's files", () => {
        expect(
            resourceParts({
                skin: skin('skin-one'),
                effect: effect('effect-one'),
                particle: particle('particle-one'),
            }),
        ).toEqual({
            skin: { data: 'skin-one-data', texture: 'skin-one-texture' },
            effect: { data: 'effect-one-data', audio: 'effect-one-audio' },
            particle: { data: 'particle-one-data', texture: 'particle-one-texture' },
        })
        expect(resourceParts({})).toEqual({})
        expect(
            resourceParts({
                skin: { name: 'x', data: file('d') } as unknown as SkinItem,
            }),
        ).toEqual({})
    })
})

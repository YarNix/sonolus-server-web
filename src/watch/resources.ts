import { sonolusGet } from '@/client'
import type { EffectItem, ParticleItem, ServerItemList, SkinItem } from '@sonolus/core'
import type { PreviewSource } from '@untitledcharts/sonolus-next-rush-preview'

export type ResourceKind = 'skin' | 'effect' | 'particle'

export type ResourceLists = {
    skin: SkinItem[]
    effect: EffectItem[]
    particle: ParticleItem[]
}

const fetchAll = async <T>(url: string): Promise<T[]> => {
    const items: T[] = []
    let query: Record<string, string> = { page: '0' }
    for (let page = 0; ;) {
        const list = await sonolusGet<ServerItemList<T>>({ url, query })
        items.push(...list.items)
        if (list.pageCount < 0) {
            if (!list.cursor) break
            query = { cursor: list.cursor }
            continue
        }
        page += 1
        if (page >= list.pageCount) break
        query = { page: `${page}` }
    }
    return items
}

export const fetchResources = async (): Promise<ResourceLists> => {
    const [skin, effect, particle] = await Promise.all([
        fetchAll<SkinItem>('/skins/list'),
        fetchAll<EffectItem>('/effects/list'),
        fetchAll<ParticleItem>('/particles/list'),
    ])
    return { skin, effect, particle }
}

export const chosenResources = (
    lists: ResourceLists,
    saved: Record<ResourceKind, string | null>,
): { skin?: SkinItem; effect?: EffectItem; particle?: ParticleItem } => {
    const chosen: { skin?: SkinItem; effect?: EffectItem; particle?: ParticleItem } = {}
    const skin = saved.skin === null ? undefined : lists.skin.find((i) => i.name === saved.skin)
    if (skin) chosen.skin = skin
    const effect =
        saved.effect === null ? undefined : lists.effect.find((i) => i.name === saved.effect)
    if (effect) chosen.effect = effect
    const particle =
        saved.particle === null ? undefined : lists.particle.find((i) => i.name === saved.particle)
    if (particle) chosen.particle = particle
    return chosen
}

const files = <K extends string>(
    item: Partial<Record<K, { url?: string | null } | null | undefined>>,
    keys: K[],
) => {
    const result = {} as Record<K, string>
    for (const key of keys) {
        const url = item[key]?.url
        if (!url) return undefined
        result[key] = url
    }
    return result
}

export const resourceParts = (
    chosen: ReturnType<typeof chosenResources>,
): Pick<PreviewSource, 'skin' | 'effect' | 'particle'> => {
    const parts: Pick<PreviewSource, 'skin' | 'effect' | 'particle'> = {}
    const skin = chosen.skin && files(chosen.skin, ['data', 'texture'])
    if (skin) parts.skin = skin
    const effect = chosen.effect && files(chosen.effect, ['data', 'audio'])
    if (effect) parts.effect = effect
    const particle = chosen.particle && files(chosen.particle, ['data', 'texture'])
    if (particle) parts.particle = particle
    return parts
}

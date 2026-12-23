import type { WatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import type { InjectionKey, Ref, ShallowRef } from 'vue'
import type { ResourceLists } from './resources'
import type { WatchSettings } from './settings'

export type WatchContext = {
    player: ShallowRef<WatchPreview | null>
    settings: Ref<WatchSettings>
    // True while a player loads, including a new one loading behind the current picture.
    busy: Readonly<Ref<boolean>>
    applyOptions: (changes: Record<string, number>) => Promise<void>
    // With `keepPicture`, the current player stays on screen, paused, until the new one is ready.
    remount: (how?: { keepPicture?: boolean }) => Promise<void>
    resourceLists: () => Promise<ResourceLists>
}

export const watchContextKey: InjectionKey<WatchContext> = Symbol('watchContext')

<script lang="ts">
import { paths } from '@/utils/item'
import type { ViewEmit } from '@/views/BaseView'
import type { ItemDetailsViewProps } from '@/views/details/ItemDetailsView'
import { viewOptions } from '@/views/viewOptions'
import { i18nText } from '../i18n/index.ts'
</script>

<script setup lang="ts">
import AppLink from '@/components/AppLink.vue'
import LoadingSpinner from '@/components/LoadingSpinner.vue'
import { i18n } from '@/i18n'
import IconAngleLeft from '@/icons/IconAngleLeft.vue'
import ItemHeader from '@/components/headers/ItemHeader.vue'
import ItemThumbnail from '@/components/thumbnails/ItemThumbnail.vue'
import IconHome from '@/icons/IconHome.vue'
import IconError from '@/icons/IconError.vue'
import type { LevelItem, ReplayItem } from '@sonolus/core'
import {
    mountWatchPreview,
    type PreviewSource,
    type WatchPreview,
} from '@untitledcharts/sonolus-next-rush-preview'
import {
    computed,
    nextTick,
    onActivated,
    onBeforeUnmount,
    onDeactivated,
    provide,
    readonly,
    ref,
    shallowRef,
    watch,
} from 'vue'
import ControlsBar from './ControlsBar.vue'
import IconPause from './icons/IconPause.vue'
import IconPlay from './icons/IconPlay.vue'
import IconVideo from './icons/IconVideo.vue'
import SeekShortcuts from './SeekShortcuts.vue'
import { watchContextKey } from './context'
import { createLoadingTracker, WatchFileError } from './loading'
import { createOptionApplier, isIdentity, touchTransformFor } from './options'
import { chosenResources, fetchResources, resourceParts, type ResourceLists } from './resources'
import {
    BREAKDOWN_OPTION,
    breakdownValue,
    loadWatchSettings,
    saveWatchSettings,
    type WatchSettings,
} from './settings'
import EngineOptionsPopup from './settings/EngineOptionsPopup.vue'
import GeneralSettings from './settings/GeneralSettings.vue'
import ResourcesPopup from './settings/ResourcesPopup.vue'
import TapIndicatorPopup from './settings/TapIndicatorPopup.vue'
import { buildSource } from './source'

defineOptions(
    viewOptions<ItemDetailsViewProps<'level' | 'replay'>>({
        url: ({ type, name }) => `/${paths[type]}/${name}`,
        loading: ({ i18n, props: { type } }) => i18n.clients.customServer[type].details.loading,
        error: ({ i18n, props: { type, name } }) =>
            i18n.clients.customServer[type].details.error(name),

        title: ({ props: { name, data } }) => (data ? i18nText(data.item.title) : name),
    }),
)

const props = defineProps<ItemDetailsViewProps<'level' | 'replay'>>()

defineEmits<ViewEmit>()

type Restore = {
    time: number
    paused: boolean
    isReplay: boolean
    override: boolean
    options: Record<string, number>
}

const settings = ref<WatchSettings>(loadWatchSettings())
const levelItem = computed(() =>
    props.type === 'replay'
        ? (props.data.item as ReplayItem).level
        : (props.data.item as LevelItem),
)
const player = shallowRef<WatchPreview | null>(null)
// The player stays hidden behind the loading card until its options and place are set.
const ready = ref(false)
const failed = ref(false)
// The label of the file whose download failed, or null when the failure was something else.
const failedFile = ref<string | null>(null)
// Two places for a player: a new one loads in the hidden one behind the current picture, and
// `front` says which is shown.
const host = ref<HTMLElement | null>(null)
const spare = ref<HTMLElement | null>(null)
const front = ref<0 | 1>(0)
const hostAt = (index: 0 | 1) => (index === 0 ? host.value : spare.value)
// True while a new player loads behind the current picture.
const swapping = ref(false)
const busy = ref(false)
const root = ref<HTMLElement | null>(null)
const fps = ref(0)
const tracker = shallowRef(createLoadingTracker())
const loadingState = computed(() => tracker.value.state)
const progressPercent = computed(() => {
    const { phase, loaded, total, progress } = loadingState.value
    if (phase === 'files') return total ? Math.min(100, (100 * loaded) / total) : null
    return 100 * progress
})
const loadingLine = computed(() =>
    loadingState.value.phase === 'files' && loadingState.value.label
        ? loadingState.value.label
        : i18n.value.watchLoading.preparing,
)
const errorText = computed(() => {
    const title = i18nText(props.data.item.title)
    const { file, player: unplayable } = i18n.value.watchError
    return failedFile.value === null
        ? unplayable.replace('{0}', title)
        : file.replace('{0}', failedFile.value).replace('{1}', title)
})
type PopupName = 'general' | 'resources' | 'options' | 'tapIndicator'
const popups = ref<PopupName[]>([])

const barHidden = ref(false)
const stripHeld = ref(false)

// The latest pointer input decides whether a hidden bar leaves the video button for touch.
const touchInput = ref(
    typeof window.matchMedia === 'function' && !window.matchMedia('(pointer: fine)').matches,
)

const noteInput = (event: PointerEvent) => {
    const type = event.pointerType
    if (type === 'mouse') touchInput.value = false
    else if (type === 'touch' || type === 'pen') touchInput.value = true
}

// Only a mouse hovers. A touch enters the strip before it presses the video button, and holding the
// strip then would bring the bar back under the finger, so the release would land on back.
const onStripEnter = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && !barHidden.value) stripHeld.value = true
}

const onStripLeave = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') stripHeld.value = false
}

const onStripFocus = (event: FocusEvent) => {
    try {
        stripHeld.value = (event.target as Element).matches(':focus-visible')
    } catch {
        stripHeld.value = false
    }
}

const toast = ref<'play' | 'pause' | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined

const clearToast = () => {
    if (toastTimer !== undefined) clearTimeout(toastTimer)
    toastTimer = undefined
    toast.value = null
}

const showToast = (kind: 'play' | 'pause') => {
    clearToast()
    toast.value = kind
    toastTimer = setTimeout(clearToast, 600)
}

const topPopup = computed(() => popups.value.at(-1))

const openPopup = (name: PopupName) => {
    if (player.value && !popups.value.includes(name)) popups.value.push(name)
}

const closePopup = (name: string) => {
    popups.value = popups.value.filter((open) => open !== name)
}

// Counts the players, so the popups open over a swapped player are made again for the new one.
const playerCount = ref(0)

watch(player, (current) => {
    playerCount.value += 1
    if (!current) popups.value = []
})

watch(
    settings,
    (value) => {
        try {
            saveWatchSettings(value)
        } catch {
            // Storage is full or disabled: the settings last for this visit only.
        }
    },
    { deep: true },
)

const areaSize = ref({ width: 0, height: 0 })
const tall = computed(() => areaSize.value.height > areaSize.value.width)
const wantedOrientation = computed(() => (tall.value ? 2 : 0))

// The Orientation playing. The engine turns a portrait chart a quarter turn and an upside-down one
// a half turn; the element's turn cancels it, so the chart is always upright.
const layout = ref(0)
// The Orientation the page last asked the player for.
let asked = 0

// A replay's recorded touches move the way its chart moved between the options it was recorded with and the ones
// playing, so they stay on their notes whatever Orientation, Mirror or ring the viewer plays with.
const syncTouches = (current: WatchPreview) => {
    const recorded = current.isReplay ? current.getRecordedOptions() : null
    if (!recorded) return
    const transform = touchTransformFor(recorded, current.getOptions())
    void current.setTouchTransform(isIdentity(transform) ? null : transform).catch(() => undefined)
}

// A replay can hold its recorded Orientation against the area's shape, and the override can switch it.
const readOrientation = () => {
    const current = player.value
    if (!current) return
    syncTouches(current)
    layout.value = current.getOptions().Orientation ?? 0
}

// The element follows the area's size, and the player lays the chart out again for each new shape.
// Sonolus is always landscape, so minimai expects a
// landscape canvas and sizes its ring from the short side: the canvas keeps the area's long-to-short
// ratio, landscape, and fits the area once turned, with bars where a replay keeps an Orientation the
// area's shape doesn't suit.
const hostStyle = computed(() => {
    const { width, height } = areaSize.value
    const orientation = layout.value
    const turned = orientation === 2 || orientation === 3
    const turn = turned
        ? ` rotate(${orientation === 2 ? 90 : -90}deg)`
        : orientation === 1
          ? ' rotate(180deg)'
          : ''
    const ratio = Math.max(width, height) / Math.max(1, Math.min(width, height))
    const long = turned ? height : width
    return {
        left: '50%',
        top: '50%',
        width: `${long}px`,
        height: `${long / ratio}px`,
        transform: `translate(-50%, -50%)${turn}`,
    }
})

let applier: ((changes: Record<string, number>) => Promise<void>) | null = null

const applyOptions = async (changes: Record<string, number>) => {
    if (!applier) return
    try {
        await applier(changes)
    } finally {
        readOrientation()
    }
}

// The player refuses engine settings while it lays the chart out again for a new shape.
const BUSY_RETRY_DELAY = 150
const BUSY_RETRIES = 40
const relayingOut = (error: unknown) =>
    error instanceof Error && error.message === 'Engine settings are being applied'

let turnTimer: ReturnType<typeof setTimeout> | undefined

const clearTurn = () => {
    if (turnTimer !== undefined) clearTimeout(turnTimer)
    turnTimer = undefined
}

// Asks for the area's Orientation without reloading. The applier keeps a replay's recorded
// Orientation when the viewer hasn't overridden it, and the element turns for what plays.
const turnTo = async (orientation: number) => {
    const current = player.value
    if (!current || !ready.value || busy.value) return
    asked = orientation
    clearTurn()
    for (let attempt = 0; ; attempt += 1) {
        try {
            await applyOptions({ Orientation: orientation })
            return
        } catch (error) {
            if (!relayingOut(error) || attempt >= BUSY_RETRIES) return
        }
        await new Promise<void>((resolve) => {
            turnTimer = setTimeout(() => {
                turnTimer = undefined
                resolve()
            }, BUSY_RETRY_DELAY)
        })
        if (player.value !== current || asked !== orientation) return
    }
}

let generation = 0
let sized = false
let gone = false
let active = true
let deactivated = false
let listsRequest: Promise<ResourceLists> | undefined
// The player loading behind the current picture, until it takes its place.
let incoming: WatchPreview | null = null
let downloads: AbortController | null = null
// The bytes fetched during this visit, so a reload doesn't download them again.
let fetched = new Map<string, Uint8Array>()

const dispose = () => {
    const current = player.value
    const pending = incoming
    player.value = null
    incoming = null
    ready.value = false
    swapping.value = false
    applier = null
    current?.removeEventListener('optionschange', readOrientation)
    current?.dispose()
    pending?.dispose()
}

const stop = () => {
    clearToast()
    clearTurn()
    generation += 1
    busy.value = false
    downloads?.abort()
    downloads = null
    dispose()
}

// Fetched once for this page, when a popup or a saved choice first needs them.
const resourceLists = () => {
    listsRequest ??= fetchResources().catch((error: unknown) => {
        listsRequest = undefined
        throw error
    })
    return listsRequest
}

const sourceFor = async (): Promise<PreviewSource> => {
    const { item } = props.data
    const source =
        props.type === 'replay'
            ? buildSource((item as ReplayItem).level, item as ReplayItem)
            : buildSource(item as LevelItem)

    const { resources } = settings.value
    if (!resources.skin && !resources.effect && !resources.particle) return source

    let lists: ResourceLists
    try {
        lists = await resourceLists()
    } catch {
        return source
    }
    return { ...source, ...resourceParts(chosenResources(lists, resources)) }
}

const savedChanges = (current: Record<string, number>, askOrientation: boolean) => {
    const { breakdown, levelOptions } = settings.value
    const wanted: Record<string, number> = {}
    if (props.type === 'level') Object.assign(wanted, levelOptions)
    wanted[BREAKDOWN_OPTION] = breakdownValue(breakdown)
    if (askOrientation) wanted.Orientation = asked
    return Object.fromEntries(
        Object.entries(wanted).filter(([name, value]) => current[name] !== value),
    )
}

// With `keep`, the current player stays on screen while the new one loads hidden at the same
// layout, and the new one takes its place once it is back where the old one was.
const start = async (restore?: Restore, keep = false) => {
    const outgoing = keep ? player.value : null
    const target = hostAt(keep ? (front.value === 0 ? 1 : 0) : front.value)
    if (busy.value || gone || !active || !target || (keep && !outgoing)) return
    busy.value = true
    failed.value = false
    failedFile.value = null
    swapping.value = keep
    const run = ++generation
    const abort = new AbortController()
    downloads = abort
    const loading = createLoadingTracker(abort.signal, fetched)
    tracker.value = loading

    try {
        const built = await sourceFor()
        if (run !== generation) return
        // The element is laid out for the area's Orientation before mounting, so the first frame fits.
        if (!keep) {
            asked = wantedOrientation.value
            layout.value = asked
            await nextTick()
            if (run !== generation) return
        }
        const orientation = layout.value

        const options = props.type === 'level' ? { ...settings.value.levelOptions } : {}
        const source = loading.wrap({
            ...built,
            runtime: { ...built.runtime, options: { ...options, Orientation: orientation } },
        })
        const mounted = await mountWatchPreview(target, source, {
            controls: false,
            settings: false,
            exportVideo: false,
            reuseEngine: false,
            overrideReplayOptions: false,
            rememberReplayOverride: false,
            tapIndicators: settings.value.tapIndicators,
            bgmVolume: settings.value.volume.music,
            sfxVolume: settings.value.volume.sfx,
            relayout: true,
            onProgress: (value) => {
                if (run === generation) loading.progress(value)
            },
        })
        if (run !== generation) {
            mounted.dispose()
            return
        }

        if (outgoing) incoming = mounted
        else {
            player.value = mounted
            mounted.addEventListener('optionschange', readOrientation)
        }
        applier = createOptionApplier(mounted)

        if (restore) {
            await restoreState(mounted, restore, orientation, run, !keep)
        } else {
            const changes = savedChanges(mounted.getOptions(), true)
            if (Object.keys(changes).length > 0) await applier(changes)
        }
        if (run !== generation) return
        syncTouches(mounted)

        if (outgoing && restore) {
            const resume = await takeOver(mounted, outgoing, restore, run)
            if (run !== generation) return
            readOrientation()
            ready.value = true
            if (resume) await mounted.play()
            return
        }

        readOrientation()
        ready.value = true
        // A first load plays at once, once the visitor has tapped the page, as by following the Watch
        // button. Before that, as for a link opened in a new tab, the browser holds sound back and the
        // player would stay waiting, so it waits paused for the play button. The play isn't waited on.
        if (!restore) {
            if (tappedYet()) void mounted.play().catch(() => undefined)
        } else if (!restore.paused) await mounted.play()
    } catch (error) {
        if (run === generation) {
            dispose()
            failedFile.value = failedFileOf(error)
            failed.value = true
        }
    } finally {
        if (run === generation) {
            busy.value = false
            swapping.value = false
            // The area changed shape while the player loaded.
            if (wantedOrientation.value !== asked) void turnTo(wantedOrientation.value)
        }
    }
}

// Back in the history, as the navbar's back does.
const goBack = () => {
    window.history.back()
}

// Browsers without the activation state are left to try.
const tappedYet = () =>
    'userActivation' in navigator ? navigator.userActivation.hasBeenActive : true

// The player may wrap what a download threw, so the causes are followed.
const failedFileOf = (error: unknown) => {
    for (let current = error, depth = 0; current && depth < 5; depth++) {
        if (current instanceof WatchFileError) return current.label
        current = (current as { cause?: unknown }).cause
    }
    return null
}

// Puts a player loaded behind the current picture in its place, and says whether it should play.
// The viewer may have moved the old picture or changed a setting meanwhile: the new player takes
// over from there.
const takeOver = async (
    mounted: WatchPreview,
    outgoing: WatchPreview,
    restore: Restore,
    run: number,
) => {
    const moved = outgoing.currentTime !== restore.time || !outgoing.paused
    if (outgoing.currentTime !== restore.time) await mounted.seek(outgoing.currentTime)
    if (run !== generation || !applier) return false
    const breakdown = breakdownValue(settings.value.breakdown)
    if (mounted.getOptions()[BREAKDOWN_OPTION] !== breakdown)
        await applier({ [BREAKDOWN_OPTION]: breakdown })
    if (run !== generation) return false

    const resume = moved ? !outgoing.paused : !restore.paused
    outgoing.removeEventListener('optionschange', readOrientation)
    outgoing.dispose()
    incoming = null
    player.value = mounted
    mounted.addEventListener('optionschange', readOrientation)
    mounted.bgmVolume = settings.value.volume.music
    mounted.sfxVolume = settings.value.volume.sfx
    front.value = front.value === 0 ? 1 : 0
    swapping.value = false
    return resume
}

// The options go through the applier, as any change does: a replay then never gets the speed, and
// its Mirror follows the Orientation it plays at.
const restoreState = async (
    mounted: WatchPreview,
    restore: Restore,
    orientation: number,
    run: number,
    askOrientation: boolean,
) => {
    await mounted.seek(restore.time)
    if (run !== generation || !applier) return
    // A replay is asked for the area's Orientation at every start, as on a first load; a player
    // loaded behind the picture keeps the Orientation the old one played at.
    if (restore.isReplay && !restore.override) {
        const changes = savedChanges(mounted.getOptions(), askOrientation)
        if (Object.keys(changes).length > 0) await applier(changes)
        return
    }
    // The new player was created with the Orientation of its layout; the old one's would undo it.
    const { Orientation: _old, ...options } = restore.options
    await applier(restore.isReplay ? { ...options, Orientation: orientation } : options)
}

const remount = async ({ keepPicture = false }: { keepPicture?: boolean } = {}) => {
    const current = player.value
    if (!current || busy.value) return

    const paused = current.paused
    // The old picture holds still while the new player loads, so its time can be read after.
    if (keepPicture) current.pause()
    const restore: Restore = {
        time: current.currentTime,
        paused,
        isReplay: current.isReplay,
        override: current.overrideReplayOptions,
        options: current.getWatchOptions(),
    }
    if (keepPicture) {
        await start(restore, true)
        return
    }
    stop()
    await start(restore)
}

provide(watchContextKey, {
    player,
    settings,
    busy: readonly(busy),
    applyOptions,
    remount,
    resourceLists,
})

defineExpose({ player, settings, applyOptions, remount })

let observer: ResizeObserver | undefined

watch(root, (element) => {
    observer?.disconnect()
    sized = false
    if (!element) return

    observer = new ResizeObserver((entries) => {
        const { width, height } = entries[0]?.contentRect ?? { width: 0, height: 0 }
        if (width <= 0 || height <= 0) return
        sized = true
        areaSize.value = { width, height }
        if (active && !player.value && !failed.value) void start()
    })
    observer.observe(element)
})

watch(
    () => [props.type, props.name, props.data] as const,
    () => {
        stop()
        fetched = new Map()
        failed.value = false
        void nextTick(() => {
            if (sized) void start()
        })
    },
)

watch(wantedOrientation, (orientation) => void turnTo(orientation))

onDeactivated(() => {
    deactivated = true
    active = false
    stripHeld.value = false
    clearTimer()
    stop()
    fetched = new Map()
})

onActivated(() => {
    if (!deactivated) return
    deactivated = false
    active = true
    failed.value = false
    void nextTick(() => {
        const element = root.value
        if (!active || !element) return
        if (element.clientWidth > 0 && element.clientHeight > 0) {
            sized = true
            areaSize.value = { width: element.clientWidth, height: element.clientHeight }
            void start()
        } else {
            sized = false
        }
    })
})

let timer: ReturnType<typeof setInterval> | undefined

const clearTimer = () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
}

watch(
    [() => settings.value.showFps, player] as const,
    ([showFps, current]) => {
        clearTimer()
        if (!showFps || !current) return

        const read = () => (fps.value = current.frameRate)
        read()
        timer = setInterval(read, 500)
    },
    { immediate: true },
)

onBeforeUnmount(() => {
    gone = true
    clearToast()
    observer?.disconnect()
    clearTimer()
    stop()
    fetched = new Map()
})
</script>

<template>
    <div
        v-if="failed"
        class="fixed inset-x-0 bottom-0 top-[50px] flex flex-col items-center justify-center gap-10 sm:top-[60px] sm:gap-12"
    >
        <IconError class="size-30 fill-current sm:size-36" />
        <span class="whitespace-break-spaces text-center">{{ errorText }}</span>
    </div>

    <template v-else>
        <div v-if="!ready" data-loading class="flex flex-col gap-30 sm:gap-36">
            <ItemHeader :type :item="data.item" clickable />

            <div class="flex flex-col items-center justify-evenly gap-30 sm:flex-row sm:gap-0">
                <div class="relative size-150 sm:size-180">
                    <ItemThumbnail :type :item="data.item" full-size />
                </div>
            </div>

            <span data-loading-line class="text-center text-15 sm:text-18">{{ loadingLine }}</span>
            <div
                data-loading-bar
                :data-indeterminate="progressPercent === null || undefined"
                class="h-30 bg-button-normal p-5 sm:h-36 sm:p-6"
            >
                <div class="size-full bg-slider-background p-5 sm:p-6">
                    <div
                        data-loading-fill
                        class="h-full bg-text-normal transition-[width]"
                        :class="progressPercent === null ? 'opacity-50' : ''"
                        :style="{ width: `${progressPercent ?? 100}%` }"
                    />
                </div>
            </div>
        </div>

        <div
            ref="root"
            data-watch-root
            class="fixed inset-0 z-40 bg-surface"
            :class="ready ? '' : 'pointer-events-none invisible'"
            @pointerdown.capture="noteInput"
            @pointermove.capture="noteInput"
        >
            <div
                data-watch-area
                tabindex="0"
                class="absolute inset-0 select-none overflow-hidden"
                :class="barHidden && touchInput ? 'touch-none' : 'touch-manipulation'"
            >
                <div
                    ref="host"
                    class="absolute"
                    :class="front === 0 ? '' : 'invisible'"
                    :style="hostStyle"
                />
                <div
                    ref="spare"
                    class="absolute"
                    :class="front === 1 ? '' : 'invisible'"
                    :style="hostStyle"
                />
            </div>
            <div data-overlay class="pointer-events-none absolute inset-0 flex flex-col">
                <div
                    data-top-strip
                    class="duration relative flex select-none items-center"
                    :class="barHidden ? 'pointer-events-none' : 'pointer-events-auto'"
                    :data-hidden="barHidden || undefined"
                    @pointerenter="onStripEnter"
                    @pointerleave="onStripLeave"
                    @pointercancel="stripHeld = false"
                    @focusin="onStripFocus"
                    @focusout="stripHeld = false"
                >
                    <div
                        class="absolute inset-0 bg-[rgba(0,0,0,0.4)] transition-opacity"
                        :class="barHidden ? 'opacity-0' : 'opacity-100'"
                    />
                    <AppLink
                        data-home
                        class="relative flex-shrink-0 p-10 transition-opacity hover:bg-button-highlighted focus-visible:outline active:bg-button-pressed sm:p-12"
                        :class="barHidden ? 'opacity-0' : 'opacity-100'"
                        :to="{ name: 'home' }"
                    >
                        <IconHome class="size-30 fill-current sm:size-36" />
                    </AppLink>

                    <div
                        class="relative m-10 flex-grow overflow-hidden text-ellipsis whitespace-nowrap text-center text-30 font-bold transition-opacity sm:m-12 sm:text-36"
                        :class="barHidden ? 'opacity-0' : 'opacity-100'"
                    >
                        {{ i18nText(data.item.title) }}
                    </div>

                    <button
                        v-if="barHidden && touchInput"
                        data-show-controls
                        type="button"
                        class="pointer-events-auto relative flex-shrink-0 bg-button-normal p-10 transition-colors hover:bg-button-highlighted focus-visible:outline active:bg-button-pressed sm:p-12"
                        :aria-label="i18n.watchControls.showControls"
                        @pointerdown.stop
                        @click="barHidden = false"
                    >
                        <IconVideo class="size-30 fill-current sm:size-36" />
                    </button>
                    <button
                        v-else
                        data-back
                        class="relative flex-shrink-0 p-10 transition-opacity hover:bg-button-highlighted focus-visible:outline active:bg-button-pressed sm:p-12"
                        :class="barHidden ? 'opacity-0' : 'opacity-100'"
                        type="button"
                        :aria-label="i18n.watchControls.back"
                        @click="goBack"
                    >
                        <IconAngleLeft class="size-30 fill-current sm:size-36" />
                    </button>
                </div>
                <ControlsBar
                    v-model:hidden="barHidden"
                    class="mt-auto"
                    :keep="popups.length > 0 || stripHeld"
                    @open-settings="openPopup('general')"
                    @toggled="showToast"
                />
                <div data-popup-region class="pointer-events-none absolute inset-0">
                    <template v-if="player">
                        <GeneralSettings
                            v-if="topPopup === 'general'"
                            :key="`general-${playerCount}`"
                            data-popup="general"
                            :player
                            @close="closePopup('general')"
                            @open-resources="openPopup('resources')"
                            @open-options="openPopup('options')"
                            @open-tap-indicator="openPopup('tapIndicator')"
                        />
                        <ResourcesPopup
                            v-else-if="topPopup === 'resources'"
                            :key="`resources-${playerCount}`"
                            data-popup="resources"
                            :level="levelItem"
                            @close="closePopup('resources')"
                        />
                        <EngineOptionsPopup
                            v-else-if="topPopup === 'options'"
                            :key="`options-${playerCount}`"
                            data-popup="options"
                            :player
                            @close="closePopup('options')"
                        />
                        <TapIndicatorPopup
                            v-else-if="topPopup === 'tapIndicator'"
                            :key="`tapIndicator-${playerCount}`"
                            data-popup="tapIndicator"
                            :player
                            @close="closePopup('tapIndicator')"
                        />
                    </template>
                    <div
                        v-if="swapping"
                        data-swap-spinner
                        class="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[rgba(0,0,0,0.6)] p-15 sm:p-18"
                    >
                        <LoadingSpinner />
                    </div>
                    <SeekShortcuts :inactive="barHidden" :popup="popups.length > 0" />
                    <div
                        v-if="toast"
                        data-pause-toast
                        :data-kind="toast"
                        class="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[rgba(0,0,0,0.6)] p-18"
                    >
                        <component
                            :is="toast === 'play' ? IconPlay : IconPause"
                            class="size-30 fill-current"
                        />
                    </div>
                    <div
                        v-if="settings.showFps"
                        data-fps
                        class="pointer-events-none absolute left-10 top-[60px] rounded bg-[rgba(0,0,0,0.6)] px-10 py-5 text-15 sm:top-[72px] sm:text-18"
                    >
                        {{ Math.round(fps) }} FPS
                    </div>
                </div>
            </div>
        </div>
    </template>
</template>

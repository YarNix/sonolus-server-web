<script lang="ts">
export const SEEK_STEPS = [1, 0.1, 0.01, 0.001]

const clock = (value: number) => {
    const seconds = value < 0 ? Math.ceil(-value) : Math.floor(value)
    return `${value < 0 ? '-' : ''}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const stepLabel = (step: number) => (step >= 1 ? `${step} s` : `${Math.round(step * 1000)} ms`)

const shortLabel = (step: number) => (step >= 1 ? `${step}s` : `${Math.round(step * 1000)}`)

const NARROW_WIDTH = 640
const VERY_NARROW_WIDTH = 360
</script>

<script setup lang="ts">
import AppButton from '@/components/AppButton.vue'
import { i18n } from '@/i18n'
import IconConfiguration from '@/icons/IconConfiguration.vue'
import IconFullscreen from './icons/IconFullscreen.vue'
import IconFullscreenExit from './icons/IconFullscreenExit.vue'
import {
    computed,
    inject,
    onActivated,
    onBeforeUnmount,
    onDeactivated,
    onMounted,
    ref,
    watch,
} from 'vue'
import { watchContextKey } from './context'
import IconPause from './icons/IconPause.vue'
import IconPlay from './icons/IconPlay.vue'
import IconStop from './icons/IconStop.vue'
import IconSwap from './icons/IconSwap.vue'
import WatchSlider from './settings/WatchSlider.vue'

const props = defineProps<{
    keep?: boolean
}>()

const emit = defineEmits<{
    'open-settings': []
    toggled: [kind: 'play' | 'pause']
}>()

const context = inject(watchContextKey)
if (!context) throw new Error('The controls bar needs the watch page')
const { player } = context

const time = ref(0)
const duration = ref(0)
const paused = ref(true)
const seekButtons = ref(false)
const start = ref(0)

const dragValue = ref<number | null>(null)
const shown = computed(() => dragValue.value ?? time.value)
const display = computed(() => `${clock(shown.value)} / ${clock(duration.value)}`)
const steps = [...SEEK_STEPS.map((step) => -step), ...[...SEEK_STEPS].reverse()]

const barWidth = ref(Infinity)
const narrow = computed(() => barWidth.value < NARROW_WIDTH)
const veryNarrow = computed(() => barWidth.value < VERY_NARROW_WIDTH)

let detach: (() => void) | undefined

watch(
    player,
    (current, previous) => {
        detach?.()
        detach = undefined
        if (!current) return

        // A player that takes over from another is already where the old one was.
        if (!previous) start.value = current.currentTime
        const update = () => {
            time.value = current.currentTime
            duration.value = current.duration
        }
        const toggle = () => {
            paused.value = current.paused
        }
        current.addEventListener('timeupdate', update)
        current.addEventListener('play', toggle)
        current.addEventListener('pause', toggle)
        detach = () => {
            current.removeEventListener('timeupdate', update)
            current.removeEventListener('play', toggle)
            current.removeEventListener('pause', toggle)
        }
        update()
        toggle()
    },
    { immediate: true, flush: 'sync' },
)

const FADE_DELAY = 3000

const root = ref<HTMLElement | null>(null)
const hidden = defineModel<boolean>('hidden', { default: false })
const hovered = ref(false)
const dragging = ref(false)
const focused = ref(false)
let fadeTimer: ReturnType<typeof setTimeout> | undefined

const clearFade = () => {
    if (fadeTimer !== undefined) clearTimeout(fadeTimer)
    fadeTimer = undefined
}

const schedule = () => {
    clearFade()
    hidden.value = false
    if (paused.value || hovered.value || dragging.value || focused.value || props.keep) return
    fadeTimer = setTimeout(() => {
        hidden.value = true
    }, FADE_DELAY)
}

watch(hidden, (value) => {
    if (!value) schedule()
})

watch([paused, hovered, dragging, focused, () => props.keep], schedule)

let keyboard = false

const onFocusIn = () => {
    focused.value = keyboard
}

const onKey = () => {
    keyboard = true
}

const touched = (event: Event) => {
    const type = (event as PointerEvent).pointerType
    return type === 'touch' || type === 'pen'
}

const inPicture = (event: Event) => !!(event.target as Element | null)?.closest('[data-watch-area]')

// While the bar is hidden a touch on the picture is for the player's own game, not for the video.
let swallowed = false

const onPointer = (event: Event) => {
    swallowed = hidden.value && touched(event) && inPicture(event)
    if (swallowed) return
    keyboard = false
    schedule()
}

const onMove = (event: Event) => {
    if (hidden.value && touched(event)) return
    schedule()
}

const onDragStart = (event: Event) => {
    if (!(event.target as Element).closest('input[type="range"]')) return
    dragging.value = true
    sought = null
}

const onDragEnd = () => {
    dragging.value = false
    dragValue.value = null
    stopRepeat()
}

// The last value sought by the slider. A browser can send one more input as the finger lifts, with
// that same value, and seeking to it again would throw away what played while it was held.
let sought: number | null = null

const onSlide = (value: number) => {
    if (dragging.value) dragValue.value = value
    if (value === sought) return
    sought = value
    seek(value)
}

const REPEAT_DELAY = 400
const REPEAT_INTERVAL = 100
let repeatTimer: ReturnType<typeof setTimeout> | undefined

function stopRepeat() {
    if (repeatTimer !== undefined) {
        clearTimeout(repeatTimer)
        clearInterval(repeatTimer)
    }
    repeatTimer = undefined
}

const holdStep = (amount: number) => {
    stopRepeat()
    step(amount)
    repeatTimer = setTimeout(() => {
        step(amount)
        repeatTimer = setInterval(() => {
            step(amount)
        }, REPEAT_INTERVAL)
    }, REPEAT_DELAY)
}

const clickStep = (amount: number, event: MouseEvent) => {
    if (event.detail === 0) step(amount)
}

const onPicture = (event: MouseEvent) => {
    const target = event.target as Element | null
    const picture = target?.closest('[data-watch-area]')
    if (!picture) return
    if (swallowed) {
        swallowed = false
        return
    }
    const { left, width } = picture.getBoundingClientRect()
    const x = (event.clientX - left) / width
    if (x < 0.2 || x > 0.8) return
    togglePlay()
    schedule()
}

let observer: ResizeObserver | undefined

const watchWidth = () => {
    if (!root.value || typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1]
        if (!entry) return
        const box = entry.borderBoxSize as ResizeObserverSize[] | undefined
        barWidth.value = box?.[0]?.inlineSize ?? entry.contentRect.width
    })
    observer.observe(root.value)
}

let listening = false
let attached: HTMLElement | null = null

const listen = () => {
    if (listening) return
    listening = true
    attached =
        root.value?.closest<HTMLElement>('[data-watch-root]') ?? root.value?.parentElement ?? null
    attached?.addEventListener('click', onPicture)
    screenArea = attached
    document.addEventListener('fullscreenchange', onFullscreenChange)
    onFullscreenChange()
    attached?.addEventListener('pointermove', onMove)
    attached?.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerup', onDragEnd)
    document.addEventListener('pointercancel', onDragEnd)
    watchWidth()
    schedule()
}

const unlisten = () => {
    listening = false
    leaveFullscreen()
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    screenArea = null
    attached?.removeEventListener('pointermove', onMove)
    attached?.removeEventListener('pointerdown', onPointer)
    attached?.removeEventListener('click', onPicture)
    attached = null
    stopRepeat()
    observer?.disconnect()
    observer = undefined
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('pointerup', onDragEnd)
    document.removeEventListener('pointercancel', onDragEnd)
    clearFade()
}

onMounted(listen)

onActivated(() => {
    hovered.value = false
    dragging.value = false
    focused.value = false
    listen()
})

onDeactivated(unlisten)

onBeforeUnmount(() => {
    detach?.()
    unlisten()
})

const seek = (value: number) => {
    void player.value?.seek(value)
}

const stop = () => {
    player.value?.pause()
    seek(start.value)
}

const togglePlay = () => {
    const current = player.value
    if (!current) return
    if (current.paused) {
        emit('toggled', 'play')
        current.play().catch(() => undefined)
    } else {
        emit('toggled', 'pause')
        current.pause()
    }
}

const fullscreenAvailable = document.fullscreenEnabled
const fullscreen = ref(false)
let screenArea: HTMLElement | null = null

const onFullscreenChange = () => {
    fullscreen.value = !!document.fullscreenElement
}

const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    else void screenArea?.requestFullscreen().catch(() => undefined)
}

const leaveFullscreen = () => {
    if (screenArea && document.fullscreenElement === screenArea)
        void document.exitFullscreen().catch(() => undefined)
}

const step = (amount: number) => {
    const current = player.value
    if (!current) return
    seek(Math.min(current.duration, Math.max(start.value, current.currentTime + amount)))
}

const openSettings = () => {
    if (player.value) emit('open-settings')
}
</script>

<template>
    <div
        ref="root"
        data-controls
        class="duration select-none items-center gap-5 bg-[rgba(0,0,0,0.4)] p-5 transition-opacity [-webkit-touch-callout:none] sm:gap-6 sm:p-6"
        :class="[
            narrow ? 'grid grid-cols-[1fr_auto]' : 'flex flex-wrap',
            hidden ? 'pointer-events-none opacity-0' : 'pointer-events-auto opacity-100',
        ]"
        :data-hidden="hidden || undefined"
        @pointerenter="hovered = true"
        @pointerleave="hovered = false"
        @pointerdown.capture="onDragStart"
        @focusin="onFocusIn"
        @focusout="focused = false"
    >
        <div
            data-bar-start
            class="items-center gap-5 sm:gap-6"
            :class="narrow ? 'flex' : 'contents'"
        >
            <AppButton
                data-play-toggle
                :icon="paused ? IconPlay : IconPause"
                :aria-label="paused ? i18n.watchControls.play : i18n.watchControls.pause"
                :disabled="!player"
                @click="togglePlay"
            />
            <AppButton
                data-stop
                :icon="IconStop"
                :aria-label="i18n.watchControls.stop"
                :disabled="!player"
                @click="stop"
            />
            <output data-time class="px-5 tabular-nums">{{ display }}</output>
        </div>
        <div
            data-top-row
            class="flex items-center gap-5 sm:gap-6"
            :class="narrow ? 'order-first col-span-2' : 'min-w-120 flex-grow'"
        >
            <div
                v-if="seekButtons"
                data-seek-grid
                class="flex-grow gap-5 sm:gap-6"
                :class="
                    narrow ? ['grid', veryNarrow ? 'grid-cols-4' : 'grid-cols-8'] : 'flex flex-wrap'
                "
            >
                <AppButton
                    v-for="amount in steps"
                    :key="amount"
                    class="!min-w-0 select-none justify-center text-15 [-webkit-touch-callout:none] sm:text-18"
                    :class="narrow ? '!px-0' : 'flex-grow'"
                    :data-seek="amount"
                    :aria-label="`${amount < 0 ? '\u2212' : '+'}${stepLabel(Math.abs(amount))}`"
                    :disabled="!player"
                    @pointerdown="holdStep(amount)"
                    @pointerleave="stopRepeat"
                    @pointercancel="stopRepeat"
                    @contextmenu.prevent
                    @click="clickStep(amount, $event)"
                >
                    {{ amount < 0 ? '-' : '+'
                    }}{{ narrow ? shortLabel(Math.abs(amount)) : stepLabel(Math.abs(amount)) }}
                </AppButton>
            </div>
            <WatchSlider
                v-else
                :model-value="shown"
                :min="start"
                :max="duration"
                :step="0.01"
                :disabled="!player"
                @update:model-value="onSlide"
            />
        </div>
        <div
            data-bar-end
            class="items-center gap-5 sm:gap-6"
            :class="narrow ? 'flex justify-self-end' : 'contents'"
        >
            <AppButton
                data-seek-mode
                :icon="IconSwap"
                :aria-label="i18n.watchControls.seekMode"
                :disabled="!player"
                @click="seekButtons = !seekButtons"
            />
            <AppButton
                data-settings-button
                :icon="IconConfiguration"
                :aria-label="i18n.watchSettings.open"
                :disabled="!player"
                @click="openSettings"
            />
            <AppButton
                v-if="fullscreenAvailable"
                data-fullscreen
                :data-active="fullscreen || undefined"
                :icon="fullscreen ? IconFullscreenExit : IconFullscreen"
                :aria-label="i18n.watchControls.fullscreen"
                :disabled="!player"
                @click="toggleFullscreen"
            />
        </div>
    </div>
</template>

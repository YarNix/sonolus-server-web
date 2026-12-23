<script lang="ts">
export const JUMP_SECONDS = 5

const DOUBLE_TAP = 300
const KEEP_JUMPING = 700
</script>

<script setup lang="ts">
import { inject, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { watchContextKey } from './context'

const props = defineProps<{ inactive?: boolean; popup?: boolean }>()

const context = inject(watchContextKey)
if (!context) throw new Error('The seek shortcuts need the watch page')
const { player } = context

const root = ref<HTMLElement | null>(null)
const side = ref<-1 | 0 | 1>(0)
const total = ref(0)
let start = 0

watch(
    player,
    (current, previous) => {
        // A player that takes over from another is already where the old one was.
        if (current && !previous) start = current.currentTime
    },
    { immediate: true, flush: 'sync' },
)

let hide: ReturnType<typeof setTimeout> | undefined

const clearToast = () => {
    if (hide !== undefined) clearTimeout(hide)
    hide = undefined
    side.value = 0
    total.value = 0
}

const jump = (direction: -1 | 1) => {
    const current = player.value
    if (!current) return
    total.value = direction === side.value ? total.value + JUMP_SECONDS : JUMP_SECONDS
    side.value = direction
    const target = current.currentTime + direction * JUMP_SECONDS
    void current.seek(Math.min(current.duration, Math.max(start, target)))
    if (hide !== undefined) clearTimeout(hide)
    hide = setTimeout(clearToast, KEEP_JUMPING)
}

let lastTap = { time: -Infinity, side: 0 }
let jumpingUntil = -Infinity

const onTap = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' || !event.isPrimary || props.inactive) return
    const picture = (event.target as Element | null)?.closest('[data-watch-area]')
    if (!picture) return

    const { left, width } = picture.getBoundingClientRect()
    const x = (event.clientX - left) / width
    if (x >= 0.2 && x <= 0.8) return
    const direction = x < 0.2 ? -1 : 1

    const now = Date.now()
    const double = now - lastTap.time < DOUBLE_TAP && direction === lastTap.side
    if (double || (now < jumpingUntil && direction === side.value)) {
        lastTap = { time: -Infinity, side: 0 }
        jumpingUntil = now + KEEP_JUMPING
        jump(direction)
    } else {
        lastTap = { time: now, side: direction }
    }
}

const onKeydown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || props.popup) return
    const target = event.target
    if (target instanceof Element && target.closest('input, select, textarea')) return
    event.preventDefault()
    jump(event.key === 'ArrowLeft' ? -1 : 1)
}

let listening = false
let attached: HTMLElement | null = null

const listen = () => {
    if (listening) return
    listening = true
    attached =
        root.value?.closest<HTMLElement>('[data-watch-root]') ?? root.value?.parentElement ?? null
    attached?.addEventListener('pointerup', onTap)
    document.addEventListener('keydown', onKeydown)
}

const unlisten = () => {
    listening = false
    attached?.removeEventListener('pointerup', onTap)
    document.removeEventListener('keydown', onKeydown)
    attached = null
    clearToast()
    lastTap = { time: -Infinity, side: 0 }
    jumpingUntil = -Infinity
}

onMounted(listen)

onActivated(listen)

onDeactivated(unlisten)
onBeforeUnmount(unlisten)
</script>

<template>
    <div ref="root" data-seek-shortcuts class="pointer-events-none absolute inset-0">
        <div
            v-if="side !== 0"
            data-seek-toast
            :data-side="side < 0 ? 'back' : 'forward'"
            class="pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full bg-[rgba(0,0,0,0.6)] px-12 py-6 font-semibold tabular-nums"
            :class="side < 0 ? 'left-[10%]' : 'right-[10%]'"
        >
            {{ side < 0 ? '-' : '+' }}{{ total }}s
        </div>
    </div>
</template>

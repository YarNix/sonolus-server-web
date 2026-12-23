<script setup lang="ts">
import IconAngleLeft from '@/icons/IconAngleLeft.vue'
import IconAngleRight from '@/icons/IconAngleRight.vue'
import { computed, onBeforeUnmount, onDeactivated } from 'vue'

const props = defineProps<{
    min: number
    max: number
    step: number
    disabled?: boolean
    // The step arrows at the sides, as Sonolus's slider options have.
    arrows?: boolean
}>()

const value = defineModel<number>({ required: true })

const emit = defineEmits<{
    change: []
}>()

const percent = computed(() =>
    props.max > props.min
        ? Math.min(100, Math.max(0, (100 * (value.value - props.min)) / (props.max - props.min)))
        : 0,
)

// One step down or up, kept on the slider's steps and within its ends.
const stepBy = (direction: -1 | 1) => {
    if (props.disabled) return
    const steps = Math.round((value.value - props.min) / props.step) + direction
    const next = Math.min(props.max, Math.max(props.min, props.min + steps * props.step))
    const rounded = Number(next.toFixed(10))
    if (rounded === value.value) return
    value.value = rounded
    emit('change')
}

// Held, an arrow repeats, as a seek button does.
const HOLD_DELAY = 400
const REPEAT_EVERY = 100
let holdTimer: ReturnType<typeof setTimeout> | undefined
let repeatTimer: ReturnType<typeof setInterval> | undefined

const release = () => {
    if (holdTimer !== undefined) clearTimeout(holdTimer)
    if (repeatTimer !== undefined) clearInterval(repeatTimer)
    holdTimer = undefined
    repeatTimer = undefined
}

const press = (direction: -1 | 1) => {
    release()
    if (props.disabled) return
    stepBy(direction)
    holdTimer = setTimeout(() => {
        repeatTimer = setInterval(() => {
            stepBy(direction)
        }, REPEAT_EVERY)
    }, HOLD_DELAY)
}

// A pointer steps on press; a keyboard press (a click with no pointer) steps once.
const onClick = (event: MouseEvent, direction: -1 | 1) => {
    if (event.detail === 0) stepBy(direction)
}

onBeforeUnmount(release)
onDeactivated(release)
</script>

<template>
    <div
        data-slider
        class="relative flex h-30 min-w-60 flex-grow bg-button-normal transition-colors focus-within:outline sm:h-36"
        :class="disabled ? 'opacity-25' : 'hover:bg-button-highlighted active:bg-button-pressed'"
    >
        <button
            v-if="arrows"
            data-slider-step
            type="button"
            class="flex flex-shrink-0 select-none items-center p-5 transition-colors [-webkit-touch-callout:none] hover:bg-button-highlighted active:bg-button-pressed sm:p-6"
            :disabled
            @pointerdown="press(-1)"
            @pointerup="release"
            @pointerleave="release"
            @pointercancel="release"
            @contextmenu.prevent
            @click="onClick($event, -1)"
        >
            <IconAngleLeft class="size-20 fill-current sm:size-24" />
        </button>
        <div class="relative flex-grow">
            <div class="absolute left-0 top-0 size-full p-5 sm:p-6">
                <div class="size-full bg-slider-background p-5 sm:p-6">
                    <div
                        data-slider-fill
                        class="h-full bg-text-normal"
                        :style="{ width: `${percent}%` }"
                    />
                </div>
            </div>
            <input
                class="absolute left-0 top-0 size-full px-5 opacity-0 sm:px-6"
                type="range"
                :min
                :max
                :step
                :disabled
                :value
                @input="value = +($event.target as HTMLInputElement).value"
                @change="emit('change')"
            />
        </div>
        <button
            v-if="arrows"
            data-slider-step
            type="button"
            class="flex flex-shrink-0 select-none items-center p-5 transition-colors [-webkit-touch-callout:none] hover:bg-button-highlighted active:bg-button-pressed sm:p-6"
            :disabled
            @pointerdown="press(1)"
            @pointerup="release"
            @pointerleave="release"
            @pointercancel="release"
            @contextmenu.prevent
            @click="onClick($event, 1)"
        >
            <IconAngleRight class="size-20 fill-current sm:size-24" />
        </button>
    </div>
</template>

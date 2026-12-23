<script setup lang="ts">
import TextInput from '@/components/TextInput.vue'
import UndoButton from '@/components/fields/UndoButton.vue'
import IconAngleDown from '@/icons/IconAngleDown.vue'
import IconAngleUp from '@/icons/IconAngleUp.vue'
import IconHashtag from '@/icons/IconHashtag.vue'
import { computed, onMounted, ref, watch } from 'vue'
import {
    barycentric,
    hexToHsv,
    hitTest,
    hsvToHex,
    hsvToRgb,
    hueToPoint,
    normalizeHex,
    pointToHue,
    pointToSv,
    svToPoint,
    triangleOf,
    wheelGeometry,
    type Hsv,
    type Point,
} from './color'

const props = defineProps<{
    name: string
    defaultValue: string
}>()

const value = defineModel<string>({ required: true })

const SIZE = 240
const geometry = wheelGeometry(SIZE)

const isExpanded = ref(false)
const hsv = ref<Hsv>(hexToHsv(value.value))
const text = ref(value.value)
const canvas = ref<HTMLCanvasElement | null>(null)
const isModified = computed(() => value.value !== props.defaultValue)

watch(value, (hex) => {
    if (hsvToHex(hsv.value) !== hex) {
        const next = hexToHsv(hex)
        // A grey has no hue and black no saturation; the wheel keeps what it had.
        hsv.value = {
            h: next.s === 0 || next.v === 0 ? hsv.value.h : next.h,
            s: next.v === 0 ? hsv.value.s : next.s,
            v: next.v,
        }
    }
    if (normalizeHex(text.value) !== hex) text.value = hex
})

watch(text, (typed) => {
    const hex = normalizeHex(typed)
    if (hex) value.value = hex
})

const pick = (next: Hsv) => {
    hsv.value = next
    value.value = hsvToHex(next)
}

const triangle = computed(() => triangleOf(geometry, hsv.value.h))
const ringMarker = computed(() => hueToPoint(hsv.value.h, geometry))
const triangleMarker = computed(() => svToPoint(hsv.value.s, hsv.value.v, triangle.value))
const hueColor = computed(() => hsvToHex({ h: hsv.value.h, s: 1, v: 1 }))

const place = (point: Point) => ({
    left: `${(100 * point.x) / SIZE}%`,
    top: `${(100 * point.y) / SIZE}%`,
})

const drawingContext = (): CanvasRenderingContext2D | null => {
    try {
        return canvas.value?.getContext('2d') ?? null
    } catch {
        return null
    }
}

const draw = () => {
    const context = drawingContext()
    if (!context) return

    const image = context.createImageData(SIZE, SIZE)
    const { cx, cy, outer, inner } = geometry
    const { hue, white, black } = triangle.value
    const altitude = 1.5 * geometry.triangle
    for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++) {
            const point = { x: x + 0.5, y: y + 0.5 }
            const distance = Math.hypot(point.x - cx, point.y - cy)
            let rgb: [number, number, number] | null = null
            let alpha = 0
            if (distance >= inner - 1 && distance <= outer) {
                alpha = Math.min(distance - inner + 0.5, outer - distance + 0.5)
                rgb = hsvToRgb({ h: pointToHue(point, geometry), s: 1, v: 1 })
            } else if (distance < inner) {
                const { a, b, c } = barycentric(point, { hue, white, black })
                alpha = Math.min(a, b, c) * altitude + 0.5
                const v = a + b
                if (alpha > 0)
                    rgb = hsvToRgb({
                        h: hsv.value.h,
                        s: v > 0 ? Math.min(1, Math.max(0, a / v)) : 0,
                        v: Math.min(1, Math.max(0, v)),
                    })
            }
            if (!rgb || alpha <= 0) continue
            const at = (y * SIZE + x) * 4
            image.data[at] = rgb[0]
            image.data[at + 1] = rgb[1]
            image.data[at + 2] = rgb[2]
            image.data[at + 3] = Math.round(255 * Math.min(1, alpha))
        }
    context.putImageData(image, 0, 0)
}

onMounted(draw)
watch(() => hsv.value.h, draw)

let mode: 'ring' | 'triangle' | null = null

const pointOf = (event: PointerEvent): Point => {
    const rect = (event.currentTarget as Element).getBoundingClientRect()
    return {
        x: ((event.clientX - rect.left) * SIZE) / (rect.width || SIZE),
        y: ((event.clientY - rect.top) * SIZE) / (rect.height || SIZE),
    }
}

const apply = (point: Point) => {
    if (mode === 'ring') pick({ ...hsv.value, h: pointToHue(point, geometry) })
    else if (mode === 'triangle') pick({ ...hsv.value, ...pointToSv(point, triangle.value) })
}

const onDown = (event: PointerEvent) => {
    const point = pointOf(event)
    mode = hitTest(point, geometry)
    if (!mode) return
    try {
        ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    } catch {
        // A pointer that is already gone cannot be captured.
    }
    apply(point)
}

const onMove = (event: PointerEvent) => {
    if (mode) apply(pointOf(event))
}

const onUp = () => {
    mode = null
}
</script>

<template>
    <div :data-color-field="name">
        <button
            class="flex w-full items-center gap-10 p-5 transition-colors hover:bg-button-highlighted focus-visible:outline active:bg-button-pressed sm:gap-12 sm:p-6"
            :class="isExpanded || isModified ? 'bg-button-normal' : 'bg-button-soften'"
            type="button"
            @click="isExpanded = !isExpanded"
        >
            <div class="ml-2.5 flex-shrink-0 sm:ml-3">{{ name }}</div>
            <div class="ml-10 flex flex-grow justify-end sm:ml-12">
                <div data-swatch class="flex h-20 sm:h-24">
                    <div data-swatch-black class="w-20 bg-surface sm:w-24">
                        <div
                            data-swatch-color
                            class="size-full"
                            :style="{ backgroundColor: value }"
                        />
                    </div>
                    <div data-swatch-white class="w-20 bg-glow sm:w-24">
                        <div
                            data-swatch-color
                            class="size-full"
                            :style="{ backgroundColor: value }"
                        />
                    </div>
                </div>
            </div>
            <component
                :is="isExpanded ? IconAngleUp : IconAngleDown"
                class="size-20 flex-shrink-0 fill-current sm:size-24"
            />
        </button>
        <div
            class="grid bg-button-disabled transition-[grid-template-rows]"
            :style="{ gridTemplateRows: isExpanded ? '1fr' : '0fr' }"
            :inert="!isExpanded"
        >
            <div class="overflow-hidden">
                <div class="p-30 sm:p-36">
                    <div class="flex gap-10 sm:gap-12">
                        <TextInput
                            v-model="text"
                            data-hex
                            class="flex-grow"
                            :icon="IconHashtag"
                            placeholder="#rrggbb"
                            :limit="7"
                        />
                        <UndoButton
                            data-undo
                            class="flex-shrink-0"
                            :is-modified
                            @click="value = defaultValue"
                        />
                    </div>
                    <div
                        data-wheel
                        class="relative mx-auto mt-30 aspect-square w-full max-w-[240px] touch-none select-none sm:mt-36"
                        @pointerdown="onDown"
                        @pointermove="onMove"
                        @pointerup="onUp"
                        @pointercancel="onUp"
                    >
                        <canvas ref="canvas" class="size-full" :width="SIZE" :height="SIZE" />
                        <div
                            data-ring-marker
                            class="pointer-events-none absolute size-15 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-glow"
                            :style="{ ...place(ringMarker), backgroundColor: hueColor }"
                        />
                        <div
                            data-triangle-marker
                            class="pointer-events-none absolute size-15 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-glow"
                            :style="{ ...place(triangleMarker), backgroundColor: value }"
                        />
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

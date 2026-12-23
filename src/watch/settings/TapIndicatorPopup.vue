<script setup lang="ts">
import WatchSliderField from './WatchSliderField.vue'
import OptionField from '@/components/fields/OptionField.vue'
import type { OptionValues } from '@/components/fields/value'
import { i18n } from '@/i18n'
import type { ServerOption } from '@sonolus/core'
import {
    defaultTapIndicators,
    tapIndicatorChoices,
    type TapIndicators,
    type WatchPreview,
} from '@untitledcharts/sonolus-next-rush-preview'
import { computed, inject, reactive } from 'vue'
import { watchContextKey } from '../context'
import ColorField from './ColorField.vue'
import SettingsPopup from './SettingsPopup.vue'

const props = defineProps<{
    player: WatchPreview
}>()

const emit = defineEmits<{
    close: []
}>()

const context = inject(watchContextKey)
if (!context) throw new Error('The watch settings need the watch page')
const { settings } = context

const start = { ...props.player.tapIndicators }
const draft = reactive<TapIndicators>({ ...start })

type ChoiceKey = keyof typeof tapIndicatorChoices
type SliderKey = 'size' | 'opacity' | 'trail'
type ColorKey = 'color' | 'outline'

const choiceLabel = (choice: string): string =>
    (i18n.value.watchSettings.choice as Record<string, string>)[choice] ?? choice

const label = (key: keyof TapIndicators) => i18n.value.watchSettings.tap[key]

const slider = (key: SliderKey, min: number, max: number, step: number): ServerOption => ({
    query: key,
    name: label(key),
    required: false,
    type: 'slider',
    def: defaultTapIndicators[key],
    min,
    max,
    step,
})

const choice = (key: ChoiceKey): ServerOption => ({
    query: key,
    name: label(key),
    required: false,
    type: 'select',
    def: defaultTapIndicators[key],
    values: tapIndicatorChoices[key].map((name) => ({ name, title: choiceLabel(name) })),
})

const toggle: ServerOption = {
    query: 'enabled',
    name: label('enabled'),
    required: false,
    type: 'toggle',
    def: defaultTapIndicators.enabled,
}

const rows: { key: keyof TapIndicators; option: ServerOption }[] = [
    { key: 'enabled', option: toggle },
    ...(['skin', 'motion', 'trailStyle', 'release'] as const).map((key) => ({
        key,
        option: choice(key),
    })),
    { key: 'size', option: slider('size', 0.1, 4, 0.1) },
    { key: 'opacity', option: slider('opacity', 0, 1, 0.05) },
    { key: 'trail', option: slider('trail', 0, 10, 0.5) },
]
const colors: ColorKey[] = ['color', 'outline']

const encode = (key: keyof TapIndicators): string => {
    const current = draft[key]
    return typeof current === 'boolean' ? `${+current}` : `${current}`
}

const decode = (key: keyof TapIndicators, text: string): TapIndicators[keyof TapIndicators] => {
    const def = defaultTapIndicators[key]
    if (typeof def === 'boolean') return !!+text
    if (typeof def === 'number') return Number.isNaN(+text) ? def : +text
    return text
}

// The field components read and write their values as text, keeping only what differs from the default.
const values = computed<OptionValues>({
    get: () =>
        Object.fromEntries(
            rows
                .filter(({ key }) => draft[key] !== defaultTapIndicators[key])
                .map(({ key }) => [key, { value: encode(key), files: {} }]),
        ),
    set: (next) => {
        for (const { key } of rows)
            Object.assign(draft, { [key]: decode(key, next[key]?.value ?? encodeDefault(key)) })
    },
})

const encodeDefault = (key: keyof TapIndicators): string => {
    const def = defaultTapIndicators[key]
    return typeof def === 'boolean' ? `${+def}` : `${def}`
}

const apply = async () => {
    const changes: Partial<TapIndicators> = {}
    for (const key of Object.keys(start) as (keyof TapIndicators)[])
        if (draft[key] !== start[key]) Object.assign(changes, { [key]: draft[key] })

    if (Object.keys(changes).length > 0) {
        try {
            await props.player.setTapIndicators(changes)
        } catch {
            return
        }
        settings.value.tapIndicators = { ...settings.value.tapIndicators, ...changes }
    }
    emit('close')
}
</script>

<template>
    <SettingsPopup
        :title="i18n.watchSettings.tapIndicator"
        apply
        @close="emit('close')"
        @cancel="emit('close')"
        @apply="apply"
    >
        <div class="flex flex-col gap-5 sm:gap-6">
            <div v-for="{ key, option } in rows" :key="key" :data-tap="key">
                <WatchSliderField v-if="option.type === 'slider'" v-model="values" :option />
                <OptionField v-else v-model="values" :option />
            </div>
            <div v-for="key in colors" :key="key" :data-tap="key">
                <ColorField
                    v-model="draft[key]"
                    :name="label(key)"
                    :default-value="defaultTapIndicators[key]"
                />
            </div>
        </div>
    </SettingsPopup>
</template>

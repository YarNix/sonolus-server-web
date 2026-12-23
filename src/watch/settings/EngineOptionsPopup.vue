<script setup lang="ts">
import WatchSliderField from './WatchSliderField.vue'
import AppButton from '@/components/AppButton.vue'
import OptionField from '@/components/fields/OptionField.vue'
import IconUndo from '@/icons/IconUndo.vue'
import type { OptionValues } from '@/components/fields/value'
import { i18n, i18nText } from '@/i18n'
import type { ServerOption } from '@sonolus/core'
import type { WatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { computed, inject, ref } from 'vue'
import { watchContextKey } from '../context'
import { optionState, type OptionState } from '../options'
import { BREAKDOWN_OPTION } from '../settings'
import SettingsPopup from './SettingsPopup.vue'

type EngineOption = WatchPreview['engineOptions'][number]

const props = defineProps<{
    player: WatchPreview
}>()

const emit = defineEmits<{
    close: []
}>()

const context = inject(watchContextKey)
if (!context) throw new Error('The watch settings need the watch page')
const { settings, applyOptions } = context

// A slider's value on its steps: recorded options come as floats (1.1500001 for 1.15).
const snapped = (option: EngineOption, value: number) => {
    if (option.type !== 'slider' || option.step <= 0) return value
    const decimals = (`${option.step}`.split('.')[1] ?? '').length
    const steps = Math.round((value - option.min) / option.step)
    return Number((option.min + steps * option.step).toFixed(decimals))
}

const start = props.player.getOptions()
// A replay's defaults are what it was recorded with; anything else's are the engine's.
const recorded = props.player.isReplay ? props.player.getRecordedOptions() : null

const defaultValue = (option: EngineOption) =>
    snapped(option, recorded?.[option.name] ?? option.def)

const startValue = (option: EngineOption) => snapped(option, start[option.name] ?? option.def)

const serverOption = (option: EngineOption): ServerOption => {
    const base = {
        query: option.name,
        name: option.title ?? option.name,
        description: option.description,
        required: false,
    }
    switch (option.type) {
        case 'slider':
            return {
                ...base,
                type: 'slider',
                def: defaultValue(option),
                min: option.min,
                max: option.max,
                step: option.step,
            }
        case 'toggle':
            return { ...base, type: 'toggle', def: !!defaultValue(option) }
        case 'select':
            return {
                ...base,
                type: 'select',
                def: `${defaultValue(option)}`,
                values: option.values.map((title, index) => ({ name: `${index}`, title })),
            }
    }
}

const initialValues = (): OptionValues =>
    Object.fromEntries(
        props.player.engineOptions
            .filter((option) => startValue(option) !== defaultValue(option))
            .map((option) => [option.name, { value: `${startValue(option)}`, files: {} }]),
    )

const values = ref<OptionValues>(initialValues())

const valueOf = (option: EngineOption) => {
    const entry = values.value[option.name]
    return entry ? +entry.value : defaultValue(option)
}

// Every option back to its default, as Apply then sets.
const resetAll = () => {
    values.value = {}
}

// Touch input only shows in a replay recorded with it.
const touchesRecorded = !props.player.isReplay || !!recorded?.['Record touch input']

type Row = { option: EngineOption; server: ServerOption; state: OptionState }

const groups = computed(() => {
    const rows = props.player.engineOptions.flatMap((option): Row[] => {
        if (option.name === BREAKDOWN_OPTION || !props.player.isOptionShown(option.name)) return []
        const state = optionState(option.name, {
            isReplay: props.player.isReplay,
            available: props.player.isOptionAvailable(option.name),
        })
        if (state === 'hidden') return []
        const greyed = option.name === 'Show touch input.' && !touchesRecorded
        return [{ option, server: serverOption(option), state: greyed ? 'greyed' : state }]
    })

    const known = new Set(props.player.optionCategories.map(({ name }) => name))
    const categories = props.player.optionCategories.map(({ name, title }) => ({
        name,
        title: i18nText(title),
    }))
    if (rows.some(({ option }) => !option.category || !known.has(option.category)))
        categories.unshift({ name: '', title: i18n.value.watchSettings.otherOptions })

    return categories
        .map(({ name, title }) => ({
            name,
            title,
            rows: rows.filter(({ option }) =>
                name ? option.category === name : !option.category || !known.has(option.category),
            ),
        }))
        .filter(({ rows }) => rows.length > 0)
})

const apply = async () => {
    // Only rows the viewer can change: Reset all leaves what's greyed out or left out of the list as it is.
    const changes: Record<string, number> = {}
    for (const { option, state } of groups.value.flatMap(({ rows }) => rows))
        if (state === 'shown' && valueOf(option) !== startValue(option))
            changes[option.name] = valueOf(option)

    if (Object.keys(changes).length > 0) {
        try {
            await applyOptions(changes)
        } catch {
            return
        }
        if (!props.player.isReplay)
            settings.value.levelOptions = { ...settings.value.levelOptions, ...changes }
    }
    emit('close')
}
</script>

<template>
    <SettingsPopup
        :title="i18n.watchSettings.options"
        apply
        @close="emit('close')"
        @cancel="emit('close')"
        @apply="apply"
    >
        <template #actions>
            <AppButton data-reset-all :icon="IconUndo" @click="resetAll">
                {{ i18n.watchSettings.resetAll }}
            </AppButton>
        </template>
        <section
            v-for="group in groups"
            :key="group.name"
            :data-category="group.name"
            class="mb-10 sm:mb-12"
        >
            <h3 class="p-5 text-text-soften sm:p-6">{{ group.title }}</h3>
            <div class="flex flex-col gap-5 sm:gap-6">
                <div
                    v-for="{ option, server, state } in group.rows"
                    :key="option.name"
                    :data-option="option.name"
                    :data-state="state"
                    :class="{ 'opacity-50': state === 'greyed' }"
                    :inert="state === 'greyed'"
                >
                    <WatchSliderField
                        v-if="server.type === 'slider'"
                        v-model="values"
                        :option="server"
                    />
                    <OptionField v-else v-model="values" :option="server" />
                </div>
            </div>
        </section>
    </SettingsPopup>
</template>

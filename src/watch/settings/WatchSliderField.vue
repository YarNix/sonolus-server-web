<script setup lang="ts">
import BaseField from '@/components/fields/BaseField.vue'
import UndoButton from '@/components/fields/UndoButton.vue'
import { useValue, type OptionValues } from '@/components/fields/value'
import type { ServerSliderOption } from '@sonolus/core'
import WatchSlider from './WatchSlider.vue'

// The web UI's slider field, with the step arrows Sonolus's slider options have.
const props = defineProps<{
    option: ServerSliderOption
}>()

const values = defineModel<OptionValues>({ required: true })

const { value, isModified } = useValue(
    values,
    props.option,
    () => props.option.def,
    ({ value }) => (Number.isNaN(+value) ? props.option.def : +value),
    (value) => ({ value: `${value}`, files: {} }),
)
</script>

<template>
    <BaseField :option :display-value="`${value}`" :is-modified>
        <div class="flex gap-10 sm:gap-12">
            <WatchSlider
                v-model="value"
                arrows
                :min="option.min"
                :max="option.max"
                :step="option.step"
            />
            <UndoButton class="flex-shrink-0" :is-modified @click="value = option.def" />
        </div>
    </BaseField>
</template>

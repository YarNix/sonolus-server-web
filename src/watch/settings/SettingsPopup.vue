<script lang="ts">
const open: symbol[] = []
</script>

<script setup lang="ts">
import AppButton from '@/components/AppButton.vue'
import { i18n } from '@/i18n'
import IconXMark from '@/icons/IconXMark.vue'
import { computed, inject, onBeforeUnmount, onMounted } from 'vue'
import { watchContextKey } from '../context'

const props = defineProps<{
    title: string
    apply?: boolean
    applyDisabled?: boolean
}>()

const emit = defineEmits<{
    close: []
    apply: []
    cancel: []
}>()

const id = Symbol('popup')

// While a player loads, a change could not reach it, so Apply waits.
const busy = inject(watchContextKey)?.busy
const blocked = computed(() => props.applyDisabled || !!busy?.value)

const onApply = () => {
    if (!blocked.value) emit('apply')
}

const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open.at(-1) === id) emit('close')
}

onMounted(() => {
    open.push(id)
    document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
    const index = open.indexOf(id)
    if (index >= 0) open.splice(index, 1)
    document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
    <div
        class="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-[rgba(0,0,0,0.6)] p-10 sm:p-20"
        @click.self="emit('close')"
    >
        <div
            class="flex max-h-full w-full max-w-[600px] flex-col bg-overlay-surface"
            role="dialog"
            aria-modal="true"
            :aria-label="title"
        >
            <div class="flex flex-shrink-0 items-center gap-10 p-10 sm:gap-12 sm:p-12">
                <h2 class="ml-5 flex-grow overflow-hidden text-ellipsis whitespace-nowrap">
                    {{ title }}
                </h2>
                <AppButton
                    data-popup-close
                    :icon="IconXMark"
                    :aria-label="i18n.watchSettings.close"
                    @click="emit('close')"
                />
            </div>
            <div class="min-h-0 flex-grow overflow-y-auto p-10 pt-0 sm:p-12 sm:pt-0">
                <slot />
            </div>
            <div v-if="apply" class="flex flex-shrink-0 justify-end gap-10 p-10 sm:gap-12 sm:p-12">
                <slot name="actions" />
                <AppButton data-popup-cancel @click="emit('cancel')">
                    {{ i18n.watchSettings.cancel }}
                </AppButton>
                <AppButton data-popup-apply :disabled="blocked" @click="onApply">
                    {{ i18n.watchSettings.apply }}
                </AppButton>
            </div>
        </div>
    </div>
</template>

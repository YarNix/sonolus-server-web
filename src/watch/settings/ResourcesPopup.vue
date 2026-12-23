<script setup lang="ts">
import AppButton from '@/components/AppButton.vue'
import UndoButton from '@/components/fields/UndoButton.vue'
import SimpleItemThumbnail from '@/components/thumbnails/SimpleItemThumbnail.vue'
import { i18n, i18nText } from '@/i18n'
import IconAngleDown from '@/icons/IconAngleDown.vue'
import IconAngleUp from '@/icons/IconAngleUp.vue'
import IconRadioOff from '@/icons/IconRadioOff.vue'
import IconRadioOn from '@/icons/IconRadioOn.vue'
import type { EffectItem, LevelItem, ParticleItem, SkinItem } from '@sonolus/core'
import { computed, inject, reactive, ref } from 'vue'
import { watchContextKey } from '../context'
import type { ResourceKind, ResourceLists } from '../resources'
import SettingsPopup from './SettingsPopup.vue'

const props = defineProps<{
    level: LevelItem
}>()

const emit = defineEmits<{
    close: []
}>()

const context = inject(watchContextKey)
if (!context) throw new Error('The watch settings need the watch page')
const { settings, busy, remount, resourceLists } = context

const kinds: ResourceKind[] = ['skin', 'effect', 'particle']

const lists = ref<ResourceLists | null>(null)
const unreadable = ref(false)

resourceLists().then(
    (value) => {
        lists.value = value
    },
    () => {
        unreadable.value = true
    },
)

const draft = reactive({ ...settings.value.resources })

type Choice = {
    name: string
    title: string
    item: SkinItem | EffectItem | ParticleItem
    levelOwn: boolean
}

const levelOwn = (kind: ResourceKind) => {
    const { engine, useSkin, useEffect, useParticle } = props.level
    const use = { skin: useSkin, effect: useEffect, particle: useParticle }[kind]
    return use.useDefault ? engine[kind] : use.item
}

const offered = (kind: ResourceKind, name: string | null) =>
    name !== null && !!lists.value?.[kind].some((item) => item.name === name)

// The server's items, with the level's own among them. Only when the server doesn't offer the
// level's item is it added, first, as a choice of its own.
const choices = computed(() => {
    const current = lists.value
    if (!current) return null
    return Object.fromEntries(
        kinds.map((kind) => {
            const own = levelOwn(kind)
            const served = current[kind].map((item) => ({
                name: item.name,
                title: i18nText(item.title),
                item,
                levelOwn: false,
            }))
            const extra = offered(kind, own.name)
                ? []
                : [{ name: own.name, title: i18nText(own.title), item: own, levelOwn: true }]
            return [kind, [...extra, ...served]]
        }),
    ) as Record<ResourceKind, Choice[]>
})

// The item that plays for a saved name: a name the server doesn't offer, or none, plays the level's own.
const effective = (kind: ResourceKind, name: string | null) =>
    offered(kind, name) ? name : levelOwn(kind).name

const picked = (kind: ResourceKind) => effective(kind, draft[kind])

// Picking the level's own item saves no name, so the next level follows its own choice again.
const pick = (kind: ResourceKind, name: string) => {
    draft[kind] = name === levelOwn(kind).name ? null : name
}

const apply = () => {
    if (busy.value || !lists.value) return
    const saved = settings.value.resources
    const changed = kinds.some(
        (kind) => effective(kind, draft[kind]) !== effective(kind, saved[kind]),
    )
    const edited = kinds.some((kind) => draft[kind] !== saved[kind])
    emit('close')
    if (edited) settings.value.resources = { ...draft }
    if (changed) void remount({ keepPicture: true })
}

// The field row's heading; the choices are drawn by this popup, as the select field draws its own.
// Drawn like the web UI's option fields, but open from the start: there are only three rows.
const expanded = reactive<Record<ResourceKind, boolean>>({
    skin: true,
    effect: true,
    particle: true,
})

const modified = (kind: ResourceKind) => picked(kind) !== levelOwn(kind).name

const pickedTitle = (kind: ResourceKind) =>
    choices.value?.[kind].find((choice) => choice.name === picked(kind))?.title ?? ''
</script>

<template>
    <SettingsPopup
        :title="i18n.watchSettings.resources"
        apply
        :apply-disabled="!choices"
        @close="emit('close')"
        @cancel="emit('close')"
        @apply="apply"
    >
        <div v-if="choices" class="flex flex-col gap-5 sm:gap-6">
            <div v-for="kind in kinds" :key="kind" :data-resource-kind="kind">
                <button
                    class="flex w-full items-center gap-10 p-5 transition-colors hover:bg-button-highlighted focus-visible:outline active:bg-button-pressed sm:gap-12 sm:p-6"
                    :class="
                        expanded[kind] || modified(kind) ? 'bg-button-normal' : 'bg-button-soften'
                    "
                    type="button"
                    :aria-expanded="expanded[kind]"
                    @click="expanded[kind] = !expanded[kind]"
                >
                    <div class="ml-2.5 flex-shrink-0 sm:ml-3">{{ i18n.watchResources[kind] }}</div>
                    <div
                        class="ml-10 flex-grow overflow-hidden text-ellipsis whitespace-nowrap text-right sm:ml-12"
                    >
                        {{ pickedTitle(kind) }}
                    </div>
                    <component
                        :is="expanded[kind] ? IconAngleUp : IconAngleDown"
                        class="size-20 flex-shrink-0 fill-current sm:size-24"
                    />
                </button>
                <div
                    data-field-body
                    class="grid bg-button-disabled transition-[grid-template-rows]"
                    :style="{ gridTemplateRows: expanded[kind] ? '1fr' : '0fr' }"
                    :inert="!expanded[kind]"
                >
                    <div class="overflow-hidden">
                        <div class="p-30 sm:p-36">
                            <div class="flex justify-end">
                                <UndoButton
                                    data-undo
                                    class="flex-shrink-0"
                                    :is-modified="modified(kind)"
                                    @click="draft[kind] = null"
                                />
                            </div>
                            <div
                                role="radiogroup"
                                :aria-label="i18n.watchResources[kind]"
                                class="mt-10 flex flex-wrap gap-10 sm:mt-12 sm:gap-12"
                            >
                                <AppButton
                                    v-for="choice in choices[kind]"
                                    :key="choice.name"
                                    :icon="
                                        picked(kind) === choice.name ? IconRadioOn : IconRadioOff
                                    "
                                    auto-width
                                    role="radio"
                                    :aria-checked="picked(kind) === choice.name"
                                    :data-choice="choice.name"
                                    @click="pick(kind, choice.name)"
                                >
                                    <span class="flex items-center gap-5 sm:gap-6">
                                        <span class="relative size-20 flex-shrink-0 sm:size-24">
                                            <SimpleItemThumbnail :type="kind" :item="choice.item" />
                                        </span>
                                        <span>{{ choice.title }}</span>
                                        <span
                                            v-if="choice.levelOwn"
                                            data-level-own
                                            class="bg-button-normal px-5 text-15 text-text-soften sm:px-6 sm:text-18"
                                        >
                                            {{ i18n.watchSettings.levelOwn }}
                                        </span>
                                    </span>
                                </AppButton>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <p v-else-if="unreadable" data-resources-error class="p-5 text-center sm:p-6">
            {{ i18n.watchResources.error }}
        </p>
        <p v-else class="p-5 text-center text-text-soften sm:p-6">
            {{ i18n.watchResources.loading }}
        </p>
    </SettingsPopup>
</template>

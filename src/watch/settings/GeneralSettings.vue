<script setup lang="ts">
import { i18n } from '@/i18n'
import IconAngleRight from '@/icons/IconAngleRight.vue'
import type { WatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { inject, ref } from 'vue'
import { watchContextKey } from '../context'
import { BREAKDOWN_OPTION } from '../settings'
import SettingsPopup from './SettingsPopup.vue'
import WatchSlider from './WatchSlider.vue'

const props = defineProps<{
    player: WatchPreview
}>()

const emit = defineEmits<{
    close: []
    'open-resources': []
    'open-options': []
    'open-tap-indicator': []
}>()

const context = inject(watchContextKey)
if (!context) throw new Error('The watch settings need the watch page')
const { settings, applyOptions } = context

const current = props.player.getOptions()[BREAKDOWN_OPTION]
const enabled = ref(current === undefined ? settings.value.breakdown.enabled : current > 0)
const opacity = ref(
    current !== undefined && current > 0 ? current : settings.value.breakdown.opacity,
)

const send = (changes: Record<string, number>) => {
    applyOptions(changes).catch(() => undefined)
}

const audio = props.player
const music = ref(settings.value.volume.music)
const sfx = ref(settings.value.volume.sfx)

const setMusic = (value: number) => {
    music.value = value
    audio.bgmVolume = value
    settings.value.volume = { music: value, sfx: sfx.value }
}

const setSfx = (value: number) => {
    sfx.value = value
    audio.sfxVolume = value
    settings.value.volume = { music: music.value, sfx: value }
}

const toggleFps = () => {
    settings.value.showFps = !settings.value.showFps
}

const toggleBreakdown = () => {
    enabled.value = !enabled.value
    settings.value.breakdown = { enabled: enabled.value, opacity: opacity.value }
    send({ [BREAKDOWN_OPTION]: enabled.value ? opacity.value : 0 })
}

const setOpacity = () => {
    settings.value.breakdown = { enabled: enabled.value, opacity: opacity.value }
    if (enabled.value) send({ [BREAKDOWN_OPTION]: opacity.value })
}

const rowClass = 'flex items-center gap-10 p-5 sm:gap-12 sm:p-6 bg-button-soften'
const switchClass =
    'w-60 flex-shrink-0 bg-button-normal p-5 transition-colors hover:bg-button-highlighted focus-visible:outline active:bg-button-pressed sm:w-72 sm:p-6'
const linkClass = `${rowClass} w-full text-left transition-colors hover:bg-button-highlighted focus-visible:outline active:bg-button-pressed disabled:text-text-disabled disabled:hover:bg-button-soften`
</script>

<template>
    <SettingsPopup :title="i18n.watchSettings.title" @close="emit('close')">
        <div class="flex flex-col gap-5 sm:gap-6">
            <div data-entry="showFps" :class="rowClass">
                <span class="ml-2.5 flex-grow sm:ml-3">{{ i18n.watchSettings.showFps }}</span>
                <button
                    :class="switchClass"
                    type="button"
                    role="switch"
                    :aria-checked="settings.showFps"
                    @click="toggleFps"
                >
                    <div
                        class="h-20 w-1/2 transition-all sm:h-24"
                        :class="settings.showFps ? 'translate-x-full bg-success' : 'bg-warning'"
                    />
                </button>
            </div>

            <div data-entry="musicVolume" :class="[rowClass, 'flex-wrap']">
                <span class="ml-2.5 flex-grow sm:ml-3">{{ i18n.watchControls.musicVolume }}</span>
                <span class="text-text-soften">{{ Math.round(music * 100) }}%</span>
                <WatchSlider
                    arrows
                    :model-value="music"
                    class="w-full"
                    :min="0"
                    :max="1"
                    :step="0.01"
                    @update:model-value="setMusic"
                />
            </div>

            <div data-entry="sfxVolume" :class="[rowClass, 'flex-wrap']">
                <span class="ml-2.5 flex-grow sm:ml-3">{{ i18n.watchControls.sfxVolume }}</span>
                <span class="text-text-soften">{{ Math.round(sfx * 100) }}%</span>
                <WatchSlider
                    arrows
                    :model-value="sfx"
                    class="w-full"
                    :min="0"
                    :max="1"
                    :step="0.01"
                    @update:model-value="setSfx"
                />
            </div>

            <div data-entry="resources">
                <button :class="linkClass" type="button" @click="emit('open-resources')">
                    <span class="ml-2.5 flex-grow sm:ml-3">{{ i18n.watchSettings.resources }}</span>
                    <IconAngleRight class="size-20 flex-shrink-0 fill-current sm:size-24" />
                </button>
            </div>

            <div data-entry="options">
                <button :class="linkClass" type="button" @click="emit('open-options')">
                    <span class="ml-2.5 flex-grow sm:ml-3">{{ i18n.watchSettings.options }}</span>
                    <IconAngleRight class="size-20 flex-shrink-0 fill-current sm:size-24" />
                </button>
            </div>

            <div data-entry="tapIndicator">
                <button
                    :class="linkClass"
                    type="button"
                    :disabled="!player.hasTouches"
                    @click="emit('open-tap-indicator')"
                >
                    <span class="ml-2.5 flex-grow sm:ml-3">
                        {{ i18n.watchSettings.tapIndicator }}
                    </span>
                    <IconAngleRight class="size-20 flex-shrink-0 fill-current sm:size-24" />
                </button>
            </div>

            <div data-entry="breakdown" :class="[rowClass, 'flex-wrap']">
                <span class="ml-2.5 flex-grow sm:ml-3">{{ i18n.watchSettings.breakdown }}</span>
                <span class="text-text-soften">{{ Math.round(opacity * 100) }}%</span>
                <button
                    :class="switchClass"
                    type="button"
                    role="switch"
                    :aria-checked="enabled"
                    @click="toggleBreakdown"
                >
                    <div
                        class="h-20 w-1/2 transition-all sm:h-24"
                        :class="enabled ? 'translate-x-full bg-success' : 'bg-warning'"
                    />
                </button>
                <WatchSlider
                    v-model="opacity"
                    arrows
                    class="w-full"
                    :min="0.01"
                    :max="1"
                    :step="0.01"
                    :disabled="!enabled"
                    @change="setOpacity"
                />
            </div>
        </div>
    </SettingsPopup>
</template>

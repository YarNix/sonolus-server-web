import { router } from '@/router'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import LevelDetailsView from '../LevelDetailsView.vue'
import ReplayDetailsView from '../ReplayDetailsView.vue'
import SimpleItemDetailsView from '../SimpleItemDetailsView.vue'

vi.mock('@/components/AppLink.vue', () => ({
    default: {
        props: ['to'],
        template: '<a data-link :data-route="to.name" :data-name="to.params?.name"><slot /></a>',
    },
}))

const empty = { template: '<div />' }
const stubs = {
    ItemHeader: empty,
    ItemThumbnail: empty,
    ItemActions: empty,
    ItemCard: empty,
    CommunitySection: empty,
    LeaderboardSection: empty,
    ItemSection: empty,
    OpenInSonolus: { template: '<a data-open-in-sonolus />' },
}

const details = (item: object) => ({
    item: { tags: [], ...item },
    description: '',
    actions: [],
    hasCommunity: false,
    leaderboards: [],
    sections: [],
})

const mounted = (component: Component, type: string, name: string, item: object = {}) =>
    mount(component, {
        props: { type, name, data: details({ name, ...item }) },
        global: { stubs },
    })

describe('the Watch button', () => {
    it.each([
        ['level', LevelDetailsView, 'level-one', '/levels/level-one/watch'],
        ['replay', ReplayDetailsView, 'replay-one', '/replays/replay-one/watch'],
    ] as const)(
        'shows Watch before Open in Sonolus on a %s page',
        (type, component, name, path) => {
            const wrapper = mounted(component, type, name, { engine: {}, level: {} })
            const watch = wrapper.get('[data-link]')
            expect(watch.text()).toBe('Watch')
            expect(watch.attributes('data-route')).toBe(`${type}-watch`)
            expect(watch.attributes('data-name')).toBe(name)
            expect(router.resolve({ name: `${type}-watch`, params: { name } }).path).toBe(path)

            const open = wrapper.get('[data-open-in-sonolus]')
            expect(open.element.parentElement).toBe(watch.element.parentElement)
            expect(watch.element.nextElementSibling).toBe(open.element)
        },
    )

    it('shows no Watch on other item types', () => {
        const wrapper = mounted(SimpleItemDetailsView, 'skin', 'skin-one')
        expect(wrapper.find('[data-open-in-sonolus]').exists()).toBe(true)
        expect(wrapper.find('[data-link]').exists()).toBe(false)
    })
})

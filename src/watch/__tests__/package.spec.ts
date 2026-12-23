import * as player from '@untitledcharts/sonolus-next-rush-preview'
import { mountWatchPreview } from '@untitledcharts/sonolus-next-rush-preview'
import { describe, expect, it } from 'vitest'

describe('player package', () => {
    it('exports the player and its types', () => {
        expect(typeof mountWatchPreview).toBe('function')
        expect(typeof player.mountWatchPreview).toBe('function')
    })
})

import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
    viteConfig,
    defineConfig({
        test: {
            environment: 'happy-dom',
            include: ['src/**/__tests__/*.spec.ts'],
            exclude: [...configDefaults.exclude],
            root: '.',
        },
    }),
)

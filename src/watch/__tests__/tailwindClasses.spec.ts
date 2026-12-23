import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error The config is plain JavaScript without type declarations.
import config from '../../../tailwind.config.js'

type Theme = {
    spacing: Record<string, string>
    colors: Record<string, string>
    fontSize: Record<string, unknown>
    transitionDuration: Record<string, string>
}

const theme = (config as { theme: Theme }).theme
const watchDir = resolve(__dirname, '..')

const sourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory())
            return entry.name === '__tests__' ? [] : sourceFiles(join(dir, entry.name))
        return /\.(vue|ts)$/.test(entry.name) ? [join(dir, entry.name)] : []
    })

// Every string literal in script code; tokens that are not Tailwind utilities pass the check anyway.
const scriptLiterals = (code: string): string[] =>
    Array.from(code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g), (match) =>
        (match[1] ?? match[2] ?? match[3] ?? '').replace(/\$\{[^}]*\}/g, ' '),
    )

const classTokens = (source: string, file: string): string[] => {
    const tokens: string[] = []
    const add = (text: string) => {
        for (const token of text.split(/\s+/)) if (token) tokens.push(token)
    }
    if (file.endsWith('.ts')) {
        for (const literal of scriptLiterals(source)) add(literal)
        return tokens
    }
    for (const match of source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))
        for (const literal of scriptLiterals(match[1] ?? '')) add(literal)
    const template = source.replace(/<script[^>]*>[\s\S]*?<\/script>/g, '')
    for (const match of template.matchAll(/(?<![:\w-])class="([^"]*)"/g)) add(match[1] ?? '')
    for (const match of template.matchAll(/:class="([^"]*)"/g))
        for (const literal of scriptLiterals(match[1] ?? '')) add(literal)
    return tokens
}

// Splits on colons outside square brackets, so arbitrary values such as [a:b] survive.
const strip = (token: string): string => {
    let depth = 0
    let cut = 0
    for (let i = 0; i < token.length; i++) {
        const c = token[i]
        if (c === '[') depth++
        else if (c === ']') depth--
        else if (c === ':' && depth === 0) cut = i + 1
    }
    return token.slice(cut).replace(/^!/, '').replace(/^-/, '')
}

const spacingPrefixes = [
    'gap-x', 'gap-y', 'space-x', 'space-y', 'inset-x', 'inset-y', 'translate-x', 'translate-y',
    'min-w', 'min-h', 'max-w', 'max-h', 'gap', 'inset', 'size', 'px', 'py', 'pt', 'pr', 'pb',
    'pl', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'top', 'right', 'bottom', 'left', 'p', 'm', 'w', 'h',
] // prettier-ignore
const colorPrefixes = [
    'bg', 'text', 'fill', 'stroke', 'border', 'outline', 'ring', 'divide', 'accent', 'caret',
    'from', 'to', 'via', 'shadow',
] // prettier-ignore
const keywords = new Set(['full', 'auto', 'screen', 'px', 'min', 'max', 'fit'])
// Non-colour utilities that share a colour prefix; the value after the prefix.
const nonColor =
    /^(left|right|center|justify|start|end|ellipsis|clip|wrap|nowrap|balance|pretty|none|solid|dashed|dotted|double|inset|cover|contain|repeat|no-repeat|fixed|local|scroll|collapse|separate|sm|md|lg|xl|2xl|inner|[xytrblse]|[xytrblse]-.*|\d+|offset-.*|clip-.*|origin-.*|gradient-.*|blend-.*)$/

const problem = (token: string): string | undefined => {
    if (/^[a-z-]*\[/.test(token) || token.startsWith('[')) return undefined
    const duration = /^duration-(.+)$/.exec(token)
    if (duration)
        return (duration[1] ?? '') in theme.transitionDuration ? undefined : 'transitionDuration'

    // The longest matching prefix wins, so gap-x is not read as gap.
    const spacing = spacingPrefixes.find((prefix) => token.startsWith(`${prefix}-`))
    if (spacing) {
        const value = token.slice(spacing.length + 1)
        const ok = value in theme.spacing || keywords.has(value) || /^\d+\/\d+$/.test(value)
        return ok || value.startsWith('[') ? undefined : 'spacing'
    }
    const colour = colorPrefixes.find((prefix) => token.startsWith(`${prefix}-`))
    if (colour) {
        const value = token.slice(colour.length + 1)
        if (value.startsWith('[') || nonColor.test(value)) return undefined
        if (colour === 'text' && value in theme.fontSize) return undefined
        // A colour may carry an opacity modifier, such as bg-surface/50.
        return (value.split('/')[0] ?? '') in theme.colors ? undefined : 'colors'
    }
    return undefined
}

describe('tailwind theme', () => {
    it('reads class strings in script constants, backtick literals and .ts files', () => {
        const files = sourceFiles(watchDir).map((file) => file.slice(watchDir.length + 1))
        expect(files).toContain('loading.ts')
        expect(files.some((file) => file.includes('__tests__'))).toBe(false)

        const vue = [
            '<script setup lang="ts">',
            "const rowClass = 'p-1234 bg-not-a-colour'",
            'const other = `m-5678 ${rowClass}`',
            '</script>',
            '<template><div :class="`gap-9999`" /></template>',
        ].join('\n')
        const tokens = classTokens(vue, 'example.vue')
        expect(tokens).toEqual(
            expect.arrayContaining(['p-1234', 'bg-not-a-colour', 'm-5678', 'gap-9999']),
        )
        expect(classTokens("export const panel = 'px-4321'", 'example.ts')).toContain('px-4321')
    })

    it("uses only classes the web UI's Tailwind theme defines", () => {
        const dead: string[] = []
        for (const file of sourceFiles(watchDir)) {
            for (const raw of classTokens(readFileSync(file, 'utf8'), file)) {
                const token = strip(raw)
                const kind = problem(token)
                if (kind)
                    dead.push(`${file.slice(watchDir.length + 1)}: ${raw} (not in theme.${kind})`)
            }
        }
        expect(dead).toEqual([])
    })
})

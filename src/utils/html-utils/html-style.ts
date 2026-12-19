import {decodeEntities, encodeToHTML} from './html-entities'
import {ATTRIBUTE} from './html-tokenizer'


/** Rich-text properties which will persist from cleaning by default. */
export const DEFAULT_STYLES = [
	'color', 'background-color', 'font-family', 'font-size',
	'font-weight', 'font-style', 'text-decoration',
] as const


/** Read declarations without splitting quoted font names or parenthesized values. */
export function parseStyleValues(style: string, allowed: readonly string[] = DEFAULT_STYLES): Record<string, string> {
	let values: Record<string, string> = {}

	transformStyles(style, (name, value) => {
		if (allowed.includes(name) && name !== '__proto__') {
			values[name] = value
		}

		return ''
	})

	return values
}

/** Transform declarations in source order, preserving unrelated formatting. */
export function transformStyles(style: string, change: (name: string, value: string, raw: string) => string): string {
	let result = ''
	let start = 0
	let complex = /["'()\\]/.test(style)

	while (start < style.length) {
		let end = complex ? findDeclarationEnd(style, start) : style.indexOf(';', start)
		let next = end < 0 ? style.length : end + 1
		let raw = style.slice(start, next)
		let colon = raw.indexOf(':')

		if (colon < 0) {
			result += raw
		}
		else {
			let name = raw.slice(0, colon).trim().toLowerCase()
			let value = raw.slice(colon + 1, end < 0 ? undefined : -1).trim()
			result += change(name, value, raw)
		}

		start = next
	}

	return result
}

/** Find the next separator outside strings and nested CSS functions. */
function findDeclarationEnd(style: string, start: number): number {
	let depth = 0
	let quote = ''

	for (let i = start; i < style.length; i++) {
		let char = style[i]
		if (char === '\\') {
			i++
		}
		else if (quote) {
			if (char === quote) {
				quote = ''
			}
		}
		else if (char === '"' || char === "'") {
			quote = char
		}
		else if (char === '(') {
			depth++
		}
		else if (char === ')' && depth) {
			depth--
		}
		else if (char === ';' && !depth) {
			return i
		}
	}

	return -1
}


/** Style property name intended only for displaying and formatting content. */
const PASSIVE_STYLES = new Set<string>([
	...DEFAULT_STYLES, 'text-decoration-line', 'letter-spacing', 'word-spacing',
	'line-height', 'text-align', 'white-space', 'vertical-align', 'text-transform',
])


/** Prepare attribute filtering once per fragment. */
export function createAttributeFilter(styles: Set<string>, decorations: string[], allowed?: readonly string[]) {
	return filter

	/** Preserve unrelated attributes only for trusted editor fragments. */
	function filter(attributes: string): string {
		if (!allowed) {
			return styles.size || decorations.length ? attributes.replace(ATTRIBUTE, cleanAttribute) : attributes
		}

		let style = cleanStyle(attributes, allowed, cleanDeclaration)
		return style ? ' style="' + encodeToHTML(style) + '"' : ''
	}

	/** Leave non-style attributes untouched, including quoted style-like text. */
	function cleanAttribute(raw: string, name: string, value: string): string {
		if (name.toLowerCase() !== 'style' || !value) {
			return raw
		}

		let quote = /^['"]/.test(value) ? value[0] : ''
		let source = quote ? value.slice(1, -1) : value
		let style = transformStyles(source, cleanDeclaration).trim()

		if (style && style === source) {
			return raw
		}

		return style ? ' style=' + quote + style + quote : ''
	}

	/** Underline and line-through may share a single declaration. */
	function cleanDeclaration(name: string, value: string, raw: string): string {
		if (styles.has(name)) {
			return ''
		}

		if (decorations.length && (name === 'text-decoration' || name === 'text-decoration-line')) {
			let tokens = value.split(/\s+/)
			let parts = tokens.filter(part => !decorations.includes(part.toLowerCase()))

			if (tokens.length === parts.length) {
				return raw
			}

			return parts.some(part => /^(underline|overline|line-through|blink|none)$/i.test(part))
				? name + ':' + parts.join(' ') + ';'
				: ''
		}

		return raw
	}
}


/** Only inspect the first style attribute, ignoring style-like content inside other values. */
function cleanStyle(
	attributes: string,
	allowed: readonly string[],
	change: (name: string, value: string, raw: string) => string
): string {
	ATTRIBUTE.lastIndex = 0
	let match: RegExpExecArray | null

	while (match = ATTRIBUTE.exec(attributes)) {
		if (match[1].toLowerCase() !== 'style') {
			continue
		}

		let raw = match[2] ?? ''
		let style = /^['"]/.test(raw) ? raw.slice(1, -1) : raw
		let values = parseStyleValues(decodeEntities(style, false), allowed)
		let result = ''

		for (let name in values) {
			let value = values[name]
			if (PASSIVE_STYLES.has(name) && isPassiveValue(name, value)) {
				result += change(name, value, name + ':' + value + ';')
			}
		}

		return result
	}

	return ''
}

/** Accept literal text styles and numeric colors. Exclude escapes, URLs and indirect functions. */
function isPassiveValue(name: string, value: string): boolean {
	if (name === 'font-family') {
		return /^(?:"[^"\\;<>&]*"|'[^'\\;<>&]*'|[\p{L}\p{N}\p{M}\s_,-])+$/u.test(value)
	}

	if (name === 'color' || name === 'background-color') {
		return /^(?:[a-z]+|#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:rgba?|hsla?|hwb)\([\d.%+,\s/-]+\))$/i.test(value)
	}

	return /^[\w\s.#%+-]+$/.test(value)
}

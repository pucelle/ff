/** Characters requiring escaping in text or quoted attributes. */
const HTML_ENCODING_MAP: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;',
}

/** Common entities available without a browser. */
const ENTITIES: Record<string, string> = {
	'&amp;': '&',
	'&lt;': '<',
	'&gt;': '>',
	'&quot;': '"',
	'&apos;': "'",
	'&nbsp;': '\u00a0',
	'&copy;': '©',
	'&reg;': '®',
}


/** Browser-only names must not affect subsequent tokenizer results. */
const BROWSER_ENTITIES = new Map<string, string>()


/** Escape HTML text or quoted attribute content. */
export function encodeToHTML(code: string): string {
	return code.replace(/[&<>"']/g, char => HTML_ENCODING_MAP[char])
}

/** Decode once. Additional named entities use the browser's entity table. */
export function decodeFromHTML(code: string): string {
	return decodeEntities(code, true)
}

/** Keep tokenizer-only callers independent of the browser entity table. */
export function decodeEntities(code: string, useBrowser: boolean): string {
	if (!code.includes('&')) {
		return code
	}

	return code.replace(/&(?:#(?:x[\da-f]+|\d+)|[a-z]\w*);/gi, entity => decodeEntity(entity, useBrowser))
}

/** Decode numeric references by Unicode code point and preserve unknown names. */
function decodeEntity(entity: string, useBrowser: boolean): string {
	if (entity[1] === '#') {
		let hex = entity[2].toLowerCase() === 'x'
		let code = parseInt(entity.slice(hex ? 3 : 2), hex ? 16 : 10)
		return code === 0 || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff
			? '\ufffd'
			: String.fromCodePoint(code)
	}

	if (ENTITIES[entity] || !useBrowser || typeof document === 'undefined') {
		return ENTITIES[entity] ?? entity
	}

	let cached = BROWSER_ENTITIES.get(entity)
	if (cached) {
		return cached
	}

	// Attribute parsing avoids partially decoding unknown names with a known prefix.
	let template = document.createElement('template')
	template.innerHTML = '<span title="' + entity + '"></span>'
	let value = template.content.firstElementChild!.getAttribute('title')!
	if (value !== entity) {
		BROWSER_ENTITIES.set(entity, value)
	}

	return value
}

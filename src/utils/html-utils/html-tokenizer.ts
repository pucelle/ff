/** Never copy embedded content or raw text from these subtrees. */
export const BLOCKED_TAGS = new Set([
	'script', 'style', 'iframe', 'object', 'embed', 'template', 'svg', 'math',
	'noscript', 'noembed', 'noframes', 'textarea', 'title', 'xmp', 'plaintext',
])


/** Void tags never open a subtree, including when explicitly dropped. */
export const VOID_TAGS = new Set([
	'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
	'meta', 'param', 'source', 'track', 'wbr',
])

/** Raw text can contain apparent start tags which do not increase nesting. */
const RAW_TAGS = new Set(['script', 'style', 'iframe', 'textarea', 'title', 'xmp', 'noembed', 'noframes'])


/** Match each complete attribute to avoid matching inside another quoted value. */
export const ATTRIBUTE = /\s+([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g


/** Extend the mandatory blocked subtrees for a single operation. */
export function resolveBlockedTags(extra?: readonly string[]): ReadonlySet<string> {
	return extra?.length ? new Set([...BLOCKED_TAGS, ...extra]) : BLOCKED_TAGS
}

/** Stream tags, intervening text and complete or unfinished comments. */
export function tokenizeHTML(
	html: string,
	onTag: (name: string, attributes: string, closing: boolean, raw: string) => void,
	onText: (value: string) => void,
	onComment?: (raw: string) => void,
	blockedTags?: ReadonlySet<string>
): void {
	let pattern = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi
	let blocked = ''
	let depth = 0
	let last = 0
	let match: RegExpExecArray | null

	while (match = pattern.exec(html)) {
		if (!blocked && last < match.index) {
			onText(html.slice(last, match.index))
		}

		if (match[2]) {
			let name = match[2].toLowerCase()
			let closing = !!match[1]

			if (!blocked && !blockedTags?.has(name)) {
				onTag(name, match[3], closing, match[0])
			}
			else if (!blocked || name === blocked) {
				let raw = RAW_TAGS.has(name)
				let empty = VOID_TAGS.has(name) || !raw && match[3].endsWith('/')
				if (closing && blocked) {
					depth--
					if (!depth) {
						blocked = ''
					}
				}
				else if (!closing && !empty && (!blocked || !raw)) {
					blocked = name
					depth++
				}
			}
		}
		else if (!blocked) {
			onComment?.(match[0])
		}

		last = pattern.lastIndex
	}

	if (!blocked && last < html.length) {
		onText(html.slice(last))
	}
}

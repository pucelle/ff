import {decodeFromHTML, encodeToHTML} from './html-entities'
import {resolveBlockedTags, tokenizeHTML} from './html-tokenizer'


/** Optional transformations applied while extracting plain text. */
export interface HTMLToTextOptions {

	/** Collapse ordinary whitespace outside code and preformatted content. */
	whiteSpaces?: boolean

	/** Skip empty paragraphs and the last editor placeholder. */
	emptyParagraphs?: boolean

	/** Ignore additional subtrees by lowercase tag name. */
	blockedTags?: readonly string[]
}


/** Wrap each line in a paragraph, including blank lines. */
export function textToHTML(text: string): string {
	return '<p>' + encodeToHTML(text).replace(/\r\n?|\n/g, '</p><p>') + '</p>'
}

/** Extract text from formatted HTML, ignoring editor placeholder breaks. */
export function htmlToText(html: string, options: HTMLToTextOptions = {}): string {
	let result = ''
	let boundary = false
	let lines = 0
	let pendingBreak = false
	let starts: number[] = []
	let preserve = 0
	let space = ''
	let placeholder = -1

	tokenizeHTML(html, onTag, onText, undefined, resolveBlockedTags(options.blockedTags))

	if (placeholder >= 0) {
		return result.slice(0, placeholder)
	}

	return result + (pendingBreak ? '\n' : '')

	/** Delay paragraph separators so nested blocks share a boundary and empty lines survive. */
	function onTag(name: string, attributes: string, closing: boolean): void {
		if (name === 'code' || name === 'pre') {
			if (closing) {
				preserve = Math.max(0, preserve - 1)
			}
			else if (!attributes.endsWith('/')) {
				preserve++
			}
		}
		else if (name === 'br' && !closing) {
			space = ''
			placeholder = options.emptyParagraphs && starts.at(-1) === lines ? result.length : -1
			beginLine()
			pendingBreak = true
		}
		else if (name === 'p' || name === 'div') {
			space = ''

			if (!closing) {
				boundary = lines > 0
				starts.push(lines)
			}

			if (closing || attributes.endsWith('/')) {
				let start = starts.pop()
				if (!options.emptyParagraphs && start === lines && !pendingBreak) {
					beginLine()
				}

				// A final break inside a paragraph is an editor placeholder.
				pendingBreak = false
				boundary = lines > 0
			}
		}
	}

	/** Ignore indentation between paragraphs and decode references within each text token. */
	function onText(value: string): void {
		if (boundary && !starts.length && !/[^ \t\r\n]/.test(value)) {
			return
		}

		value = decodeFromHTML(value)
		let trailing = ''
		
		if (options.whiteSpaces && !preserve) {
			value = value.replace(/\ufeff/g, '').replace(/[ \r\n\t]+/g, ' ')
			if (value.startsWith(' ')) {
				space = ' '
				value = value.slice(1)
			}

			if (!value) {
				return
			}

			if (value.endsWith(' ')) {
				trailing = ' '
				value = value.slice(0, -1)
			}

			if (!lines || boundary || pendingBreak) {
				space = ''
			}
		}
		else if (options.emptyParagraphs && !preserve && starts.at(-1) === lines && !/[^ \t\r\n]/.test(value)) {
			// Keep indentation if a later inline token gives this paragraph content.
			space += value
			return
		}

		placeholder = -1
		beginLine()
		result += space + value
		space = trailing
	}

	/** Commit a separator only when another line actually follows. */
	function beginLine(): void {
		if (boundary || pendingBreak) {
			result += '\n'
			lines++
		}
		else if (!lines) {
			lines = 1
		}

		boundary = false
		pendingBreak = false
	}
}


/** Find the first HTTP(S) URL, retaining balanced parentheses and query strings. */
export function findHyperlink(text: string): string | null {
	for (let [link] of text.matchAll(/\bhttps?:\/\/[^\s<>"']+/gi)) {
		let balance = 0

		for (let char of link) {
			if (char === '(') {
				balance++
			}
			else if (char === ')') {
				balance--
			}
		}

		link = link.replace(/[.,!?;:，。！？；：）】]+$/u, '')

		while (balance < 0 && link.endsWith(')')) {
			link = link.slice(0, -1)
			balance++
		}

		if (URL.canParse(link)) {
			return link
		}
	}

	return null
}

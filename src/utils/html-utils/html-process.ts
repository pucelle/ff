import type {HTMLFormattingOptions} from './html-formatting'
import {createAttributeFilter} from './html-style'
import {tokenizeHTML, VOID_TAGS} from './html-tokenizer'


/** Membership tests supplied exclusively by the clipboard cleaner. */
interface HTMLCleanPolicy {

	/** Elements permitted in the output. */
	allowedTags: ReadonlySet<string>

	/** Subtrees discarded before replacement. */
	blockedTags: ReadonlySet<string>

	/** CSS declarations retained during sanitization. */
	allowedStyles: readonly string[]

	/** Input names mapped to output names. */
	replaceTags: Readonly<Record<string, string>>
}


/** Only emit literal HTML names, excluding custom elements and markup delimiters. */
const HTML_NAME = /^[a-z][a-z0-9]*$/


/** Elements that separate lines of ordinary text. */
const BLOCKS = new Set([
	'p', 'div', 'li', 'ul', 'ol', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
	'article', 'aside', 'section', 'main', 'nav', 'header', 'footer', 'figure', 'figcaption',
	'address', 'details', 'summary', 'dl', 'dt', 'dd', 'form', 'fieldset', 'table', 'hr',
])


/** Apply trusted transformations or rebuild permitted markup in a single token traversal. */
export function processHTML(html: string, options: HTMLFormattingOptions, policy?: HTMLCleanPolicy): string {
	let {tags, styles, decorations} = expandFormatting(options)
	let filter = createAttributeFilter(styles, decorations, policy?.allowedStyles)
	let replacements = policy?.replaceTags ?? options.replaceTags
	let removeFormatting = tags.size > 0 || styles.size > 0 || decorations.length > 0
	let wrap = !!options.wrapParagraphs
		&& !tags.has('p')
		&& (!policy || policy.allowedTags.has('p') && !policy.blockedTags.has('p'))
	let normalize = options.whiteSpaces || options.emptyParagraphs || wrap
	let writer = normalize ? createWriter(options, wrap) : null
	let result = ''
	let stack: string[] = []
	let names: string[] = []
	let open = policy ? new Map<string, number>() : null
	let paragraph = false

	tokenizeHTML(html, onTag, onText, onComment, policy?.blockedTags)
	if (policy) {
		closeTo(0)
	}

	return writer ? writer.finish() : result

	/** Only trusted content can retain raw comments. */
	function onComment(raw: string): void {
		if (!policy && !options.comments) {
			if (writer) {
				writer.comment(raw)
			}
			else {
				result += raw
			}
		}
	}

	/** Escape unmatched input before emitting clipboard text. */
	function onText(value: string): void {
		if (policy && /[&<>]/.test(value)) {
			value = value.replace(/&(?!(?:#(?:x[\da-f]+|\d+)|[a-z]\w*);)/gi, '&amp;')
				.replace(/</g, '&lt;')
				.replace(/>/g, '&gt;')
		}

		if (writer) {
			writer.text(value)
		}
		else {
			result += value
		}
	}

	/** Resolve input names before output filtering. */
	function onTag(tag: string, attributes: string, closing: boolean, raw: string): void {
		// Unchanged trusted wrappers need neither reconstruction nor nesting records.
		if (!policy && !replacements && !tags.has(tag) && !(tag === 'span' && removeFormatting)) {
			if (attributes && (styles.size || decorations.length) && !closing) {
				let attrs = filter(attributes)
				if (attrs !== attributes) {
					raw = '<' + tag + attrs + '>'
				}
			}

			emit(tag, raw, closing)
			return
		}

		let empty = VOID_TAGS.has(tag) || attributes.endsWith('/')

		if (closing) {
			if (stack.at(-1) === tag) {
				closeTo(stack.length - 1, raw)
			}
			else if (open?.get(tag)) {
				closeTo(stack.lastIndexOf(tag))
			}
			else if (!policy) {
				emit(tag, raw, true)
			}

			return
		}

		let name = replacements && Object.hasOwn(replacements, tag) ? replacements[tag] : tag
		if (policy) {
			if (name === 'p' && paragraph) {
				name = 'span'
			}

			if (!policy.allowedTags.has(name) || policy.blockedTags.has(name) || !HTML_NAME.test(name)) {
				return
			}
		}

		let attrs = policy ? '' : attributes
		if (attributes && /\sstyle\s*=/i.test(attributes)) {
			attrs = filter(attributes)
		}

		let strip = tags.has(name) || name === 'span' && removeFormatting && !attrs
		if (strip) {
			name = attrs.trim() && (!policy || policy.allowedTags.has('span')) ? 'span' : ''
		}

		if (name) {
			let unchanged = !policy && name === tag && attrs === attributes
			emit(name, unchanged ? raw : '<' + name + attrs + '>', false)
		}

		if (empty || VOID_TAGS.has(name)) {
			if (policy && name && !VOID_TAGS.has(name)) {
				emit(name, '</' + name + '>', true)
			}

			return
		}

		if (open) {
			open.set(tag, (open.get(tag) ?? 0) + 1)
		}

		stack.push(tag)
		names.push(name)
		paragraph ||= name === 'p'
	}

	/** Close transformed tags using their original input nesting. */
	function closeTo(index: number, raw?: string): void {
		while (stack.length > index) {
			let tag = stack.pop()!
			let name = names.pop()!
			if (open) {
				open.set(tag, open.get(tag)! - 1)
			}

			if (name === 'p') {
				paragraph = false
			}

			if (name) {
				emit(name, !policy && raw && tag === name ? raw : '</' + name + '>', true)
			}
		}
	}

	/** Skip all normalization bookkeeping for formatting-only calls. */
	function emit(name: string, raw: string, closing: boolean): void {
		if (writer) {
			writer.tag(name, raw, closing)
		}
		else {
			result += raw
		}
	}
}

/** Expand semantic options once per fragment. */
function expandFormatting(options: HTMLFormattingOptions) {
	let tags = new Set(options.removeTags)
	let styles = new Set(options.removeStyles)
	let decorations: string[] = []

	if (options.bold) {
		tags.add('b').add('strong')
		styles.add('font-weight')
	}

	if (options.italic) {
		tags.add('i').add('em')
		styles.add('font-style')
	}

	if (options.underline) {
		tags.add('u')
		decorations.push('underline')
	}

	if (options.lineThrough) {
		tags.add('s').add('strike')
		decorations.push('line-through')
	}

	if (options.removeParagraphs) {
		tags.add('p')
	}

	if (options.fontFamily) {
		styles.add('font-family')
	}

	if (options.fontSize) {
		styles.add('font-size')
	}

	if (options.color) {
		styles.add('color')
	}

	if (options.backgroundColor) {
		styles.add('background-color')
	}

	return {tags, styles, decorations}
}

/** Delay inline openings until the next word resolves surrounding whitespace.
 * Paragraph offsets allow removing placeholders without scanning the output again.
 */
function createWriter(options: HTMLFormattingOptions, wrap: boolean) {
	let output = ''
	let pending = ''
	let space = false
	let lineStart = true
	let preserve = 0
	let wrapOnly = !options.whiteSpaces && !options.emptyParagraphs
	let blockDepth = 0
	let wrapping = false
	let paragraph = -1
	let content = false
	let lastBreak = -1
	let breakEnd = -1
	let removeStart = -1
	let removeEnd = -1

	return {text, tag, comment, finish}

	/** Preserve literal code and nonbreaking spaces. */
	function text(value: string): void {
		if (wrap && !blockDepth && !wrapping) {
			if (!/[^ \r\n\t\ufeff]/.test(value)) {
				return
			}

			beginWrap()
		}

		if (wrapOnly) {
			output += value
			return
		}

		if (options.whiteSpaces && !preserve && /[ \r\n\t\ufeff]/.test(value)) {
			value = value.replace(/\ufeff/g, '').replace(/[ \r\n\t]+/g, ' ')
			if (value.startsWith(' ')) {
				space = true
				value = value.slice(1)
			}

			if (!value) {
				return
			}

			flush()
			space = value.endsWith(' ')
			if (space) {
				value = value.slice(0, -1)
			}
		}
		else {
			flush()
		}

		if (options.whiteSpaces || preserve || /[^ \r\n\t]/.test(value)) {
			markContent()
		}

		output += value
	}

	/** Preserved comments count as paragraph content without creating visible spacing. */
	function comment(raw: string): void {
		if (wrapOnly) {
			output += raw
			return
		}

		content = true
		removeStart = -1
		pending += raw
	}

	/** Track structural boundaries separately from inline formatting. */
	function tag(name: string, raw: string, closing: boolean): void {
		let block = BLOCKS.has(name)
		if (wrap && block) {
			endWrap()
			if (closing) {
				blockDepth = Math.max(0, blockDepth - 1)
			}
			else if (!VOID_TAGS.has(name) && !raw.endsWith('/>')) {
				blockDepth++
			}
		}
		else if (wrap && !closing && !blockDepth && !wrapping) {
			beginWrap()
		}

		if (wrapOnly) {
			output += raw
			return
		}

		if (block || name === 'br') {
			space = false
			lineStart = true
			flush()

			if (name === 'p' && options.emptyParagraphs) {
				writeParagraph(raw, closing)
				return
			}

			removeStart = -1
			if (name === 'br') {
				lastBreak = output.length
				breakEnd = lastBreak + raw.length
			}

			output += raw
			if (name === 'pre') {
				preserve += closing ? -1 : 1
			}

			return
		}

		if (name === 'code') {
			preserve += closing ? -1 : 1
		}

		if (VOID_TAGS.has(name)) {
			flush()
			markContent()
			output += raw
		}
		else if (closing) {
			output += pending + raw
			pending = ''
		}
		else {
			pending += raw
		}
	}

	/** Start a generated paragraph after any retained root comments. */
	function beginWrap(): void {
		flush()
		wrapping = true
		writeParagraph('<p>', false)
	}

	/** Finish the inline run before a block or the end of the fragment. */
	function endWrap(): void {
		if (wrapping) {
			wrapping = false
			space = false
			lineStart = true
			flush()
			writeParagraph('</p>', true)
		}
	}

	/** Discard empty paragraphs immediately. Only the final break is provisional. */
	function writeParagraph(raw: string, closing: boolean): void {
		if (!options.emptyParagraphs) {
			output += raw
		}
		else if (!closing) {
			paragraph = output.length
			content = false
			lastBreak = -1
			output += raw
		}
		else if (paragraph < 0) {
			output += raw
		}
		else if (!content && lastBreak < 0) {
			output = output.slice(0, paragraph)
			paragraph = -1
		}
		else {
			output += raw
			if (lastBreak >= 0) {
				removeStart = content ? lastBreak : paragraph
				removeEnd = content ? breakEnd : output.length
			}

			paragraph = -1
		}
	}

	/** A visible token makes the preceding break intentional. */
	function markContent(): void {
		lineStart = false
		content = true
		lastBreak = -1
		removeStart = -1
	}

	/** Emit a separator outside the next inline opening tag. */
	function flush(): void {
		if (space && !lineStart) {
			output += ' '
		}

		output += pending
		pending = ''
		space = false
	}

	/** Remove only the last provisional editor placeholder. */
	function finish(): string {
		endWrap()
		output += pending
		return removeStart < 0 ? output : output.slice(0, removeStart) + output.slice(removeEnd)
	}
}

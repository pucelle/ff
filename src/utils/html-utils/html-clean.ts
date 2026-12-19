import {BLOCKED_TAGS, resolveBlockedTags} from './html-tokenizer'
import type {HTMLFormattingOptions} from './html-formatting'
import {processHTML} from './html-process'
import {DEFAULT_STYLES} from './html-style'


/** Each supplied list or map replaces its default. Use lowercase HTML and CSS names. */
export interface HTMLCleanOptions extends HTMLFormattingOptions {
	/** Keep these output tags. Other non-blocked tags are passive and retain their formatted children. */
	allowedTags?: readonly string[]

	/** Keep these style properties. */
	allowedStyles?: readonly string[]

	/** Block additional input tags and their entire subtrees, even when allowed or renamed. */
	blockedTags?: readonly string[]
}


/** Default policy for rich text pasted into an editor. */
export const DEFAULT_HTML_CLEAN_OPTIONS = {
	allowedTags: ['p', 'span', 'strong', 'em', 's', 'u', 'b', 'i', 'strike', 'br', 'code'],
	allowedStyles: DEFAULT_STYLES,
	replaceTags: {div: 'p', font: 'span'},
	blockedTags: [...BLOCKED_TAGS],
	comments: true,
	whiteSpaces: false,
	emptyParagraphs: false,
} as const satisfies HTMLCleanOptions


/** Default membership tests shared across paste operations. */
const ALLOWED_TAGS = new Set<string>(DEFAULT_HTML_CLEAN_OPTIONS.allowedTags)


/** Sanitize clipboard markup and apply optional formatting in the same traversal. */
export function cleanUnsafeHTML(html: string, options: HTMLCleanOptions = {}): string {
	return processHTML(html, options, {
		allowedTags: options.allowedTags ? new Set(options.allowedTags) : ALLOWED_TAGS,
		blockedTags: resolveBlockedTags(options.blockedTags),
		allowedStyles: options.allowedStyles ?? DEFAULT_STYLES,
		replaceTags: options.replaceTags ?? DEFAULT_HTML_CLEAN_OPTIONS.replaceTags,
	})
}

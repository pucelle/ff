import {processHTML} from './html-process'


/** Select several formatting operations for a single pass over editor HTML. */
export interface HTMLFormattingOptions {

	/** Remove bold tags and font weight. */
	bold?: boolean

	/** Remove italic tags and font style. */
	italic?: boolean

	/** Remove only underline from text decoration. */
	underline?: boolean

	/** Remove only line-through from text decoration. */
	lineThrough?: boolean

	/** Remove paragraph wrappers, taking precedence over wrapping. */
	removeParagraphs?: boolean

	/** Group adjacent root-level inline content into paragraphs. */
	wrapParagraphs?: boolean

	/** Remove the font family. */
	fontFamily?: boolean

	/** Remove the font size. */
	fontSize?: boolean

	/** Remove foreground color. */
	color?: boolean

	/** Remove background color. */
	backgroundColor?: boolean

	/** Unwrap additional tags, retaining styled spans. */
	removeTags?: readonly string[]

	/** Remove additional CSS properties. */
	removeStyles?: readonly string[]

	/** Remove HTML comments. */
	comments?: boolean

	/** Collapse ordinary whitespace outside preformatted regions. */
	whiteSpaces?: boolean

	/** Drop empty paragraphs and the trailing editor placeholder. */
	emptyParagraphs?: boolean

	/** Rename tags before applying removal rules. */
	replaceTags?: Readonly<Record<string, string>>
}


/** Remove selected formatting from balanced editor HTML. Sanitize pasted HTML first. */
export function cleanFormatting(html: string, options: HTMLFormattingOptions): string {
	return processHTML(html, options)
}

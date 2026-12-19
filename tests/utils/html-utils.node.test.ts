// @vitest-environment node
import {describe, expect, it} from 'vitest'
import * as H from '../../src/utils/html-utils'


describe('HTML utilities without a browser', () => {
	it('converts common entities and Unicode without a document', () => {
		expect(H.htmlToText('<p>&lt;&#x1f600;&nbsp;</p><p>&unknown;</p>')).toBe('<😀\u00a0\n&unknown;')
	})

	it('transforms editor markup without DOM parsing', () => {
		let html = '<strong><i>one</i></strong><span style="color:blue">two</span>'
		expect(H.cleanFormatting(html, {bold: true, color: true, wrapParagraphs: true})).toBe('<p><i>one</i>two</p>')
	})

	it('keeps nested CSS functions intact while removing unrelated declarations', () => {
		let value = 'calc(1em + var(--x, 2px))'
		expect(H.parseStyleValues('font-size:' + value + ';color:red')).toEqual({'font-size': value, color: 'red'})
	})
})


describe('Clipboard cleanup without DOM or CSS APIs', () => {
	it.each([
		['<DIV><FONT style=color:red>ok</FONT></DIV>', '<p><span style="color:red;">ok</span></p>'],
		['<b title="a > b" style="color:blue" onclick=x>x', '<b style="color:blue;">x</b>'],
		['<b title=" style=color:red">ok</b>', '<b>ok</b>'],
		['<p>A & B < 3 > 2</p>', '<p>A &amp; B &lt; 3 &gt; 2</p>'],
		['<b><i>one</b>two</i>', '<b><i>one</i></b>two'],
		['<span style="font-family:&quot;A B&quot;">a</span>', '<span style="font-family:&quot;A B&quot;;">a</span>'],
		['<b style="color:rgb(1, 2, 3);font-size:14px">a</b>', '<b style="color:rgb(1, 2, 3);font-size:14px;">a</b>'],
		['<b style="color:u&#114;l(x);font-weight:var(--x)">a</b>', '<b>a</b>'],
		['<script>let x = "<script>"</script>ok', 'ok'],
		['<script/>lost</script><embed>ok', 'ok'],
		['<svg><svg>bad</svg>bad</svg>ok', 'ok'],
		['<math/><br/>ok<!--unfinished', '<br>ok'],
		['a<style>unclosed', 'a'],
		['<b>x</b><unfinished', '<b>x</b>&lt;unfinished'],
	])('rebuilds %s', (html, expected) => {
		let clean = H.cleanUnsafeHTML(html)
		expect(clean).toBe(expected)
		expect(H.cleanUnsafeHTML(clean)).toBe(clean)
	})

	it('applies custom subtrees and replacements without losing following text', () => {
		let html = '<code>1<code>2</code>3</code><img><b>4</b>'
		expect(H.cleanUnsafeHTML(html, {
			blockedTags: ['code', 'img'],
			replaceTags: {b: 'strong'},
		})).toBe('<strong>4</strong>')
	})
})



describe('Combined rich text processing', () => {
	it.each([
		['a<!--x-->b', 'ab'],
		['a<!--\n conditional\n -->b', 'ab'],
		['<!--[if mso]><b>office</b><![endif]-->x', 'x'],
		['a<!-- unfinished', 'a'],
		['&lt;!--x--&gt;', '&lt;!--x--&gt;'],
		['<span title="<!--x-->">a</span>', '<span title="<!--x-->">a</span>'],
	])('removes only comment tokens in %s', (html, expected) => {
		expect(H.cleanFormatting(html, {comments: true})).toBe(expected)
		expect(H.cleanFormatting(html, {})).toBe(html)
	})

	it.each([
		['<p> Hello   <b> World </b>   Again </p>', '<p>Hello <b>World</b> Again</p>'],
		['  Hello  <!--x--> World  ', 'Hello World'],
		['a<b>b</b>c', 'a<b>b</b>c'],
		['a <code>  x\t y </code> b', 'a <code>  x\t y </code> b'],
		['<pre>  a\n b </pre>', '<pre>  a\n b </pre>'],
		['<p> </p><p><!--x--></p><p><span></span></p>', ''],
		['<p>&nbsp;</p><p>\u00a0</p>', '<p>&nbsp;</p><p>\u00a0</p>'],
		['<p>A<br></p><p>B<br/></p>', '<p>A<br></p><p>B</p>'],
		['<p><br></p><p>x</p><p><br></p>', '<p><br></p><p>x</p>'],
	])('normalizes %s in one pass', (html, expected) => {
		let options = {comments: true, whiteSpaces: true, emptyParagraphs: true}
		expect(H.cleanFormatting(html, options)).toBe(expected)
		expect(H.cleanFormatting(expected, options)).toBe(expected)
	})

	it('preserves independent cleanup choices', () => {
		expect(H.cleanFormatting('<p>  </p>', {whiteSpaces: true})).toBe('<p></p>')
		expect(H.cleanFormatting('<p>  </p><p>x  y</p>', {emptyParagraphs: true})).toBe('<p>x  y</p>')
		expect(H.cleanFormatting('<p><!--keep--></p>', {emptyParagraphs: true})).toBe('<p><!--keep--></p>')
	})

	it('processes blocked, passive and renamed tags before evaluating emptiness', () => {
		let html = '<div><script>x</script><!--x--></div><div><a><b style="color:red;font-weight:bold"> Hi </b></a></div>'
		let options = {bold: true, emptyParagraphs: true, whiteSpaces: true}
		let result = H.cleanUnsafeHTML(html, options)
		expect(result).toBe('<p><span style="color:red;">Hi</span></p>')
		expect(H.cleanUnsafeHTML(result, options)).toBe(result)
	})

	it('filters styles and removes redundant wrappers after replacements', () => {
		let html = '<font style="color:red">x</font><u style="text-decoration:underline line-through">y</u>'
		expect(H.cleanUnsafeHTML(html, {color: true, underline: true})).toBe('x<span style="text-decoration:line-through;">y</span>')
	})

	it('retains trusted attributes on unrelated tags while cleaning styles', () => {
		let html = '<a href="link" style="color:red">x</a>'
		expect(H.cleanFormatting(html, {color: true})).toBe('<a href="link">x</a>')
	})

	it('cannot restore dangerous tags or raw comments through formatting options', () => {
		let html = '<script>x</script><!--x--><i>ok</i>'
		expect(H.cleanUnsafeHTML(html, {comments: false, blockedTags: [], italic: true})).toBe('ok')
	})
})



describe('Paragraph wrapping', () => {
	it.each([
		['Hello', '<p>Hello</p>'],
		['Hello <b>World</b>', '<p>Hello <b>World</b></p>'],
		['a<br>b', '<p>a<br>b</p>'],
		['<br>', '<p><br></p>'],
		['<p class="x">a</p> b', '<p class="x">a</p><p> b</p>'],
		['<p>a</p>\n <p>b</p>', '<p>a</p><p>b</p>'],
		['\t \n', ''],
		['a<hr>b', '<p>a</p><hr><p>b</p>'],
		['<section><div>x</div>y</section>z', '<section><div>x</div>y</section><p>z</p>'],
		['a<ul><li>b</li></ul>c', '<p>a</p><ul><li>b</li></ul><p>c</p>'],
		['<!--x-->a', '<!--x--><p>a</p>'],
	])('wraps only root inline content in %s', (html, expected) => {
		let options = {wrapParagraphs: true}
		expect(H.cleanFormatting(html, options)).toBe(expected)
		expect(H.cleanFormatting(expected, options)).toBe(expected)
	})

	it('combines wrapping with sanitization and placeholder cleanup', () => {
		let options = {wrapParagraphs: true, whiteSpaces: true, emptyParagraphs: true}
		let html = ' Hello   <b>World</b> <div> Second </div><!--x--><a>Third</a><br>'
		expect(H.cleanUnsafeHTML(html, options)).toBe('<p>Hello <b>World</b></p><p>Second</p><p>Third</p>')
		expect(H.cleanFormatting('<span></span>', options)).toBe('')
		expect(H.cleanUnsafeHTML('<script>bad</script>', options)).toBe('')
	})

	it('respects paragraph removal and the clipboard policy', () => {
		let options = {wrapParagraphs: true, removeParagraphs: true}
		expect(H.cleanFormatting('a<p>b</p>', options)).toBe('ab')
		expect(H.cleanUnsafeHTML('<div>a</div>b', options)).toBe('ab')
		expect(H.cleanUnsafeHTML('x', {wrapParagraphs: true, allowedTags: ['b']})).toBe('x')
		expect(H.cleanUnsafeHTML('x', {wrapParagraphs: true, blockedTags: ['p']})).toBe('x')
	})
})



describe('Tokenized HTML to text', () => {
	it.each([
		['Hello<p>World</p>', 'Hello\nWorld'],
		['<div>Hello</div>World', 'Hello\nWorld'],
		['<div><p>A</p><p>B</p></div><div>C</div>', 'A\nB\nC'],
		['<p>A<br><br></p><p>B</p>', 'A\n\nB'],
		['<p>A<br class="x"></p>', 'A'],
		['a<br/>b<br>', 'a\nb\n'],
		['<p>A</p>\n <div></div><p>B</p>', 'A\n\nB'],
		['<p title="a > b">one<!--x--><i>two</i></p>', 'onetwo'],
		['a<svg><svg>x</svg>y</svg><template>z</template>b', 'ab'],
		['a<script>if (x < 2) bad()', 'a'],
		['a<!--incomplete', 'a'],
		['&lt;b&gt;&amp;lt;&#x1F600;', '<b>&lt;😀'],
		['&am<b>p;</b>', '&amp;'],
	])('extracts %s', (html, expected) => {
		expect(H.htmlToText(html)).toBe(expected)
	})

	it('round trips whitespace, literal markup and mixed line endings', () => {
		for (let value of ['\n\n', '\t\n  \n', 'a\r\n\r\nb\r', '<br>\n&amp;\n😀\u00a0']) {
			expect(H.htmlToText(H.textToHTML(value))).toBe(value.replace(/\r\n?/g, '\n'))
		}
	})
})



describe('HTMLToTextOptions', () => {
	it('normalizes across inline tokens and trims each line', () => {
		let html = '<p>  Hello\t<b> world </b>  again <br> next  </p><p>  end  </p>'
		expect(H.htmlToText(html, {whiteSpaces: true})).toBe('Hello world again\nnext\nend')
	})

	it('preserves literal code, preformatted text and nonbreaking spaces', () => {
		let html = 'a  <code>x  y</code> <pre>z\n\tw</pre>&nbsp;\ufeff'
		expect(H.htmlToText(html, {whiteSpaces: true})).toBe('a x  y z\n\tw\u00a0')
	})

	it('removes empty blocks while retaining meaningful whitespace and intermediate breaks', () => {
		let html = '<p> </p><p> <b>A</b>  </p><p><br></p><div></div><p>B</p><p><br></p>'
		expect(H.htmlToText(html, {emptyParagraphs: true})).toBe(' A  \n\nB')
	})

	it('keeps empty lines by default and with whitespace normalization alone', () => {
		let html = '<p>A</p><p>  </p><p>B</p>'
		expect(H.htmlToText(html, {})).toBe('A\n  \nB')
		expect(H.htmlToText(html, {whiteSpaces: true})).toBe('A\n\nB')
	})

	it('filters nested additional subtrees before resolving paragraph emptiness', () => {
		let options: H.HTMLToTextOptions = {
			blockedTags: ['aside', 'img'],
			whiteSpaces: true,
			emptyParagraphs: true,
		}
		let html = '<p>A</p><p><aside>ignore<aside>nested</aside></aside></p><p> B<img> C<script>x</script></p>'
		expect(H.htmlToText(html, options)).toBe('A\nB C')
		expect(H.htmlToText('<aside>ok</aside><script>x</script>', {blockedTags: []})).toBe('ok')
	})
})

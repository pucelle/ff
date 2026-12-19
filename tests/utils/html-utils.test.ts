import {HTMLUtils as H} from '../../src'
import {describe, expect, it} from 'vitest'


describe('HTML text conversions', () => {
	it('escapes quoted attributes and decodes exactly once', () => {
		expect(H.encodeToHTML('<a>"&\'')).toBe('&lt;a&gt;&quot;&amp;&#39;')
		expect(H.decodeFromHTML('&lt;a&gt;&amp;lt;')).toBe('<a>&lt;')
		expect(H.decodeFromHTML('&nbsp;&#65;&#x1F600;&#128512;&euro;')).toBe('\u00a0A😀😀€')
		expect(H.decodeFromHTML('&unknown;&#0;&#xD800;&#1114112;')).toBe('&unknown;���')
	})

	it('round trips line boundaries', () => {
		expect(H.textToHTML('12345')).toBe('<p>12345</p>')
		expect(H.textToHTML('a\r\nb\rc')).toBe('<p>a</p><p>b</p><p>c</p>')
		for (let text of ['', 'a\n\nb\n', '\n', '<p>&lt;😀', '  你好  ']) {
			expect(H.htmlToText(H.textToHTML(text))).toBe(text)
		}
	})

	it.each([
		['<a>12345</a>', '12345'],
		['<div>a<br></div><div>b<br/>c</div>', 'a\nb\nc'],
		['<p title="a > b">a</p> <p class="x">b</p>', 'a\nb'],
		['<script>x</script>1 < 2<!-- comment --><style>y</style>', '1 < 2'],
	])('extracts text from %s', (html, expected) => {
		expect(H.htmlToText(html)).toBe(expected)
	})

	it.each([
		['no link', null],
		['Try (https://example.com/a(b)).', 'https://example.com/a(b)'],
		['https://示例.中国/测试?a=1&b=2#名。', 'https://示例.中国/测试?a=1&b=2#名'],
		['http://a.test https://b.test', 'http://a.test'],
	])('finds links in %s', (text, expected) => {
		expect(H.findHyperlink(text)).toBe(expected)
	})
})


describe('Rich text clipboard policy', () => {
	it.each([
		['abc<script></script>', 'abc'],
		['abc<script a=b>evil()</script>', 'abc'],
		['<div onerror="..."></div>', '<p></p>'],
		['<div onerror=\n"..."></div>', '<p></p>'],
		['<font size="6"><b>x</b></font>', '<span><b>x</b></span>'],
		['<a href="x">one <strong>two</strong></a><!--x-->', 'one <strong>two</strong>'],
		['<img onerror=x><span title="a>b" onclick=x>&lt;img&gt;</span>', '<span>&lt;img&gt;</span>'],
		['<svg><text>bad</text></svg><math>bad</math>ok', 'ok'],
		['<object>bad</object><iframe>bad</iframe><template>bad</template>ok', 'ok'],
		['<style>bad</style><b style="color:red;position:fixed">ok</b>', '<b style="color:red;">ok</b>'],
		['<span style="color:var(--bad);background:url(x)">x</span>', '<span>x</span>'],
		['<b style="font-family:&quot;A B&quot;">x</b>', '<b style="font-family:&quot;A B&quot;;">x</b>'],
		['<p>&amp;&lt;b&gt;</p>', '<p>&amp;&lt;b&gt;</p>'],
		['<div><div>x</div></div>', '<p><span>x</span></p>'],
	])('cleans %s idempotently', (html, expected) => {
		let clean = H.cleanUnsafeHTML(html)
		expect(clean).toBe(expected)
		expect(H.cleanUnsafeHTML(clean)).toBe(clean)
	})

	it('allows per-call tag replacements, wrapper removal, subtree removal and style selection', () => {
		let html = '<div><b style="text-align:left;color:red">a</b><i>b</i><code>c</code></div>'
		expect(H.cleanUnsafeHTML(html, {
			replaceTags: {b: 'mark'},
			allowedTags: ['div', 'mark'],
			allowedStyles: ['text-align'],
			blockedTags: ['code'],
		})).toBe('<div><mark style="text-align:left;">a</mark>b</div>')
		expect(H.cleanUnsafeHTML('<div>x</div>', {replaceTags: {}, allowedTags: ['div']})).toBe('<div>x</div>')
		expect(H.cleanUnsafeHTML('<div>x</div>')).toBe('<p>x</p>')
	})

	it('keeps allowed tags, unwraps passive tags and removes blocked subtrees', () => {
		let html = '<section><a href="x"><b>one</b></a><code><i>two</i></code>three</section>'
		let options = {
			allowedTags: ['section', 'b', 'i', 'code'],
			blockedTags: ['code'],
			replaceTags: {code: 'b'},
		}

		expect(H.cleanUnsafeHTML(html, options)).toBe('<section><b>one</b>three</section>')
		expect(H.cleanUnsafeHTML(html, {allowedTags: ['a', 'b']})).toBe('<a><b>one</b></a>twothree')
	})

	it('keeps nested formatting through passive wrappers and ignores blocked children', () => {
		let html = '<article><a><b>one<i>two</i></b><script><b>bad</b></script></a></article>'
		expect(H.cleanUnsafeHTML(html)).toBe('<b>one<i>two</i></b>')
	})

	it('prevents configuration from enabling executable markup', () => {
		expect(H.cleanUnsafeHTML('<b>x</b><script>bad</script>', {
			allowedTags: ['script'],
			replaceTags: {b: 'script'},
		})).toBe('x')
	})
})


describe('Editor formatting', () => {
	it('parses only selected declarations', () => {
		expect(H.parseStyleValues('COLOR:red; font-family:"a;b";position:fixed;color:blue')).toEqual({
			color: 'blue',
			'font-family': '"a;b"',
		})
		expect(H.parseStyleValues('color:red;line-height:2', ['line-height'])).toEqual({'line-height': '2'})
	})

	it.each([
		['bold', '<b>a<strong>b</strong></b>', 'ab'],
		['bold', '<B style="font-weight:bold;color:red;">a</B>', '<span style="color:red;">a</span>'],
		['italic', '<i>a<em>b</em></i>', 'ab'],
		['underline', '<u style="text-decoration:underline line-through">x</u>', '<span style="text-decoration:line-through;">x</span>'],
		['lineThrough', '<s>a<strike>b</strike></s>', 'ab'],
		['lineThrough', '<span style="text-decoration:underline line-through">x</span>', '<span style="text-decoration:underline;">x</span>'],
		['removeParagraphs', '<p>a</p><p>b</p>', 'ab'],
		['fontFamily', '<span style="font-family:Arial">a</span>', 'a'],
		['fontSize', '<span style="font-size:12px">a</span>', 'a'],
		['color', '<span style="color:red;background-color:blue">a</span>', '<span style="background-color:blue">a</span>'],
		['backgroundColor', '<span style="background-color:red">a</span>', 'a'],
		['bold', '<b title="a > b">x</b>', '<span title="a > b">x</span>'],
		['bold', '<b>ok</b><unfinished', 'ok<unfinished'],
	] as const)('applies %s to %s', (method, input, expected) => {
		expect(H.cleanFormatting(input, {[method]: true})).toBe(expected)
		expect(H.cleanFormatting(expected, {[method]: true})).toBe(expected)
	})

	it('combines named operations and custom rules', () => {
		let html = '<p><b><i><code style="color:red;line-height:2">a</code></i></b></p>'
		expect(H.cleanFormatting(html, {
			bold: true,
			italic: true,
			color: true,
			removeStyles: ['line-height'],
			removeTags: ['code'],
			replaceTags: {p: 'div'},
		})).toBe('<div>a</div>')
	})
})


describe('Editor paragraphs', () => {
	it('preserves paragraph attributes and groups adjacent inline content', () => {
		let html = 'one<b>two</b><p title=">">three</p>four'
		let result = '<p>one<b>two</b></p><p title=">">three</p><p>four</p>'
		expect(H.cleanFormatting(html, {wrapParagraphs: true})).toBe(result)
		expect(H.cleanFormatting(result, {wrapParagraphs: true})).toBe(result)
		expect(H.cleanFormatting('', {wrapParagraphs: true})).toBe('')
	})

	it('preserves blank lines in the middle of content', () => {
		let html = '<p></p><p><br></p><p>x</p><p><br></p>'
		expect(H.cleanFormatting(html, {emptyParagraphs: true})).toBe('<p><br></p><p>x</p>')
	})

	it('preserves code, attributes and nonbreaking spaces', () => {
		let html = '\ufeff  a\t\r\n b<code title="a  b">a  b</code>\u00a0<p><br></p>'
		expect(H.cleanFormatting(html, {whiteSpaces: true, emptyParagraphs: true})).toBe('a b<code title="a  b">a  b</code>\u00a0')
	})
})

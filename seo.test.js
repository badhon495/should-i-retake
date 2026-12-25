// The same facts are written for people, search engines and shared links. These tests keep them in step.
const test = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const SITE = 'https://badhon495.github.io/should-i-retake/';
const read = (name, encoding = 'utf8') => readFileSync(path.join(__dirname, name), encoding);
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
const pngSize = (name) => {
    const png = read(name, null);
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
};

for (const [name, address] of [['index.html', SITE], ['faq.html', `${SITE}faq.html`]]) {
    test(`${name} describes itself the same way everywhere`, () => {
        const html = read(name);
        const one = (pattern) => {
            const found = [...html.matchAll(pattern)];
            assert.strictEqual(found.length, 1, String(pattern));
            return found[0][1];
        };
        const og = (property) => one(new RegExp(`<meta property="og:${property}" content="([^"]*)"`, 'g'));
        assert.strictEqual(one(/<link rel="canonical" href="([^"]*)"/g), address);
        assert.strictEqual(og('url'), address);
        assert.strictEqual(og('title'), one(/<title>([^<]*)<\/title>/g));
        assert.strictEqual(og('description'), one(/<meta name="description" content="([^"]*)"/g));
        assert.strictEqual(pngSize(og('image').replace(SITE, '')), `${og('image:width')}x${og('image:height')}`);
        assert.ok(read('sitemap.xml').includes(`<loc>${address}</loc>`));
        assert.ok(jsonLd(html).length > 0);
    });
}

test('the FAQ given to search engines is the one on the page', () => {
    const html = read('faq.html');
    const shown = [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>\s*<p>(.*?)<\/p>/g)].map(match => [match[1], match[2]]);
    const data = jsonLd(html).find(item => item['@type'] === 'FAQPage').mainEntity;
    assert.deepStrictEqual(data.map(item => [item.name, item.acceptedAnswer.text]), shown);
});

test('links into the FAQ have a target', () => {
    const faq = read('faq.html');
    for (const [, id] of read('index.html').matchAll(/faq\.html#([\w-]+)/g)) assert.ok(faq.includes(`id="${id}"`), id);
});

test('the pictures in the manifest have the size it says', () => {
    const { icons, screenshots } = JSON.parse(read('manifest.json'));
    for (const { src, sizes } of [...icons, ...screenshots]) assert.strictEqual(pngSize(src), sizes, src);
});

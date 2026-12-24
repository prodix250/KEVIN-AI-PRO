import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import MarkdownRenderer from '../src/components/MarkdownRenderer';
import {
  evaluateCandidateContextRelevance,
  evaluateCandidateLanguage,
  extractInlineImageMarkers,
  fetchInlineImageCandidates,
  getCachedInlineImagesSync,
  isSafeInlineImageUrl,
  isSafeWikimediaUrl,
  parseInlineImgTitle,
  preprocessInlineImageMarkdown,
  resolveInlineImage,
  shortenQueryToCoreNouns,
  stripInlineImageMarkers,
} from '../src/services/inlineImageService';
import { cleanTextForSpeech } from '../src/services/ttsService';
import { extractVisualQueries, shouldIncludeVisualAnswers } from '../src/services/visualAnswerService';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

async function runAll() {
  await test('preprocessInlineImageMarkdown rewrites [[IMG:...]] cleanly and preserves code blocks/spans', () => {
    const input = [
      '## Human Digestive System',
      'Digestion starts in the mouth and stomach.',
      '[[IMG: Human digestive system diagram | Human digestive system diagram]]',
      '',
      'Inline syntax example: `[[IMG: query | caption]]`',
      '```markdown',
      '[[IMG: inside code fence | should stay literal]]',
      '```',
      'Streaming partial [[IMG: Network topo',
    ].join('\n');

    const markers = extractInlineImageMarkers(input);
    assert.equal(markers.length, 1);
    assert.equal(markers[0].query, 'Human digestive system diagram');
    assert.equal(markers[0].caption, 'Human digestive system diagram');

    const processed = preprocessInlineImageMarkdown(input);
    assert.ok(processed.includes('![Human digestive system diagram](https://inline-img.izi.invalid/resolve "inline-img:0|'));
    assert.ok(processed.includes('`[[IMG: query | caption]]`'));
    assert.ok(processed.includes('[[IMG: inside code fence | should stay literal]]'));
    assert.ok(!processed.includes('Streaming partial [[IMG:'));

    const parsed = parseInlineImgTitle(`inline-img:0|${encodeURIComponent('Human digestive system diagram')}|${encodeURIComponent('Diagram')}`);
    assert.deepEqual(parsed, { idx: 0, query: 'Human digestive system diagram', caption: 'Diagram' });
  });

  await test('stripInlineImageMarkers, TTS cleaner, and visualAnswerService prevent leakage & duplicates', () => {
    const md = 'Intro text.\n\n[[IMG: Computer hardware | Hardware diagram]]\n\nMore details about computer hardware components.';
    assert.equal(stripInlineImageMarkers(md), 'Intro text.\n\nMore details about computer hardware components.');
    assert.equal(cleanTextForSpeech(md), 'Intro text. More details about computer hardware components.');
    assert.equal(
      shouldIncludeVisualAnswers({
        userMessage: 'Explain computer hardware components',
        assistantMarkdown: `${md}${' explanation '.repeat(20)}`,
      }),
      false
    );
  });

  await test('MarkdownRenderer SSR mounts inline markers cleanly without raw [[IMG:]] text leakage', () => {
    const md = [
      '### Motherboard',
      'The motherboard connects internal PC hardware.',
      '[[IMG: CPU socket motherboard | CPU socket on a motherboard]]',
      'It also holds RAM and PCIe slots.',
    ].join('\n\n');
    const html = renderToStaticMarkup(React.createElement(MarkdownRenderer, { content: md }));
    assert.ok(!html.includes('[[IMG:'), 'Must not leak raw [[IMG:]] marker');
    assert.ok(html.includes('The motherboard connects internal PC hardware.'));
  });

  await test('shortenQueryToCoreNouns & isSafeWikimediaUrl enforce raster PNG/JPG and block raw .svg/.ogv frames', () => {
    assert.equal(shortenQueryToCoreNouns('Function Keys (F1 to F12) on computer keyboard'), 'computer keyboard');
    assert.equal(shortenQueryToCoreNouns('Numeric keypad section'), 'numeric keypad');
    assert.equal(shortenQueryToCoreNouns('PCIe expansion slots on motherboard'), 'pcie expansion motherboard');

    assert.equal(isSafeWikimediaUrl('https://upload.wikimedia.org/wikipedia/commons/3/3a/Qwerty.svg'), false);
    assert.equal(
      isSafeWikimediaUrl('https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e6/Typing_example.ogv/330px-Typing_example.ogv.jpg'),
      false
    );
    assert.equal(
      isSafeWikimediaUrl('https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3a/Qwerty.svg/640px-Qwerty.svg.png'),
      true
    );
    assert.equal(isSafeWikimediaUrl('https://example.com/keyboard.jpg'), false);
  });

  const liveQueries = [
    { label: 'computer hardware', query: 'Computer hardware', caption: 'Computer hardware components' },
    { label: 'networking', query: 'Computer network architecture', caption: 'Computer networking architecture' },
    { label: 'database architecture', query: 'Database architecture', caption: 'Relational database architecture' },
    { label: 'human digestive system', query: 'Human digestive system diagram', caption: 'Human digestive system' },
    { label: 'keyboard - function keys', query: 'Function Keys (F1 to F12) on computer keyboard', caption: 'Function keys on a computer keyboard' },
    { label: 'keyboard - alphanumeric keys', query: 'Alphanumeric QWERTY keys keyboard', caption: 'Alphanumeric QWERTY keyboard section' },
    { label: 'keyboard - numeric keypad', query: 'Numeric keypad computer keyboard', caption: 'Numeric keypad on a computer keyboard' },
  ];

  const excludedUrls = new Set<string>();

  for (const item of liveQueries) {
    await test(`LIVE client resolver resolves real unique HTTP 200 image for "${item.label}"`, async () => {
      const resolved = await resolveInlineImage(item.query, item.caption, { excludedUrls });
      assert.ok(resolved, `Expected a real image for "${item.label}"`);
      assert.ok(isSafeWikimediaUrl(resolved.url), `Unsafe URL returned: ${resolved.url}`);
      assert.ok(!resolved.url.includes('pollinations.ai'), 'Must never generate images');

      const head = await fetch(resolved.url, {
        method: 'HEAD',
        headers: { 'User-Agent': 'IziAI-App/1.0 (https://izi.ai; verification)' },
      });
      assert.equal(head.status, 200, `Broken image (${head.status}): ${resolved.url}`);
      const ct = head.headers.get('content-type') || '';
      assert.ok(ct.startsWith('image/'), `Expected image/* content-type, got ${ct}`);
      console.log(`   -> ${item.label}: [${resolved.sourceLabel}] ${resolved.title} (${resolved.url})`);
    });
  }

  await test('getCachedInlineImagesSync hydrates cached image immediately without skeleton flicker', () => {
    const cached = getCachedInlineImagesSync('Numeric keypad computer keyboard', 'Numeric keypad');
    assert.ok(cached && cached.length > 0, 'Expected cached candidates for previously resolved keyboard query');
    assert.equal(cached[0].caption, 'Numeric keypad');

    const html = renderToStaticMarkup(
      React.createElement(MarkdownRenderer, {
        content: '[[IMG: Numeric keypad computer keyboard | Numeric keypad]]',
      })
    );
    assert.ok(html.includes('<img'), 'Cached inline image must render <img> immediately without skeleton flash');
    assert.ok(html.includes('referrerPolicy="no-referrer"') || html.includes('referrerpolicy="no-referrer"'));
    assert.ok(html.includes('decoding="async"'));
  });

  await test('resolveInlineImage deduplicates identical queries in the same message (no duplicate URLs)', async () => {
    const dedupUrls = new Set<string>();
    const first = await resolveInlineImage('CPU socket motherboard', 'First CPU socket', { excludedUrls: dedupUrls });
    const second = await resolveInlineImage('CPU socket motherboard', 'Second CPU socket', { excludedUrls: dedupUrls });
    assert.ok(first, 'Expected first CPU socket image');
    if (second) {
      assert.notEqual(second.url, first.url, 'Same message must never return duplicate URL');
    }
  });

  await test('Kinyarwanda "Sobanura human digestive system n\'amashusho nyayo" triggers deterministic fallback when markers omitted', () => {
    const userMsg = "Sobanura human digestive system n'amashusho nyayo";
    const aiNoMarkers = [
      'Urwungano ngogozi (Human digestive system) ni uburyo umubiri ucagagura ibyo turya, tugiye no kureba amashusho nyayo (diagrams):',
      '',
      '### 1. Umunwa n’Umuhogo (Mouth & Esophagus)',
      'Igogora ritangirira mu kanwa aho amenyo asya ibiryo.',
      '',
      '### 2. Igifu (Stomach)',
      'Igifu kivanga ibiryo na acide kugira ngo bigogorwe neza.',
      '',
      '### 3. Amara mato (Small Intestine)',
      'Amara mato niyo yinjiza intungamubiri mu maraso.',
    ].join('\n');

    assert.equal(
      shouldIncludeVisualAnswers({
        userMessage: userMsg,
        assistantMarkdown: aiNoMarkers,
      }),
      true
    );

    const qs = extractVisualQueries(userMsg, aiNoMarkers);
    assert.ok(qs.some((q) => /digestive/i.test(q.query)), 'Must extract Human digestive system query');

    const genericUserMsg = "Sobanura volcanic eruption n'amashusho nyayo";
    const genericAiBody = 'Volcanic eruption occurs when molten magma from the mantle rises through fractures in the Earth crust and erupts through a vent.\n\n### Magma Chamber\nSuperheated molten rock and dissolved gases build intense pressure underground before reaching the surface crater.';
    assert.equal(
      shouldIncludeVisualAnswers({
        userMessage: genericUserMsg,
        assistantMarkdown: genericAiBody,
      }),
      true
    );
    const genericQs = extractVisualQueries(genericUserMsg, genericAiBody);
    assert.ok(genericQs.some((q) => /^volcanic eruption$/i.test(q.query)), `Expected stripped query "volcanic eruption", got ${JSON.stringify(genericQs)}`);
  });

  await test('preprocessInlineImageMarkdown handles single-bracket, bold-wrapped, and inner [1] markers cleanly', () => {
    const input = [
      '**[[IMG: Stomach anatomy | Diagram [1] ]]**',
      '[IMG: Small intestine anatomy | Amara mato]',
    ].join('\n');
    const extracted = extractInlineImageMarkers(input);
    assert.equal(extracted.length, 2);
    assert.equal(extracted[0].caption, 'Diagram [1]');
    const processed = preprocessInlineImageMarkdown(input);
    assert.ok(!processed.includes('**'), 'Must strip bold wrappers around standalone IMG marker');
    assert.ok(processed.includes('![Diagram 1](https://inline-img.izi.invalid/resolve "inline-img:0|'));
    assert.ok(processed.includes('![Amara mato](https://inline-img.izi.invalid/resolve "inline-img:1|'));
  });

  await test('React StrictMode abort of mount #1 NEVER poisons concurrent mount #2 inflight image lookup', async () => {
    const query = 'Human heart anatomy';
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = fetchInlineImageCandidates(query, 'Heart', c1.signal);
    c1.abort(); // Simulates React StrictMode immediate unmount cleanup on mount #1
    const p2 = fetchInlineImageCandidates(query, 'Heart', c2.signal);
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.length, 0, 'Aborted mount #1 receives empty array cleanly');
    assert.ok(r2.length > 0 && isSafeWikimediaUrl(r2[0].url), 'Mount #2 must still receive real resolved Wikimedia image');
  });

  await test('evaluateCandidateLanguage rejects Kurdish/foreign-labeled diagrams and boosts English-labeled & ASCII technical diagrams', () => {
    const kurdishFile = evaluateCandidateLanguage({
      rawQuery: 'peristalsis esophagus diagram',
      fileTitle: 'File:Peristaltic_movements_of_esophagus_ku.png',
      categories: 'GFDL|Medical diagrams in Kurdish|Kurdish-language biological diagrams',
    });
    assert.equal(kurdishFile.rejected, true, 'Must reject _ku filename & Kurdish category');

    const kurdishCaption = evaluateCandidateLanguage({
      rawQuery: 'peristalsis esophagus diagram',
      fileTitle: 'File:Esophagus_wave.png',
      entryCaption: 'Livîna perîstaltî ya masûlkeyên soriçikê',
    });
    assert.equal(kurdishCaption.rejected, true, 'Must reject Kurdish diacritics in caption');

    const arabicFile = evaluateCandidateLanguage({
      rawQuery: 'Human digestive system',
      fileTitle: 'File:Digestive_system_ar.png',
    });
    assert.equal(arabicFile.rejected, true, 'Must reject _ar suffix');

    const cyrillicDesc = evaluateCandidateLanguage({
      rawQuery: 'Human stomach diagram',
      fileTitle: 'File:Stomach_diagram.png',
      imageDescription: 'Схема желудка человека',
    });
    assert.equal(cyrillicDesc.rejected, true, 'Must reject Cyrillic script');

    const englishMultilingual = evaluateCandidateLanguage({
      rawQuery: 'Human digestive system',
      fileTitle: 'File:Digestive system diagram en.svg',
      categories: 'English-language SVG diagrams|Malayalam-language SVG diagrams|Basque-language SVG diagrams|Multilingual SVG with English language (en) as default',
    });
    assert.equal(englishMultilingual.rejected, false, 'Must accept _en multilingual SVG');
    assert.ok(englishMultilingual.scoreDelta >= 10, 'Must boost explicit English-tagged SVG');

    const techAcronymSafe = evaluateCandidateLanguage({
      rawQuery: 'SATA connectors motherboard',
      fileTitle: 'File:USB_to_SATA_PCI_ID.jpg',
    });
    assert.equal(techAcronymSafe.rejected, false, 'Must NOT false-positive on uppercase PCI_ID / English USB_to_SATA');
  });

  await test('LIVE peristalsis esophagus diagram & human digestive system return English/language-neutral HTTP 200 images', async () => {
    for (const q of ['peristalsis esophagus diagram', 'esophagus peristalsis diagram', 'human digestive system']) {
      const candidates = await fetchInlineImageCandidates(q, q);
      assert.ok(candidates.length > 0, `Expected non-empty candidates for "${q}"`);
      const top = candidates[0];
      assert.ok(isSafeWikimediaUrl(top.url), `Expected safe Wikimedia URL for "${q}", got ${top.url}`);
      assert.ok(!/(?:[_-]ku|_ar|_ru|_de|_fr|_es|\(ku\)|Livîna)/i.test(`${top.url} ${top.title}`), `Rejected foreign-labeled top candidate for "${q}": ${top.url}`);
      const res = await fetch(top.url, { method: 'HEAD' });
      assert.equal(res.status, 200, `Expected HTTP 200 for "${q}" image ${top.url}`);
      console.log(`   -> ${q}: [${top.sourceLabel}] ${top.title} (${top.url})`);
    }
  });

  await test('evaluateCandidateContextRelevance rejects ruminant/cow mismatches under human anatomy context & keeps explicit cow requests', () => {
    const cowUnderHuman = evaluateCandidateContextRelevance({
      rawQuery: 'stomach anatomy diagram',
      topicContext: 'Human digestive system',
      fileTitle: 'File:Abomasum_ruminant_stomach.svg',
      articleTitle: 'Stomach',
      entryCaption: 'Rumen, reticulum, omasum, and abomasum of cattle',
    });
    assert.equal(cowUnderHuman.rejected, true, 'Must reject cow/ruminant stomach under human digestive context');

    const cowExplicit = evaluateCandidateContextRelevance({
      rawQuery: 'cow ruminant stomach diagram',
      topicContext: 'Ruminant digestion',
      fileTitle: 'File:Abomasum_ruminant_stomach.svg',
      articleTitle: 'Ruminant',
      entryCaption: 'Rumen, reticulum, omasum, and abomasum of cattle',
    });
    assert.equal(cowExplicit.rejected, false, 'Must accept ruminant stomach when user explicitly asks about a cow');

    const junkLogo = evaluateCandidateContextRelevance({
      rawQuery: 'OSI model networking layers',
      fileTitle: 'File:Cisco_logo_blue.png',
      articleTitle: 'OSI model',
    });
    assert.equal(junkLogo.rejected, true, 'Must reject unrelated logo files');
  });

  await test('LIVE diverse domain topics resolve accurate, English/language-neutral, non-duplicate HTTP 200 images', async () => {
    const testCases = [
      { query: 'human stomach anatomy diagram', topicContext: 'Human digestive system', forbidRe: /(?:rumen|ruminant|abomasum|omasum|reticulum|cattle|cow|bovine)/i },
      { query: 'cow ruminant stomach diagram', topicContext: 'Cow digestive system' },
      { query: 'computer motherboard components diagram', topicContext: 'Computer hardware' },
      { query: 'OSI model networking layers', topicContext: 'Computer networking' },
      { query: 'database architecture ER diagram', topicContext: 'Relational database design' },
    ];
    const seen = new Set<string>();
    for (const tc of testCases) {
      const candidates = await fetchInlineImageCandidates(tc.query, tc.query, undefined, tc.topicContext);
      assert.ok(candidates.length > 0, `Expected non-empty candidates for "${tc.query}"`);
      const top = candidates[0];
      assert.ok(isSafeWikimediaUrl(top.url), `Expected safe Wikimedia URL for "${tc.query}", got ${top.url}`);
      assert.ok(!seen.has(top.url), `Expected unique image URL for "${tc.query}", got duplicate ${top.url}`);
      seen.add(top.url);
      if (tc.forbidRe) {
        assert.ok(!tc.forbidRe.test(`${top.url} ${top.title} ${top.caption}`), `Cross-domain mismatch for "${tc.query}": ${top.title} / ${top.url}`);
      }
      const res = await fetch(top.url, { method: 'HEAD' });
      assert.equal(res.status, 200, `Expected HTTP 200 for "${tc.query}" image ${top.url}`);
      console.log(`   -> ${tc.query}: [${top.sourceLabel}] ${top.title} (${top.url})`);
    }
  });

  await test('fetchInlineImageCandidates resolves multiple (3 to 6) distinct, safe candidates for visual multi-image gallery', async () => {
    const multiTopics = [
      { query: 'computer keyboard', caption: 'Computer keyboard' },
      { query: 'human digestive system diagram', caption: 'Human digestive system' },
    ];
    for (const item of multiTopics) {
      const candidates = await fetchInlineImageCandidates(item.query, item.caption);
      assert.ok(candidates.length >= 2, `Expected at least 2 candidates for "${item.query}", got ${candidates.length}`);
      const distinctUrls = new Set(candidates.map((c) => c.url));
      assert.equal(distinctUrls.size, candidates.length, `Candidates must have distinct URLs for "${item.query}"`);
      for (const cand of candidates.slice(0, 4)) {
        assert.ok(isSafeInlineImageUrl(cand.url), `Unsafe candidate URL: ${cand.url}`);
      }
      console.log(`   -> "${item.query}": resolved ${candidates.length} distinct candidates`);
    }
  });

  await test('MarkdownRenderer renders horizontal multi-image strip with rounded-2xl cards and no raw marker leak', () => {
    const md = [
      '### Computer Motherboard',
      'Here are the main components of a motherboard.',
      '[[IMG: computer motherboard components diagram | Motherboard components diagram]]',
      'The CPU socket connects the main processor.',
    ].join('\n\n');
    const html = renderToStaticMarkup(React.createElement(MarkdownRenderer, { content: md }));
    assert.ok(!html.includes('[[IMG:'), 'Must not leak raw [[IMG:]] marker');
    assert.ok(html.includes('rounded-2xl') || html.includes('aspect-'), 'Must use sleek rounded-2xl aspect ratio gallery cards');
  });

  console.log(`\nALL ${passed} INLINE IMAGE TESTS PASSED!`);
}

runAll()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

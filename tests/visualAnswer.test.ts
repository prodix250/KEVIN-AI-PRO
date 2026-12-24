import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import MarkdownRenderer from '../src/components/MarkdownRenderer';
import {
  extractVisualQueries,
  fetchImagesDirectlyFromWikipedia,
  fetchRelevantAnswerImages,
  insertImagesIntoMarkdown,
  isSafeWikimediaImageUrl,
  parseVisualRefTitle,
  shouldIncludeVisualAnswers,
  type VisualAnswerImage,
} from '../src/services/visualAnswerService';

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

const sampleLongDigestive = [
  'The human digestive system breaks down food into nutrients the body absorbs for energy and growth.',
  '## Mouth and Esophagus\nDigestion starts in the mouth through chewing and salivary enzymes, then food travels down the esophagus.',
  '## Stomach\nThe stomach secretes gastric acid and enzymes to churn food into chyme.',
  '## Small Intestine\nMost nutrient absorption happens in the small intestine through tiny finger-like projections called villi.',
].join('\n\n');

const sampleHardware = [
  'Computer hardware consists of the physical components that power a computing system.',
  '## Motherboard\nThe motherboard connects every internal component and routes power and data signals.',
  '## Central Processing Unit (CPU)\nThe CPU executes program instructions and performs arithmetic and logic operations.',
  '## Memory (RAM)\nRAM stores active data temporarily for rapid CPU access.',
].join('\n\n');

const sampleNetworking = [
  'Computer networking connects devices so they can exchange data reliably.',
  '## Network Topology\nCommon topologies include star, mesh, ring, and bus layouts.',
  '## Routers and Switches\nRouters forward packets across different networks while switches connect local devices.',
].join('\n\n');

const sampleDatabase = [
  'Database architecture organizes how data is stored, queried, and protected.',
  '## Relational Model\nRelational databases organize records into tables linked by primary and foreign keys.',
  '## Database Schema\nA schema defines table structures, column types, constraints, and relationships.',
].join('\n\n');

async function runAll() {
  await test('shouldIncludeVisualAnswers returns TRUE for visual educational topics', () => {
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Explain computer hardware components.', assistantMarkdown: sampleHardware }), true);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'How does computer networking work?', assistantMarkdown: sampleNetworking }), true);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Explain database architecture.', assistantMarkdown: sampleDatabase }), true);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Explain the human digestive system.', assistantMarkdown: sampleLongDigestive }), true);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Sobanura urwungano ngogozi rw’umuntu', assistantMarkdown: sampleLongDigestive }), true);
    assert.equal(
      shouldIncludeVisualAnswers({
        userMessage: 'Motherboard components',
        assistantMarkdown: [
          'A motherboard connects core hardware components together:',
          '- **CPU Socket**: Holds and powers the central processor.',
          '- **RAM Slots**: Hold system memory DIMM modules.',
          '- **PCIe Slots**: Connect graphics cards and expansion cards.',
          '- **Storage Connectors**: SATA and M.2 interfaces for SSDs and hard drives.',
        ].join('\n'),
      }),
      true
    );
  });

  await test('shouldIncludeVisualAnswers returns FALSE for chit-chat, code, quizzes, PDFs, image gen, MT5, and replies that already have images', () => {
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Hi', assistantMarkdown: 'Hello! How can I help you today?'.repeat(10) }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Thanks!', assistantMarkdown: sampleHardware }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Write a Python function to reverse a linked list', assistantMarkdown: sampleHardware }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Give me 5 MCQs about computer hardware', assistantMarkdown: sampleHardware }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Create a PDF about database architecture', assistantMarkdown: sampleDatabase }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Generate an image of a router', assistantMarkdown: sampleNetworking }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Explain EURUSD H1 MT5', assistantMarkdown: sampleNetworking, isMt5Context: true }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Explain the digestive system', assistantMarkdown: sampleLongDigestive, isDedicatedChannel: true }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Explain the digestive system', assistantMarkdown: `${sampleLongDigestive}\n\n![existing](https://thumb.wikimedia.org/a.png)` }), false);
    assert.equal(shouldIncludeVisualAnswers({ userMessage: 'Explain the digestive system', assistantMarkdown: 'Short reply.' }), false);
  });

  await test('extractVisualQueries returns focused multi-part queries for all 4 requested topics', () => {
    const hw = extractVisualQueries('Explain computer hardware components', sampleHardware).map((q) => q.query);
    assert.ok(hw.some((q) => /hardware/i.test(q)));
    assert.ok(hw.length >= 2);

    const net = extractVisualQueries('How does computer networking work?', sampleNetworking).map((q) => q.query);
    assert.ok(net.some((q) => /network/i.test(q)));
    assert.ok(net.length >= 2);

    const db = extractVisualQueries('Explain database architecture', sampleDatabase).map((q) => q.query);
    assert.ok(db.some((q) => /database/i.test(q)));
    assert.ok(db.length >= 2);

    const dig = extractVisualQueries('Explain the human digestive system', sampleLongDigestive).map((q) => q.query);
    assert.ok(dig.some((q) => /digestive/i.test(q)));
    assert.ok(dig.length >= 2);
  });

  await test('insertImagesIntoMarkdown weaves images between sections while preserving all prose verbatim', () => {
    const mockImgs: VisualAnswerImage[] = [
      {
        id: '1',
        url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c5/Digestive_system_diagram_en.svg/500px-Digestive_system_diagram_en.svg.png',
        previewUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c5/Digestive_system_diagram_en.svg/960px-Digestive_system_diagram_en.svg.png',
        caption: 'Diagram of the human digestive system',
        title: 'Human digestive system',
        sourcePageUrl: 'https://en.wikipedia.org/wiki/Human_digestive_system',
        query: 'Human digestive system',
        sectionHint: 'Human digestive system',
      },
      {
        id: '2',
        url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d3/Stomach_colon_rectum_diagram-en.svg/500px-Stomach_colon_rectum_diagram-en.svg.png',
        previewUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d3/Stomach_colon_rectum_diagram-en.svg/960px-Stomach_colon_rectum_diagram-en.svg.png',
        caption: 'Stomach and colon anatomy',
        title: 'Stomach',
        sourcePageUrl: 'https://en.wikipedia.org/wiki/Stomach',
        query: 'Stomach',
        sectionHint: 'Stomach',
      },
    ];

    const enriched = insertImagesIntoMarkdown(sampleLongDigestive, mockImgs);
    assert.ok(enriched.includes('The human digestive system breaks down food'));
    assert.ok(enriched.includes('## Stomach'));
    assert.ok(enriched.includes('## Small Intestine'));
    assert.ok(enriched.includes('![Diagram of the human digestive system](https://thumb.wikimedia.org/'));
    assert.ok(enriched.includes('visual-ref:Human digestive system|https://en.wikipedia.org/wiki/Human_digestive_system|'));
    // First image appears BEFORE "## Stomach", second image appears AFTER stomach text and BEFORE "## Small Intestine"
    assert.ok(enriched.indexOf('Digestive_system_diagram_en.svg') < enriched.indexOf('## Stomach'));
    assert.ok(enriched.indexOf('Stomach_colon_rectum_diagram-en.svg') > enriched.indexOf('## Stomach'));
    assert.ok(enriched.indexOf('Stomach_colon_rectum_diagram-en.svg') < enriched.indexOf('## Small Intestine'));

    // Verify MarkdownRenderer renders ReferenceVisualImage cleanly as clickable <figure> with Wikipedia attribution & NO fake AI watermark
    const html = renderToStaticMarkup(React.createElement(MarkdownRenderer, { content: enriched }));
    assert.ok(html.includes('<figure'), 'Expected <figure> element');
    assert.ok(html.includes('<figcaption'), 'Expected <figcaption> element');
    assert.ok(html.includes('role="button"'), 'Expected clickable preview wrapper');
    assert.ok(html.includes('Wikipedia'), 'Expected attribution link');
    assert.ok(!html.includes('Bika ifoto'), 'Reference images must not show AI-generated image button');
    assert.ok(!html.includes('pollinations.ai'), 'Must never use generated pollinations URL');
  });

  await test('insertImagesIntoMarkdown weaves motherboard component images between single-newline bullets and renders <img>/<figure>', () => {
    const bulletMotherboard = [
      'A motherboard connects the main computer hardware parts:',
      '- **CPU Socket**: Holds the processor.',
      '- **RAM Slots**: Hold volatile DIMM memory modules.',
      '- **PCIe Slots**: High-speed expansion slots for GPUs and NICs.',
      '- **Storage Connectors (SATA / M.2)**: Connect NVMe SSDs and SATA drives.',
    ].join('\n');

    const queries = extractVisualQueries('Explain motherboard components: CPU, RAM slots, PCIe slots, storage connectors.', bulletMotherboard);
    assert.equal(queries.length, 4);
    assert.deepEqual(
      queries.map((q) => q.query),
      ['CPU socket', 'DIMM', 'PCI Express', 'M.2']
    );

    const mockMobImages: VisualAnswerImage[] = [
      {
        id: 'm1',
        url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/CPU_socket.jpg/330px-CPU_socket.jpg',
        previewUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/CPU_socket.jpg/640px-CPU_socket.jpg',
        caption: 'CPU socket on a motherboard',
        title: 'CPU socket',
        sourcePageUrl: 'https://en.wikipedia.org/wiki/CPU_socket',
        query: 'CPU socket',
        sectionHint: 'CPU socket processor',
      },
      {
        id: 'm2',
        url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/22/DIMM_slots.jpg/330px-DIMM_slots.jpg',
        previewUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/22/DIMM_slots.jpg/640px-DIMM_slots.jpg',
        caption: 'DDR RAM DIMM memory slots',
        title: 'DIMM',
        sourcePageUrl: 'https://en.wikipedia.org/wiki/DIMM',
        query: 'DIMM',
        sectionHint: 'RAM slots memory DIMM',
      },
      {
        id: 'm3',
        url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/PCIe_slots.jpg/330px-PCIe_slots.jpg',
        previewUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/PCIe_slots.jpg/640px-PCIe_slots.jpg',
        caption: 'PCI Express expansion slots',
        title: 'PCI Express',
        sourcePageUrl: 'https://en.wikipedia.org/wiki/PCI_Express',
        query: 'PCI Express',
        sectionHint: 'PCIe PCI Express expansion slots',
      },
      {
        id: 'm4',
        url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/M2_slot.jpg/330px-M2_slot.jpg',
        previewUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/M2_slot.jpg/640px-M2_slot.jpg',
        caption: 'M.2 storage connector on motherboard',
        title: 'M.2',
        sourcePageUrl: 'https://en.wikipedia.org/wiki/M.2',
        query: 'M.2',
        sectionHint: 'storage connectors M.2 NVMe slot',
      },
    ];

    const enriched = insertImagesIntoMarkdown(bulletMotherboard, mockMobImages);
    // Each image must appear AFTER its own section and BEFORE the next section (never stacked at the bottom)
    assert.ok(enriched.indexOf('CPU_socket.jpg') > enriched.indexOf('CPU Socket'));
    assert.ok(enriched.indexOf('CPU_socket.jpg') < enriched.indexOf('RAM Slots'));
    assert.ok(enriched.indexOf('DIMM_slots.jpg') > enriched.indexOf('RAM Slots'));
    assert.ok(enriched.indexOf('DIMM_slots.jpg') < enriched.indexOf('PCIe Slots'));
    assert.ok(enriched.indexOf('PCIe_slots.jpg') > enriched.indexOf('PCIe Slots'));
    assert.ok(enriched.indexOf('PCIe_slots.jpg') < enriched.indexOf('Storage Connectors'));
    assert.ok(enriched.indexOf('M2_slot.jpg') > enriched.indexOf('Storage Connectors'));

    const html = renderToStaticMarkup(React.createElement(MarkdownRenderer, { content: enriched }));
    assert.equal((html.match(/<figure/g) || []).length, 4, 'Expected 4 rendered <figure> elements');
    assert.equal((html.match(/loading="eager"/g) || []).length, 4, 'Expected eager image loading');
  });

  await test('isSafeWikimediaImageUrl & parseVisualRefTitle enforce strict HTTPS Wikimedia allowlist', () => {
    assert.equal(isSafeWikimediaImageUrl('https://thumb.wikimedia.org/foo.png'), true);
    assert.equal(isSafeWikimediaImageUrl('https://upload.wikimedia.org/foo.jpg'), true);
    assert.equal(isSafeWikimediaImageUrl('http://upload.wikimedia.org/foo.jpg'), false);
    assert.equal(isSafeWikimediaImageUrl('https://evil.example.com/foo.jpg'), false);
    assert.equal(isSafeWikimediaImageUrl('javascript:alert(1)'), false);
    assert.equal(parseVisualRefTitle('regular image title'), null);
  });

  await test('LIVE Direct Wikipedia CORS lookup (APK fallback path) returns 4 valid motherboard component images', async () => {
    const mobMarkdown = [
      'A motherboard connects essential computer parts:',
      '## CPU Socket\nConnects the central processor.',
      '## RAM Slots\nHolds system memory modules.',
      '## PCIe Slots\nExpansion slots for graphics cards.',
      '## Storage Connectors\nSATA and M.2 slots for SSDs and hard drives.',
    ].join('\n\n');
    const queries = extractVisualQueries('Explain motherboard components: CPU, RAM slots, PCIe slots, storage connectors.', mobMarkdown);
    const images = await fetchImagesDirectlyFromWikipedia(queries, 4);
    assert.equal(images.length, 4, `Expected 4 images from direct Wikipedia lookup, got ${images.length}`);
    for (const img of images) {
      assert.ok(isSafeWikimediaImageUrl(img.url), `Unsafe URL: ${img.url}`);
      assert.ok(!/ramsbottom/i.test(img.title), `Unexpected Ramsbottom match: ${img.title}`);
    }
  });

  await test('fetchRelevantAnswerImages falls back with fresh AbortController if /api/images/search returns 404', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/images/search')) {
        return new Response('<pre>Not Found</pre>', {
          status: 404,
          headers: { 'content-type': 'text/html' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const images = await fetchRelevantAnswerImages(
        [
          { query: 'CPU socket', preferHardwarePhoto: true },
          { query: 'DIMM', preferHardwarePhoto: true },
        ],
        2,
        1500
      );
      assert.equal(images.length, 2, `Expected 2 fallback images after backend 404, got ${images.length}`);
      for (const img of images) {
        assert.ok(isSafeWikimediaImageUrl(img.url));
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // Live API verification against the running dev server for all 4 requested topics + motherboard
  const serverBase = 'http://127.0.0.1:3000';
  const serverUp = await fetch(`${serverBase}/`).then((r) => r.ok).catch(() => false);
  if (serverUp) {
    const liveTopics = [
      { label: 'motherboard components', prompt: 'Explain motherboard components: CPU, RAM slots, PCIe slots, storage connectors.', md: '## CPU Socket\nProcessor.\n\n## RAM Slots\nMemory.\n\n## PCIe Slots\nExpansion.\n\n## Storage Connectors\nSATA and M.2 drives.', minCount: 4 },
      { label: 'computer hardware', prompt: 'Explain computer hardware components.', md: sampleHardware, minCount: 2 },
      { label: 'networking', prompt: 'How does computer networking work?', md: sampleNetworking, minCount: 2 },
      { label: 'database architecture', prompt: 'Explain database architecture.', md: sampleDatabase, minCount: 2 },
      { label: 'human digestive system', prompt: 'Explain the human digestive system.', md: sampleLongDigestive, minCount: 2 },
    ];

    for (const topic of liveTopics) {
      await test(`LIVE /api/images/search returns real, unique, HTTP 200 images for "${topic.label}"`, async () => {
        const queries = extractVisualQueries(topic.prompt, topic.md);
        const resp = await fetch(`${serverBase}/api/images/search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queries, maxImages: 4 }),
        });
        assert.equal(resp.status, 200);
        const data = (await resp.json()) as { images: VisualAnswerImage[] };
        assert.ok(Array.isArray(data.images) && data.images.length >= topic.minCount, `Expected >=${topic.minCount} images for ${topic.label}, got ${data.images?.length}`);

        const seenUrls = new Set<string>();
        for (const img of data.images) {
          assert.ok(isSafeWikimediaImageUrl(img.url), `Unsafe URL: ${img.url}`);
          assert.ok(!seenUrls.has(img.url), `Duplicate URL: ${img.url}`);
          assert.ok(!img.url.includes('pollinations.ai'), 'Must not generate images');
          assert.ok(!/ramsbottom/i.test(img.title), `Unrelated title match: ${img.title}`);
          seenUrls.add(img.url);

          const head = await fetch(img.url, {
            method: 'HEAD',
            headers: { 'User-Agent': 'IziAI-App/1.0 (https://izi.ai; educational visual verification)' },
          });
          assert.equal(head.status, 200, `Broken image (${head.status}): ${img.url}`);
          const ct = head.headers.get('content-type') || '';
          assert.ok(ct.startsWith('image/'), `Non-image content-type (${ct}): ${img.url}`);
        }
        console.log(
          `   -> ${topic.label}: ${data.images.length} verified images (${data.images.map((i) => `${i.title}: "${i.caption.slice(0, 42)}"`).join(' | ')})`
        );
      });
    }
  } else {
    console.log('SKIP: Dev server not reachable on 127.0.0.1:3000');
  }

  console.log(`\nALL ${passed} VISUAL ANSWER TESTS PASSED!`);
}

runAll()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

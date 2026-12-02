import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebaseClient';
import type { LibraryItem, LibraryChunkRecord, LibraryIndexingStatus } from './libraryService';
import { upsertLibraryItemInCloud, deleteLibraryChunksForItem, fetchLibraryChunksForItem } from './libraryService';
import { clearUserChunksCache } from './libraryRetrievalService';

function getUserCustomApiKey(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('kevin_ai_custom_api_key') || localStorage.getItem('kevin_custom_api_key') || '';
}

function getGeminiApiKeysArray(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('kevin_ai_keys');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function resolveApiEndpoint(path: string): string {
  return path;
}

export const SUPPORTED_SUBJECTS = [
  'SQL Database',
  'Database Management Systems',
  'Computer Organization',
  'English',
  'GIS',
  'C# Programming',
  'Other programming languages',
  'Mathematics',
  'Networking',
  'Other academic and technical subjects',
  'General',
] as const;

export type DocumentSubject = (typeof SUPPORTED_SUBJECTS)[number];

export interface SubjectClassificationResult {
  subject: DocumentSubject;
  topics: string[];
  keywords: string[];
  summary: string;
  classificationConfidence: number;
}

export function classifyDocumentSubjectLocally(title: string, fileName: string, textContent = ''): SubjectClassificationResult {
  const combined = `${title} ${fileName} ${textContent}`.toLowerCase();

  let subject: DocumentSubject = 'General';
  const topicsSet = new Set<string>();
  const keywordsSet = new Set<string>();

  // SQL & Database
  if (
    /\b(sql|select|insert|update|delete|create\s+table|foreign\s+key|primary\s+key|join|groupby|database|rdbms|postgresql|mysql|sqlite|oracle)\b/.test(combined)
  ) {
    subject = combined.includes('management') ? 'Database Management Systems' : 'SQL Database';
    topicsSet.add('Relational Databases');
    topicsSet.add('SQL Queries');
    topicsSet.add('Data Modeling');
    keywordsSet.add('SQL');
    keywordsSet.add('Database');
    keywordsSet.add('Table');
  } else if (/\b(c#|\.net|monodroid|monotouch|asp\.net|ienumerable|async\s+task|class\s+\w+|namespace\s+\w+)\b/.test(combined)) {
    subject = 'C# Programming';
    topicsSet.add('Object-Oriented Programming');
    topicsSet.add('.NET Framework');
    topicsSet.add('C# Language');
    keywordsSet.add('C#');
    keywordsSet.add('.NET');
    keywordsSet.add('Class');
  } else if (/\b(python|javascript|typescript|java|c\+\+|c\b|rust|go\b|html|css|react|node\.js|programming|function|def\s+|const\s+|import\s+)\b/.test(combined)) {
    subject = 'Other programming languages';
    topicsSet.add('Software Development');
    topicsSet.add('Source Code');
    keywordsSet.add('Code');
    keywordsSet.add('Programming');
  } else if (/\b(gis|geojson|kml|kmz|gpx|shapefile|shp|esri|spatial|coordinates|latitude|longitude|cartography|map\s+layer|projection|gis\s+data)\b/.test(combined)) {
    subject = 'GIS';
    topicsSet.add('Geographic Information Systems');
    topicsSet.add('Spatial Data');
    topicsSet.add('Cartography');
    keywordsSet.add('GIS');
    keywordsSet.add('Spatial');
    keywordsSet.add('Map');
  } else if (/\b(computer\s+organization|cpu|alu|register|memory\s+hierarchy|cache|pipelining|instruction\s+set|processor|architecture)\b/.test(combined)) {
    subject = 'Computer Organization';
    topicsSet.add('Computer Architecture');
    topicsSet.add('CPU and Memory');
    keywordsSet.add('CPU');
    keywordsSet.add('Architecture');
    keywordsSet.add('Memory');
  } else if (/\b(network|tcp|ip|router|switch|lan|wan|packet|routing|subnet|protocol|ethernet|dns|dhcp)\b/.test(combined)) {
    subject = 'Networking';
    topicsSet.add('Computer Networks');
    topicsSet.add('Protocols');
    keywordsSet.add('Network');
    keywordsSet.add('TCP/IP');
    keywordsSet.add('Router');
  } else if (/\b(calculus|algebra|matrix|integral|derivative|theorem|equation|probability|statistics|math)\b/.test(combined)) {
    subject = 'Mathematics';
    topicsSet.add('Mathematical Analysis');
    topicsSet.add('Calculus and Algebra');
    keywordsSet.add('Math');
    keywordsSet.add('Equation');
  } else if (/\b(grammar|vocabulary|essay|reading|comprehension|english|literature|phonetics|linguistics)\b/.test(combined)) {
    subject = 'English';
    topicsSet.add('English Language');
    topicsSet.add('Grammar and Literature');
    keywordsSet.add('English');
    keywordsSet.add('Vocabulary');
  }

  const cleanTitle = (title || fileName || 'Document').replace(/\.[^/.]+$/, '').replace(/[_-_]/g, ' ');
  const summary = textContent && textContent.length > 30
    ? textContent.replace(/\s+/g, ' ').trim().slice(0, 240) + '...'
    : `Academic and technical document: ${cleanTitle}`;

  if (topicsSet.size === 0) {
    topicsSet.add('General Study Material');
  }
  if (keywordsSet.size === 0) {
    keywordsSet.add('Document');
    keywordsSet.add('Study');
  }

  return {
    subject,
    topics: Array.from(topicsSet),
    keywords: Array.from(keywordsSet),
    summary,
    classificationConfidence: subject !== 'General' ? 0.88 : 0.62,
  };
}

export interface ChunkDocumentOptions {
  maxChunkChars?: number;
  chunkOverlap?: number;
}

export function chunkDocumentContent(
  item: LibraryItem,
  options: ChunkDocumentOptions = {}
): Array<{
  chunkIndex: number;
  pageOrSection: string;
  content: string;
  keywords: string[];
}> {
  const maxChars = options.maxChunkChars ?? 950;
  const overlap = options.chunkOverlap ?? 120;
  const rawText = item.textContent || item.summary || item.title || '';
  if (!rawText.trim()) return [];

  // If text has page/section markers like [Page X] or [Section: Y] or [Sheet: Z]
  const sectionRegex = /\[(Page\s+\d+|Section:\s+[^\]]+|Sheet:\s+[^\]]+|Slide\s+\d+|Layer:\s+[^\]]+)\]/gi;
  const matches = Array.from(rawText.matchAll(sectionRegex));

  const chunks: Array<{ chunkIndex: number; pageOrSection: string; content: string; keywords: string[] }> = [];

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const currentMatch = matches[i];
      const sectionMarker = currentMatch[1] || `Section ${i + 1}`;
      const startIndex = currentMatch.index! + currentMatch[0].length;
      const endIndex = i + 1 < matches.length ? matches[i + 1].index! : rawText.length;
      const sectionText = rawText.slice(startIndex, endIndex).trim();

      if (!sectionText) continue;

      // Sub-chunk if section is oversized
      if (sectionText.length <= maxChars) {
        chunks.push({
          chunkIndex: chunks.length,
          pageOrSection: sectionMarker,
          content: sectionText,
          keywords: extractKeywords(sectionText),
        });
      } else {
        let subStart = 0;
        let subIdx = 0;
        while (subStart < sectionText.length) {
          const subEnd = Math.min(sectionText.length, subStart + maxChars);
          const chunkBody = sectionText.slice(subStart, subEnd).trim();
          if (chunkBody) {
            chunks.push({
              chunkIndex: chunks.length,
              pageOrSection: `${sectionMarker} (Part ${subIdx + 1})`,
              content: chunkBody,
              keywords: extractKeywords(chunkBody),
            });
          }
          if (subEnd >= sectionText.length) break;
          subStart = subEnd - overlap;
          subIdx++;
        }
      }
    }
  }

  // If no markers found or resulted in zero chunks, fall back to sliding window chunking
  if (chunks.length === 0) {
    let start = 0;
    let idx = 0;
    while (start < rawText.length) {
      const end = Math.min(rawText.length, start + maxChars);
      const chunkBody = rawText.slice(start, end).trim();
      if (chunkBody) {
        chunks.push({
          chunkIndex: idx,
          pageOrSection: `Part ${idx + 1}`,
          content: chunkBody,
          keywords: extractKeywords(chunkBody),
        });
        idx++;
      }
      if (end >= rawText.length) break;
      start = end - overlap;
    }
  }

  return chunks.slice(0, 150);
}

function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);
  const stopWords = new Set([
    'this', 'that', 'with', 'from', 'have', 'from', 'they', 'will', 'would', 'there',
    'their', 'what', 'which', 'about', 'when', 'where', 'some', 'these', 'those',
  ]);
  const counts = new Map<string, number>();
  for (const w of words) {
    if (stopWords.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w]) => w);
}

export async function generateEmbeddingsBatchForTexts(texts: string[]): Promise<Array<number[] | undefined>> {
  if (!texts || texts.length === 0) return [];
  try {
    const endpoint = resolveApiEndpoint('/api/library/embed');
    const customApiKey = getUserCustomApiKey();
    const customApiKeys = getGeminiApiKeysArray();

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texts,
        customApiKey,
        customApiKeys,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.embeddings)) {
        return data.embeddings;
      }
    }
  } catch (err) {
    console.warn('Embedding generation batch warning (falling back gracefully):', err);
  }
  return texts.map(() => undefined);
}

export async function processLibraryItemIndexing(
  uid: string,
  item: LibraryItem
): Promise<LibraryItem | null> {
  if (!uid || !item || !item.itemId) return null;
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Unauthorized indexing request.');
  }

  const itemId = item.itemId;

  // 1. Mark processing started
  await upsertLibraryItemInCloud(uid, {
    itemId,
    title: item.title,
    fileName: item.fileName,
    kind: item.kind,
    mimeType: item.mimeType,
    sizeLabel: item.sizeLabel,
    folderName: item.folderName,
    source: item.source,
    imageUrl: item.imageUrl,
    fileDataUrl: item.fileDataUrl,
    textContent: item.textContent,
    storagePath: item.storagePath,
    indexingStatus: 'processing',
    markProcessingStarted: true,
    clearProcessingError: true,
  });

  try {
    // 2. Classify subject & topics if missing or general
    const classification = classifyDocumentSubjectLocally(item.title, item.fileName, item.textContent);
    const subject = item.subject || classification.subject;
    const topics = item.topics && item.topics.length > 0 ? item.topics : classification.topics;
    const summary = item.summary || classification.summary;

    // 3. Chunk document content
    const rawChunks = chunkDocumentContent({
      ...item,
      subject,
      topics,
      summary,
    });

    if (rawChunks.length === 0) {
      throw new Error('Nta bice byasuwe cyangwa byabonetse muri iyi dosiye.');
    }

    // 4. Generate embeddings in batches of 16
    const chunkTexts = rawChunks.map((c) => c.content);
    const embeddings: Array<number[] | undefined> = [];
    const batchSize = 16;
    for (let i = 0; i < chunkTexts.length; i += batchSize) {
      const sliceTexts = chunkTexts.slice(i, i + batchSize);
      const batchEmbs = await generateEmbeddingsBatchForTexts(sliceTexts);
      embeddings.push(...batchEmbs);
    }

    // 5. Clean up old chunks for this item
    await deleteLibraryChunksForItem(uid, itemId);

    // 6. Save new chunk records to Firestore subcollection `libraryChunks`
    const chunkBatch = writeBatch(db);
    const nowMs = Date.now();
    const chunkRecords: LibraryChunkRecord[] = [];

    for (let i = 0; i < rawChunks.length; i++) {
      const rc = rawChunks[i];
      const chunkId = `${itemId}_chunk_${i + 1}`;
      const chunkRef = doc(db, 'users', uid, 'libraryChunks', chunkId);
      const emb = embeddings[i];

      const chunkData: Record<string, unknown> = {
        chunkId,
        itemId,
        userId: uid,
        chunkIndex: rc.chunkIndex,
        subject,
        title: item.title,
        fileName: item.fileName,
        pageOrSection: rc.pageOrSection,
        mimeType: item.mimeType,
        content: rc.content,
        keywords: rc.keywords,
        topics,
        tokenCount: Math.round(rc.content.length / 4),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (emb && emb.length > 0) {
        chunkData.embedding = emb;
      }

      chunkBatch.set(chunkRef, chunkData);
      chunkRecords.push({
        chunkId,
        itemId,
        userId: uid,
        chunkIndex: rc.chunkIndex,
        subject,
        title: item.title,
        fileName: item.fileName,
        pageOrSection: rc.pageOrSection,
        mimeType: item.mimeType,
        content: rc.content,
        keywords: rc.keywords,
        topics,
        tokenCount: Math.round(rc.content.length / 4),
        embedding: emb,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      });
    }

    await chunkBatch.commit();
    clearUserChunksCache(uid);

    // 7. Update parent item with indexed status
    const updatedItem = await upsertLibraryItemInCloud(uid, {
      itemId,
      title: item.title,
      fileName: item.fileName,
      kind: item.kind,
      mimeType: item.mimeType,
      sizeLabel: item.sizeLabel,
      folderName: item.folderName,
      source: item.source,
      imageUrl: item.imageUrl,
      fileDataUrl: item.fileDataUrl,
      textContent: item.textContent,
      storagePath: item.storagePath,
      subject,
      topics,
      summary,
      chunkCount: rawChunks.length,
      indexingStatus: 'indexed',
      markIndexed: true,
      clearProcessingError: true,
    });

    return updatedItem;
  } catch (err: any) {
    const errorMsg = err instanceof Error ? err.message : 'Indexing failed.';
    await upsertLibraryItemInCloud(uid, {
      itemId,
      title: item.title,
      fileName: item.fileName,
      kind: item.kind,
      mimeType: item.mimeType,
      sizeLabel: item.sizeLabel,
      folderName: item.folderName,
      source: item.source,
      imageUrl: item.imageUrl,
      fileDataUrl: item.fileDataUrl,
      textContent: item.textContent,
      storagePath: item.storagePath,
      indexingStatus: 'failed',
      lastProcessingError: errorMsg,
    });
    return null;
  }
}

export async function runLibraryBackfillIndexing(
  uid: string,
  items: LibraryItem[],
  onProgress?: (completed: number, total: number) => void
): Promise<{ indexedCount: number; failedCount: number }> {
  if (!uid || !Array.isArray(items) || items.length === 0) {
    return { indexedCount: 0, failedCount: 0 };
  }

  const unindexedOrFailed = items.filter(
    (i) =>
      i.kind !== 'folder' &&
      (!i.indexingStatus || i.indexingStatus === 'unindexed' || i.indexingStatus === 'failed' || i.indexingStatus === 'pending')
  );

  let indexedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < unindexedOrFailed.length; i++) {
    const item = unindexedOrFailed[i];
    try {
      const res = await processLibraryItemIndexing(uid, item);
      if (res && res.indexingStatus === 'indexed') {
        indexedCount++;
      } else {
        failedCount++;
      }
    } catch {
      failedCount++;
    }
    onProgress?.(i + 1, unindexedOrFailed.length);
  }

  return { indexedCount, failedCount };
}

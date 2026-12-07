import {
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebaseClient';
import type { LibraryChunkRecord } from './libraryService';
import type {
  ExtractedQuestion,
  QueryAnalysisResult,
} from './libraryQueryAnalysisService';
import { getUserCustomApiKey, getGeminiApiKeysArray, resolveApiEndpoint } from './geminiService';

async function generateEmbeddingsBatch(texts: string[]): Promise<Array<number[] | undefined>> {
  if (!texts || texts.length === 0) return [];
  try {
    const customApiKey = getUserCustomApiKey();
    const customApiKeys = getGeminiApiKeysArray();
    const res = await fetch(resolveApiEndpoint('/api/library/embed'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts, customApiKey, customApiKeys }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.embeddings)) {
        return data.embeddings;
      }
    }
  } catch {
    // Graceful fallback to lexical scoring
  }
  return texts.map(() => undefined);
}

export interface ScoredChunk {
  chunk: LibraryChunkRecord;
  vectorScore: number;
  keywordScore: number;
  subjectScore: number;
  tokenScore: number;
  totalScore: number;
  matchedKeywords: string[];
}

export interface SourceCitation {
  fileName: string;
  title: string;
  pageOrSection: string;
  subject: string;
  chunkId: string;
}

export interface RetrievedLibraryEvidence {
  hasChunks: boolean;
  hasSufficientEvidence: boolean;
  primarySubject?: string;
  totalChunksFound: number;
  topScore: number;
  retrievedChunks: ScoredChunk[];
  formattedContext: string;
  sourceCitations: SourceCitation[];
  insufficientEvidenceMessage?: {
    rw: string;
    en: string;
  };
}

export interface LibraryRetrievalParams {
  uid: string;
  query: string;
  subject?: string;
  topics?: string[];
  searchQueries?: string[];
  questions?: ExtractedQuestion[];
  maxResults?: number;
  minScoreThreshold?: number;
}

// In-memory cache for user chunks to avoid repeated Firestore reads in rapid conversational turns
interface ChunksCacheEntry {
  chunks: LibraryChunkRecord[];
  timestamp: number;
}
const userChunksMemoryCache = new Map<string, ChunksCacheEntry>();
const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes

export function clearUserChunksCache(uid?: string): void {
  if (uid) {
    userChunksMemoryCache.delete(uid);
  } else {
    userChunksMemoryCache.clear();
  }
}

/**
 * Calculates cosine similarity between two float vectors.
 * Returns value between -1.0 and 1.0 (clamped to 0.0 for negative similarity).
 */
export function cosineSimilarity(vecA?: number[] | null, vecB?: number[] | null): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  if (vecA.length !== vecB.length) return 0;

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dotProduct += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA <= 0 || normB <= 0) return 0;
  const sim = dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(0, Math.min(1, sim));
}

/**
 * Extracts normalized tokens from a text query.
 */
export function tokenizeQuery(text: string): string[] {
  if (!text) return [];
  const stopWords = new Set([
    'what', 'is', 'are', 'the', 'and', 'for', 'with', 'from', 'that', 'this',
    'which', 'how', 'why', 'can', 'you', 'explain', 'show', 'give', 'between',
    'difference', 'iki', 'ibi', 'ikihe', 'kuri', 'muri', 'nuko', 'ariko', 'kandi',
    'sobanura', 'ereka', 'dore', 'reka', 'about', 'some', 'any', 'into', 'when',
    'where', 'tell', 'help', 'subiza', 'ikibazo', 'kuki', 'gute', 'nyamuneka',
  ]);

  return text
    .toLowerCase()
    .replace(/[^\w\s#+.-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !stopWords.has(w));
}

/**
 * Computes BM25-style keyword relevance between query terms and chunk content.
 */
export function computeKeywordRelevance(
  queryTokens: string[],
  chunk: LibraryChunkRecord
): { score: number; matchedKeywords: string[] } {
  if (queryTokens.length === 0) return { score: 0, matchedKeywords: [] };

  const contentLower = (chunk.content || '').toLowerCase();
  const titleLower = (chunk.title || '').toLowerCase();
  const fileLower = (chunk.fileName || '').toLowerCase();
  const keywordsLower = (chunk.keywords || []).map((k) => k.toLowerCase());
  const topicsLower = (chunk.topics || []).map((t) => t.toLowerCase());

  let matchCount = 0;
  let weightedMatches = 0;
  const matchedKeywords: string[] = [];

  for (const token of queryTokens) {
    let tokenMatched = false;

    // Direct content match
    if (contentLower.includes(token)) {
      tokenMatched = true;
      weightedMatches += 1;
    }
    // High-value title & filename match
    if (titleLower.includes(token) || fileLower.includes(token)) {
      tokenMatched = true;
      weightedMatches += 1.5;
    }
    // Metadata tags match
    if (keywordsLower.some((k) => k.includes(token)) || topicsLower.some((t) => t.includes(token))) {
      tokenMatched = true;
      weightedMatches += 1.2;
    }

    if (tokenMatched) {
      matchCount++;
      matchedKeywords.push(token);
    }
  }

  // Coverage ratio + weighted match strength
  const coverage = matchCount / queryTokens.length;
  const normalizedWeighted = Math.min(1.0, weightedMatches / (queryTokens.length * 1.5));
  const score = coverage * 0.65 + normalizedWeighted * 0.35;

  return { score: Math.min(1.0, score), matchedKeywords };
}

/**
 * Checks domain-specific technical tokens (SQL statements, C# classes, GIS tags, CPU pipelining, math terms).
 */
export function computeTechnicalTokenScore(queryText: string, chunkContent: string): number {
  const queryLower = queryText.toLowerCase();
  const contentLower = chunkContent.toLowerCase();

  const technicalPatterns: Array<{
    queryRegex: RegExp;
    contentRegex: RegExp;
    weight: number;
  }> = [
    // SQL patterns
    {
      queryRegex: /\b(sql|database|table|rdbms|primary\s+key|foreign\s+key|join|select|1nf|2nf|3nf|bcnf|normalization|query)\b/i,
      contentRegex: /\b(create\s+table|primary\s+key|foreign\s+key|references|inner\s+join|left\s+join|group\s+by|insert\s+into|select|3nf|normalization)\b/i,
      weight: 0.95,
    },
    // C# and OOP patterns
    {
      queryRegex: /\b(c#|\.net|class|classes|interface|interfaces|inheritance|polymorphism|abstract|virtual|async|await|linq|ienumerable|task)\b/i,
      contentRegex: /\b(public\s+class|interface|abstract\s+class|override|virtual|async\s+task|ienumerable|linq|namespace)\b/i,
      weight: 0.95,
    },
    // GIS patterns
    {
      queryRegex: /\b(gis|spatial|cartography|map|projection|geojson|shapefile|shp|kml|raster|vector|coordinates|crs|epsg)\b/i,
      contentRegex: /\b(geojson|featurecollection|coordinates|crs|epsg|shapefile|\.shp|\.kml|raster|vector|polygon|multipolygon|spatial)\b/i,
      weight: 0.95,
    },
    // Computer Organization patterns
    {
      queryRegex: /\b(computer\s+organization|architecture|pipelining|pipeline|hazard|hazards|branch\s+prediction|alu|cpu|register|registers|cache|memory)\b/i,
      contentRegex: /\b(pipelining|pipeline|hazard|hazards|branch\s+prediction|alu|cpu|register|cache|memory\s+hierarchy)\b/i,
      weight: 0.95,
    },
    // Mathematics patterns
    {
      queryRegex: /\b(math|calculus|derivative|integral|matrix|matrices|determinant|eigenvalue|eigenvalues|linear\s+algebra)\b/i,
      contentRegex: /\b(determinant|eigenvalue|derivative|matrix|integral|invertible|cofactor)\b/i,
      weight: 0.95,
    },
    // Networking patterns
    {
      queryRegex: /\b(network|networking|tcp|udp|ip|subnet|subnetting|cidr|gateway|osi|packet|router|switch|protocol)\b/i,
      contentRegex: /\b(subnet|cidr|gateway|tcp|udp|osi\s+model|packet|router|protocol|ip\s+address)\b/i,
      weight: 0.95,
    },
  ];

  let bestMatch = 0;
  for (const { queryRegex, contentRegex, weight } of technicalPatterns) {
    if (queryRegex.test(queryLower) && contentRegex.test(contentLower)) {
      bestMatch = Math.max(bestMatch, weight);
    }
  }

  return bestMatch;
}

/**
 * Evaluates subject compatibility. Unrelated subjects are penalized to prevent topic pollution.
 */
export function computeSubjectCompatibility(
  querySubject?: string,
  chunkSubject?: string
): number {
  if (!querySubject || querySubject === 'General') {
    return 0.7; // Neutral compatibility when query subject is general
  }
  if (!chunkSubject || chunkSubject === 'General') {
    return 0.5; // General chunks can match any query moderately
  }

  if (querySubject.toLowerCase() === chunkSubject.toLowerCase()) {
    return 1.0; // Exact match
  }

  // Related subject clusters
  const sqlRelated = ['sql database', 'database management systems'];
  if (sqlRelated.includes(querySubject.toLowerCase()) && sqlRelated.includes(chunkSubject.toLowerCase())) {
    return 0.9;
  }

  const programmingRelated = ['c# programming', 'other programming languages'];
  if (programmingRelated.includes(querySubject.toLowerCase()) && programmingRelated.includes(chunkSubject.toLowerCase())) {
    return 0.85;
  }

  // Strictly penalize completely unrelated subjects (e.g. asking SQL query, getting GIS or English chunks)
  return 0.05;
}

/**
 * Fetches all library chunks for a given user from Firestore (cached in-memory for 3 minutes).
 * Enforces authenticated UID security to guarantee zero cross-user leakage.
 */
export async function fetchUserLibraryChunks(uid: string): Promise<LibraryChunkRecord[]> {
  if (!uid || typeof uid !== 'string') return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    console.warn('Unauthorized attempt to read user library chunks.');
    return [];
  }

  const cached = userChunksMemoryCache.get(uid);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.chunks;
  }

  try {
    const chunksColl = collection(db, 'users', uid, 'libraryChunks');
    const q = query(chunksColl, where('userId', '==', uid), limit(500));
    const snap = await getDocs(q);

    const chunks: LibraryChunkRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, any>;
      if (!data || typeof data.content !== 'string' || !data.content.trim()) return;

      chunks.push({
        chunkId: String(data.chunkId || docSnap.id),
        itemId: String(data.itemId || ''),
        userId: String(data.userId || uid),
        chunkIndex: typeof data.chunkIndex === 'number' ? data.chunkIndex : 0,
        subject: String(data.subject || 'General'),
        title: String(data.title || 'Untitled Document'),
        fileName: String(data.fileName || 'document.txt'),
        pageOrSection: String(data.pageOrSection || 'Section'),
        mimeType: String(data.mimeType || 'text/plain'),
        content: String(data.content || ''),
        keywords: Array.isArray(data.keywords) ? data.keywords.map(String) : [],
        topics: Array.isArray(data.topics) ? data.topics.map(String) : [],
        tokenCount: typeof data.tokenCount === 'number' ? data.tokenCount : 0,
        embedding: Array.isArray(data.embedding) ? data.embedding : undefined,
        createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : Date.now(),
        updatedAtMs: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : Date.now(),
      });
    });

    userChunksMemoryCache.set(uid, {
      chunks,
      timestamp: Date.now(),
    });

    return chunks;
  } catch (err) {
    console.warn('Failed to fetch user library chunks from Firestore:', err);
    return [];
  }
}

/**
 * Searches and ranks chunks using subject-aware hybrid retrieval (Cosine Semantic + BM25 Keywords + Exact Tokens + Subject Match).
 */
export async function executeHybridLibraryRetrieval(
  params: LibraryRetrievalParams
): Promise<RetrievedLibraryEvidence> {
  const {
    uid,
    query: rawQuery,
    subject = 'General',
    topics = [],
    searchQueries = [],
    maxResults = 5,
    minScoreThreshold = 0.28,
  } = params;

  if (!uid) {
    return createEmptyEvidenceResult(subject);
  }

  const allChunks = await fetchUserLibraryChunks(uid);
  if (allChunks.length === 0) {
    return createEmptyEvidenceResult(subject);
  }

  // 1. Prepare query representations
  const combinedQueryText = [rawQuery, ...searchQueries, ...topics].filter(Boolean).join(' ');
  const queryTokens = tokenizeQuery(combinedQueryText);

  // 2. Generate vector embedding for the query if chunks contain embeddings
  const hasEmbeddings = allChunks.some((c) => Array.isArray(c.embedding) && c.embedding.length > 0);
  let queryEmbedding: number[] | null = null;

  if (hasEmbeddings && rawQuery.trim().length > 3) {
    try {
      const embs = await generateEmbeddingsBatch([rawQuery.trim()]);
      if (embs[0] && Array.isArray(embs[0]) && embs[0].length > 0) {
        queryEmbedding = embs[0];
      }
    } catch (embErr) {
      console.warn('Query embedding generation failed, falling back to lexical hybrid scoring:', embErr);
    }
  }

  // 3. Score every chunk
  const scoredChunks: ScoredChunk[] = [];

  for (const chunk of allChunks) {
    const subjectCompat = computeSubjectCompatibility(subject, chunk.subject);
    // If strict subject mismatch (e.g. asking SQL but chunk is GIS), skip immediately
    if (subject !== 'General' && subjectCompat <= 0.1) {
      continue;
    }

    const { score: keywordScore, matchedKeywords } = computeKeywordRelevance(queryTokens, chunk);
    const tokenScore = computeTechnicalTokenScore(combinedQueryText, chunk.content);

    let vectorScore = 0;
    if (queryEmbedding && chunk.embedding) {
      vectorScore = cosineSimilarity(queryEmbedding, chunk.embedding);
    }

    // Hybrid combination formula
    let totalScore = 0;
    if (queryEmbedding && chunk.embedding) {
      totalScore =
        0.48 * vectorScore +
        0.26 * keywordScore +
        0.16 * subjectCompat +
        0.10 * tokenScore;
    } else {
      totalScore =
        0.52 * keywordScore +
        0.28 * subjectCompat +
        0.20 * tokenScore;
    }

    // Add bonus if fileName or title matches query directly
    const titleLower = chunk.title.toLowerCase();
    const queryLower = rawQuery.toLowerCase();
    if (queryTokens.some((tok) => titleLower.includes(tok))) {
      totalScore = Math.min(1.0, totalScore + 0.08);
    }

    if (totalScore >= minScoreThreshold) {
      scoredChunks.push({
        chunk,
        vectorScore,
        keywordScore,
        subjectScore: subjectCompat,
        tokenScore,
        totalScore,
        matchedKeywords,
      });
    }
  }

  // 4. Sort by highest score
  scoredChunks.sort((a, b) => b.totalScore - a.totalScore);

  // 5. Deduplicate contiguous / identical chunks to keep diversity
  const uniqueItemSections = new Set<string>();
  const topChunks: ScoredChunk[] = [];

  for (const sc of scoredChunks) {
    const dedupeKey = `${sc.chunk.itemId}_${sc.chunk.pageOrSection}`;
    if (!uniqueItemSections.has(dedupeKey)) {
      uniqueItemSections.add(dedupeKey);
      topChunks.push(sc);
    }
    if (topChunks.length >= maxResults) break;
  }

  const topScore = topChunks.length > 0 ? topChunks[0].totalScore : 0;
  const hasSufficientEvidence = topChunks.length > 0 && topScore >= minScoreThreshold;

  const citations: SourceCitation[] = topChunks.map((sc) => ({
    fileName: sc.chunk.fileName,
    title: sc.chunk.title,
    pageOrSection: sc.chunk.pageOrSection,
    subject: sc.chunk.subject,
    chunkId: sc.chunk.chunkId,
  }));

  const formattedContext = formatLibraryEvidenceForPrompt(topChunks, {
    subject,
    hasSufficientEvidence,
    rawQuery,
  });

  return {
    hasChunks: topChunks.length > 0,
    hasSufficientEvidence,
    primarySubject: subject,
    totalChunksFound: topChunks.length,
    topScore,
    retrievedChunks: topChunks,
    formattedContext,
    sourceCitations: citations,
    insufficientEvidenceMessage: !hasSufficientEvidence
      ? {
          rw: `Nta nyandiko zihagije zerekeye "${subject}" nabonye muri Library yawe. Ndagusubiza nkurikije ubumenyi rusange.`,
          en: `No sufficient documents regarding "${subject}" were found in your Library. Answering using general knowledge.`,
        }
      : undefined,
  };
}

/**
 * Handles automatic retrieval for full QueryAnalysisResult (supporting both single query and multi-question exam images).
 */
export async function retrieveLibraryEvidenceForAnalysis(params: {
  uid: string;
  analysis: QueryAnalysisResult;
  rawText: string;
}): Promise<RetrievedLibraryEvidence | null> {
  const { uid, analysis, rawText } = params;
  if (!uid) return null;
  if (!analysis.isAcademicOrTechnical && !analysis.hasImageQuestions) {
    return null; // Bypass for casual chat or greetings
  }

  const primarySubject = analysis.primarySubject || 'General';

  // Scenario A: Multi-question exam paper from uploaded image
  if (analysis.questions.length > 1) {
    const combinedChunks: ScoredChunk[] = [];
    const citations: SourceCitation[] = [];

    // Query for each question separately to avoid subject cross-contamination
    for (const q of analysis.questions.slice(0, 5)) {
      const qRes = await executeHybridLibraryRetrieval({
        uid,
        query: q.extractedText,
        subject: q.subject !== 'General' ? q.subject : primarySubject,
        topics: q.topic ? [q.topic] : analysis.topics,
        searchQueries: analysis.searchQueries,
        maxResults: 2,
        minScoreThreshold: 0.26,
      });

      for (const sc of qRes.retrievedChunks) {
        if (!combinedChunks.some((existing) => existing.chunk.chunkId === sc.chunk.chunkId)) {
          combinedChunks.push(sc);
          citations.push({
            fileName: sc.chunk.fileName,
            title: sc.chunk.title,
            pageOrSection: `${sc.chunk.pageOrSection} (For Q${q.questionNumber})`,
            subject: sc.chunk.subject,
            chunkId: sc.chunk.chunkId,
          });
        }
      }
    }

    const topScore = combinedChunks.length > 0
      ? Math.max(...combinedChunks.map((c) => c.totalScore))
      : 0;
    const hasSufficientEvidence = combinedChunks.length > 0 && topScore >= 0.26;

    const formattedContext = formatMultiQuestionEvidenceForPrompt(
      combinedChunks,
      analysis.questions,
      primarySubject,
      hasSufficientEvidence
    );

    return {
      hasChunks: combinedChunks.length > 0,
      hasSufficientEvidence,
      primarySubject,
      totalChunksFound: combinedChunks.length,
      topScore,
      retrievedChunks: combinedChunks,
      formattedContext,
      sourceCitations: citations,
    };
  }

  // Scenario B: Single academic or technical question (text or single image question)
  const targetQuery = analysis.questions[0]?.extractedText || rawText;
  return executeHybridLibraryRetrieval({
    uid,
    query: targetQuery,
    subject: primarySubject,
    topics: analysis.topics,
    searchQueries: analysis.searchQueries,
    maxResults: 5,
    minScoreThreshold: 0.28,
  });
}

function createEmptyEvidenceResult(subject: string): RetrievedLibraryEvidence {
  return {
    hasChunks: false,
    hasSufficientEvidence: false,
    primarySubject: subject,
    totalChunksFound: 0,
    topScore: 0,
    retrievedChunks: [],
    formattedContext: [
      '=== [AUTOMATIC INTELLIGENT LIBRARY RETRIEVAL] ===',
      `Subject: ${subject}`,
      'Status: NO MATCHING DOCUMENTS IN USER LIBRARY',
      '',
      '[MANDATORY GROUNDING DIRECTIVE]:',
      'The user\'s Library currently does not contain saved notes or documents on this topic.',
      '1. Explicitly inform the user in their language that this topic is not in their saved Library (e.g. "Nta nyandiko zerekeye iyi ngingo nabonye muri Library yawe, ariko dore ibisobanuro:").',
      '2. Provide an accurate, comprehensive answer from general knowledge.',
      '3. NEVER invent fake Library citations, fake document titles, or fake page references.',
    ].join('\n'),
    sourceCitations: [],
    insufficientEvidenceMessage: {
      rw: `Nta nyandiko zerekeye "${subject}" nabonye muri Library yawe. Ndagusubiza nkurikije ubumenyi rusange.`,
      en: `No documents regarding "${subject}" were found in your Library. Answering using general knowledge.`,
    },
  };
}

/**
 * Formats retrieved chunks into high-fidelity evidence blocks with strict citation rules for Gemini.
 */
export function formatLibraryEvidenceForPrompt(
  chunks: ScoredChunk[],
  options: { subject: string; hasSufficientEvidence: boolean; rawQuery: string }
): string {
  const { subject, hasSufficientEvidence } = options;

  if (!hasSufficientEvidence || chunks.length === 0) {
    return [
      '=== [AUTOMATIC INTELLIGENT LIBRARY RETRIEVAL] ===',
      `Target Subject: ${subject}`,
      'Status: INSUFFICIENT MATCHING EVIDENCE IN USER LIBRARY',
      '',
      '[MANDATORY GROUNDING DIRECTIVE]:',
      '1. State clearly in your response (in the user\'s language) that no relevant documents or notes were found in their personal Library for this specific question.',
      '2. Then provide a complete, clear, and accurate answer using general knowledge.',
      '3. Do NOT make up or hallucinate any Library document citations, file names, or page numbers.',
    ].join('\n');
  }

  const lines: string[] = [
    '=== [AUTOMATIC INTELLIGENT LIBRARY RETRIEVAL — GROUNDED EVIDENCE] ===',
    `Identified Academic/Technical Subject: ${subject}`,
    `Retrieved Excerpts from User Library: ${chunks.length} high-confidence sections`,
    'Status: VERIFIED USER LIBRARY EVIDENCE ATTACHED',
    '',
    '[MANDATORY GROUNDING AND CITATION DIRECTIVES]:',
    '1. "LIBRARY FIRST" POLICY: Ground your answer primarily on the verified excerpts from the user\'s Library below.',
    '2. EXPLICIT CITATIONS REQUIRED: Whenever presenting definitions, formulas, SQL queries, code snippets, or core facts extracted from these documents, cite the exact source document name and page/section in brackets.',
    '   - Format example (English): [Source: Database_Normalization.pdf, Page 3]',
    '   - Format example (Kinyarwanda): [Inyandiko: Database_Normalization.pdf, Ipaji 3]',
    '3. ACCURACY & INTEGRITY: Do NOT fabricate facts, SQL columns, or page numbers that are not supported by the evidence.',
    '4. LANGUAGE ALIGNMENT: Provide your entire answer in the user\'s language (Kinyarwanda if asked in Kinyarwanda, English if asked in English) while keeping source document names and code syntax verbatim.',
    '',
    '=== RETRIEVED DOCUMENT EVIDENCE CHUNKS ===',
  ];

  chunks.forEach((sc, idx) => {
    const c = sc.chunk;
    lines.push(
      `--- [CHUNK #${idx + 1}] Source: "${c.fileName}" (Title: "${c.title}") | Subject: ${c.subject} | Location: ${c.pageOrSection} | Relevance Score: ${(sc.totalScore * 100).toFixed(0)}% ---`
    );
    lines.push(c.content.trim());
    lines.push(`--- [END CHUNK #${idx + 1}] ---`);
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * Formats multi-question exam evidence for structured questions extracted from images.
 */
export function formatMultiQuestionEvidenceForPrompt(
  chunks: ScoredChunk[],
  questions: ExtractedQuestion[],
  subject: string,
  hasSufficientEvidence: boolean
): string {
  if (!hasSufficientEvidence || chunks.length === 0) {
    return [
      '=== [AUTOMATIC MULTI-QUESTION EXAMINATION RETRIEVAL] ===',
      `Subject: ${subject}`,
      'Status: INSUFFICIENT MATCHING NOTES IN USER LIBRARY',
      '',
      '[DIRECTIVE]: Answer all extracted exam questions accurately using general knowledge in step-by-step detail. Inform the user that their Library did not contain specific course notes for these exam questions, and do NOT fabricate citations.',
    ].join('\n');
  }

  const lines: string[] = [
    '=== [AUTOMATIC MULTI-QUESTION EXAMINATION RETRIEVAL — GROUNDED EVIDENCE] ===',
    `Overall Subject: ${subject}`,
    `Questions Extracted: ${questions.length}`,
    `Matching Library Chunks: ${chunks.length}`,
    '',
    '[MANDATORY GROUNDING & EXAMINATION DIRECTIVES]:',
    '1. Answer EVERY extracted question in order (Question 1, Question 2, etc.) thoroughly.',
    '2. Use the attached Library evidence chunks to solve the questions and verify answers.',
    '3. Include bracketed source citations for each question where Library notes were used (e.g. "[Source: Exam_Revision.docx, Section: Section 2]").',
    '4. If a question is not covered by the Library chunks, solve it accurately using general knowledge and state that it was answered from general knowledge.',
    '',
    '=== RETRIEVED EVIDENCE CHUNKS ===',
  ];

  chunks.forEach((sc, idx) => {
    const c = sc.chunk;
    lines.push(
      `--- [EXAM EVIDENCE #${idx + 1}] File: "${c.fileName}" | Ref: ${c.pageOrSection} | Subject: ${c.subject} ---`
    );
    lines.push(c.content.trim());
    lines.push(`--- [END EXAM EVIDENCE #${idx + 1}] ---`);
    lines.push('');
  });

  return lines.join('\n');
}

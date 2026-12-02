export interface AttachmentItem {
  data?: string;
  base64?: string;
  blob?: Blob;
  mimeType: string;
  name?: string;
  size?: string;
  textContent?: string;
}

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

export type QuestionType =
  | 'multiple_choice'
  | 'open_ended'
  | 'code'
  | 'calculation'
  | 'diagram'
  | 'fill_in_the_blank'
  | 'other';

export interface ExtractedQuestion {
  questionId: string;
  questionNumber: string;
  extractedText: string;
  subject: string;
  topic: string;
  questionType: QuestionType;
  options?: string[];
  codeBlocks?: string[];
  tables?: string[];
  diagrams?: string[];
  extractionConfidence: number;
  imageReference?: string;
  uncertaintyNotes?: string;
}

export interface ImageQuestionAnalysisResult {
  hasQuestions: boolean;
  overallSubject: string;
  overallTopics: string[];
  searchQueries: string[];
  questions: ExtractedQuestion[];
  rawTranscribedText?: string;
  qualityIssues?: string[];
  modelUsed?: string;
  error?: string;
}

export interface TextQuestionAnalysisResult {
  isAcademicOrTechnical: boolean;
  subject?: string;
  topics?: string[];
  searchQueries?: string[];
  extractedQuestions?: ExtractedQuestion[];
}

export interface QueryAnalysisResult {
  hasImageQuestions: boolean;
  isAcademicOrTechnical: boolean;
  primarySubject?: string;
  allSubjects: string[];
  topics: string[];
  searchQueries: string[];
  questions: ExtractedQuestion[];
  imageQualityIssues?: string[];
  rawTranscriptions?: string[];
}

const COMMON_GREETINGS_OR_CASUAL = [
  /^(?:bite|muraho|amakuru|mwaramutse|mwiriwe|hello|hi|hey|good\s+morning|good\s+afternoon|good\s+evening|uraho|yo|salut|bonjour)[\s!.,?]*$/i,
  /^(?:urakoze|wakoze|murakoze|mwakoze|thanks|thank\s+you|merci|asante)[\s!.,?]*$/i,
  /^(?:yego|oya|sawa|ok|okay|fine|cool|bye|urabeho)[\s!.,?]*$/i,
  /^(?:wowe\s+uri\s+nde|who\s+are\s+you|waremwe\s+nande|who\s+made\s+you|izina\s+ryawe|your\s+name)[\s!.,?]*$/i,
];

const DEVICE_ACTION_COMMANDS = [
  /^(?:hamagara|call|dial)\s+/i,
  /^(?:ohereza\s+ubutumwa|send\s+sms|send\s+message)\s+/i,
  /^(?:fungura\s+youtube|play.*on\s+youtube|curanga.*kuri\s+youtube)\s+/i,
  /^(?:fungura\s+lark\s+player|curanga.*lark\s+player|play.*lark\s+player)\s+/i,
  /^(?:fungura\s+audiomack|play.*audiomack|curanga.*audiomack)\s+/i,
  /^(?:set\s+equalizer|hindura\s+equalizer|bass\s+boost|equalizer)\s+/i,
];

export function isAcademicOrTechnicalQuery(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (trimmed.length < 4) return false;

  for (const rx of COMMON_GREETINGS_OR_CASUAL) {
    if (rx.test(trimmed)) return false;
  }
  for (const rx of DEVICE_ACTION_COMMANDS) {
    if (rx.test(trimmed)) return false;
  }

  const lower = trimmed.toLowerCase();
  const academicTerms = [
    // SQL & Database
    /\b(?:sql|database|rdbms|relational|primary\s+key|foreign\s+key|normalization|1nf|2nf|3nf|bcnf|join|select|insert|update|delete|create\s+table|schema|query|ddl|dml|dcl|transaction|acid)\b/i,
    // C# and Programming
    /\b(?:c#|\.net|class|object|inheritance|polymorphism|encapsulation|interface|abstract|async|await|linq|ienumerable|method|function|variable|pointer|algorithm|data\s+structure|array|stack|queue|tree|graph)\b/i,
    // Computer Organization
    /\b(?:computer\s+organization|architecture|cpu|alu|register|pipelining|cache|ram|rom|instruction\s+set|opcode|bus|memory\s+hierarchy|clock\s+cycle|microprocessor)\b/i,
    // GIS
    /\b(?:gis|geographic|spatial|cartography|map|projection|coordinate|datum|latitude|longitude|geojson|shapefile|shp|kml|raster|vector|layer|buffer|overlay|georeferenc)\b/i,
    // Mathematics
    /\b(?:calculus|derivative|integral|limit|matrix|matrices|determinant|eigen|differential|algebra|quadratic|polynomial|probability|statistics|mean|median|variance|deviation|hypothesis|theorem|formula|solve\s+for)\b/i,
    // Networking
    /\b(?:network|networking|tcp|udp|ip\s+address|subnet|subnetting|osi\s+model|packet|routing|router|switch|lan|wan|dns|dhcp|http|https|ethernet|firewall|protocol)\b/i,
    // English & Academic Exams
    /\b(?:grammar|comprehension|essay|paragraph|verb|tense|adjective|noun|synonym|antonym|exam|examination|question|assignment|homework|quiz|test|exercise|marks|marks\s+allocated|define|explain|discuss|distinguish\s+between)\b/i,
  ];

  return academicTerms.some((rx) => rx.test(lower));
}

export function classifyTextQuery(text: string): TextQuestionAnalysisResult {
  const isAcademic = isAcademicOrTechnicalQuery(text);
  if (!isAcademic) {
    return { isAcademicOrTechnical: false };
  }

  const lower = text.toLowerCase();
  let subject = 'General';
  const topics: string[] = [];
  const searchQueries: string[] = [];

  // SQL & Database
  if (/\b(?:sql|database|rdbms|normalization|primary\s+key|foreign\s+key|join|table)\b/i.test(lower)) {
    subject = lower.includes('normalization') || lower.includes('acid') || lower.includes('architecture')
      ? 'Database Management Systems'
      : 'SQL Database';

    if (lower.includes('normalization') || lower.includes('1nf') || lower.includes('2nf') || lower.includes('3nf')) {
      topics.push('Database Normalization');
      searchQueries.push('Database normalization normal forms 1NF 2NF 3NF');
    }
    if (lower.includes('primary key') || lower.includes('foreign key') || lower.includes('constraint')) {
      topics.push('Primary and Foreign Key Constraints');
      searchQueries.push('Primary key and foreign key relational constraints');
    }
    if (lower.includes('join') || lower.includes('select') || lower.includes('query')) {
      topics.push('SQL Queries and Joins');
      searchQueries.push('SQL query select inner outer joins');
    }
    if (topics.length === 0) {
      topics.push('Relational Database Concepts');
      searchQueries.push('Relational database concepts and operations');
    }
  }
  // C# and Programming
  else if (/\b(?:c#|\.net|inheritance|polymorphism|encapsulation|interface|linq|async|class)\b/i.test(lower)) {
    subject = 'C# Programming';
    if (lower.includes('inheritance') || lower.includes('polymorphism') || lower.includes('oop')) {
      topics.push('Object-Oriented Programming');
      searchQueries.push('C# object-oriented programming inheritance polymorphism');
    }
    if (lower.includes('interface') || lower.includes('abstract')) {
      topics.push('Interfaces and Abstract Classes');
      searchQueries.push('C# interfaces and abstract classes');
    }
    if (lower.includes('linq')) {
      topics.push('LINQ Queries');
      searchQueries.push('C# Language Integrated Query LINQ');
    }
    if (topics.length === 0) {
      topics.push('C# Fundamentals');
      searchQueries.push('C# programming language fundamentals and syntax');
    }
  }
  // Computer Organization
  else if (/\b(?:cpu|alu|pipelining|cache|register|instruction|architecture|memory\s+hierarchy)\b/i.test(lower)) {
    subject = 'Computer Organization';
    if (lower.includes('pipelining') || lower.includes('pipeline')) {
      topics.push('Instruction Pipelining');
      searchQueries.push('Computer organization instruction pipelining hazards');
    }
    if (lower.includes('cache') || lower.includes('memory')) {
      topics.push('Memory Hierarchy and Cache');
      searchQueries.push('Cache memory mapping hit miss hierarchy');
    }
    if (lower.includes('alu') || lower.includes('register')) {
      topics.push('Processor Architecture and Registers');
      searchQueries.push('CPU registers ALU instruction execution cycle');
    }
    if (topics.length === 0) {
      topics.push('Computer Architecture');
      searchQueries.push('Computer organization and architecture basics');
    }
  }
  // GIS
  else if (/\b(?:gis|spatial|cartography|map|projection|coordinate|shapefile|raster|vector)\b/i.test(lower)) {
    subject = 'GIS';
    if (lower.includes('projection') || lower.includes('coordinate')) {
      topics.push('Coordinate Reference Systems');
      searchQueries.push('GIS map projections coordinate reference systems');
    }
    if (lower.includes('raster') || lower.includes('vector')) {
      topics.push('Raster and Vector Spatial Data');
      searchQueries.push('GIS raster and vector spatial data models');
    }
    if (topics.length === 0) {
      topics.push('Geographic Information Systems');
      searchQueries.push('Geographic Information Systems spatial analysis');
    }
  }
  // Mathematics
  else if (/\b(?:calculus|derivative|integral|matrix|matrices|algebra|probability|statistics)\b/i.test(lower)) {
    subject = 'Mathematics';
    if (lower.includes('derivative') || lower.includes('integral') || lower.includes('calculus')) {
      topics.push('Calculus');
      searchQueries.push('Calculus derivatives and integrals problem solving');
    }
    if (lower.includes('matrix') || lower.includes('matrices') || lower.includes('determinant')) {
      topics.push('Linear Algebra');
      searchQueries.push('Linear algebra matrix operations determinants');
    }
    if (topics.length === 0) {
      topics.push('Mathematical Analysis');
      searchQueries.push('Applied mathematics formulas and solutions');
    }
  }
  // Networking
  else if (/\b(?:network|networking|tcp|ip|subnet|osi|routing|router|switch|protocol)\b/i.test(lower)) {
    subject = 'Networking';
    if (lower.includes('subnet') || lower.includes('ip address')) {
      topics.push('IP Addressing and Subnetting');
      searchQueries.push('IP addressing subnetting CIDR network masks');
    }
    if (lower.includes('osi') || lower.includes('tcp')) {
      topics.push('OSI Model and TCP/IP');
      searchQueries.push('OSI 7 layer model TCP IP protocols');
    }
    if (topics.length === 0) {
      topics.push('Computer Networks');
      searchQueries.push('Computer networking protocols architecture');
    }
  }
  // English
  else if (/\b(?:grammar|tense|passive|active|essay|reading|comprehension)\b/i.test(lower)) {
    subject = 'English';
    topics.push('English Grammar and Comprehension');
    searchQueries.push('English grammar rules sentence structure');
  }

  const cleanQuery = text
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  if (searchQueries.length === 0 && cleanQuery.length > 5) {
    searchQueries.push(cleanQuery);
  }

  const extractedQuestions: ExtractedQuestion[] = [
    {
      questionId: `q_text_${Date.now()}`,
      questionNumber: '1',
      extractedText: text.trim(),
      subject,
      topic: topics[0] || 'General Topic',
      questionType: 'open_ended',
      extractionConfidence: 0.95,
    },
  ];

  return {
    isAcademicOrTechnical: true,
    subject,
    topics,
    searchQueries,
    extractedQuestions,
  };
}

export async function analyzeImageQuestionsViaApi(params: {
  base64: string;
  mimeType: string;
  fileName?: string;
  userPrompt?: string;
}): Promise<ImageQuestionAnalysisResult> {
  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();
  const endpoint = resolveApiEndpoint('/api/library/analyze-image-questions');

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 40000) : undefined;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller?.signal,
      body: JSON.stringify({
        base64: params.base64,
        mimeType: params.mimeType,
        fileName: params.fileName,
        userPrompt: params.userPrompt,
        customApiKey,
        customApiKeys,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const rawQuestions = Array.isArray(data.questions) ? data.questions : [];
      const questions: ExtractedQuestion[] = rawQuestions.map((q: any, idx: number) => ({
        questionId: `q_img_${Date.now()}_${idx + 1}`,
        questionNumber: String(q.questionNumber || `${idx + 1}`),
        extractedText: String(q.extractedText || '').trim(),
        subject: String(q.subject || data.overallSubject || 'General'),
        topic: String(q.topic || 'General Topic'),
        questionType: (q.questionType || 'open_ended') as QuestionType,
        options: Array.isArray(q.options) ? q.options.map(String) : undefined,
        codeBlocks: Array.isArray(q.codeBlocks) ? q.codeBlocks.map(String) : undefined,
        tables: Array.isArray(q.tables) ? q.tables.map(String) : undefined,
        diagrams: Array.isArray(q.diagrams) ? q.diagrams.map(String) : undefined,
        extractionConfidence: typeof q.extractionConfidence === 'number' ? q.extractionConfidence : 0.9,
        imageReference: params.fileName || 'Uploaded_Image',
        uncertaintyNotes: typeof q.uncertaintyNotes === 'string' && q.uncertaintyNotes ? q.uncertaintyNotes : undefined,
      }));

      return {
        hasQuestions: Boolean(data.hasQuestions || questions.length > 0),
        overallSubject: String(data.overallSubject || 'General'),
        overallTopics: Array.isArray(data.overallTopics) ? data.overallTopics.map(String) : [],
        searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries.map(String) : [],
        questions,
        rawTranscribedText: typeof data.rawTranscribedText === 'string' ? data.rawTranscribedText : undefined,
        qualityIssues: Array.isArray(data.qualityIssues) ? data.qualityIssues.map(String) : undefined,
        modelUsed: data.modelUsed,
      };
    }

    const errData = await res.json().catch(() => ({}));
    return {
      hasQuestions: false,
      overallSubject: 'General',
      overallTopics: [],
      searchQueries: [],
      questions: [],
      error: errData.error || `Server responded with ${res.status}`,
    };
  } catch (err: any) {
    return {
      hasQuestions: false,
      overallSubject: 'General',
      overallTopics: [],
      searchQueries: [],
      questions: [],
      error: err instanceof Error ? err.message : 'Question recognition request failed.',
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function analyzeQueryAndAttachments(params: {
  text: string;
  attachments?: AttachmentItem[];
}): Promise<QueryAnalysisResult> {
  const { text, attachments = [] } = params;

  const imageAttachments = attachments.filter((att) => {
    const mime = att.mimeType || '';
    return mime.startsWith('image/') && Boolean(att.base64);
  });

  const allQuestions: ExtractedQuestion[] = [];
  const allSubjects = new Set<string>();
  const allTopics = new Set<string>();
  const searchQueries = new Set<string>();
  const qualityIssues = new Set<string>();
  const rawTranscriptions: string[] = [];

  let hasImageQuestions = false;

  // 1. Analyze any image attachments
  for (const imgAtt of imageAttachments) {
    if (!imgAtt.base64) continue;
    const imgRes = await analyzeImageQuestionsViaApi({
      base64: imgAtt.base64,
      mimeType: imgAtt.mimeType || 'image/jpeg',
      fileName: imgAtt.name,
      userPrompt: text,
    });

    if (imgRes.hasQuestions && imgRes.questions.length > 0) {
      hasImageQuestions = true;
      for (const q of imgRes.questions) {
        allQuestions.push(q);
        if (q.subject && q.subject !== 'General') allSubjects.add(q.subject);
        if (q.topic) allTopics.add(q.topic);
      }
      if (imgRes.overallSubject && imgRes.overallSubject !== 'General') {
        allSubjects.add(imgRes.overallSubject);
      }
      for (const t of imgRes.overallTopics) allTopics.add(t);
      for (const sq of imgRes.searchQueries) searchQueries.add(sq);
      if (imgRes.qualityIssues) {
        for (const qi of imgRes.qualityIssues) qualityIssues.add(qi);
      }
      if (imgRes.rawTranscribedText) {
        rawTranscriptions.push(imgRes.rawTranscribedText);
      }
    }
  }

  // 2. Analyze user text query
  const textAnalysis = classifyTextQuery(text);
  if (textAnalysis.isAcademicOrTechnical) {
    if (textAnalysis.subject && textAnalysis.subject !== 'General') {
      allSubjects.add(textAnalysis.subject);
    }
    if (textAnalysis.topics) {
      for (const t of textAnalysis.topics) allTopics.add(t);
    }
    if (textAnalysis.searchQueries) {
      for (const sq of textAnalysis.searchQueries) searchQueries.add(sq);
    }
    // If no questions were found in images, adopt text question
    if (allQuestions.length === 0 && textAnalysis.extractedQuestions) {
      allQuestions.push(...textAnalysis.extractedQuestions);
    }
  }

  const primarySubject = Array.from(allSubjects)[0] || (hasImageQuestions || textAnalysis.isAcademicOrTechnical ? 'General' : undefined);

  return {
    hasImageQuestions,
    isAcademicOrTechnical: hasImageQuestions || textAnalysis.isAcademicOrTechnical,
    primarySubject,
    allSubjects: Array.from(allSubjects),
    topics: Array.from(allTopics),
    searchQueries: Array.from(searchQueries),
    questions: allQuestions,
    imageQualityIssues: qualityIssues.size > 0 ? Array.from(qualityIssues) : undefined,
    rawTranscriptions: rawTranscriptions.length > 0 ? rawTranscriptions : undefined,
  };
}

export function formatQuestionAnalysisContext(analysis: QueryAnalysisResult): string {
  if (!analysis.isAcademicOrTechnical && !analysis.hasImageQuestions) {
    return '';
  }

  const lines: string[] = [
    '=== [AUTOMATIC QUESTION & PROBLEM RECOGNITION] ===',
    `Primary Subject: ${analysis.primarySubject || 'General Academic'}`,
    analysis.allSubjects.length > 1 ? `All Detected Subjects: ${analysis.allSubjects.join(', ')}` : '',
    analysis.topics.length > 0 ? `Identified Topics: ${analysis.topics.join(', ')}` : '',
    analysis.searchQueries.length > 0 ? `Target Retrieval Search Queries: ${analysis.searchQueries.map((q) => `"${q}"`).join(', ')}` : '',
    analysis.imageQualityIssues && analysis.imageQualityIssues.length > 0
      ? `Image Quality Notes: ${analysis.imageQualityIssues.join(', ')}`
      : '',
    '',
  ].filter(Boolean);

  if (analysis.questions.length > 0) {
    lines.push(`Extracted Questions / Problems (${analysis.questions.length}):`);
    analysis.questions.forEach((q, idx) => {
      lines.push(
        `--- Question ${q.questionNumber || idx + 1} [Subject: ${q.subject} | Topic: ${q.topic} | Type: ${q.questionType}] ---`
      );
      lines.push(q.extractedText);
      if (q.options && q.options.length > 0) {
        lines.push('Options:');
        q.options.forEach((opt) => lines.push(`  ${opt}`));
      }
      if (q.codeBlocks && q.codeBlocks.length > 0) {
        lines.push('Code / SQL Snippets:');
        q.codeBlocks.forEach((code) => lines.push(code));
      }
      if (q.tables && q.tables.length > 0) {
        lines.push('Tables:');
        q.tables.forEach((tbl) => lines.push(tbl));
      }
      if (q.diagrams && q.diagrams.length > 0) {
        lines.push('Diagrams / Figures:');
        q.diagrams.forEach((d) => lines.push(`  [Figure]: ${d}`));
      }
      if (q.uncertaintyNotes) {
        lines.push(`Uncertainty Note: ${q.uncertaintyNotes}`);
      }
      lines.push('');
    });
  }

  return lines.join('\n');
}

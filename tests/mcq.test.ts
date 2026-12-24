import assert from 'node:assert/strict';
import {
  assistantOfferedQuiz,
  buildExplainAnswerPrompt,
  buildFurtherExplanationsPrompt,
  buildRestartQuiz,
  buildRetryWrongQuiz,
  computeMcqScoreSummary,
  containsMultipleChoiceOptions,
  detectMcqIntent,
  evaluateMcqSelection,
  loadMcqQuizFromStorage,
  parsePastedMcqQuestion,
  saveMcqQuizToStorage,
  submitMcqAnswer,
  validateAndNormalizeMcqQuiz,
} from '../src/services/mcqService';
import { isImageGenerationRequest } from '../src/services/geminiService';
import { classifyAppMessageIntent } from '../src/services/intentRouter';
import { classifyDocumentIntent } from '../src/services/documents/documentIntentService';
import type { McqQuizSession } from '../src/types/mcq';

// Provide minimal localStorage polyfill for Node test execution
const memoryStore = new Map<string, string>();
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    localStorage: {
      getItem: (k: string) => memoryStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memoryStore.set(k, v);
      },
      removeItem: (k: string) => {
        memoryStore.delete(k);
      },
    },
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

// 1. Intent Detection — Positive Cases
test('5 HTML MCQs request', () => {
  const r = detectMcqIntent({ message: 'Give me 5 multiple-choice questions about HTML.', hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.action, 'new_quiz');
  assert.equal(r.questionCount, 5);
  assert.equal(r.language, 'en');
  assert.match(r.topic || '', /html/i);
});

test('Python quiz in Kinyarwanda', () => {
  const r = detectMcqIntent({ message: 'Mpa ibibazo 8 bya MCQ kuri Python mu Kinyarwanda', hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.action, 'new_quiz');
  assert.equal(r.questionCount, 8);
  assert.equal(r.language, 'rw');
  assert.match(r.topic || '', /python/i);
});

test('Quiz on uploaded PDF document', () => {
  const r = detectMcqIntent({
    message: 'Quiz me on this document.',
    hasActiveQuiz: false,
    hasAttachments: true,
  });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.action, 'new_quiz');
  assert.equal(r.questionCount, 5);
  assert.equal(r.usesDocumentOrContext, true);
});

test('10 MCQs about computer networks', () => {
  const r = detectMcqIntent({ message: 'Prepare 10 MCQs about computer networks.', hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.questionCount, 10);
  assert.match(r.topic || '', /computer networks/i);
});

test('Ask me questions based on what you just taught me', () => {
  const r = detectMcqIntent({ message: 'Ask me questions based on what you just taught me.', hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.usesDocumentOrContext, true);
});

test('IT examination & default count of 5', () => {
  const r = detectMcqIntent({ message: 'Give me an IT examination.', hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.questionCount, 5);
});

test('Let us practice Python', () => {
  const r = detectMcqIntent({ message: "Let's practice Python.", hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.match(r.topic || '', /python/i);
});

test('One by one mode request', () => {
  const r = detectMcqIntent({ message: 'Ask me questions one by one about SQL.', hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.mode, 'one_by_one');
});

test('French QCM request', () => {
  const r = detectMcqIntent({ message: 'Prépare 6 QCM sur les bases de données en français', hasActiveQuiz: false });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.language, 'fr');
  assert.equal(r.questionCount, 6);
});

test('Accepting AI quiz suggestion', () => {
  assert.equal(assistantOfferedQuiz('Would you like a short quiz to test your understanding?'), true);
  const r = detectMcqIntent({
    message: 'Yes, please!',
    hasActiveQuiz: false,
    previousAssistantMessage: 'Would you like a short quiz to test your understanding?',
  });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.action, 'new_quiz');
});

test('Accepting AI quiz suggestion in Kinyarwanda', () => {
  const r = detectMcqIntent({
    message: 'Yego',
    hasActiveQuiz: false,
    previousAssistantMessage: 'Urashaka ko tugira quiz ngufi yo gusuzuma niba wasobanukiwe?',
  });
  assert.equal(r.isMcqRequest, true);
  assert.equal(r.language, 'rw');
});

// 2. Normal conversation MUST NOT trigger MCQ mode
test('Normal conversations do NOT activate MCQ mode', () => {
  const normals = [
    'Hi, how are you?',
    'What is HTML?',
    'Explain SQL joins in detail.',
    'Write a Python function to reverse a string.',
    'What is a quiz?',
    'Create a PDF report about AI.',
    'Nyisuzumire EURUSD H1 uvuye kuri MT5',
    'Tell me the latest tech news today.',
  ];
  for (const msg of normals) {
    const r = detectMcqIntent({ message: msg, hasActiveQuiz: false });
    assert.equal(r.isMcqRequest, false, `Expected false for: "${msg}"`);
  }
});

// 3. Validation, Deduplication & Malformed Handling
const sampleValidPayload = {
  title: 'HTML Basics Quiz',
  topic: 'HTML',
  language: 'en',
  difficulty: 'beginner',
  questions: [
    {
      question: 'Which HTML tag creates a hyperlink?',
      options: [
        { id: 'A', text: '<link>' },
        { id: 'B', text: '<a>' },
        { id: 'C', text: '<href>' },
        { id: 'D', text: '<url>' },
      ],
      correctOptionIds: ['B'],
      explanation: 'The <a> (anchor) element creates hyperlinks using the href attribute.',
      wrongOptionExplanations: {
        A: '<link> links external resources like stylesheets.',
        C: '<href> is not a valid HTML tag; href is an attribute.',
        D: '<url> is not a standard HTML element.',
      },
      topic: 'HTML Links',
      difficulty: 'beginner',
    },
    // Duplicate question should be filtered out
    {
      question: 'Which HTML tag creates a hyperlink?',
      options: [
        { id: 'A', text: '<link>' },
        { id: 'B', text: '<a>' },
        { id: 'C', text: '<href>' },
        { id: 'D', text: '<url>' },
      ],
      correctOptionIds: ['B'],
      explanation: 'Duplicate.',
      topic: 'HTML Links',
      difficulty: 'beginner',
    },
    {
      question: 'Which HTML element defines the largest heading?',
      options: [
        { id: 'A', text: '<heading>' },
        { id: 'B', text: '<h6>' },
        { id: 'C', text: '<h1>' },
        { id: 'D', text: '<head>' },
      ],
      correctOptionIds: ['C'],
      explanation: '<h1> defines the highest-level heading in HTML.',
      topic: 'HTML Headings',
      difficulty: 'beginner',
    },
  ],
};

let validatedQuiz!: McqQuizSession;
test('Validates JSON, enforces 4 options, removes duplicate questions', () => {
  validatedQuiz = validateAndNormalizeMcqQuiz(JSON.stringify(sampleValidPayload), {
    language: 'en',
    difficulty: 'beginner',
    topic: 'HTML',
  });
  assert.equal(validatedQuiz.questions.length, 2);
  assert.equal(validatedQuiz.questions[0].options.length, 4);
  assert.deepEqual(validatedQuiz.questions[0].correctOptionIds, ['B']);
});

test('Rejects malformed JSON gracefully', () => {
  assert.throws(() => validateAndNormalizeMcqQuiz('Here are some plain text questions without JSON'));
  assert.throws(() => validateAndNormalizeMcqQuiz(JSON.stringify({ questions: [] })));
  assert.throws(() =>
    validateAndNormalizeMcqQuiz({
      questions: [{ question: 'Missing options?', options: ['A', 'B'], correctOptionIds: ['A'], explanation: 'x' }],
    })
  );
});

// 4. Answer evaluation, scoring, weak topics, retry wrong, restart & persistence
test('Evaluates correct and incorrect answers accurately & computes weak topics', () => {
  const q1 = validatedQuiz.questions[0];
  const q2 = validatedQuiz.questions[1];

  assert.equal(evaluateMcqSelection(q1, ['B']), true);
  assert.equal(evaluateMcqSelection(q1, ['A']), false);
  assert.equal(evaluateMcqSelection(q2, ['C']), true);

  const answered: McqQuizSession = {
    ...validatedQuiz,
    answers: {
      [q1.id]: { selectedOptionIds: ['B'], isCorrect: true, submittedAt: 1000 },
      [q2.id]: { selectedOptionIds: ['B'], isCorrect: false, submittedAt: 2000 },
    },
    completed: true,
  };

  const summary = computeMcqScoreSummary(answered);
  assert.equal(summary.total, 2);
  assert.equal(summary.correct, 1);
  assert.equal(summary.incorrect, 1);
  assert.equal(summary.unanswered, 0);
  assert.equal(summary.percentage, 50);
  assert.deepEqual(summary.weakTopics, [{ topic: 'HTML Headings', missed: 1 }]);

  const retryWrong = buildRetryWrongQuiz(answered);
  assert.ok(retryWrong);
  assert.equal(retryWrong!.questions.length, 1);
  assert.equal(retryWrong!.questions[0].topic, 'HTML Headings');
  assert.deepEqual(retryWrong!.answers, {});

  const restarted = buildRestartQuiz(answered);
  assert.equal(restarted.attemptNumber, 2);
  assert.deepEqual(restarted.answers, {});
  assert.equal(restarted.completed, false);

  const explainPrompt = buildExplainAnswerPrompt(answered);
  assert.match(explainPrompt, /largest heading/i);

  const furtherPrompt = buildFurtherExplanationsPrompt(answered);
  assert.match(furtherPrompt, /1\/2 \(50%\)/);

  // Follow-up intents with active quiz
  const moreR = detectMcqIntent({ message: 'Give me another question', hasActiveQuiz: true, activeQuiz: answered });
  assert.equal(moreR.action, 'more_questions');
  assert.equal(moreR.questionCount, 1);

  const twentyMoreR = detectMcqIntent({ message: 'Give me 20 more', hasActiveQuiz: true, activeQuiz: answered });
  assert.equal(twentyMoreR.action, 'more_questions');
  assert.equal(twentyMoreR.questionCount, 20);

  const harderR = detectMcqIntent({ message: 'Make it harder', hasActiveQuiz: true, activeQuiz: answered });
  assert.equal(harderR.action, 'harder');
  assert.equal(harderR.difficulty, 'intermediate');

  const retryWrongR = detectMcqIntent({
    message: 'Repeat the questions I got wrong',
    hasActiveQuiz: true,
    activeQuiz: answered,
  });
  assert.equal(retryWrongR.action, 'retry_wrong');

  const explainR = detectMcqIntent({
    message: 'Explain that answer',
    hasActiveQuiz: true,
    activeQuiz: answered,
  });
  assert.equal(explainR.action, 'explain_last');

  // localStorage round-trip
  saveMcqQuizToStorage('msg_test_1', answered);
  const loaded = loadMcqQuizFromStorage('msg_test_1');
  assert.ok(loaded);
  assert.equal(loaded!.title, answered.title);
  assert.equal(Object.keys(loaded!.answers).length, 2);
});

test('Multi-correct answers respected only when allowMultiple is true', () => {
  const payload = {
    questions: [
      {
        question: 'Select the two semantic HTML tags.',
        options: ['<article>', '<div>', '<section>', '<span>'],
        correctOptionIds: ['A', 'C'],
        explanation: 'article and section convey semantic meaning.',
        topic: 'Semantic HTML',
      },
    ],
  };
  const single = validateAndNormalizeMcqQuiz(payload, { allowMultiple: false });
  assert.deepEqual(single.questions[0].correctOptionIds, ['A']);

  const multi = validateAndNormalizeMcqQuiz(payload, { allowMultiple: true });
  assert.deepEqual(multi.questions[0].correctOptionIds, ['A', 'C']);
  assert.equal(evaluateMcqSelection(multi.questions[0], ['A', 'C']), true);
  assert.equal(evaluateMcqSelection(multi.questions[0], ['A']), false);
});

// 5. Required Bug-Fix Regression Tests (TEST 1 – TEST 6)
test('TEST 1: Pasted A/B/C/D question mentioning "images" routes to interactive quiz, NEVER image gen', () => {
  const prompt = [
    'What is the main function of an operating system?',
    'A. To create websites',
    'B. To manage computer hardware and software',
    'C. To design images',
    'D. To browse the internet',
  ].join('\n');

  assert.equal(containsMultipleChoiceOptions(prompt), true);
  assert.equal(isImageGenerationRequest(prompt), false);

  const parsed = parsePastedMcqQuestion(prompt);
  assert.ok(parsed);
  assert.equal(parsed!.question, 'What is the main function of an operating system?');
  assert.deepEqual(parsed!.options, [
    { id: 'A', text: 'To create websites' },
    { id: 'B', text: 'To manage computer hardware and software' },
    { id: 'C', text: 'To design images' },
    { id: 'D', text: 'To browse the internet' },
  ]);

  const routed = classifyAppMessageIntent({ message: prompt, hasActiveQuiz: false });
  assert.equal(routed.primaryIntent, 'QUIZ_GENERATION');
  assert.equal(routed.alsoGenerateImage, false);
  assert.equal(routed.mcqIntent.action, 'evaluate_pasted_question');
  assert.equal(routed.mcqIntent.pastedQuestion?.options[1].text, 'To manage computer hardware and software');
});

test('TEST 2: SQL 5 MCQs one-by-one routes to QUIZ_GENERATION in one_by_one mode', () => {
  const prompt = 'Ask me 5 multiple-choice questions about SQL databases, one by one.';
  assert.equal(isImageGenerationRequest(prompt), false);
  const routed = classifyAppMessageIntent({ message: prompt, hasActiveQuiz: false });
  assert.equal(routed.primaryIntent, 'QUIZ_GENERATION');
  assert.equal(routed.alsoGenerateImage, false);
  assert.equal(routed.mcqIntent.action, 'new_quiz');
  assert.equal(routed.mcqIntent.questionCount, 5);
  assert.equal(routed.mcqIntent.mode, 'one_by_one');
  assert.match(routed.mcqIntent.topic || '', /sql/i);
});

test('TEST 3: Difficult MCQ test about computer networks routes to advanced QUIZ_GENERATION', () => {
  const prompt = 'Give me a difficult multiple-choice test about computer networks.';
  assert.equal(isImageGenerationRequest(prompt), false);
  const routed = classifyAppMessageIntent({ message: prompt, hasActiveQuiz: false });
  assert.equal(routed.primaryIntent, 'QUIZ_GENERATION');
  assert.equal(routed.alsoGenerateImage, false);
  assert.equal(routed.mcqIntent.action, 'new_quiz');
  assert.equal(routed.mcqIntent.difficulty, 'advanced');
  assert.match(routed.mcqIntent.topic || '', /computer networks/i);
});

test('TEST 4: Explicit image request routes to IMAGE_GENERATION', () => {
  const prompt = 'Generate an image of a modern computer network topology.';
  assert.equal(isImageGenerationRequest(prompt), true);
  const routed = classifyAppMessageIntent({ message: prompt, hasActiveQuiz: false });
  assert.equal(routed.primaryIntent, 'IMAGE_GENERATION');
  assert.equal(routed.mcqIntent.isMcqRequest, false);
});

test('TEST 5: Normal explanation prompt routes to NORMAL_CHAT', () => {
  const prompt = 'Explain what an operating system is.';
  assert.equal(isImageGenerationRequest(prompt), false);
  const routed = classifyAppMessageIntent({ message: prompt, hasActiveQuiz: false });
  assert.equal(routed.primaryIntent, 'NORMAL_CHAT');
  assert.equal(routed.mcqIntent.isMcqRequest, false);
});

test('TEST 6: PDF export of 10 MCQs routes to DOCUMENT_GENERATION, never quiz or image gen', () => {
  const prompt = 'Create a PDF containing 10 multiple-choice questions about HTML and CSS, including an answer key.';
  const docResult = classifyDocumentIntent({ message: prompt, attachments: [] });
  assert.equal(docResult.shouldGenerateFile, true);
  assert.equal(docResult.intent, 'CREATE_DOCUMENT');

  assert.equal(isImageGenerationRequest(prompt), false);
  const mcqResult = detectMcqIntent({ message: prompt, hasActiveQuiz: false });
  assert.equal(mcqResult.isMcqRequest, false);

  const routed = classifyAppMessageIntent({
    message: prompt,
    shouldGenerateDocumentFile: docResult.shouldGenerateFile,
    hasActiveQuiz: false,
  });
  assert.equal(routed.primaryIntent, 'DOCUMENT_GENERATION');
  assert.equal(routed.alsoGenerateImage, false);

  // Safeguard also works even if document intent classifier timed out (shouldGenerateDocumentFile: false)
  const fallbackRouted = classifyAppMessageIntent({
    message: prompt,
    shouldGenerateDocumentFile: false,
    hasActiveQuiz: false,
  });
  assert.equal(fallbackRouted.primaryIntent, 'DOCUMENT_GENERATION');
});

test('Explanatory questions about images do NOT trigger image generation', () => {
  const prompts = [
    'What is an image tag in HTML?',
    'Explain image compression algorithms.',
    'How do vector images differ from raster images?',
  ];
  for (const p of prompts) {
    assert.equal(isImageGenerationRequest(p), false, `False positive image gen for: ${p}`);
    const r = classifyAppMessageIntent({ message: p, hasActiveQuiz: false });
    assert.equal(r.primaryIntent, 'NORMAL_CHAT', `Expected NORMAL_CHAT for: ${p}`);
  }
});

test('Combined quiz + explicit image command keeps both tasks separate', () => {
  const prompt = 'Give me 5 MCQs about computer networks and generate an image of a router.';
  const routed = classifyAppMessageIntent({ message: prompt, hasActiveQuiz: false });
  assert.equal(routed.primaryIntent, 'QUIZ_GENERATION');
  assert.equal(routed.alsoGenerateImage, true);
  assert.match(routed.imagePrompt || '', /router/i);
});

test('Additional natural-language quiz and follow-up phrasings work', () => {
  assert.equal(
    detectMcqIntent({ message: 'Let me practice English grammar.', hasActiveQuiz: false }).isMcqRequest,
    true
  );
  assert.equal(
    detectMcqIntent({ message: 'Give me questions based on this topic.', hasActiveQuiz: false }).isMcqRequest,
    true
  );
  const cont = detectMcqIntent({
    message: 'Continue with another question.',
    hasActiveQuiz: true,
    activeQuiz: validatedQuiz,
  });
  assert.equal(cont.isMcqRequest, true);
  assert.equal(cont.action, 'more_questions');
  assert.equal(cont.questionCount, 1);

  const harderNext = detectMcqIntent({
    message: 'Make the next question harder.',
    hasActiveQuiz: true,
    activeQuiz: validatedQuiz,
  });
  assert.equal(harderNext.isMcqRequest, true);
  assert.equal(harderNext.action, 'harder');
  assert.equal(harderNext.questionCount, 1);
  assert.equal(harderNext.mode, 'one_by_one');
});

test('submitMcqAnswer is idempotent and prevents double-scoring', () => {
  const q1 = validatedQuiz.questions[0];
  const fresh: McqQuizSession = { ...validatedQuiz, answers: {}, completed: false };

  const afterFirst = submitMcqAnswer(fresh, q1.id, ['B'], 1000);
  assert.notEqual(afterFirst, fresh);
  assert.equal(afterFirst.answers[q1.id].isCorrect, true);
  assert.equal(afterFirst.answers[q1.id].submittedAt, 1000);

  // Attempting to resubmit a wrong option on the same question MUST be ignored
  const afterSecond = submitMcqAnswer(afterFirst, q1.id, ['A'], 2000);
  assert.equal(afterSecond, afterFirst);
  assert.equal(afterSecond.answers[q1.id].isCorrect, true);
  assert.deepEqual(afterSecond.answers[q1.id].selectedOptionIds, ['B']);
  assert.equal(afterSecond.answers[q1.id].submittedAt, 1000);

  const summary = computeMcqScoreSummary(afterSecond);
  assert.equal(summary.answered, 1);
  assert.equal(summary.correct, 1);
  assert.equal(summary.incorrect, 0);
});

console.log(`\nALL ${passed} MCQ TESTS PASSED!`);

import type {
  DocumentLengthPreference,
  DocumentOutputFormat,
  DocumentTemplateId,
} from './documentTypes';

export type DocumentFontPairing =
  | 'sans'
  | 'serif'
  | 'editorial_serif'
  | 'technical'
  | 'minimal_sans'
  | 'classic_serif';

export type DocumentHeaderStyle =
  | 'none'
  | 'thin_rule'
  | 'double_rule'
  | 'split_meta'
  | 'accent_tab'
  | 'subtle_band'
  | 'running_caps';

export type DocumentFooterStyle =
  | 'simple_right'
  | 'center_numbered'
  | 'split_rule'
  | 'minimal_dot'
  | 'formal_double';

export type DocumentCoverStyle =
  | 'none'
  | 'academic_title'
  | 'executive_split'
  | 'minimal_typographic'
  | 'institutional_framed'
  | 'technical_grid'
  | 'corporate_left_bar'
  | 'financial_summary'
  | 'presentation';

export type DocumentHeadingStyle =
  | 'underline_accent'
  | 'numbered_classic'
  | 'left_bar'
  | 'uppercase_tracked'
  | 'subtle_band'
  | 'bold_clean'
  | 'double_rule';

export type DocumentTableStyle =
  | 'grid_clean'
  | 'horizontal_rules'
  | 'striped_minimal'
  | 'financial_lined'
  | 'header_tinted';

export type DocumentBulletStyle = 'disc' | 'dash' | 'square' | 'diamond';

export interface DocumentMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DocumentDesignTemplate {
  id: DocumentTemplateId;
  name: string;
  description: string;
  primaryColor: string; // Hex without '#'
  accentColor: string; // Hex without '#'
  darkTextColor: string;
  mutedTextColor: string;
  softBgColor: string;
  borderColor: string;
  fontPairing: DocumentFontPairing;
  headerStyle: DocumentHeaderStyle;
  footerStyle: DocumentFooterStyle;
  coverStyle: DocumentCoverStyle;
  headingStyle: DocumentHeadingStyle;
  tableStyle: DocumentTableStyle;
  bulletStyle: DocumentBulletStyle;
  showRunningHeaderOnFirstPage: boolean;
  autoNumberSections: boolean;
  marginPt: number; // Legacy fallback margin
  margins: DocumentMargins;
  fontSizeBody: number;
  fontSizeH1: number;
  fontSizeH2: number;
  fontSizeH3: number;
  lineSpacing: number;
  paragraphSpacingPt: number;
  sectionSpacingPt: number;
  defaultCoverPage: boolean;
  defaultToc: boolean;
  coverMinSections: number;
  coverMinWords: number;
  tocMinSections: number;
  tocMinWords: number;
  preferredFormats: DocumentOutputFormat[];
  docxFontFamily: string;
}

export const DOCUMENT_TEMPLATES: Record<DocumentTemplateId, DocumentDesignTemplate> = {
  // 1. Academic & University Assignment
  academic_assignment: {
    id: 'academic_assignment',
    name: 'Academic Assignment',
    description: 'Traditional serif university coursework layout with structured title page and numbered headings.',
    primaryColor: '1D3557',
    accentColor: '457B9D',
    darkTextColor: '1A1F26',
    mutedTextColor: '4E5D6C',
    softBgColor: 'F4F6F9',
    borderColor: 'CBD5E1',
    fontPairing: 'classic_serif',
    headerStyle: 'running_caps',
    footerStyle: 'center_numbered',
    coverStyle: 'academic_title',
    headingStyle: 'numbered_classic',
    tableStyle: 'horizontal_rules',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 58,
    margins: { top: 56, right: 58, bottom: 54, left: 58 },
    fontSizeBody: 10.6,
    fontSizeH1: 15.5,
    fontSizeH2: 12.8,
    fontSizeH3: 11,
    lineSpacing: 1.42,
    paragraphSpacingPt: 6.5,
    sectionSpacingPt: 13,
    defaultCoverPage: true,
    defaultToc: false,
    coverMinSections: 4,
    coverMinWords: 500,
    tocMinSections: 6,
    tocMinWords: 1100,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Georgia',
  },

  // Legacy alias preserved for backwards compatibility
  academic_report: {
    id: 'academic_report',
    name: 'Academic Report',
    description: 'Formal navy & slate academic report with classic serif typography and structured sections.',
    primaryColor: '1B365D',
    accentColor: '3B6EA5',
    darkTextColor: '1A202C',
    mutedTextColor: '4A5568',
    softBgColor: 'F3F6FA',
    borderColor: 'CBD5E0',
    fontPairing: 'classic_serif',
    headerStyle: 'thin_rule',
    footerStyle: 'center_numbered',
    coverStyle: 'academic_title',
    headingStyle: 'numbered_classic',
    tableStyle: 'horizontal_rules',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 56,
    margins: { top: 54, right: 56, bottom: 52, left: 56 },
    fontSizeBody: 10.5,
    fontSizeH1: 15.5,
    fontSizeH2: 12.5,
    fontSizeH3: 11,
    lineSpacing: 1.4,
    paragraphSpacingPt: 6.5,
    sectionSpacingPt: 12,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 4,
    coverMinWords: 550,
    tocMinSections: 5,
    tocMinWords: 800,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Georgia',
  },

  // 2. Professional Business Report (neutral charcoal & slate blue — NOT green!)
  business_report: {
    id: 'business_report',
    name: 'Business Report',
    description: 'Crisp executive charcoal & slate-blue report with clean KPI tables and subtle left-bar callouts.',
    primaryColor: '1E293B',
    accentColor: '2B5F8C',
    darkTextColor: '1E242B',
    mutedTextColor: '5A6675',
    softBgColor: 'F4F6F8',
    borderColor: 'D2DAE2',
    fontPairing: 'sans',
    headerStyle: 'split_meta',
    footerStyle: 'split_rule',
    coverStyle: 'executive_split',
    headingStyle: 'left_bar',
    tableStyle: 'striped_minimal',
    bulletStyle: 'square',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 48,
    margins: { top: 52, right: 48, bottom: 50, left: 48 },
    fontSizeBody: 9.9,
    fontSizeH1: 15.5,
    fontSizeH2: 12.4,
    fontSizeH3: 10.6,
    lineSpacing: 1.38,
    paragraphSpacingPt: 6,
    sectionSpacingPt: 13,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 4,
    coverMinWords: 600,
    tocMinSections: 5,
    tocMinWords: 850,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Calibri',
  },

  // 3. Research Paper
  research_paper: {
    id: 'research_paper',
    name: 'Research Paper',
    description: 'Scholarly monochrome serif journal format with formal title block, abstract framing, and citations.',
    primaryColor: '18181B',
    accentColor: '3F3F46',
    darkTextColor: '111827',
    mutedTextColor: '52525B',
    softBgColor: 'F7F7F8',
    borderColor: 'D4D4D8',
    fontPairing: 'editorial_serif',
    headerStyle: 'running_caps',
    footerStyle: 'center_numbered',
    coverStyle: 'academic_title',
    headingStyle: 'uppercase_tracked',
    tableStyle: 'horizontal_rules',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 60,
    margins: { top: 56, right: 60, bottom: 54, left: 60 },
    fontSizeBody: 10.2,
    fontSizeH1: 13.5,
    fontSizeH2: 11.8,
    fontSizeH3: 10.6,
    lineSpacing: 1.44,
    paragraphSpacingPt: 6.5,
    sectionSpacingPt: 12,
    defaultCoverPage: false,
    defaultToc: false,
    coverMinSections: 6,
    coverMinWords: 1200,
    tocMinSections: 7,
    tocMinWords: 1600,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Times New Roman',
  },

  // 4. Technical Documentation
  technical_documentation: {
    id: 'technical_documentation',
    name: 'Technical Documentation',
    description: 'Engineering specification layout with crisp sans headings, monospace accents, and compact tables.',
    primaryColor: '0F172A',
    accentColor: '2563EB',
    darkTextColor: '1E293B',
    mutedTextColor: '475569',
    softBgColor: 'F1F5F9',
    borderColor: 'CBD5E1',
    fontPairing: 'technical',
    headerStyle: 'accent_tab',
    footerStyle: 'split_rule',
    coverStyle: 'technical_grid',
    headingStyle: 'subtle_band',
    tableStyle: 'grid_clean',
    bulletStyle: 'dash',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 46,
    margins: { top: 50, right: 46, bottom: 48, left: 46 },
    fontSizeBody: 9.6,
    fontSizeH1: 14.5,
    fontSizeH2: 11.8,
    fontSizeH3: 10.3,
    lineSpacing: 1.36,
    paragraphSpacingPt: 5.5,
    sectionSpacingPt: 11.5,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 5,
    coverMinWords: 750,
    tocMinSections: 5,
    tocMinWords: 800,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Calibri',
  },

  // 5. Project Proposal
  project_proposal: {
    id: 'project_proposal',
    name: 'Project Proposal',
    description: 'Structured proposal with slate-indigo typography, clear scope callouts, milestones, and deliverables.',
    primaryColor: '1E2A4A',
    accentColor: '0F766E',
    darkTextColor: '162033',
    mutedTextColor: '526074',
    softBgColor: 'F2F7F6',
    borderColor: 'C6D7D4',
    fontPairing: 'sans',
    headerStyle: 'split_meta',
    footerStyle: 'split_rule',
    coverStyle: 'corporate_left_bar',
    headingStyle: 'underline_accent',
    tableStyle: 'header_tinted',
    bulletStyle: 'diamond',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 48,
    margins: { top: 52, right: 48, bottom: 50, left: 48 },
    fontSizeBody: 9.9,
    fontSizeH1: 15.5,
    fontSizeH2: 12.2,
    fontSizeH3: 10.6,
    lineSpacing: 1.38,
    paragraphSpacingPt: 6,
    sectionSpacingPt: 13,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 4,
    coverMinWords: 600,
    tocMinSections: 5,
    tocMinWords: 900,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Calibri',
  },

  // 6. Business Plan
  business_plan: {
    id: 'business_plan',
    name: 'Business Plan',
    description: 'Strategic investor-ready plan in deep slate and warm bronze with executive framing and financial tables.',
    primaryColor: '1C2536',
    accentColor: '9A6B2F',
    darkTextColor: '1B1F26',
    mutedTextColor: '5B6472',
    softBgColor: 'FBF8F3',
    borderColor: 'DFD3BE',
    fontPairing: 'editorial_serif',
    headerStyle: 'thin_rule',
    footerStyle: 'split_rule',
    coverStyle: 'executive_split',
    headingStyle: 'double_rule',
    tableStyle: 'financial_lined',
    bulletStyle: 'square',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 50,
    margins: { top: 52, right: 50, bottom: 50, left: 50 },
    fontSizeBody: 10.1,
    fontSizeH1: 15,
    fontSizeH2: 12.3,
    fontSizeH3: 10.7,
    lineSpacing: 1.4,
    paragraphSpacingPt: 6,
    sectionSpacingPt: 13,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 4,
    coverMinWords: 600,
    tocMinSections: 5,
    tocMinWords: 850,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Georgia',
  },

  // 7. Meeting Minutes
  meeting_minutes: {
    id: 'meeting_minutes',
    name: 'Meeting Minutes',
    description: 'Tight operational minutes format highlighting decisions, owners, and action items with zero filler.',
    primaryColor: '243B53',
    accentColor: '3E6C99',
    darkTextColor: '1E293B',
    mutedTextColor: '52606D',
    softBgColor: 'F4F7FA',
    borderColor: 'CBD5E1',
    fontPairing: 'sans',
    headerStyle: 'thin_rule',
    footerStyle: 'simple_right',
    coverStyle: 'none',
    headingStyle: 'subtle_band',
    tableStyle: 'grid_clean',
    bulletStyle: 'dash',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 44,
    margins: { top: 44, right: 44, bottom: 44, left: 44 },
    fontSizeBody: 9.6,
    fontSizeH1: 14,
    fontSizeH2: 11.4,
    fontSizeH3: 10.2,
    lineSpacing: 1.34,
    paragraphSpacingPt: 5,
    sectionSpacingPt: 10,
    defaultCoverPage: false,
    defaultToc: false,
    coverMinSections: 99,
    coverMinWords: 99999,
    tocMinSections: 99,
    tocMinWords: 99999,
    preferredFormats: ['docx', 'pdf'],
    docxFontFamily: 'Calibri',
  },

  // 8. Professional Letter
  professional_letter: {
    id: 'professional_letter',
    name: 'Professional Letter',
    description: 'Clean letterhead correspondence with crisp serif spacing and zero decorative clutter.',
    primaryColor: '1F2937',
    accentColor: '4B5563',
    darkTextColor: '111827',
    mutedTextColor: '6B7280',
    softBgColor: 'F9FAFB',
    borderColor: 'D1D5DB',
    fontPairing: 'classic_serif',
    headerStyle: 'none',
    footerStyle: 'minimal_dot',
    coverStyle: 'none',
    headingStyle: 'bold_clean',
    tableStyle: 'horizontal_rules',
    bulletStyle: 'dash',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 60,
    margins: { top: 58, right: 62, bottom: 56, left: 62 },
    fontSizeBody: 10.5,
    fontSizeH1: 13.5,
    fontSizeH2: 11.5,
    fontSizeH3: 10.5,
    lineSpacing: 1.42,
    paragraphSpacingPt: 8,
    sectionSpacingPt: 10,
    defaultCoverPage: false,
    defaultToc: false,
    coverMinSections: 99,
    coverMinWords: 99999,
    tocMinSections: 99,
    tocMinWords: 99999,
    preferredFormats: ['docx', 'pdf'],
    docxFontFamily: 'Georgia',
  },

  // 9. Study Notes and Revision Materials
  study_notes: {
    id: 'study_notes',
    name: 'Study Notes',
    description: 'Scannable revision guide with indigo headings, concise bullet digests, and key-takeaway callouts.',
    primaryColor: '312E81',
    accentColor: '4F46E5',
    darkTextColor: '1E1B2E',
    mutedTextColor: '575372',
    softBgColor: 'F5F3FF',
    borderColor: 'DDD6FE',
    fontPairing: 'sans',
    headerStyle: 'accent_tab',
    footerStyle: 'center_numbered',
    coverStyle: 'minimal_typographic',
    headingStyle: 'left_bar',
    tableStyle: 'header_tinted',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 44,
    margins: { top: 46, right: 44, bottom: 46, left: 44 },
    fontSizeBody: 9.7,
    fontSizeH1: 14.5,
    fontSizeH2: 11.8,
    fontSizeH3: 10.3,
    lineSpacing: 1.35,
    paragraphSpacingPt: 5,
    sectionSpacingPt: 11,
    defaultCoverPage: false,
    defaultToc: true,
    coverMinSections: 6,
    coverMinWords: 1100,
    tocMinSections: 5,
    tocMinWords: 800,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Calibri',
  },

  // 10. Modern Minimalist Document
  modern_minimalist: {
    id: 'modern_minimalist',
    name: 'Modern Minimalist',
    description: 'Pure typographic monochrome design with crisp negative space and razor-thin hairline dividers.',
    primaryColor: '111111',
    accentColor: '525252',
    darkTextColor: '171717',
    mutedTextColor: '666666',
    softBgColor: 'FAFAFA',
    borderColor: 'E0E0E0',
    fontPairing: 'minimal_sans',
    headerStyle: 'thin_rule',
    footerStyle: 'minimal_dot',
    coverStyle: 'minimal_typographic',
    headingStyle: 'bold_clean',
    tableStyle: 'horizontal_rules',
    bulletStyle: 'dash',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 54,
    margins: { top: 54, right: 54, bottom: 52, left: 54 },
    fontSizeBody: 9.9,
    fontSizeH1: 15,
    fontSizeH2: 12,
    fontSizeH3: 10.4,
    lineSpacing: 1.4,
    paragraphSpacingPt: 6.5,
    sectionSpacingPt: 14,
    defaultCoverPage: false,
    defaultToc: false,
    coverMinSections: 6,
    coverMinWords: 1000,
    tocMinSections: 6,
    tocMinWords: 1100,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Arial',
  },

  // 11. Corporate Report
  corporate_report: {
    id: 'corporate_report',
    name: 'Corporate Report',
    description: 'Authoritative annual-report style in deep graphite and slate-blue with refined corporate chrome.',
    primaryColor: '182230',
    accentColor: '335C81',
    darkTextColor: '1D2939',
    mutedTextColor: '475467',
    softBgColor: 'F2F4F7',
    borderColor: 'D0D5DD',
    fontPairing: 'sans',
    headerStyle: 'subtle_band',
    footerStyle: 'split_rule',
    coverStyle: 'corporate_left_bar',
    headingStyle: 'underline_accent',
    tableStyle: 'striped_minimal',
    bulletStyle: 'square',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 48,
    margins: { top: 52, right: 48, bottom: 50, left: 48 },
    fontSizeBody: 9.8,
    fontSizeH1: 15.5,
    fontSizeH2: 12.2,
    fontSizeH3: 10.5,
    lineSpacing: 1.38,
    paragraphSpacingPt: 6,
    sectionSpacingPt: 13,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 4,
    coverMinWords: 600,
    tocMinSections: 5,
    tocMinWords: 850,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Calibri',
  },

  // 12. Financial Report
  financial_report: {
    id: 'financial_report',
    name: 'Financial Report',
    description: 'Precision accounting & financial reporting format with ledger-lined tables and right-aligned figures.',
    primaryColor: '0F2942',
    accentColor: '1F5A7A',
    darkTextColor: '141B24',
    mutedTextColor: '4A5A6A',
    softBgColor: 'F3F6F9',
    borderColor: 'C4CFD9',
    fontPairing: 'sans',
    headerStyle: 'double_rule',
    footerStyle: 'formal_double',
    coverStyle: 'financial_summary',
    headingStyle: 'double_rule',
    tableStyle: 'financial_lined',
    bulletStyle: 'square',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 46,
    margins: { top: 50, right: 44, bottom: 48, left: 44 },
    fontSizeBody: 9.5,
    fontSizeH1: 14.5,
    fontSizeH2: 11.8,
    fontSizeH3: 10.2,
    lineSpacing: 1.34,
    paragraphSpacingPt: 5.5,
    sectionSpacingPt: 12,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 4,
    coverMinWords: 550,
    tocMinSections: 5,
    tocMinWords: 850,
    preferredFormats: ['pdf', 'docx', 'xlsx'],
    docxFontFamily: 'Calibri',
  },

  // 13. Formal Institutional Document
  formal_institutional: {
    id: 'formal_institutional',
    name: 'Formal Institutional',
    description: 'Official institutional, policy, or legal layout in deep burgundy-slate with framed serif hierarchy.',
    primaryColor: '3B1D2A',
    accentColor: '6E3B4E',
    darkTextColor: '1B1719',
    mutedTextColor: '5A4E53',
    softBgColor: 'F9F5F6',
    borderColor: 'D8CAD0',
    fontPairing: 'classic_serif',
    headerStyle: 'double_rule',
    footerStyle: 'formal_double',
    coverStyle: 'institutional_framed',
    headingStyle: 'numbered_classic',
    tableStyle: 'horizontal_rules',
    bulletStyle: 'diamond',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 56,
    margins: { top: 54, right: 56, bottom: 54, left: 56 },
    fontSizeBody: 10.3,
    fontSizeH1: 14.8,
    fontSizeH2: 12.2,
    fontSizeH3: 10.8,
    lineSpacing: 1.4,
    paragraphSpacingPt: 6.5,
    sectionSpacingPt: 13,
    defaultCoverPage: true,
    defaultToc: true,
    coverMinSections: 4,
    coverMinWords: 550,
    tocMinSections: 5,
    tocMinWords: 900,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Times New Roman',
  },

  // 14. Educational Guide
  educational_guide: {
    id: 'educational_guide',
    name: 'Educational Guide',
    description: 'Approachable handbook layout with warm slate-blue accents, structured lessons, and clear takeaways.',
    primaryColor: '1E3A5F',
    accentColor: 'B45309',
    darkTextColor: '1E242B',
    mutedTextColor: '53606E',
    softBgColor: 'FBF7F0',
    borderColor: 'E5D5BA',
    fontPairing: 'sans',
    headerStyle: 'accent_tab',
    footerStyle: 'center_numbered',
    coverStyle: 'minimal_typographic',
    headingStyle: 'left_bar',
    tableStyle: 'header_tinted',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: true,
    marginPt: 48,
    margins: { top: 50, right: 48, bottom: 48, left: 48 },
    fontSizeBody: 10,
    fontSizeH1: 15,
    fontSizeH2: 12.2,
    fontSizeH3: 10.6,
    lineSpacing: 1.38,
    paragraphSpacingPt: 5.5,
    sectionSpacingPt: 12,
    defaultCoverPage: false,
    defaultToc: true,
    coverMinSections: 5,
    coverMinWords: 850,
    tocMinSections: 5,
    tocMinWords: 850,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Calibri',
  },

  // 15. General-Purpose Document (NEW balanced neutral default — NO green brand bias!)
  general_document: {
    id: 'general_document',
    name: 'General Document',
    description: 'Clean, balanced neutral layout suitable for briefs, explainers, summaries, and everyday reports.',
    primaryColor: '1F2937',
    accentColor: '3B5998',
    darkTextColor: '1F2937',
    mutedTextColor: '596575',
    softBgColor: 'F5F7FA',
    borderColor: 'D5DCE4',
    fontPairing: 'sans',
    headerStyle: 'thin_rule',
    footerStyle: 'split_rule',
    coverStyle: 'minimal_typographic',
    headingStyle: 'underline_accent',
    tableStyle: 'striped_minimal',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 48,
    margins: { top: 48, right: 48, bottom: 48, left: 48 },
    fontSizeBody: 9.9,
    fontSizeH1: 15,
    fontSizeH2: 12,
    fontSizeH3: 10.5,
    lineSpacing: 1.38,
    paragraphSpacingPt: 6,
    sectionSpacingPt: 12,
    defaultCoverPage: false,
    defaultToc: false,
    coverMinSections: 5,
    coverMinWords: 900,
    tocMinSections: 6,
    tocMinWords: 1100,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Calibri',
  },

  // Specialized legacy formats preserved
  resume_cv: {
    id: 'resume_cv',
    name: 'Resume / CV',
    description: 'Compact executive CV hierarchy optimized for ATS readability and balanced page density.',
    primaryColor: '0F172A',
    accentColor: '0369A1',
    darkTextColor: '0F172A',
    mutedTextColor: '475569',
    softBgColor: 'F1F5F9',
    borderColor: 'CBD5E1',
    fontPairing: 'minimal_sans',
    headerStyle: 'none',
    footerStyle: 'minimal_dot',
    coverStyle: 'none',
    headingStyle: 'uppercase_tracked',
    tableStyle: 'horizontal_rules',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 40,
    margins: { top: 38, right: 42, bottom: 38, left: 42 },
    fontSizeBody: 9.5,
    fontSizeH1: 12.5,
    fontSizeH2: 10.8,
    fontSizeH3: 10,
    lineSpacing: 1.3,
    paragraphSpacingPt: 4,
    sectionSpacingPt: 9,
    defaultCoverPage: false,
    defaultToc: false,
    coverMinSections: 99,
    coverMinWords: 99999,
    tocMinSections: 99,
    tocMinWords: 99999,
    preferredFormats: ['pdf', 'docx'],
    docxFontFamily: 'Arial',
  },

  business_presentation: {
    id: 'business_presentation',
    name: 'Business Presentation',
    description: 'Executive deck palette with deep navy, slate-teal highlights, and crisp contrast.',
    primaryColor: '0B2545',
    accentColor: '2B6CB0',
    darkTextColor: '13293D',
    mutedTextColor: '5C6F82',
    softBgColor: 'EDF2F7',
    borderColor: 'C6D8E4',
    fontPairing: 'sans',
    headerStyle: 'subtle_band',
    footerStyle: 'split_rule',
    coverStyle: 'presentation',
    headingStyle: 'bold_clean',
    tableStyle: 'header_tinted',
    bulletStyle: 'square',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 40,
    margins: { top: 40, right: 40, bottom: 40, left: 40 },
    fontSizeBody: 14,
    fontSizeH1: 26,
    fontSizeH2: 18,
    fontSizeH3: 14,
    lineSpacing: 1.3,
    paragraphSpacingPt: 6,
    sectionSpacingPt: 12,
    defaultCoverPage: true,
    defaultToc: false,
    coverMinSections: 1,
    coverMinWords: 0,
    tocMinSections: 99,
    tocMinWords: 99999,
    preferredFormats: ['pptx'],
    docxFontFamily: 'Calibri',
  },

  educational_presentation: {
    id: 'educational_presentation',
    name: 'Educational Presentation',
    description: 'Accessible academic presentation designed for lectures, training, and revision.',
    primaryColor: '1E3A8A',
    accentColor: '0284C7',
    darkTextColor: '1E293B',
    mutedTextColor: '475569',
    softBgColor: 'F0F9FF',
    borderColor: 'BAE6FD',
    fontPairing: 'sans',
    headerStyle: 'subtle_band',
    footerStyle: 'center_numbered',
    coverStyle: 'presentation',
    headingStyle: 'bold_clean',
    tableStyle: 'header_tinted',
    bulletStyle: 'disc',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 40,
    margins: { top: 40, right: 40, bottom: 40, left: 40 },
    fontSizeBody: 14,
    fontSizeH1: 26,
    fontSizeH2: 18,
    fontSizeH3: 14,
    lineSpacing: 1.32,
    paragraphSpacingPt: 6,
    sectionSpacingPt: 12,
    defaultCoverPage: true,
    defaultToc: false,
    coverMinSections: 1,
    coverMinWords: 0,
    tocMinSections: 99,
    tocMinWords: 99999,
    preferredFormats: ['pptx'],
    docxFontFamily: 'Calibri',
  },

  financial_spreadsheet: {
    id: 'financial_spreadsheet',
    name: 'Financial Spreadsheet',
    description: 'Corporate workbook palette with clear totals, currency formatting, and formulas.',
    primaryColor: '0F2942',
    accentColor: '1F5A7A',
    darkTextColor: '111827',
    mutedTextColor: '4B5563',
    softBgColor: 'F1F5F9',
    borderColor: 'CBD5E1',
    fontPairing: 'sans',
    headerStyle: 'thin_rule',
    footerStyle: 'split_rule',
    coverStyle: 'none',
    headingStyle: 'bold_clean',
    tableStyle: 'financial_lined',
    bulletStyle: 'square',
    showRunningHeaderOnFirstPage: false,
    autoNumberSections: false,
    marginPt: 36,
    margins: { top: 36, right: 36, bottom: 36, left: 36 },
    fontSizeBody: 10,
    fontSizeH1: 14,
    fontSizeH2: 12,
    fontSizeH3: 10.5,
    lineSpacing: 1.25,
    paragraphSpacingPt: 4,
    sectionSpacingPt: 10,
    defaultCoverPage: false,
    defaultToc: false,
    coverMinSections: 99,
    coverMinWords: 99999,
    tocMinSections: 99,
    tocMinWords: 99999,
    preferredFormats: ['xlsx'],
    docxFontFamily: 'Calibri',
  },
};

export const VALID_TEMPLATE_IDS: ReadonlySet<DocumentTemplateId> = new Set<DocumentTemplateId>(
  Object.keys(DOCUMENT_TEMPLATES) as DocumentTemplateId[]
);

export function isValidTemplateId(id: unknown): id is DocumentTemplateId {
  return typeof id === 'string' && VALID_TEMPLATE_IDS.has(id as DocumentTemplateId);
}

/**
 * Estimates whether a document warrants a dedicated cover page or TOC
 * based on template defaults, explicit user preference, and real content size.
 */
export function resolveSmartChromeDecisions(input: {
  template: DocumentDesignTemplate;
  sectionCount: number;
  wordCount: number;
  lengthPreference?: DocumentLengthPreference;
  explicitCoverPage?: boolean;
  explicitToc?: boolean;
  format: DocumentOutputFormat;
}): { includeCoverPage: boolean; includeTableOfContents: boolean } {
  if (input.format === 'txt' || input.format === 'md' || input.format === 'xlsx') {
    return { includeCoverPage: false, includeTableOfContents: false };
  }
  if (input.format === 'pptx') {
    return { includeCoverPage: true, includeTableOfContents: false };
  }

  // Respect explicit user instruction to fit on one page or keep short
  if (input.lengthPreference === 'one_page' || input.lengthPreference === 'short') {
    return {
      includeCoverPage: input.explicitCoverPage === true,
      includeTableOfContents: input.explicitToc === true,
    };
  }

  // If the template never uses covers (letters, minutes, CVs), only add if explicitly asked
  const coverAllowedBySize =
    input.sectionCount >= input.template.coverMinSections &&
    input.wordCount >= input.template.coverMinWords;
  const includeCoverPage =
    typeof input.explicitCoverPage === 'boolean'
      ? input.explicitCoverPage
      : input.template.defaultCoverPage && coverAllowedBySize;

  const tocAllowedBySize =
    input.sectionCount >= input.template.tocMinSections &&
    input.wordCount >= input.template.tocMinWords;
  const includeTableOfContents =
    typeof input.explicitToc === 'boolean'
      ? input.explicitToc
      : input.template.defaultToc && tocAllowedBySize;

  return { includeCoverPage, includeTableOfContents };
}

/**
 * Intelligent multi-signal template selection across all 15+ designs.
 * Inspects explicit style instructions first, then document purpose in prompt,
 * then optional contextText (e.g. previous assistant response or source topic).
 */
export function selectTemplateForRequest(
  prompt: string,
  format: DocumentOutputFormat,
  contextText?: string
): DocumentDesignTemplate {
  const rawPrompt = String(prompt || '').toLowerCase();
  const rawContext = String(contextText || '').toLowerCase().slice(0, 2000);
  const combined = `${rawPrompt} ${rawContext}`.trim();

  if (format === 'xlsx') {
    return DOCUMENT_TEMPLATES.financial_spreadsheet;
  }

  if (format === 'pptx') {
    if (/(?:study|lesson|course|class|school|university|student|lecture|revision|tutorial|training|handbook|kwiga|isomo|ishuri|amasomo|cours|étudiant|leçon|formation)/i.test(combined)) {
      return DOCUMENT_TEMPLATES.educational_presentation;
    }
    return DOCUMENT_TEMPLATES.business_presentation;
  }

  // 1) Explicit style/design requests inside the user prompt take highest priority
  const matchTemplate = (text: string): DocumentDesignTemplate | null => {
    if (/\b(?:cv|resume|curriculum\s*vitae)\b/i.test(text)) {
      return DOCUMENT_TEMPLATES.resume_cv;
    }
    if (/(?:minimal(?:ist)?|clean\s+simple|simple\s+clean|modern\s+minimal|plain\s+elegant|stripped\s+down|bare\s+bones)/i.test(text)) {
      return DOCUMENT_TEMPLATES.modern_minimalist;
    }
    if (/(?:formal\s+institutional|institutional\s+(?:document|report|policy|brief)|government\s+(?:report|policy|memo)|ministry|official\s+(?:policy|decree|memorandum|charter)|legal\s+(?:brief|agreement|contract|policy|notice)|statutes?|bylaws?|terms\s+of\s+reference|tor\b|policy\s+brief|politique\s+officielle|institutionnel)/i.test(text)) {
      return DOCUMENT_TEMPLATES.formal_institutional;
    }
    if (/(?:financial\s+(?:report|statement|analysis|summary|review|audit|projection)|quarterly\s+(?:earnings|results|financials)|annual\s+financial|balance\s+sheet|income\s+statement|profit\s+(?:and|&)\s+loss|p&l\b|cash\s*flow\s+(?:report|statement)|budget\s+report|audit\s+report|rapport\s+financier|bilan|raporo\s+y'?imari)/i.test(text)) {
      return DOCUMENT_TEMPLATES.financial_report;
    }
    if (/(?:business\s+plan|startup\s+plan|venture\s+plan|market\s+entry\s+plan|go[\s-]to[\s-]market\s+plan|strategic\s+plan|plan\s+d'affaires|plan\s+strat[ée]gique|igenamigambi\s+ry'?ubucuruzi)/i.test(text)) {
      return DOCUMENT_TEMPLATES.business_plan;
    }
    if (/(?:corporate\s+report|annual\s+report|executive\s+report|board\s+report|shareholder\s+report|sustainability\s+report|esg\s+report|governance\s+report|rapport\s+annuel|rapport\s+ex[ée]cutif)/i.test(text)) {
      return DOCUMENT_TEMPLATES.corporate_report;
    }
    if (/(?:cover\s+letter|application\s+letter|resignation\s+letter|invitation\s+letter|recommendation\s+letter|formal\s+letter|professional\s+letter|business\s+letter|complaint\s+letter|reference\s+letter|\bletter\b|ibaruwa|lettre)/i.test(text)) {
      return DOCUMENT_TEMPLATES.professional_letter;
    }
    if (/(?:meeting\s+minutes|minutes\s+of\s+(?:the\s+)?meeting|meeting\s+notes|action\s+items|board\s+minutes|agenda\s+and\s+minutes|\bminutes\b|inama|compte[\s-]*rendu|proc[èe]s[\s-]*verbal)/i.test(text)) {
      return DOCUMENT_TEMPLATES.meeting_minutes;
    }
    if (/(?:research\s+paper|scientific\s+paper|white\s*paper|journal\s+article|thesis|dissertation|literature\s+review|peer[\s-]reviewed|empirical\s+study|case\s+study\s+paper|abstract\s+and\s+methodology|ubushakashatsi|article\s+de\s+recherche|m[ée]moire)/i.test(text)) {
      return DOCUMENT_TEMPLATES.research_paper;
    }
    if (/(?:university\s+assignment|academic\s+assignment|class\s+assignment|school\s+assignment|homework|coursework|term\s+paper|essay|kaminuza|ishuri|devoir|dissertation|rapport\s+de\s+stage)/i.test(text)) {
      return DOCUMENT_TEMPLATES.academic_assignment;
    }
    if (/(?:academic\s+report|academic|scholarly|académique)/i.test(text)) {
      return DOCUMENT_TEMPLATES.academic_report;
    }
    if (/(?:project\s+proposal|grant\s+proposal|business\s+proposal|funding\s+proposal|tender|rfp\b|concept\s+note|\bproposal\b|umushinga|proposition\s+de\s+projet)/i.test(text)) {
      return DOCUMENT_TEMPLATES.project_proposal;
    }
    if (/(?:study\s*notes?|revision\s*(?:notes?|guide|sheet|materials?)|exam\s+prep|flashcards?|cheat\s*sheet|questions?\s*(?:and|&|with)\s*answers?|q\s*&\s*a|quiz\s+bank|incamake\s+y'?isomo|ibibazo\s+n'?ibisubizo|notes?\s+de\s+cours|fiches?\s+de\s+r[ée]vision)/i.test(text)) {
      return DOCUMENT_TEMPLATES.study_notes;
    }
    if (/(?:educational\s+guide|learning\s+guide|training\s+guide|student\s+guide|beginner'?s?\s+guide|how[\s-]to\s+guide|step[\s-]by[\s-]step\s+guide|tutorial|handbook|workbook|primer|curriculum|syllabus|guide\s+p[ée]dagogique|imfashanyigisho)/i.test(text)) {
      return DOCUMENT_TEMPLATES.educational_guide;
    }
    if (/(?:technical\s+(?:doc|documentation|spec|specification|manual|report)|api\s+(?:doc|reference|spec)|system\s+(?:design|architecture)|software\s+(?:doc|architecture|engineering)|database\s+(?:design|schema|management|normalization|documentation)|sql\b|network\s+(?:architecture|security|doc)|cybersecurity|devops|infrastructure|engineering\s+spec|user\s+manual|installation\s+guide|developer\s+guide)/i.test(text)) {
      return DOCUMENT_TEMPLATES.technical_documentation;
    }
    if (/(?:business\s+report|market\s+(?:report|analysis)|industry\s+report|performance\s+report|operations\s+report|kpi\s+report|sales\s+report|marketing\s+report|quarterly\s+report|monthly\s+report|weekly\s+report|status\s+report|commercial\s+report|rapport\s+(?:d'activit[ée]|commercial)|raporo\s+y'?akazi)/i.test(text)) {
      return DOCUMENT_TEMPLATES.business_report;
    }
    return null;
  };

  // Match strictly on prompt first (user explicit ask overrides ambient context!)
  const fromPrompt = matchTemplate(rawPrompt);
  if (fromPrompt) return fromPrompt;

  // Then check context (e.g. "send it on PDF" following a research explanation or meeting notes)
  if (rawContext) {
    const fromContext = matchTemplate(rawContext);
    if (fromContext) return fromContext;
  }

  // Neutral, balanced default — NEVER force emerald green business_report on general topics!
  return DOCUMENT_TEMPLATES.general_document;
}

export function getDocumentTemplate(id?: DocumentTemplateId): DocumentDesignTemplate {
  if (id && DOCUMENT_TEMPLATES[id]) return DOCUMENT_TEMPLATES[id];
  return DOCUMENT_TEMPLATES.general_document;
}

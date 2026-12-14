import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from 'docx';
import { renderHtmlToPdf } from './pdf.service';

export interface ExportQuestion {
  content: string;
  options: unknown;
  answer: string | null;
  marks: number;
}

export interface ExportAssessment {
  title: string;
  totalMarks: number;
  questions: ExportQuestion[];
}

/** MCQ options are stored as JSON; accept an array of strings or a {label: text} map. */
export function normalizeOptions(options: unknown): string[] {
  if (Array.isArray(options)) return options.map((o) => String(o));
  if (options && typeof options === 'object') {
    return Object.entries(options as Record<string, unknown>).map(([k, v]) => `${k}. ${String(v)}`);
  }
  return [];
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function buildAssessmentHtml(a: ExportAssessment, includeAnswers: boolean): string {
  const items = a.questions
    .map((q, i) => {
      const opts = normalizeOptions(q.options);
      return `<div class="q"><p><b>${i + 1}.</b> ${esc(q.content)} <span class="m">[${q.marks}]</span></p>${
        opts.length ? `<ol type="A">${opts.map((o) => `<li>${esc(o)}</li>`).join('')}</ol>` : ''
      }${includeAnswers && q.answer ? `<p class="ans">Answer: ${esc(q.answer)}</p>` : ''}</div>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:Arial,sans-serif;font-size:12px;color:#111}h1{font-size:18px;text-align:center}
.meta{text-align:center;color:#555;margin-bottom:16px}.q{margin:10px 0;page-break-inside:avoid}
.m{color:#555;float:right}.ans{color:#166534}ol{margin:4px 0 0 18px}</style></head>
<body><h1>${esc(a.title)}</h1><div class="meta">Total marks: ${a.totalMarks}${includeAnswers ? ' | Answer key' : ''}</div>${items}</body></html>`;
}

export async function buildAssessmentPdf(a: ExportAssessment, includeAnswers: boolean): Promise<Buffer> {
  return renderHtmlToPdf(buildAssessmentHtml(a, includeAnswers));
}

export async function buildAssessmentDocx(a: ExportAssessment, includeAnswers: boolean): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, children: [new TextRun(a.title)] }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: `Total marks: ${a.totalMarks}${includeAnswers ? ' | Answer key' : ''}`, color: '555555' })],
      spacing: { after: 240 },
    }),
  ];

  a.questions.forEach((q, i) => {
    children.push(
      new Paragraph({
        spacing: { before: 200 },
        children: [new TextRun({ text: `${i + 1}. `, bold: true }), new TextRun(q.content), new TextRun({ text: `  [${q.marks}]`, color: '555555' })],
      }),
    );
    normalizeOptions(q.options).forEach((opt, j) =>
      children.push(new Paragraph({ indent: { left: 480 }, children: [new TextRun(`${String.fromCharCode(65 + j)}. ${opt.replace(/^[A-Za-z]\.\s/, '')}`)] })),
    );
    if (includeAnswers && q.answer) {
      children.push(new Paragraph({ indent: { left: 480 }, children: [new TextRun({ text: `Answer: ${q.answer}`, color: '166534', italics: true })] }));
    }
  });

  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

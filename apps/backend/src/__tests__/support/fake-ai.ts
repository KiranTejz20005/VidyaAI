import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';

/**
 * An AI provider that answers like real ones do: code fences around the JSON, too few questions,
 * questions of the wrong type, forgotten answer keys, "b)" for an option and made-up maximum marks.
 */
export class FakeAi {
  down = false;
  prompts: string[] = [];
  private server!: Server;
  private written = 0;
  private skippedQuestion = false;
  private skippedKey = false;
  url = '';

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (this.down) {
          res.setHeader('x-should-retry', 'false');
          res.statusCode = 500;
          res.end(JSON.stringify({ error: { message: 'overloaded' } }));
          return;
        }
        const prompt = String(JSON.parse(body).messages[0].content);
        this.prompts.push(prompt);
        const content = '```json\n' + JSON.stringify(this.answer(prompt)) + '\n```';
        res.end(JSON.stringify({ id: 'x', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] }));
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private answer(prompt: string): unknown {
    const request = /WRITE EXACTLY (\d+) question\(s\) of type '([\w-]+)'/.exec(prompt);
    if (request) return this.questions(Number(request[1]), request[2]);
    if (prompt.includes('Generate comprehensive answer keys')) return this.keys(prompt);
    if (prompt.includes('Task: Evaluate the submission')) return this.grades(prompt);
    if (prompt.includes('personalized study plan')) {
      const topic = /Topics to work on: (.*)/.exec(prompt)![1];
      return { title: 'Week plan', recommendedTopics: [topic, 'Leaves'], estimatedTimeMins: 40, difficultyTarget: 'easy' };
    }
    const quiz = /Generate exactly (\d+) high-quality/.exec(prompt);
    if (quiz) return { questions: Array.from({ length: Number(quiz[1]) }, () => this.practiceQuestion()) };
    // A lesson plan as one text with bullets, and without any homework.
    if (prompt.includes('structured lesson plan')) {
      return { objectives: '- Explain osmosis\n- Draw a cell', coreConcepts: ['Water potential'], activities: ['10 min: potato experiment'], homework: 'None', teacherNotes: 'Expect mix-ups with diffusion.' };
    }
    if (prompt.includes('Examination Paper')) {
      return { sections: [{ title: 'Section A', questions: [
        { questionNumber: 1, question: 'What moves in osmosis?', type: 'MCQ', marks: 2, options: ['A. Water', 'B. Salt'], answer: { text: 'A. Water' } },
        { questionNumber: 2, question: 'Explain osmosis.', type: 'LONG', marks: '5', answer: { text: 'Water crosses a membrane.' } },
      ] }] };
    }
    if (prompt.includes('student Worksheet')) return { content: 'Label the cell.', answerKey: 'Nucleus.' };
    if (prompt.includes('revision notes')) return { content: 'Osmosis in short.' };
    throw new Error(`fake-ai: unexpected prompt ${prompt.slice(0, 200)}`);
  }

  private questions(count: number, type: string) {
    const question = (kind: string) => {
      this.written += 1;
      return {
        id: 'q1', type: kind, question: `Generated ${kind} question ${this.written}?`, marks: 25, difficulty: 'easy', bloomLevel: 'APPLY',
        ...(kind === 'mcq' ? { options: ['A', 'B', 'C', 'D'].map((key) => `${key}) choice ${key} of ${this.written}`) } : {}),
      };
    };
    const questions = Array.from({ length: count }, () => question(type));
    if (!this.skippedQuestion && count > 1) {
      this.skippedQuestion = true;
      questions.splice(0, 1, question('true-false'));
    }
    return { title: 'Ignored title', totalMarks: 999, sections: [{ title: 'S', marks: 1, instructions: '', questions }] };
  }

  private practiceQuestion() {
    const subject = ['chlorophyll', 'stomata', 'glucose', 'xylem', 'sunlight', 'oxygen'][this.written % 6];
    this.written += 1;
    return { question_text: `What is the role of ${subject}?`, options: ['one', 'two', 'three', 'four'].map((text) => `${subject} ${text}`), answer: `${subject} two` };
  }

  private keys(prompt: string) {
    const list: any[] = JSON.parse(/following questions:\n(\[.*\])/.exec(prompt)![1]);
    const answers = list.map((q) => ({
      questionId: q.id,
      answer: { text: q.type === 'mcq' ? 'b)' : `Model answer to: ${q.question}`, explanation: 'Because.', expectedConcepts: [], rubricCriteria: [] },
    }));
    if (!this.skippedKey) { this.skippedKey = true; answers.pop(); }
    return { answers };
  }

  private grades(prompt: string) {
    const paper = prompt.slice(prompt.indexOf('Question Paper:'), prompt.indexOf('Answer Key:'));
    const questions = [...paper.matchAll(/^Q(\d+) /gm)].map((m) => ({ questionNumber: `Q${m[1]}`, score: 2, maxMarks: 10, reason: 'Mostly right.' }));
    return { score: 99, totalMarks: 100, generalFeedback: 'Good effort.', questions };
  }
}

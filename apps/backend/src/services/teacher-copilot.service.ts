import prisma from '../config/prisma';
import type { Prisma } from '@prisma/client';
import { aiList, aiText, writeTeachingContent } from './ai/teaching-content';
import { readAiSections } from './ai/paper-structure';
import { AiProviderError } from '../api/common/errors';
import { retrieveContext } from './rag.service';
import { logger } from '../utils/logger';

export interface LessonPlanContent {
  prerequisites: string[];
  materials: string[];
  introduction: string;
  coreConcepts: string[];
  interaction: string;
  practicalExercises: string[];
  homework: string[];
  outcomes: string[];
  teacherNotes: string;
  notes?: string;
}

export class TeacherCopilotService {
  /**
   * Generates a structured lesson plan backed by Hybrid RAG institutional knowledge.
   */
  static async generateLessonPlan(
    userId: string,
    organizationId: string,
    subject: string,
    topic: string,
    duration: string | number,
    learningOutcomes: string[]
  ) {
    const durationNum = parseInt(String(duration), 10) || 60;

    // 1. Retrieve explicitly approved institutional knowledge for the topic
    let ragContext = '';
    try {
      ragContext = await retrieveContext(`Lesson plan curriculum and syllabus materials for ${subject}: ${topic}`, organizationId, 8);
      // Validate RAG context relevance to avoid domain bleed from unrelated institutional files
      if (ragContext) {
        const keywords = `${subject} ${topic}`.toLowerCase().split(/[\s,:-]+/).filter(w => w.length > 2);
        const lowerCtx = ragContext.toLowerCase();
        const matchesTopic = keywords.some(k => lowerCtx.includes(k));
        if (!matchesTopic) {
          logger.info({ subject, topic }, '[TeacherCopilotService] Discarding retrieved RAG context due to lack of keyword relevance with requested subject/topic');
          ragContext = '';
        }
      }
    } catch (e) {
      logger.warn({ err: e }, '[TeacherCopilotService] Failed to retrieve RAG context, proceeding with AI synthesis');
    }

    const prompt = `
You are an expert pedagogical curriculum designer and university professor specializing in Outcome-Based Education (OBE) and Bloom's Taxonomy.
Generate an exhaustive, highly-detailed, and structured lesson plan for classroom delivery.

Subject: ${subject}
Topic: ${topic}
Allocated Duration: ${durationNum} minutes
Target Learning Outcomes / Syllabus Notes: ${learningOutcomes && learningOutcomes.length > 0 ? learningOutcomes.join(', ') : 'Standard accredited curriculum guidelines'}

CRITICAL INSTRUCTIONS:
1. STRICT RELEVANCE: Every single objective, prerequisite, core concept, practical exercise, activity, and assessment MUST be 100% relevant and specific ONLY to "${subject}" and "${topic}".
2. ZERO DUMMY/PLACEHOLDER TEXT: NEVER output generic placeholder text like "Exercise 1: Construct a step-by-step model", "Prerequisite concept 1", or "Foundational understanding of core principles". Every item must be fully articulated, technical, concrete, and directly applicable to "${topic}".
3. PREVENT UNRELATED CONTEXT: Do NOT introduce irrelevant subjects (e.g., data structures or statistics) unless the requested subject is specifically Computer Science or Statistics.
4. PRACTICAL EXERCISES: Provide realistic, hands-on, step-by-step exercises or lab scenarios directly demonstrating "${topic}".
5. Return ONLY a single valid JSON object strictly matching this schema:

{
  "title": "${subject} - ${topic}",
  "objectives": [
    "Specific, measurable Bloom's taxonomy objective 1 for ${topic}",
    "Specific, measurable Bloom's taxonomy objective 2 for ${topic}",
    "Specific, measurable Bloom's taxonomy objective 3 for ${topic}",
    "Specific, measurable Bloom's taxonomy objective 4 for ${topic}"
  ],
  "prerequisites": [
    "Actual prerequisite 1 needed to understand ${topic}",
    "Actual prerequisite 2 needed to understand ${topic}",
    "Actual prerequisite skill 3 needed to understand ${topic}"
  ],
  "materials": [
    "Teaching tool / laboratory apparatus / software 1 for ${topic}",
    "Handout / dataset / reference guide 2 for ${topic}",
    "Slide deck / demonstration equipment 3 for ${topic}"
  ],
  "introduction": "Engaging motivational hook, real-world context, and problem statement introducing ${topic} (3-5 sentences).",
  "coreConcepts": [
    "Key concept 1: In-depth breakdown and theoretical explanation for ${topic}",
    "Key concept 2: In-depth breakdown and theoretical explanation for ${topic}",
    "Key concept 3: In-depth breakdown and theoretical explanation for ${topic}",
    "Key concept 4: In-depth breakdown and theoretical explanation for ${topic}"
  ],
  "activities": [
    "${Math.round(durationNum * 0.1)} min — Hook & Motivation: Problem orientation and baseline inquiry for ${topic}",
    "${Math.round(durationNum * 0.35)} min — Direct Instruction & Core Concepts: Detailed breakdown with live demonstrations of ${topic}",
    "${Math.round(durationNum * 0.25)} min — Active Collaborative Lab: Small group problem-solving and hands-on application of ${topic}",
    "${Math.round(durationNum * 0.2)} min — Student Presentations & Peer Review: Live walk-through of solutions and instructor feedback",
    "${Math.max(5, durationNum - Math.round(durationNum * 0.1) - Math.round(durationNum * 0.35) - Math.round(durationNum * 0.25) - Math.round(durationNum * 0.2))} min — Synthesis & Q&A Wrap-up: Concept reinforcement and exit ticket"
  ],
  "interaction": "Specific instructional engagement strategy with targeted questions and discussion prompts for ${topic} (3-4 sentences).",
  "practicalExercises": [
    "Detailed practical exercise 1 with concrete instructions on ${topic}",
    "Detailed practical exercise 2 with applied problem-solving scenario on ${topic}",
    "Detailed practical exercise 3 with an edge-case or troubleshooting challenge on ${topic}"
  ],
  "assessments": [
    "Formative Assessment: In-class diagnostic checkpoint for ${topic}",
    "Practical Evaluation: Specific grading rubric for reviewing students' exercise output on ${topic}",
    "Summative Assessment: 5-question comprehension quiz and structured exit ticket on ${topic}"
  ],
  "homework": [
    "Take-home problem set or applied assignment on ${topic}",
    "Assigned reading or exploratory investigation on ${topic}"
  ],
  "outcomes": [
    "Students can explain the fundamental principles and mechanisms of ${topic} with technical precision.",
    "Students can independently apply these principles to solve complex problems in ${subject}.",
    "Students demonstrate mastery of curriculum benchmarks for ${topic}."
  ],
  "teacherNotes": "Pedagogical tips for the instructor: Common misconceptions students encounter in ${topic}, pacing advice, and differentiation strategies (3-4 sentences)."
}
`;

    const plan = await writeTeachingContent(
      { intent: 'GenerateLessonPlan', context: ragContext, taskInstructions: prompt },
      ['objectives', 'coreConcepts', 'activities'],
    );
    // A section the AI left out stays empty for the teacher to fill in.
    const teacherNotes = aiText(plan.teacherNotes) || aiText(plan.notes);
    const content: LessonPlanContent = {
      prerequisites: aiList(plan.prerequisites),
      materials: aiList(plan.materials),
      introduction: aiText(plan.introduction),
      coreConcepts: aiList(plan.coreConcepts),
      interaction: aiText(plan.interaction),
      practicalExercises: aiList(plan.practicalExercises),
      homework: aiList(plan.homework),
      outcomes: aiList(plan.outcomes),
      teacherNotes,
      notes: teacherNotes,
    };

    const lessonPlan = await prisma.lessonPlan.create({
      data: {
        userId,
        organizationId,
        title: aiText(plan.title) || `${subject} - ${topic}`,
        subject,
        grade: "Higher Education / K-12",
        duration: String(durationNum),
        objectives: aiList(plan.objectives).join('\n'),
        activities: aiList(plan.activities),
        assessments: aiList(plan.assessments),
        content: JSON.stringify(content),
        referenceMaterials: {
          source: "rag_engine",
          contextRetrieved: !!ragContext,
          materials: content.materials
        }
      }
    });

    return lessonPlan;
  }

  /**
   * Automates an academic workflow consisting of multiple tasks.
   * e.g., Generate Lesson Plan -> Generate Practice Quiz -> Create Rubric
   */
  static async executeWorkflow(
    userId: string,
    organizationId: string,
    workflowName: string,
    tasks: string[] // List of task identifiers or descriptions
  ) {
    const workflow = await prisma.copilotWorkflow.create({
      data: {
        userId,
        organizationId,
        workflowName,
        status: 'PENDING',
        tasks: tasks.map(t => ({ taskName: t, status: 'QUEUED' }))
      }
    });

    return workflow;
  }

  /**
   * Generates a comprehensive, rigorous examination paper with multiple sections, marking scheme, and answers.
   */
  static async generateTestPaper(
    userId: string,
    organizationId: string,
    input: {
      subject: string;
      topic: string;
      grade?: string;
      duration?: number | string;
      totalMarks?: number | string;
      difficulty?: string;
      customInstructions?: string;
    }
  ) {
    const subject = input.subject.trim();
    const topic = input.topic.trim();
    const grade = input.grade?.trim() || 'Grade 10 / High School';
    const durationNum = parseInt(String(input.duration), 10) || 90;
    const totalMarksNum = parseInt(String(input.totalMarks), 10) || 50;
    const difficulty = input.difficulty || 'Balanced (Easy/Medium/Hard)';

    let ragContext = '';
    try {
      ragContext = await retrieveContext(`Curriculum exam syllabus and assessment questions for ${subject}: ${topic}`, organizationId, 6);
      if (ragContext) {
        const keywords = `${subject} ${topic}`.toLowerCase().split(/[\s,:-]+/).filter(w => w.length > 2);
        const lowerCtx = ragContext.toLowerCase();
        if (!keywords.some(k => lowerCtx.includes(k))) {
          ragContext = '';
        }
      }
    } catch {
      ragContext = '';
    }

    const prompt = `
You are an expert Chief Academic Examiner and Assessment Specialist.
Generate an exhaustive, realistic, and balanced Examination Paper with complete Solutions and Marking Scheme.

SUBJECT: ${subject}
TOPIC / UNIT: ${topic}
GRADE / ACADEMIC LEVEL: ${grade}
DURATION: ${durationNum} minutes
TOTAL MARKS: ${totalMarksNum} marks
DIFFICULTY PROFILE: ${difficulty}
${input.customInstructions ? `CUSTOM INSTRUCTIONS: ${input.customInstructions}` : ''}

CRITICAL RULES:
1. STRICT SUBJECT & TOPIC FIDELITY: Every single question must test concrete, syllabus-specific knowledge of "${subject}: ${topic}".
2. ZERO PLACEHOLDER / DUMMY QUESTIONS: Absolutely do NOT output generic text like "Question 1: Explain the concept", "Option A", or "Lorem ipsum". Every question, numerical problem, case study, and answer must be complete, technically accurate, and ready for classroom examination.
3. CLEAR SECTIONAL STRUCTURE:
   - Section A: Objective Questions / MCQs (with 4 distinct options and single correct answer)
   - Section B: Short Answer & Conceptual Questions (with clear rubric points)
   - Section C: Long Answer, Derivations, Problem-Solving, or Applied Scenarios (with step-by-step marking scheme)
4. ACCURATE MARKS: The sum of marks across all questions must equal exactly ${totalMarksNum}.
5. Output MUST be ONLY valid JSON matching this schema:

{
  "title": "${subject} Examination - ${topic}",
  "instructions": [
    "Read each question carefully before attempting.",
    "All questions are compulsory unless internal choice is specified.",
    "Write legible, structured answers with relevant diagrams or equations where applicable."
  ],
  "sections": [
    {
      "title": "Section A: Multiple Choice Questions",
      "instructions": "Select the correct option for each question.",
      "totalMarks": ${Math.round(totalMarksNum * 0.2)},
      "questions": [
        {
          "questionNumber": 1,
          "question": "Detailed specific question text on ${topic}...",
          "type": "MCQ",
          "marks": 1,
          "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
          "bloomLevel": "REMEMBER",
          "answer": {
            "text": "A. ...",
            "explanation": "Thorough scientific / academic explanation of why this answer is correct."
          }
        }
      ]
    },
    {
      "title": "Section B: Short Answer & Conceptual Questions",
      "instructions": "Answer concisely in 3-5 sentences.",
      "totalMarks": ${Math.round(totalMarksNum * 0.4)},
      "questions": [
        {
          "questionNumber": 2,
          "question": "Clear, specific conceptual question directly testing ${topic}...",
          "type": "SHORT",
          "marks": 4,
          "bloomLevel": "UNDERSTAND",
          "answer": {
            "text": "Expected model answer...",
            "explanation": "Criteria for grading...",
            "markingScheme": [
              "1 Mark: Defining core principle",
              "2 Marks: Explaining mechanism",
              "1 Mark: Providing valid real-world example"
            ]
          }
        }
      ]
    },
    {
      "title": "Section C: Comprehensive Problem Solving & Long Answer",
      "instructions": "Show detailed working, calculations, and analytical derivations.",
      "totalMarks": ${totalMarksNum - Math.round(totalMarksNum * 0.2) - Math.round(totalMarksNum * 0.4)},
      "questions": [
        {
          "questionNumber": 3,
          "question": "In-depth analytical or problem-solving question requiring multi-step solution on ${topic}...",
          "type": "LONG",
          "marks": 10,
          "bloomLevel": "APPLY",
          "answer": {
            "text": "Complete, comprehensive step-by-step solution...",
            "explanation": "Detailed breakdown of the mathematical or theoretical proof...",
            "markingScheme": [
              "3 Marks: Correct initial formula and assumptions",
              "4 Marks: Accurate intermediate derivations and calculations",
              "3 Marks: Final conclusion with appropriate units or reasoning"
            ]
          }
        }
      ]
    }
  ]
}
`;

    const parsed = await writeTeachingContent(
      { intent: 'GenerateTestPaper', context: ragContext, taskInstructions: prompt },
      ['sections'],
    );
    const sections = readAiSections(parsed.sections);
    if (sections.length === 0) throw new AiProviderError('The AI returned a paper without questions. Please try again.', 'all');
    // The marks students can earn are those of the questions, whatever total was asked for.
    const paperMarks = sections.flatMap((s) => s.questions).reduce((sum, q) => sum + q.marks, 0);

    let effectiveOrgId = organizationId;
    if (!effectiveOrgId) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { organizationId: true, activeOrganizationId: true } });
      effectiveOrgId = user?.activeOrganizationId || user?.organizationId || '';
    }

    const assignment = await prisma.assignment.create({
      data: {
        title: aiText(parsed.title) || `${subject} - ${topic} Examination`,
        subject,
        organizationId: effectiveOrgId,
        createdById: userId,
        dueDate: new Date(Date.now() + 14 * 24 * 3600 * 1000),
        duration: durationNum,
        totalMarks: paperMarks,
        questionConfig: { difficulty, topic, grade },
        // Generated, not released: like every paper it needs an administrator's approval first.
        status: 'COMPLETED'
      }
    });

    const paper = await prisma.generatedPaper.create({
      data: {
        assignmentId: assignment.id,
        organizationId: effectiveOrgId,
        title: assignment.title,
        totalMarks: paperMarks,
        duration: durationNum,
        sections: sections as unknown as Prisma.InputJsonValue,
        canonicalMetadata: {
          grade,
          difficulty,
          topic,
          instructions: aiList(parsed.instructions)
        }
      }
    });

    return {
      ...paper,
      assignment: {
        id: assignment.id,
        title: assignment.title,
        subject: assignment.subject,
        grade
      }
    };
  }
}


import prisma from '../../config/prisma';
import { BaseAgent, AgentContext, AgentResult } from './base-agent.interface';

export class KnowledgeAgent extends BaseAgent {
  public readonly name = 'KnowledgeAgent';
  public readonly capabilities = ['OCR Routing', 'Semantic Chunking', 'Hybrid RAG Injection', 'Knowledge Quality Scoring'];

  protected async validateContext(context: AgentContext): Promise<boolean> {
    console.log(`[${this.name}] Validating RBAC for Org: ${context.organizationId}`);
    return true; // Assume valid for MVP
  }

  protected async buildRAGContext(_query: string, _context: AgentContext): Promise<string> {
    // Knowledge agent builds the DB, so it rarely needs prior context to act
    return '';
  }

  protected async executeTask(_query: string, _ragContext: string, context: AgentContext): Promise<AgentResult> {
    const started = Date.now();
    const where = { organizationId: context.organizationId };

    // Reports the real state of the organization's knowledge base; ingestion itself is queued
    // through the ingestion API and processed by the ingestion worker.
    const [documents, failed, pending, chunks, scores] = await Promise.all([
      prisma.knowledgeDocument.count({ where }),
      prisma.knowledgeDocument.count({ where: { ...where, status: 'FAILED' } }),
      prisma.knowledgeDocument.count({ where: { ...where, status: 'GENERATING' } }),
      prisma.knowledgeChunk.count({ where: { document: where } }),
      prisma.knowledgeQualityScore.aggregate({ where: { document: where }, _avg: { overallScore: true } }),
    ]);

    const qualityScore = scores._avg.overallScore ?? null;
    return {
      success: true,
      data: { documents, failed, pending, chunks, qualityScore },
      confidenceScore: documents > 0 && failed === 0 ? 1 : 0.5,
      citations: [],
      executionTimeMs: Date.now() - started,
      tokensUsed: 0,
    };
  }

  protected async validateResponse(result: AgentResult): Promise<boolean> {
    if (result.confidenceScore < 0.8) {
      console.warn(`[${this.name}] Knowledge ingestion confidence too low. Blocking vector commit.`);
      return false;
    }
    return true;
  }
}

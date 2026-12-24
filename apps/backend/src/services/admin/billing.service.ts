import prisma from '../../config/prisma';
import { SubscriptionTier } from '@prisma/client';
import { ValidationError } from '../../api/common/errors';

export interface PlanConfig {
  name: string;
  maxGenerations: number;
  maxStorageMb: number;
  maxTokens: number;
  priceUsd: number;
}

export const BILLING_PLANS: Record<string, PlanConfig> = {
  FREE: { name: 'Free', maxGenerations: 5, maxStorageMb: 100, maxTokens: 50000, priceUsd: 0 },
  STARTER: { name: 'Starter', maxGenerations: 100, maxStorageMb: 1024, maxTokens: 1000000, priceUsd: 49 },
  PRO: { name: 'Pro', maxGenerations: 500, maxStorageMb: 10240, maxTokens: 5000000, priceUsd: 149 },
  ENTERPRISE: { name: 'Enterprise', maxGenerations: 999999, maxStorageMb: 102400, maxTokens: 100000000, priceUsd: 499 },
};

/** Undefined when no plan was given; an unknown plan is refused. */
export function parsePlan(input: unknown): SubscriptionTier | undefined {
  if (input === undefined || input === null || input === '') return undefined;
  const plan = String(input).trim().toUpperCase();
  if (!Object.hasOwn(SubscriptionTier, plan)) {
    throw new ValidationError(`Unknown plan. Choose one of: ${Object.values(SubscriptionTier).join(', ')}.`);
  }
  return plan as SubscriptionTier;
}

/** A new subscription runs for a year unless an end date is given. */
export const defaultSubscriptionEnd = () => new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

export interface UpdateSubscriptionInput {
  plan?: unknown;
  status?: string;
  expiresAt?: string | Date;
  stripeCustomerId?: string;
  stripeSubId?: string;
}

export class BillingService {
  static async getSubscriptions() {
    return prisma.subscription.findMany({
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async getSubscriptionByOrganization(organizationId: string) {
    let sub = await prisma.subscription.findUnique({
      where: { organizationId },
      include: { invoices: true },
    });

    if (!sub) {
      // Default to FREE plan if no subscription exists
      sub = await prisma.subscription.create({
        data: {
          organizationId,
          plan: 'FREE' as SubscriptionTier,
          status: 'ACTIVE',
          expiresAt: defaultSubscriptionEnd(),
        },
        include: { invoices: true },
      });
    }

    return sub;
  }

  /** The plan is also stored on the organization, so both are written together. */
  static async updateSubscription(organizationId: string, input: UpdateSubscriptionInput) {
    const plan = parsePlan(input.plan);
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : undefined;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw new ValidationError('The end date is not a valid date.');
    // Named one by one: the input is a request body.
    const changes = {
      ...(plan && { plan }),
      ...(input.status && { status: input.status }),
      ...(expiresAt && { expiresAt }),
      ...(input.stripeCustomerId && { stripeCustomerId: input.stripeCustomerId }),
      ...(input.stripeSubId && { stripeSubId: input.stripeSubId }),
    };
    return prisma.$transaction(async (tx) => {
      const subscription = await tx.subscription.upsert({
        where: { organizationId },
        update: changes,
        create: { plan: 'FREE', status: 'ACTIVE', expiresAt: defaultSubscriptionEnd(), ...changes, organizationId },
      });
      await tx.organization.update({ where: { id: organizationId }, data: { subscriptionPlan: subscription.plan } });
      return subscription;
    });
  }

  static async getInvoices(subscriptionId: string) {
    return prisma.invoice.findMany({
      where: { subscriptionId },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async createInvoice(
    subscriptionId: string,
    data: {
      amount: number;
      currency?: string;
      status: string;
      pdfUrl?: string;
    }
  ) {
    return prisma.invoice.create({
      data: {
        subscriptionId,
        amount: data.amount,
        currency: data.currency || 'USD',
        status: data.status,
        pdfUrl: data.pdfUrl || null,
      },
    });
  }

  static async getUsageTracking(organizationId: string) {
    const [paperCount, tokenAgg, storageAgg] = await Promise.all([
      prisma.generatedPaper.count({ where: { organizationId } }),
      prisma.promptExecution.aggregate({
        where: { organizationId },
        _sum: { tokensPrompt: true, tokensCompletion: true },
      }),
      prisma.storedFile.aggregate({
        where: { organizationId },
        _sum: { sizeBytes: true },
      }),
    ]);

    const tokensUsed =
      (tokenAgg._sum.tokensPrompt ?? 0) + (tokenAgg._sum.tokensCompletion ?? 0);
    const storageUsedMb = (storageAgg._sum.sizeBytes ?? 0) / (1024 * 1024);

    // 4. Plan Limits
    const sub = await this.getSubscriptionByOrganization(organizationId);
    const planConfig = BILLING_PLANS[sub.plan] || BILLING_PLANS.FREE;

    return {
      organizationId,
      plan: sub.plan,
      status: sub.status,
      usage: {
        generations: paperCount,
        storageMb: storageUsedMb,
        tokens: tokensUsed,
      },
      limits: {
        generations: planConfig.maxGenerations,
        storageMb: planConfig.maxStorageMb,
        tokens: planConfig.maxTokens,
      },
    };
  }
}

'use client';

import React from 'react';
import Link from 'next/link';
import { Card, EmptyState, PageHeader } from '@/design-system';

interface NotAvailableProps {
  title: string;
  subtitle?: string;
  heading?: string;
  description: string;
  icon?: React.ReactNode;
  links?: { href: string; label: string }[];
}

/** A page whose feature has no backend yet. It says so instead of showing sample data. */
export function NotAvailable({ title, subtitle, heading = 'Not available yet', description, icon, links = [] }: NotAvailableProps) {
  return (
    <div className="mx-auto w-full max-w-[1200px] p-4 md:p-8">
      <PageHeader title={title} subtitle={subtitle} />
      <Card>
        <EmptyState icon={icon} title={heading} description={description} />
        {links.length > 0 && (
          <nav aria-label="Related pages" className="flex flex-wrap justify-center gap-4 pb-6">
            {links.map((link) => (
              <Link key={link.href} href={link.href} className="ds-focus rounded text-sm font-semibold underline underline-offset-4">
                {link.label}
              </Link>
            ))}
          </nav>
        )}
      </Card>
    </div>
  );
}

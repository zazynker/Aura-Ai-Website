import { supabase } from './supabase';
import type { TemplateCreemProduct } from './singleGenerationQuote';

async function requestTemplateCreem(body: Record<string, string>, signal?: AbortSignal) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Sign in to access Creem products.');
  const response = await fetch('/api/creem-billing', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Could not verify Creem products.');
  return data;
}

export async function fetchTemplateCreemProducts(signal: AbortSignal): Promise<{ products: TemplateCreemProduct[]; partial: boolean }> {
  const data = await requestTemplateCreem({ kind: 'template_products' }, signal);
  if (!Array.isArray(data.products)) throw new Error('Could not load Creem products.');
  return { products: data.products, partial: data.partial === true };
}

export async function validateTemplateCreemProduct(templateId: string, versionId: string) {
  await requestTemplateCreem({ kind: 'validate_template_product', templateId, versionId });
}

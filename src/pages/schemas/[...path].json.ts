import type { APIRoute } from 'astro';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../lib/dataset.ts';

// Serves schemas/ unchanged, at the address each schema gives in `$id`.
const DIR = join(ROOT, 'schemas');

export function getStaticPaths() {
  return readdirSync(DIR, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({ params: { path: file.split('\\').join('/').slice(0, -'.json'.length) } }));
}

export const GET: APIRoute = ({ params }) =>
  new Response(readFileSync(join(DIR, `${params['path']}.json`), 'utf8'), {
    headers: { 'Content-Type': 'application/schema+json; charset=utf-8' },
  });

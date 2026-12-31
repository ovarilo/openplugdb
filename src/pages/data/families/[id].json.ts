import type { APIRoute } from 'astro';
import { exportFamilies } from '../../../lib/export.ts';
import { dataset, families } from '../../../lib/site-data.ts';

// One JSON document per family, identical to its entry in connectors.json.
export function getStaticPaths() {
  return families().map((f) => ({ params: { id: f.id } }));
}

const exported = exportFamilies(dataset());

export const GET: APIRoute = ({ params }) => {
  const family = exported.find((f) => f.id === params.id);
  return new Response(`${JSON.stringify(family, null, 2)}\n`, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};

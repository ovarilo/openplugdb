// Prints the coverage and provenance report as Markdown (docs/validation.md).
// Usage: bun scripts/report.ts
import { coverageMarkdown, coverageReport } from '../src/lib/coverage.ts';
import { loadDataset } from '../src/lib/dataset.ts';

process.stdout.write(coverageMarkdown(coverageReport(loadDataset())));

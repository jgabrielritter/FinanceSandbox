/**
 * Build check for what a learner downloads before the first page appears.
 * Fails `npm run build` (and so `npm run check`) when:
 *  - any JavaScript chunk is over Vite's 500 kB warning size;
 *  - the JavaScript loaded up front (the entry and its static imports) is over
 *    its gzip budget;
 *  - code meant to load on first use (lesson text, exercise simulation and
 *    scoring) has been pulled into that up-front JavaScript by a static import.
 * Raise the budget deliberately, with a note in KNOWN-ISSUES, rather than to
 * make a build pass. See docs/technical/TECHNICAL-ARCHITECTURE.md (Bundles).
 */
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

export interface BundleBudget {
  /** Largest gzip size, in bytes, of all JavaScript loaded up front. */
  initialGzipBytes: number;
  /** Largest raw size, in bytes, of any one JavaScript chunk. */
  chunkBytes: number;
  /** Module paths that must only ever load on demand. */
  lazyOnly: RegExp[];
}

const kB = (bytes: number) => `${(bytes / 1000).toFixed(1)} kB`;

export function bundleBudget(budget: BundleBudget): Plugin {
  let log: (message: string) => void = () => {};
  return {
    name: 'finance-sandbox:bundle-budget',
    apply: 'build',
    configResolved(config) {
      log = (message) => config.logger.info(message);
    },
    generateBundle(_options, bundle) {
      const chunks = new Map(Object.values(bundle).flatMap((file) => (file.type === 'chunk' ? [[file.fileName, file] as const] : [])));
      const problems: string[] = [];

      for (const chunk of chunks.values()) {
        const size = Buffer.byteLength(chunk.code);
        if (size > budget.chunkBytes) problems.push(`${chunk.fileName} is ${kB(size)}; the limit for one chunk is ${kB(budget.chunkBytes)}.`);
      }

      // Up-front JavaScript: every entry chunk and everything it imports statically.
      const initial = new Set<string>();
      const visit = (fileName: string) => {
        if (initial.has(fileName) || !chunks.has(fileName)) return;
        initial.add(fileName);
        chunks.get(fileName)!.imports.forEach(visit);
      };
      for (const chunk of chunks.values()) if (chunk.isEntry) visit(chunk.fileName);

      let initialGzip = 0;
      for (const fileName of initial) {
        const chunk = chunks.get(fileName)!;
        initialGzip += gzipSync(chunk.code).length;
        for (const id of chunk.moduleIds) {
          if (budget.lazyOnly.some((pattern) => pattern.test(id))) {
            problems.push(`${id.replace(process.cwd() + '/', '')} should load on demand but is in up-front chunk ${fileName}.`);
          }
        }
      }
      if (initialGzip > budget.initialGzipBytes) {
        problems.push(`Up-front JavaScript is ${kB(initialGzip)} gzip; the budget is ${kB(budget.initialGzipBytes)}.`);
      }

      if (problems.length) this.error(`Bundle budget exceeded:\n  - ${problems.join('\n  - ')}`);
      log(`Up-front JavaScript: ${kB(initialGzip)} gzip in ${initial.size} files (budget ${kB(budget.initialGzipBytes)}).`);
    },
  };
}

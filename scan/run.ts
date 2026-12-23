// Läuft in der GitHub Action von investor-data: vite-node scan/run.ts <raw.json> <scan.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { parseRules } from '../src/engine/config';
import { directory, scan, type Raw } from '../src/engine/scan';

const [from, to] = process.argv.slice(-2);
const rules = parseRules(readFileSync(new URL('../config/rules.yaml', import.meta.url), 'utf8'));
const raw = JSON.parse(readFileSync(from, 'utf8')) as Raw;
const out = scan(raw, rules, new Date().toISOString().slice(0, 10));
writeFileSync(to, JSON.stringify(out));
writeFileSync(to.replace(/scan\.json$/, 'scan-status.json'), JSON.stringify({ schema: 1, finishedAt: out.finishedAt, request: out.request }));
writeFileSync(to.replace(/scan\.json$/, 'names.json'), JSON.stringify(directory(raw)));
for (const l of out.lists) console.log(`${l.name}: ${l.total} Werte, ${l.signals} mit Chartsignal, ${l.failed} ohne gültige Kurse`);

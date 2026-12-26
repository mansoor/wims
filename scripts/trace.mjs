/** Builds docs/TRACEABILITY.md from the requirements, code comments and test titles. --check fails if it is out of date. */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(ts|tsx|mjs|js|sh|ya?ml|swift)$/.test(f) && !f.includes('mockups') && f !== 'scripts/trace.mjs');
const read = (f) => readFileSync(f, 'utf8');
const requirements = [
  ...read('docs/requirements/WIMS requirements.md').matchAll(/^\| ([A-Z]{2,3}-\d+) \| (.+?) \| (Must|Should|Later) \|$/gm),
].map((m) => ({ id: m[1], text: m[2].replace(/\*\*/g, ''), priority: m[3] }));
const acceptance = [...read('docs/requirements/WIMS requirements.md').matchAll(/^(\d+)\. \*\*(.+?):\*\* /gm)].map((m) => ({
  id: `AT-${m[1]}`,
  text: m[2],
}));

const plan = read('docs/PLAN.md');
const stageOf = {};
let stage = 0;
for (const line of plan.split('\n')) {
  stage = Number(/^## Stage (\d)/.exec(line)?.[1] ?? stage);
  for (const m of line.matchAll(/([A-Z]{2,3})-(\d+)(?: to (\d+))?((?:, \d+(?: to \d+)?)*)/g)) {
    const add = (a, b = a) => {
      for (let i = +a; i <= +b; i++) stageOf[`${m[1]}-${i}`] ??= stage;
    };
    add(m[2], m[3]);
    for (const x of m[4].matchAll(/, (\d+)(?: to (\d+))?/g)) add(x[1], x[2]);
  }
}
const isTest = (f) => /\.test\.tsx?$|\.spec\.ts$|^e2e\/|maestro|^scripts\/check-/.test(f);
const code = {};
const tests = {};
const manual = {};
for (const f of files) {
  for (const line of read(f).split('\n')) {
    for (const m of line.matchAll(/\b([A-Z]{2,3}-\d+)(?: to (?:[A-Z]{2,3}-)?(\d+))?\b/g)) {
      const [prefix, from] = m[1].split('-');
      for (let i = +from; i <= +(m[2] ?? from); i++) {
        const target = isTest(f) ? tests : code;
        // Only test titles count as tests, not comments inside them.
        if (isTest(f) && !/\b(it|test|describe|step)(\.\w+)?\(|^#|^\s*- (runFlow|label)|label:/.test(line)) continue;
        (target[`${prefix}-${i}`] ??= new Set()).add(f);
      }
    }
  }
}
for (const m of (() => {
  try {
    return read('docs/MANUAL_CHECKS.md');
  } catch {
    return '';
  }
})().matchAll(/^\| ([A-Z]{2,3}-\d+) \| .* \| (.+?) \|$/gm))
  manual[m[1]] = m[2];

const list = (set) =>
  set
    ? [...set]
        .sort()
        .slice(0, 3)
        .map((f) => `\`${f.replace(/^(packages|apps)\//, '')}\``)
        .join(', ') + (set.size > 3 ? ` +${set.size - 3}` : '')
    : '';
const state = (r) =>
  tests[r.id] ? 'Tested' : manual[r.id] ? `Checked by hand: ${manual[r.id]}` : r.priority === 'Later' ? 'Not in version 1' : 'To do';
const rows = requirements.map(
  (r) =>
    `| ${r.id} | ${r.priority} | ${r.priority === 'Later' ? '' : (stageOf[r.id] ?? '')} | ${r.text} | ${list(code[r.id])} | ${list(tests[r.id])} | ${state(r)} |`,
);
const missing = requirements.filter((r) => r.priority !== 'Later' && !stageOf[r.id]);
const must = requirements.filter((r) => r.priority === 'Must');
const out = `# Traceability

Built by \`pnpm trace\` from requirement IDs in the plan, code comments and test titles. Do not edit by hand. CI runs every test listed here, so "Tested" means the test exists and passes on the main branch.

Must: ${must.filter((r) => tests[r.id] || manual[r.id]).length} of ${must.length} tested. Should: ${requirements.filter((r) => r.priority === 'Should' && (tests[r.id] || manual[r.id])).length} of ${requirements.filter((r) => r.priority === 'Should').length} tested. Acceptance tests: ${acceptance.filter((a) => tests[a.id]).length} of ${acceptance.length} automated.

## Acceptance tests

| Test | Name | Automated in |
| --- | --- | --- |
${acceptance.map((a) => `| ${a.id} | ${a.text} | ${list(tests[a.id]) || 'To do'} |`).join('\n')}

## Requirements

| ID | Priority | Stage | Requirement | Code | Tests | State |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}
`;
if (missing.length) {
  console.error(`No stage in docs/PLAN.md for: ${missing.map((r) => r.id).join(', ')}`);
  process.exit(1);
}
if (process.argv.includes('--check')) {
  if (read('docs/TRACEABILITY.md').replace(/\r/g, '') !== out) {
    console.error('docs/TRACEABILITY.md is out of date. Run pnpm trace.');
    process.exit(1);
  }
} else writeFileSync('docs/TRACEABILITY.md', out);
console.log(out.split('\n')[4]);
if (process.argv.includes('--todo'))
  console.log(
    'No test:',
    requirements
      .filter((r) => r.priority !== 'Later' && !tests[r.id] && !manual[r.id])
      .map((r) => `${r.id}${r.priority === 'Should' ? '?' : ''}`)
      .join(' '),
    acceptance
      .filter((a) => !tests[a.id])
      .map((a) => a.id)
      .join(' '),
  );

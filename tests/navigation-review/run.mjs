/** Generate an offline review from a prepared browser build. */
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {capture} from './capture.mjs';
import {review} from './review.mjs';

const [root, destination, baseline] = process.argv.slice(2);
if (!root || !destination)
    throw new Error('Usage: node tests/navigation-review/run.mjs BUILT_MOVY OUT_DIR [PREVIOUS_SNAPSHOT.json]');
const snapshot = await capture(resolve(root));
const previous = baseline ? JSON.parse(readFileSync(baseline, 'utf8')) : null;
const evaluate = data => ({...data, ...review(data)});
const result = evaluate(snapshot);
const payload = {current: result, previous: previous && evaluate(previous)};
const template = readFileSync(new URL('./report.html', import.meta.url), 'utf8');
const output = resolve(destination);
mkdirSync(output, {recursive: true});
const save = (file, contents) => writeFileSync(resolve(output, file), contents);
save('snapshot.json', JSON.stringify(snapshot));
save('review.json', JSON.stringify(review(snapshot), null, 2));
save('HarmonyBus_Navigation_Review.html', template.replace('/*REVIEW_DATA*/', () =>
    JSON.stringify(payload).replaceAll('<', '\\u003c')));
const {stats, issues, checks} = result;
console.log('Reviewed', stats.panels, 'panels,', stats.groups, 'groups,', stats.grouped, 'Back paths,',
    checks.length, 'task destinations and', stats.headers, 'headers in both fonts.');
for (const item of issues) {
    console.log(item.error ? 'FAIL' : 'REVIEW', item.kind, item.mode, item.label, item.face ?? '', item.detail);
    if (item.error) process.exitCode = 1;
}

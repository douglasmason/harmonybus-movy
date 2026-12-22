import assert from 'node:assert/strict';
import test from 'node:test';
import {review} from './review.mjs';

function panel(title, key, block = title) {
    return {title, level: key, controls: [{key}], faces: {Mixed: {shown: title}, Block: {shown: block}}};
}
function fixture() {
    return {modes: [{mode: 'Example', sections: [
        {id: 'Core', label: 'Core', pages: [panel('Main', 'volume'), panel('More', 'pan')]},
        {id: 'Conductor', label: 'Conductor Setup', pages: [panel('Key', 'key')]},
        {id: 'Setup', label: 'Setup', pages: [panel('Key', 'local'), panel('Track', 'role')]},
    ]}]};
}
const task = ['Choose a track', 'Example', 'Setup', 'role', 'role', 1];
test('counts turns from the first panel and keeps sparse or similar groups advisory', () => {
    const {checks, issues} = review(fixture(), [task]);
    assert.equal(checks[0].turns, 4);
    assert.equal(checks[0].clicks, 1);
    assert.deepEqual(issues.map(item => item.kind), ['Sparse opening', 'Overlapping names', 'Sparse opening']);
    assert.deepEqual(issues[1].related, ['Conductor']);
    assert.ok(issues.every(item => !item.error));
});
test('identical visible titles in one font are caught within the same group only', () => {
    const data = fixture();
    data.modes[0].sections[2].pages = [panel('Expression','expr','SOURCE..'), panel('Automation','auto','SOURCE..')];
    const failures = review(data, []).issues.filter(item => item.error);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].face, 'Block');
    assert.deepEqual(failures[0].positions, [0, 1]);
});
test('a matching key in the wrong group, panel or slot cannot pass a task', () => {
    for (const [index,value] of [[2,'Core'], [3,'local'], [5,2]]) {
        const {issues,checks} = review(fixture(), [task.with(index, value)]);
        assert.equal(checks.length, 0);
        assert.ok(issues.some(item => item.error && item.kind === 'Missing route'));
    }
});
test('duplicate sibling group labels are failures even if whitespace or case differs', () => {
    const data = fixture();
    data.modes[0].sections[2].label = ' conductor   SETUP ';
    assert.ok(review(data, []).issues.some(item => item.error && item.kind === 'Duplicate group'));
});

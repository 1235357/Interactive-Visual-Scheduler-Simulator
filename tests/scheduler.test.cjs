const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const source = name => readFileSync(join(__dirname, '..', 'docs', name), 'utf8');
const html = source('index.html').replace('<script src="script_new.js"></script>',
  () => '<script>' + source('script_new.js') + '</script>');
const key = 'scheduler-simulator-config-v1';

// Run the shipped scripts with a local DOM. No external resource loading.
async function lab(t, {saved, blocked, path = ''} = {}) {
  const dom = new JSDOM(html, {
    url: 'https://example.test/scheduler/' + path,
    runScripts: 'dangerously',
    beforeParse(w) {
      w.HTMLElement.prototype.scrollIntoView = function () { w.scrolledTo = this; };
      if (saved) w.localStorage.setItem(key, JSON.stringify(saved));
      if (blocked) {
        w.console.warn = () => {};
        Object.defineProperty(w, 'localStorage', { get() { throw Error('storage disabled'); } });
      }
    }
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  await new Promise(resolve => w.document.addEventListener('DOMContentLoaded', resolve));
  const $ = selector => w.document.querySelector(selector);
  const list = selector => [...w.document.querySelectorAll(selector)];
  return {w, $, list, time:() => $('#order-wait').textContent,
    order:() => list('#order-slots li').map(li => li.firstChild.data)};
}

test('the first different dispatch agrees with the full six-rule comparison', async t => {
  const {w, $, list, time, order} = await lab(t);
  assert.equal($('#process-count').textContent, '4 processes');
  assert.deepEqual(order(), ['P1', 'P2', 'P3', 'P4']);
  assert.match(time(), /5\.75/);
  assert.equal($('.first-change span').textContent, '8–16');
  assert.deepEqual(list('#order-slots progress').map(bar => [bar.value,bar.max]), [[5,8],[3,8],[8,8],[6,8]]);
  assert.match($('#order-decision').textContent, /P3 \(8 units\).*P4 \(6 units\)/);
  const original = w.localStorage.getItem(key);
  $('[data-order="sjf"]').click();
  assert.equal($('.first-change span').textContent, '8–14');
  assert.equal($('.first-change progress').value, 6);
  assert.match($('#order-decision').textContent, /P4 \(6 units\).*P3 \(8 units\)/);
  assert.deepEqual(order(), ['P1', 'P2', 'P4', 'P3']);
  assert.match(time(), /5\.25/);
  assert.equal(w.localStorage.getItem(key), original);
  $('#choose-compare').click();
  w.runComparison();
  const rows = list('#compare-table tbody tr');
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.slice(0,2).map(row => row.cells[1].textContent), ['5.75', '5.25']);
});

test('saved custom list and quantum survive reload and preview, including idle time', async t => {
  const saved = {algo:'rr', quantum:7, processes:[{name:'A',arrival:2,burst:4,priority:0}]};
  const {w, $, time, order} = await lab(t, {saved});
  assert.deepEqual(order(), ['Idle','A']);
  assert.match(time(), /0\.00/);
  $('[data-order="sjf"]').click();
  assert.equal($('#quantum').value, '7');
  assert.equal($('#algo-rr').checked, true);
  assert.deepEqual(JSON.parse(w.localStorage.getItem(key)), saved);
  $('#pname').value = 'B';
  $('#arrival').value = 2;
  $('#burst').value = 1;
  w.addProcess();
  assert.deepEqual(order(), ['Idle','B','A']);
  assert.deepEqual([...w.document.querySelectorAll('#order-slots progress')].map(bar => [bar.value,bar.max]), [[2,4],[1,4],[4,4]]);
  assert.match($('#order-decision').textContent, /B \(1 unit\).*A \(4 units\)/);
  assert.match(time(), /0\.50/);
  $('[aria-label="Remove A"]').click();
  assert.deepEqual(order(), ['Idle','B']);
  assert.match($('#order-decision').textContent, /same order/);
});

test('explicitly cleared state stays empty, and unavailable storage still allows the example', async t => {
  const a = await lab(t);
  a.w.clearProcesses();
  assert.equal(a.time(),'');
  assert.equal(a.$('[data-order="sjf"]').disabled, true);
  const b = await lab(t, {saved:JSON.parse(a.w.localStorage.getItem(key))});
  assert.deepEqual(b.order(),[]);
  const c = await lab(t, {blocked:true});
  assert.equal(c.order().length,4);
  c.$('[data-order="sjf"]').click();
  assert.match(c.time(), /5\.25/);
});

test('keyboard and nested bookmarks reveal the right panel without running it', async t => {
  const {w, $, list} = await lab(t,{path:'?present=1#heft-graph'});
  assert.equal(w.scrolledTo.id, 'heft-graph');
  assert.equal($('.tab-content.active').id,'tab-heft');
  assert.equal($('#heft-graph').children.length,0);
  const press = key => $('.tab-btn.active').dispatchEvent(new w.KeyboardEvent('keydown',{key}));
  for (const [key, panel] of [['ArrowRight','setup'],['End','heft'],['ArrowLeft','compare'],['Home','setup']]) {
    press(key);
    assert.equal(w.document.activeElement.id,'choose-' + panel);
    assert.equal($('.tab-content.active').id,'tab-' + panel);
    assert.equal(list('.tab-btn[aria-selected="true"]').length,1);
    assert.equal(list('.tab-btn[tabindex="0"]').length,1);
    assert.equal(w.location.hash,'#tab-' + panel);
    assert.equal(w.location.search,'?present=1');
  }
  assert.equal(w.history.length,1);
});

test('teaching mode leaves its stop control available', async t => {
  const {w,$} = await lab(t);
  const btn = $('#btn-teaching-mode');
  btn.click();
  assert.equal(btn.textContent, 'Stop Teaching Mode');
  assert.equal(btn.disabled, false);
  btn.click();
  assert.equal(btn.textContent,'Teaching Mode');
  assert.equal($('#btn-play').disabled,false);
  w.runHeftExample();
  assert.ok($('#heft-graph svg'));
});

test('step through the preview without replacing the saved rule or carrying stale results', async t => {
  const {w,$,list} = await lab(t);
  $('#algo-rr').click();
  const before = w.localStorage.getItem(key);
  w.runComparison();
  $('[data-order="sjf"]').click();
  $('#order-run').click();
  assert.equal(w.document.activeElement.id, 'choose-simulate');
  assert.match($('#sim-title').textContent,/Shortest Job First/);
  assert.equal(w.localStorage.getItem(key),before);
  assert.deepEqual(list('#gantt .gantt-box').map(box => box.firstChild.textContent), ['P1','P2','P4','P3']);
  assert.equal(list('#gantt .pending').length,3);
  $('#btn-step').click();
  $('#btn-step').click();
  assert.equal($('#current-time').textContent,'8');
  assert.equal($('#gantt .current').firstChild.textContent,'P4');
  $('#choose-setup').click();
  $('[aria-label="Remove P4"]').click();
  assert.equal(list('#gantt .gantt-box, #compare-table tbody tr, #result-table tbody tr').length,0);
  assert.equal($('#btn-play').disabled,true);
  assert.equal($('#choose-workload').hidden,false);
  w.proceedToSimulation();
  assert.match($('#sim-title').textContent,/Round Robin/);
  assert.equal(list('#result-table tbody tr').length,3);
});

function expectDispatch({$, list}, time, cpu, waiting) {
  assert.equal($('#current-time').textContent, String(time));
  assert.equal($('#cpu-content .name')?.textContent, cpu);
  assert.deepEqual(list('#queue-content .name').map(tag => tag.textContent), waiting);
  assert.equal(Boolean($('#cpu-content.running')), Boolean(cpu));
  if (cpu) {
    assert.equal($('#gantt [aria-current="step"]').firstChild.textContent, cpu);
    assert.equal($('#decision-log [aria-current="step"] .proc').textContent, cpu);
  }
}

test('time 8 compares both candidates but only the other one waits, without scrolling the page', async t => {
  const view = await lab(t, {path:'?present=1#tab-simulate'});
  const {w, $} = view;
  assert.equal(w.scrolledTo, $('.tabs-container'));
  for (const [rule, chosen, waiting, evidence, end] of [
    ['fcfs', 'P3', 'P4', 'P3 arrived at 2 · P4 arrived at 3', 16],
    ['sjf', 'P4', 'P3', 'P3 needs 8 · P4 needs 6', 14]
  ]) {
    $('#choose-setup').click();
    $('[data-order="' + rule + '"]').click();
    $('#order-run').click();
    assert.equal(w.scrolledTo, $('.tabs-container'));
    w.scrolledTo = null;
    $('#btn-step').click();
    $('#btn-step').click();
    assert.equal(w.scrolledTo, null);
    expectDispatch(view, 8, chosen, [waiting]);
    assert.ok($('#dispatch-options').textContent.includes(evidence));
    assert.equal($('.cpu-label').textContent, 'Running on CPU');
    assert.equal($('#cpu-content .meta').textContent, '8–' + end);
    assert.equal($('#queue-content .meta').textContent, rule === 'fcfs' ? '6 left' : '8 left');
    assert.ok($('#step-explanation').textContent.includes('Waiting after dispatch ' + waiting));
    assert.match($('#step-explanation .step-decision').textContent, /Before dispatch.*P3.*P4/);
  }
});

test('round robin queues arrivals through the slice boundary before the interrupted job', async t => {
  const saved = {algo:'rr', quantum:2, processes:[
    {name:'A',arrival:0,burst:5}, {name:'B',arrival:1,burst:3}, {name:'C',arrival:2,burst:2}
  ]};
  const view = await lab(t, {saved});
  const {w, $} = view;
  w.proceedToSimulation();
  for (const [time, job, queue] of [
    [0,'A',[]], [2,'B',['C','A']], [4,'C',['A','B']], [6,'A',['B']], [8,'B',['A']], [9,'A',[]]
  ]) {
    expectDispatch(view, time, job, queue);
    assert.ok($('#dispatch-options').textContent.endsWith([job, ...queue].join(' → ')));
    $('#btn-step').click();
  }
  expectDispatch(view, 10, undefined, []);
  assert.equal($('#sim-status-text').textContent, 'Finished');
  assert.equal($('#gantt .current'), null);
  assert.equal(view.list('#gantt .gantt-box').length, 6);
  assert.equal(view.list('.metrics-so-far-table tbody tr').length, 3);
  $('#btn-step').click();
  expectDispatch(view, 10, undefined, []);
  $('#btn-reset').click();
  expectDispatch(view, 0, 'A', []);
});

test('a preempted job returns to the queue with its remaining CPU time', async t => {
  const saved = {processes:[
    {name:'A',arrival:0,burst:5,priority:3}, {name:'B',arrival:1,burst:2,priority:1}
  ]};
  const view = await lab(t, {saved});
  for (const rule of ['srtf', 'priority']) {
    view.w.proceedToSimulation(rule);
    expectDispatch(view, 0, 'A', []);
    view.$('#btn-step').click();
    expectDispatch(view, 1, 'B', ['A']);
    assert.equal(view.$('#queue-content .meta').textContent, '4 left');
    view.$('#btn-step').click();
    expectDispatch(view, 3, 'A', []);
    view.$('#btn-step').click();
    expectDispatch(view, 7, undefined, []);
  }
});

test('initial and mid-run idle are different from completion under all six rules', async t => {
  const saved = {quantum:2, processes:[{name:'A',arrival:2,burst:1}, {name:'B',arrival:6,burst:1}]};
  const view = await lab(t, {saved});
  const {$, w, list} = view;
  for (const rule of ['fcfs','sjf','hrrn','srtf','priority','rr']) {
    w.proceedToSimulation(rule);
    expectDispatch(view, 0, undefined, []);
    assert.equal($('#cpu-content').textContent, 'Idle 0–2');
    $('#btn-step').click();
    expectDispatch(view, 2, 'A', []);
    $('#btn-step').click();
    expectDispatch(view, 3, undefined, []);
    assert.match($('#step-explanation').textContent, /next arrival is at time 6/);
    assert.equal(list('.metrics-so-far-table tbody tr').length, 1);
    $('#btn-step').click();
    expectDispatch(view, 6, 'B', []);
    $('#btn-step').click();
    expectDispatch(view, 7, undefined, []);
    assert.equal($('#cpu-content').textContent, 'Finished');
    assert.equal(list('.metrics-so-far-table tbody tr').length, 2);
  }
});

test('autoplay ends on the completion boundary and Play can start again', async t => {
  const view = await lab(t, {saved:{algo:'fcfs', processes:[{name:'A',arrival:0,burst:3}]}});
  const {w, $} = view;
  w.proceedToSimulation();
  const timers = [];
  w.setTimeout = callback => timers.push(callback);
  $('#btn-play').click();
  assert.equal($('#sim-status-text').textContent, 'Running');
  const advance = timers.shift();
  advance();
  expectDispatch(view, 3, undefined, []);
  assert.equal($('#sim-status-text').textContent, 'Finished');
  assert.equal(timers.length, 0);
  $('#btn-play').click();
  expectDispatch(view, 0, 'A', []);
  $('#btn-pause').click();
  assert.equal($('#sim-status-text').textContent, 'Paused');
});

test('saved duplicate labels and a process called Idle remain distinguishable', async t => {
  const saved = {algo:'rr', quantum:1, processes:['<A>', '<A>', 'Idle'].map(name => ({name,arrival:0,burst:1}))};
  const view = await lab(t, {saved});
  view.w.proceedToSimulation();
  expectDispatch(view, 0, '<A>', ['<A> (2)', 'Idle (2)']);
  assert.equal(view.$('#result-table td').textContent, '<A>');
  assert.ok(view.$('#step-explanation').textContent.includes('<A> (2)'));
  view.$('#btn-step').click();
  expectDispatch(view, 1, '<A> (2)', ['Idle (2)']);
  view.$('#btn-step').click();
  expectDispatch(view, 2, 'Idle (2)', []);
});

test('mean wait compares the same input, retains a common scale and clears with it', async t => {
  const {w, $, list} = await lab(t);
  const means = () => list('#wait-comparison b').map(b => b.textContent);
  const bars = () => list('#wait-comparison progress').map(b => [b.value, b.max]);
  assert.deepEqual(means(), ['5.75','5.25']);
  assert.deepEqual(bars(), [[5.75,5.75],[5.25,5.75]]);
  $('[data-order="sjf"]').click();
  assert.equal($('#wait-comparison .selected-rule b').textContent, '5.25');
  assert.deepEqual(means(), ['5.75','5.25']);
  w.clearProcesses();
  assert.equal($('#wait-comparison').hidden, true);
  $('#pname').value = 'Only';
  $('#arrival').value = 0;
  $('#burst').value = 4;
  w.addProcess();
  assert.deepEqual(bars(), [[0,1],[0,1]]);
  assert.equal($('#wait-comparison').hidden, false);
});

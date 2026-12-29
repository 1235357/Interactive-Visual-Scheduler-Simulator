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

const gapDag = 'A 12\nB 12 A\nC 9 A\nH 6 A\nD 5';

test('the editable HEFT example shows how one added dependency closes a gap', async t => {
  const {w, $, list} = await lab(t);
  $('#choose-heft').click();
  const input = $('#heft-dag-input');
  assert.equal(input.value, gapDag);
  assert.equal($('#heft-graph').tabIndex, 0);
  const run = $('[onclick="runHeftCustom()"]');
  run.click();
  assert.match($('#heft-info').textContent, /22 time units/);
  assert.deepEqual(list('#heft-gantt .gantt-box[data-processor-id="VM1"]').map(e => e.dataset.taskId), ['D','C']);
  const d = $('#heft-gantt button[data-task-id="D"]');
  d.click();
  assert.match($('#heft-step-explanation').textContent, /before C starts at 12/);
  assert.match($('#heft-step-explanation').textContent, /20 \+ 5\/1\.2 ≈ 24\.17/);
  assert.equal($('#heft-graph .heft-node.current').dataset.taskId, 'D');
  input.value += ' A';
  run.click();
  assert.match($('#heft-info').textContent, /24\.17 time units/);
  const after = $('#heft-gantt .gantt-box[data-task-id="D"]');
  assert.equal(after.dataset.processorId, 'VM3');
  assert.equal(+after.dataset.start, 20);
  w.runHeftExample();
  assert.equal(input.value, gapDag + ' A');
  assert.equal(list('#heft-gantt button').length, 6);
});

// Each straight segment or cubic lies inside its endpoints' and control points'
// bounding box. Check those bounds against the actual nodes and caption rows.
function checkHeftEdges($, list, count) {
  const svg = $('#heft-graph svg');
  const boxes = [];
  for (const node of list('.heft-node')) {
    const shape = node.firstElementChild, meta = node.querySelector('.meta');
    const x = +meta.getAttribute('x'), y = +node.querySelector('.id').getAttribute('y');
    const rx = +shape.getAttribute('r') || +shape.getAttribute('width') / 2;
    const ry = +shape.getAttribute('r') || +shape.getAttribute('height') / 2;
    const half = (meta.getComputedTextLength?.() || 8 * meta.textContent.length) / 2;
    const baseline = +meta.getAttribute('y');
    boxes.push([x - rx, y - ry, x + rx, y + ry], [x - half, baseline - 12, x + half, baseline + 4]);
  }
  for (const [l, t, r, b] of boxes) {
    assert.ok(l > 0 && t > 0 && r < +svg.getAttribute('width') && b < +svg.getAttribute('height'));
  }
  const edges = list('.heft-edge');
  assert.equal(edges.length, count);
  const marker = $('#heft-arrow');
  assert.equal(marker.getAttribute('markerUnits'), 'userSpaceOnUse');
  const tips = new Map();
  for (const edge of edges) {
    assert.equal(edge.getAttribute('marker-end'), 'url(#heft-arrow)');
    const commands = edge.getAttribute('d').match(/[MHVC][^MHVC]+/g);
    const coords = cmd => cmd.slice(1).trim().split(/\s+/).map(Number);
    let [x, y] = coords(commands.shift());
    for (const cmd of commands) {
      const [a,b,c,d,e,f] = coords(cmd);
      const xs = cmd[0] === 'C' ? [x,a,c,e] : [x, cmd[0] === 'H' ? a : x];
      const ys = cmd[0] === 'C' ? [y,b,d,f] : [y, cmd[0] === 'V' ? a : y];
      for (const [l, t, r, bottom] of boxes) {
        assert.ok(Math.max(...xs) < l || Math.min(...xs) > r ||
          Math.max(...ys) < t || Math.min(...ys) > bottom, edge.outerHTML);
      }
      if (cmd === commands.at(-1)) assert.ok(cmd[0] === 'H' && a - x >= +marker.getAttribute('markerWidth'));
      x = xs.at(-1);
      y = ys.at(-1);
    }
    const arrivals = tips.get(edge.dataset.to) || [];
    assert.ok(arrivals.every(other => Math.abs(y - other) > +marker.getAttribute('markerHeight')));
    tips.set(edge.dataset.to, [...arrivals, y]);
  }
}

test('HEFT arrows clear the weight and rank captions on both built-in diagrams', async t => {
  const {w, $, list} = await lab(t);
  $('#choose-heft').click();
  w.runHeftCustom();
  assert.equal($('.heft-node[data-task-id="A"] .meta').textContent, 'w 12 · r 30');
  checkHeftEdges($, list, 3);
  w.runHeftExample();
  checkHeftEdges($, list, 7);
});

test('HEFT separates skip-level arrows, including long task names and multiple parents', async t => {
  const {w, $, list} = await lab(t);
  const run = dag => {
    $('#heft-dag-input').value = dag;
    w.runHeftCustom();
  };
  run('A 6\nB 6 A\nC 6 B');
  assert.match($('#heft-info').textContent, /15 time units/);
  checkHeftEdges($, list, 2);
  for (const id of ['C', 'CUSTOMER_ORDER_IMPORT_FINAL']) {
    run('A 6\nB 6 A\n' + id + ' 6 A,B');
    assert.match($('#heft-info').textContent, /15 time units/);
    checkHeftEdges($, list, 3);
    const last = list('.heft-node').at(-1);
    assert.equal(last.querySelector('.id').textContent, id);
    assert.match(last.getAttribute('aria-label'), /Parents A, B/);
    if (id !== 'C') assert.ok(+last.querySelector('rect').getAttribute('width') >= 8 * id.length);
    list('#heft-gantt button').find(button => button.dataset.taskId === id).click();
    assert.deepEqual(list('.heft-edge.current').map(e => e.dataset.from), ['A', 'B']);
    w.highlightHeftGraphNode('A', 'rank');
    assert.deepEqual(list('.heft-edge.current').map(e => e.dataset.to), ['B', id]);
  }
  // Emulate a wide font and four incoming arrows, three of them skipping layers.
  w.SVGElement.prototype.getComputedTextLength = function () { return this.textContent.length * 11; };
  run('A 6\nB 6 A\nC 6 B\nD 6 C\nE 123456.75 A,B,C,D');
  checkHeftEdges($, list, 7);
});

test('HEFT compares insertion windows after rank and data readiness, even before an earlier decision', async t => {
  const {w, $} = await lab(t);
  $('#heft-dag-input').value = gapDag;
  const result = w.computeHeftSchedule(w.parseHeftDagInput());
  const {rank, decisions, schedule} = result;
  assert.deepEqual(Array.from(decisions, d => d.taskId), ['A','B','C','H','D']);
  assert.equal(rank.A, 30);
  assert.equal(rank.C, 10.5);
  assert.deepEqual(Array.from(schedule, s => [s.taskId,s.processorId,s.start,s.end]), [
    ['A','VM3',0,10], ['B','VM3',10,20], ['C','VM1',12,21], ['H','VM2',12,22], ['D','VM1',0,5]
  ]);
  assert.equal(Math.max(...schedule.map(s => s.end)), 22);
  const last = decisions.at(-1);
  assert.deepEqual(Array.from(last.options, o => [o.start,o.end]), [[0,5],[0,5/0.6],[20,20+5/1.2]]);
  const steps = w.buildHeftSteps(result);
  assert.ok(steps.findIndex(s => s.taskId === 'C') < steps.findIndex(s => s.taskId === 'A'));
  assert.match(steps.at(-1).text, /before C/);
});

test('HEFT accepts exact fits between jobs and skips gaps shorter than the computation', async t => {
  const {w, $} = await lab(t);
  for (const [weight,expected] of [[3,9],[3.1,21]]) {
    $('#heft-dag-input').value = gapDag + '\nE 4\nF 4\nG ' + weight;
    const {decisions} = w.computeHeftSchedule(w.parseHeftDagInput());
    const option = decisions.find(d => d.taskId === 'G').options.find(o => o.processorId === 'VM1');
    assert.equal(option.start, expected);
    assert.equal(option.end, expected + weight);
  }
});

test('HEFT waits for every input and charges transfer only across processors', async t => {
  const {w, $} = await lab(t);
  $('#heft-dag-input').value = 'A 12\nB 12 A\nC 9 A\nX 2 B, C';
  const result = w.computeHeftSchedule(w.parseHeftDagInput());
  const x = result.decisions.find(d => d.taskId === 'X');
  assert.deepEqual(Array.from(x.options, o => [o.processorId,o.start,o.compTime]), [
    ['VM1',22,2], ['VM2',23,2/0.6], ['VM3',23,2/1.2]
  ]);
  assert.deepEqual(Array.from(x.options[0].parentImpacts, i => [i.parentId,i.comm,i.readyTime]),
    [['B',2,22], ['C',0,21]]);
  assert.equal(x.chosenProcessorId, 'VM1');
});

test('HEFT draws every task and idle interval on the same makespan and offers a keyboard time key', async t => {
  const {w, $, list} = await lab(t);
  const css = w.document.createElement('style');
  css.textContent = source('style_new.css');
  w.document.head.appendChild(css);
  $('#choose-heft').click();
  $('#heft-dag-input').value = 'A 12\nB 12 A\nC 9 A';
  w.runHeftCustom();
  const c = $('#heft-gantt .gantt-box[data-task-id="C"]');
  assert.equal(w.getComputedStyle(c).position, 'absolute');
  assert.equal(w.getComputedStyle(c.parentElement).position, 'relative');
  assert.match(w.getComputedStyle(c).minWidth, /^0(px)?$/);
  assert.deepEqual(list('.heft-axis span').map(t => t.textContent), ['0', '10.5', '21']);
  assert.ok(Math.abs(parseFloat(c.style.left) - 12/21*100) < 1e-6);
  assert.ok(Math.abs(parseFloat(c.style.width) - 9/21*100) < 1e-6);
  assert.deepEqual(list('#heft-gantt .heft-idle').map(el => [el.dataset.processorId,+el.dataset.start,+el.dataset.end]),
    [['VM1',0,12], ['VM2',0,21], ['VM3',20,21]]);
  for (const track of list('.heft-row-track')) {
    let cursor = 0;
    for (const segment of track.children) {
      assert.ok(Math.abs(parseFloat(segment.style.left) - cursor) < 1e-6);
      cursor += parseFloat(segment.style.width);
    }
    assert.ok(Math.abs(cursor - 100) < 1e-6);
  }
  const key = $('#heft-gantt button[data-task-id="C"]');
  assert.match(key.textContent, /C\s+12–21/);
  key.focus();
  key.click();
  assert.equal(w.document.activeElement, key);
  assert.equal(key.getAttribute('aria-current'), 'step');
  assert.ok(c.classList.contains('current'));
  assert.match($('#heft-step-explanation').textContent, /Place C on VM1/);
  assert.doesNotMatch($('#heft-step-explanation').textContent, /available_time/);
  w.showHeftStep(0);
  assert.equal($('#heft-gantt [aria-current]'), null);
});

test('HEFT keeps a fractional job visible in the key and accepts decimal boundary fits', async t => {
  const {w, $} = await lab(t);
  $('#heft-dag-input').value = 'A 0.0012';
  w.runHeftCustom();
  assert.equal($('#heft-gantt button').textContent, 'A 0–0.001');
  const slot = w.findHeftWindow([{taskId:'B',start:0.3,end:2}], 0.1, 0.2);
  assert.equal(slot.start, 0.1);
  assert.equal(slot.end, 0.3);
});

test('HEFT flags an invalid DAG instead of scheduling incomplete dependencies or retaining stale bars', async t => {
  const {w, $} = await lab(t);
  for (const [dag,problem] of [['A 1 B',/unknown/i], ['A 1\nA 2',/duplicate/i],
    ['A 1 B\nB 1 A',/cycle/i], ['A 0',/weight/i]]) {
    w.runHeftExample();
    $('#heft-dag-input').value = dag;
    w.runHeftCustom();
    assert.match($('#heft-info').textContent, problem);
    assert.equal($('#heft-gantt .gantt-box'), null);
    assert.equal($('#heft-graph svg'), null);
  }
});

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

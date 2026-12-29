/* Nis te gjitha testet njekohesisht, secilin me memorien e vet te perkohshme. */
const { spawn } = require('child_process');
const electron = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const jobs = [['e2e.js', 'A'], ['e2e.js', 'B'], ['e2e.js', 'C'], ['produktet.js', ''], ['shenime.js', ''], ['mjetet.js', '']];
Promise.all(jobs.map(([file, part]) => new Promise(resolve => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'autoservis-test-'));
  const started = Date.now();
  let out = '';
  const child = spawn(electron, [path.join(__dirname, file)], { env: { ...process.env, PART: part, TEST_DATA: data } });
  const timer = setTimeout(() => { out += '\n  FAIL  koha mbaroi (120s)'; child.kill(); }, 120000);
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  child.on('close', code => {
    clearTimeout(timer);
    try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* ende i hapur */ }
    resolve({ name: file + (part && ' ' + part), code, out, passed: (out.match(/^ {2}PASS /gm) || []).length, seconds: Math.round((Date.now() - started) / 1000) });
  });
}))).then(results => {
  results.forEach(r => {
    console.log(`${r.code === 0 ? 'OK  ' : 'KEQ '} ${r.name}: ${r.passed} kontrolle, ${r.seconds}s`);
    if (r.code !== 0) console.log(process.env.VERBOSE ? r.out : r.out.split('\n').filter(l => !l.startsWith('  PASS')).join('\n'));
  });
  const ok = results.every(r => r.code === 0);
  console.log(`${ok ? 'TE GJITHA KALUAN' : 'KA TESTE QE DESHTUAN'} · ${results.reduce((n, r) => n + r.passed, 0)} kontrolle`);
  process.exit(ok ? 0 : 1);
});

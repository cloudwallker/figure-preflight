import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
const args=process.argv.slice(2),cli='node_modules/@playwright/test/cli.js';
const run=(args, env=process.env)=>{const result=spawnSync(process.execPath,[cli,'test','--max-failures=1',...args],{stdio:'inherit',env});if(result.status!==0)process.exit(result.status??1);};
if(args.some(a=>a==='--config'||a.startsWith('--config=')))run(args);
else if(args.some(a=>/^(?:tests[/\\])?(?:measure|font|text-location|responsiveness)(?:\.browser\.spec\.ts)?$/.test(a)))run(['--config','playwright.measure.config.ts',...args]);
else if(args.length)run(args);
else if (process.env.GITHUB_ACTIONS === 'true' && !process.env.FIGURE_PRESSURE_FILTER && !process.env.FIGURE_PRESSURE_RUNS) {
 // Start each pressure group in a fresh runner and browser. Retain all three
 // cold/warm repetitions of each input within the same page and process.
 const {pressureCases, PRESSURE_GROUP_SIZE} = await import('../tests/performance-cases.ts');
 const groups = Math.ceil(pressureCases().length / PRESSURE_GROUP_SIZE);
 const outputs = process.env.FIGURE_TEST_OUTPUT ?? 'test-results';
 run([], {...process.env, FIGURE_TEST_OUTPUT: join(outputs, 'input')});
 for (const suite of ['measure', 'delivery']) {
  const config = ['--config', 'playwright.' + suite + '.config.ts'];
  run([...config, '--grep-invert', '@pressure-matrix'], {...process.env, FIGURE_TEST_OUTPUT: join(outputs, suite)});
  for (let group = 0; group < groups; group++) {
   const label = suite + '-pressure-' + (group + 1);
   const env = {...process.env, FIGURE_PRESSURE_GROUP: String(group), FIGURE_TEST_OUTPUT: join(outputs, label)};
   if (suite === 'delivery') env.FIGURE_DELIVERY_EVIDENCE = join(process.env.FIGURE_DELIVERY_EVIDENCE ?? '.cache/delivery', label);
   if (suite === 'measure' && process.env.FIGURE_EVIDENCE_PREFIX) env.FIGURE_EVIDENCE_PREFIX = process.env.FIGURE_EVIDENCE_PREFIX + '-' + label;
   run([...config, '--grep', '@pressure-matrix'], env);
  }
 }
}
else {run([]);run(['--config','playwright.measure.config.ts']);run(['--config','playwright.delivery.config.ts']);}

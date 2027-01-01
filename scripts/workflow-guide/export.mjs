import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { workflows } from '../../apps/api/src/workflows.ts';

const checkOnly = process.argv.length === 3 && process.argv[2] === '--check';
assert.ok(process.argv.length === 2 || checkOnly, 'Expected --check or no arguments');
const read = (file) => readFileSync(file, 'utf8');
const out = 'docs/references/claims-workflow-catalog';
const template = read('scripts/workflow-guide/walkthrough.template');
const logo =
  template.match(/<img src="data:image\/svg\+xml;base64,[^"]+"/)[0] + ' alt="Rezilient">';
const server = await createServer({
  root: 'apps/web',
  configFile: false,
  appType: 'custom',
  esbuild: { jsx: 'automatic' },
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const browser = await chromium.launch();
try {
  const { WorkflowGuide } = await server.ssrLoadModule('/src/WorkflowGuide.tsx');
  const { workflowSteps } = await server.ssrLoadModule('/src/WorkflowReader.tsx');
  const page = await browser.newPage();
  await page.route(/^https?:/, (route) => route.abort());
  await page.addScriptTag({ path: 'node_modules/mermaid/dist/mermaid.min.js' });
  await page.addScriptTag({ content: 'window.steps=' + workflowSteps.toString() });
  await page.evaluate(() => mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' }));
  const all = await workflows();
  const sections = [];
  for (const item of all) {
    const steps = await page.evaluate(
      async (source) => window.steps((await mermaid.mermaidAPI.getDiagramFromText(source)).db),
      item.source,
    );
    assert.ok(steps.length > 1, item.id);
    const status = item.approval
      ? 'Approved · ' + item.approval.decision + ' · ' + item.approval.date
      : 'Awaiting approval';
    const guide = renderToStaticMarkup(createElement(WorkflowGuide, { ...item, status }));
    sections.push(`<section hidden class="guide-panel" id="flow-${item.id}" data-revision="${item.revision}">
      <div class="printhead">${logo}<span>Claims &nbsp; / &nbsp; Workflow catalog</span></div>
      <button class="close-guide">Close workflow</button>${guide}
      <details><summary>Explore all ${steps.length} steps</summary>
      <div class="fg-browse"><select aria-label="Jump to a step"></select><button>Back</button></div>
      <h4 tabindex="-1"></h4><div class="routes"></div></details>
      <script type="application/json">${JSON.stringify(steps).replaceAll('<', '\\u003c')}</script>
    </section>`);
  }
  const html = template
    .replace(
      '/*GUIDE_STYLE*/',
      () => read('apps/web/src/workflowGuide.css') + read('scripts/workflow-guide/catalog.css'),
    )
    .replace('<!--GUIDE_PAGES-->', () => sections.join('\n'))
    .replace('/*GUIDE_NAV*/', () => read('scripts/workflow-guide/navigation.js'));
  const file = 'docs/references/wakemed-claims-workflow.html';
  if (checkOnly) {
    assert.ok(
      read(file).replaceAll('\r\n', '\n') === html.replaceAll('\r\n', '\n'),
      'The participant walkthrough differs from the workflow catalog. Run node scripts/workflow-guide/export.mjs and review both files.',
    );
    console.log(all.length + ' published workflow guides match the current catalog.');
  } else {
    writeFileSync(file, html);
  }
  await page.goto(new URL('../../' + file, import.meta.url).href);
  assert.equal(await page.locator('main article').count(), 9);
  assert.equal(await page.locator('.related button').count(), all.length);
  await page.locator('#toggle').click();
  assert.equal(await page.locator('main details[open]').count(), 6);
  await page.locator('#toggle').click();
  await page.locator('#pricing .related button').first().click();
  await page.locator('.close-guide:visible').click();
  assert.equal(await page.locator('.guide-panel:visible').count(), 0);
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const { id } of all) {
      await page.selectOption('#explore', 'flow-' + id);
      const article = page.locator('.guide-panel:visible');
      await page.waitForFunction((id) => !document.getElementById('flow-' + id).hidden, id);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        id,
      );
      if (!checkOnly && process.env.FLOW_SHOTS && ['platform', 'schedule-gates', 'reporting', 'employer-inquiry', 'intake'].includes(id))
        await article.screenshot({
          path: process.env.FLOW_SHOTS + id + width + '.png',
        });
      await article.locator('summary').click();
      const jump = article.locator('select');
      const start = await jump.inputValue();
      const forward = article.locator('.routes button').first();
      if (await forward.count()) {
        await forward.click();
        await article.locator('.fg-browse button').click();
        assert.equal(await jump.inputValue(), start);
      }
      await jump.selectOption({ index: 1 });
      await article.locator('.fg-browse button').click();
      assert.equal(await jump.inputValue(), start);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        id,
      );
      await article.locator('summary').click();
    }
  }
  if (!checkOnly) {
    await page.setViewportSize({ width: 1200, height: 840 });
    const makePdf = async (choice, path) => {
      await page.selectOption('#scope', choice);
      await page.pdf({ path, printBackground: true, preferCSSPageSize: true, outline: true });
    };
    if (process.env.FLOW_SHOTS) {
      for (const choice of ['overview', 'section', 'workflow', 'full'])
        await makePdf(choice, process.env.FLOW_SHOTS + choice + '.pdf');
    }
    await makePdf('catalog', out + '.pdf');
    console.log(all.length + ' workflow guides exported.');
  }
} finally {
  await browser.close();
  await server.close();
}

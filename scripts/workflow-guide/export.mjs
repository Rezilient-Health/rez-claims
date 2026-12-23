import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { workflows } from '../../apps/api/src/workflows.ts';

const read = (file) => readFileSync(file, 'utf8');
const out = 'docs/references/claims-workflow-catalog';
const logo =
  read('docs/references/wakemed-claims-workflow.html').match(
    /<img src="data:image\/svg\+xml;base64,[^"]+"/,
  )[0] + ' alt="Rezilient">';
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
  const sections = [],
    options = [];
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
    options.push(
      renderToStaticMarkup(
        createElement('option', { value: item.id }, item.guide.group + ' · ' + item.title),
      ),
    );
    sections.push(`<article id="${item.id}" data-revision="${item.revision}">
      <div class="printhead">${logo}<span>Claims &nbsp; / &nbsp; Workflow catalog</span></div>
      ${guide}
      <details><summary>Explore all ${steps.length} steps</summary>
      <div class="fg-browse"><select aria-label="Jump to a step"></select><button>Back</button></div>
      <h4 tabindex="-1"></h4><div class="routes"></div></details>
      <script type="application/json">${JSON.stringify(steps).replaceAll('<', '\\u003c')}</script>
    </article>`);
  }
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Claims workflow catalog | Rezilient</title>
<style>${read('apps/web/src/workflowGuide.css')}${read('scripts/workflow-guide/catalog.css')}</style></head>
<body><header><div class="fg-header">${logo}<span>Claims workflow catalog</span></div>
<div class="fg-controls"><select id="scope" aria-label="PDF content"><option value="all">All workflows</option><option value="current">Current workflow</option></select><button id="print">Export PDF</button></div></header>
<nav><div class="fg-nav"><select id="jump" aria-label="Choose a workflow">${options.join('')}</select><button id="previous">Previous</button><span id="count"></span><button id="next">Next</button></div></nav>
<main>${sections.join('\n')}</main><script>${read('scripts/workflow-guide/navigation.js')}</script></body></html>`;
  writeFileSync(out + '.html', html);
  await page.goto(new URL('../../' + out + '.html', import.meta.url).href);
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const { id } of all) {
      await page.selectOption('#jump', id);
      const article = page.locator('article:visible');
      await page.waitForFunction((id) => !document.getElementById(id).hidden, id);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        id,
      );
      if (process.env.FLOW_SHOTS && ['platform', 'schedule-gates'].includes(id))
        await page.screenshot({
          path: process.env.FLOW_SHOTS + id + width + '.png',
          fullPage: true,
        });
      await article.locator('summary').click();
      const jump = article.locator('select');
      const start = await jump.inputValue();
      const forward = article.locator('.routes button').first();
      if (await forward.count()) {
        await forward.click();
        await article.locator('button').first().click();
        assert.equal(await jump.inputValue(), start);
      }
      await jump.selectOption({ index: 1 });
      await article.locator('button').first().click();
      assert.equal(await jump.inputValue(), start);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        id,
      );
      await article.locator('summary').click();
    }
  }
  await page.setViewportSize({ width: 1200, height: 840 });
  await page.selectOption('#scope', 'current');
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('article:visible').count(), 1);
  if (process.env.FLOW_SHOTS)
    await page.pdf({
      path: process.env.FLOW_SHOTS + 'current.pdf',
      printBackground: true,
      preferCSSPageSize: true,
    });
  await page.emulateMedia({ media: 'screen' });
  await page.selectOption('#scope', 'all');
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('article:visible').count(), all.length);
  await page.pdf({
    path: out + '.pdf',
    printBackground: true,
    preferCSSPageSize: true,
    outline: true,
  });
  console.log(all.length + ' workflow guides exported.');
} finally {
  await browser.close();
  await server.close();
}

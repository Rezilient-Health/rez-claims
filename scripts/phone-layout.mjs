import assert from 'node:assert/strict';

export const phoneWidths = [320, 390, 430];

async function openCompactActions(page) {
  const trigger = page.getByRole('button', { name: 'Claim actions', exact: true });
  if (!(await trigger.isVisible())) return;
  await trigger.click();
  await page.getByRole('dialog', { name: 'Claim actions' }).evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
}
export async function checkPhonePanel(page, panel, cellCount = 0) {
  const inActions = await panel.evaluate((el) => !!el.closest('.next-step'));
  const original = page.viewportSize();
  try {
    for (const width of phoneWidths) {
      await page.setViewportSize({ width, height: 760 });
      if (inActions) await openCompactActions(page);
      const result = await panel.evaluate((el, expected) => {
        const problems = [];
        if (document.documentElement.scrollWidth > innerWidth) problems.push('Page overflows');
        for (const node of [
          el,
          ...el.querySelectorAll(
            '.pilot-evidence article,.site-comparison,.scroll,.table-window,.tools,tbody tr,tbody td,button,a,select,.audience-report input,.service-period input,.audience-report .op-line > *',
          ),
        ]) {
          const rect = node.getBoundingClientRect();
          if (!rect.width || !rect.height) {
            if (el.matches('.audience-report') && node.matches('input,select,button,.op-line > *'))
              problems.push('Hidden report field');
            continue;
          }
          if (
            rect.left < -1 ||
            rect.right > innerWidth + 1 ||
            (node.scrollWidth > node.clientWidth + 1 &&
              node.clientWidth &&
              node.tagName !== 'SELECT')
          )
            problems.push(node.tagName + ' ' + node.className + ' overflow');
          if (
            node.matches(
              'button,select,.pilot-evidence article a,.audience-report input,.service-period input,td a,a[download],a[href*=".csv"]',
            ) &&
            rect.height < 44
          )
            problems.push(node.tagName + ' ' + node.className + ' touch height ' + rect.height);
        }
        if (expected) {
          const rows = el.querySelectorAll('tbody tr');
          if (!rows.length) problems.push('Missing records');
          for (const row of rows)
            if (
              [...row.cells].filter((cell) => cell.getBoundingClientRect().width > 0).length !==
              expected
            )
              problems.push('Hidden fields');
        }
        return problems;
      }, cellCount);
      assert.deepEqual(result, [], width + 'px ' + panel.toString() + ': ' + result.join(', '));
    }
  } finally {
    await page.setViewportSize(original);
  }
}

export async function checkResizing(page, panel) {
  const inActions = await panel.evaluate((el) => !!el.closest('.next-step'));
  const original = page.viewportSize();
  try {
    for (const width of [1024, 820, 741, 740, 700, 659, 540, 430, 390, 320, 768, 1280]) {
      await page.setViewportSize({ width, height: 760 });
      if (inActions) await openCompactActions(page);
      const errors = await panel.evaluate((root) => {
        const issues = [];
        if (document.documentElement.scrollWidth > innerWidth) issues.push('Page overflows');
        const header = document.querySelector('header')?.getBoundingClientRect();
        const nav = document.querySelector('.bar nav')?.getBoundingClientRect();
        if (header && nav && nav.bottom > header.bottom + 1)
          issues.push('Navigation outside header');
        for (const table of root.querySelectorAll('.scroll'))
          if (table.scrollWidth > table.clientWidth + 1)
            issues.push('Table needs sideways scrolling');
        const profile = root.querySelector('.registry-profile')?.getBoundingClientRect();
        for (const control of root.querySelectorAll('label > :is(input, select, textarea)')) {
          const box = control.getBoundingClientRect();
          if (!box.width) continue;
          const label = control.parentElement.getBoundingClientRect();
          if (
            box.left < Math.max(0, label.left) - 1 ||
            box.right > Math.min(innerWidth, label.right) + 1 ||
            box.top < label.top - 1 ||
            box.bottom > label.bottom + 1
          )
            issues.push(control.tagName + ' outside label');
          if (profile && control.closest('.registry-fields') && box.bottom >= profile.top)
            issues.push('Patient controls overlap profile');
          if (control.closest('.registry-fields,.receipt-patient') && box.height < 44)
            issues.push('Small patient control');
        }
        return issues;
      });
      assert.deepEqual(errors, [], width + 'px ' + panel + ': ' + errors.join(', '));
    }
  } finally {
    await page.setViewportSize(original);
  }
}

export async function checkEvidenceOrder(page) {
  const action = page.locator('.flow-detail .ai-controls, .run-detail .claim-summary');
  const evidence = page.locator('.flow-detail .claim-evidence');
  const a = await action.boundingBox();
  const e = await evidence.boundingBox();
  assert.ok(a && e && a.y + a.height <= e.y + 1, 'Action precedes claim evidence');
  const sidebar = page.locator('.workflow-panel:visible, .run-layout .next-step');
  await sidebar.waitFor();
  if (page.viewportSize().width >= 1100) {
    const panel = await sidebar.boundingBox();
    assert.ok(panel.x >= e.x + e.width, 'Actions sit to the right of evidence');
  }
  for (const card of await evidence.locator('.evidence-card > summary').all()) {
    const box = await card.boundingBox();
    assert.ok(
      box && box.height >= 44 && box.x >= 0 && box.x + box.width <= page.viewportSize().width + 1,
    );
  }
}

export async function checkEvidenceLayout(page) {
  const grid = page.locator('.claim-evidence .evidence-grid');
  await grid.waitFor();
  const original = page.viewportSize();
  try {
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 850 });
      for (const kind of [null, 'rates', 'identity', 'review-checks', 'closed']) {
        if (kind)
          await grid
            .locator('.' + (kind === 'closed' ? 'review-checks' : kind) + ' > summary')
            .click();
        const { span, cards } = await grid.evaluate((el) => ({
          span: el.getBoundingClientRect().width,
          cards: [...el.children].map((c) => {
            const { width, y, bottom } = c.getBoundingClientRect();
            return { width, y, bottom, open: c.open, kind: c.classList[1] };
          }),
        }));
        assert.equal(cards.length, 3);
        const open = cards.filter((c) => c.open);
        const closed = cards.filter((c) => !c.open);
        assert.deepEqual(
          open.map((c) => c.kind),
          kind && kind !== 'closed' ? [kind] : [],
        );
        if (open.length) {
          assert.ok(Math.abs(open[0].width - span) < 1);
          assert.ok(closed.every((c) => c.y >= open[0].bottom));
        }
        assert.ok(closed.every((c) => Math.abs(c.width - closed[0].width) < 1));
        if (span > 570) {
          assert.ok(closed.every((c) => c.y === closed[0].y));
          assert.ok(
            Math.abs(
              closed.reduce((sum, c) => sum + c.width, 0) + 12 * (closed.length - 1) - span,
            ) < 1,
          );
        } else {
          assert.ok(
            closed.every(
              (c, i) => Math.abs(c.width - span) < 1 && (!i || closed[i - 1].bottom <= c.y),
            ),
          );
        }
      }
    }
  } finally {
    await page.setViewportSize(original);
  }
}

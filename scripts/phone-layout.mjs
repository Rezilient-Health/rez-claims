import assert from 'node:assert/strict';

export const phoneWidths = [320, 390, 430];

export async function checkPhonePanel(page, panel, cellCount = 0) {
  const original = page.viewportSize();
  try {
    for (const width of phoneWidths) {
      await page.setViewportSize({ width, height: 760 });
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
  const original = page.viewportSize();
  try {
    for (const width of [1024, 820, 741, 740, 700, 659, 540, 430, 390, 320, 768, 1280]) {
      await page.setViewportSize({ width, height: 760 });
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

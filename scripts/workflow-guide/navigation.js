(() => {
  const groups = {
    overview: ['platform', 'claim-disposition', 'claims'],
    intake: ['exchange', 'intake', 'submission', 'duplicates'],
    coverage: ['enrollment', 'provider', 'benefit-comparison'],
    pricing: ['pricing', 'schedule-gates', 'plans'],
    review: ['review', 'zero', 'employer-inquiry'],
    funding: ['funding', 'settlement', 'direct-test'],
    remit: ['remit', 'posting'],
    owners: ['service-clock', 'reporting'],
    readiness: ['certification', 'recovery'],
  };
  const catalog = document.querySelector('#guides');
  const pages = [...catalog.children];
  const scope = document.querySelector('#scope');
  const picker = document.querySelector('#explore');
  const byId = new Map(pages.map((p) => [p.id.slice(5), p]));
  const targets = new Map();
  let active;
  for (const section of sections) {
    const group = document.createElement('optgroup');
    group.label = names[sections.indexOf(section)];
    const bar = document.createElement('div');
    bar.className = 'related';
    const label = document.createElement('small');
    label.textContent = 'Related workflows';
    bar.append(label);
    section.append(bar);
    for (const id of groups[section.id]) {
      const page = byId.get(id);
      const title = page.querySelector('h3').textContent;
      const button = document.createElement('button');
      button.textContent = title;
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', page.id);
      button.onclick = () => (location.hash = active === page ? section.id : page.id);
      bar.append(button);
      group.append(new Option(title, page.id));
      targets.set(page, { bar, button, section });
    }
    picker.append(group);
  }
  function reset() {
    if (!active) return;
    targets.get(active).button.setAttribute('aria-expanded', 'false');
    active.hidden = true;
    catalog.append(active);
    active = null;
    picker.value = '';
    scope.querySelector('[value=workflow]').disabled = true;
    if (scope.value === 'workflow') scope.value = 'section';
  }
  function follow() {
    const next = pages.find((p) => '#' + p.id === location.hash);
    reset();
    if (!next) {
      const section = sections.find((s) => '#' + s.id === location.hash);
      if (section) section.scrollIntoView();
      return;
    }
    active = next;
    const { bar, button } = targets.get(next);
    button.setAttribute('aria-expanded', 'true');
    bar.after(next);
    picker.value = next.id;
    next.hidden = false;
    scope.querySelector('[value=workflow]').disabled = false;
    next.scrollIntoView();
    next.querySelector('h3').focus({ preventScroll: true });
  }
  picker.onchange = () => {
    location.hash = picker.value;
  };
  window.addEventListener('hashchange', follow);
  window.addEventListener('load', follow);
  let restore;
  window.addEventListener('beforeprint', () => {
    if (restore) return;
    const previous = active;
    document.body.dataset.print = scope.value;
    for (const page of pages) catalog.append(page);
    restore = () => {
      delete document.body.dataset.print;
      if (previous) targets.get(previous).bar.after(previous);
      restore = null;
    };
  });
  window.addEventListener('afterprint', () => restore?.());
  for (const page of pages) {
    const { section, button } = targets.get(page);
    const close = page.querySelector('.close-guide');
    close.onclick = () => {
      reset();
      history.replaceState(null, '', '#' + section.id);
      button.focus();
      button.scrollIntoView({ block: 'center' });
    };
    page.querySelector('h3').tabIndex = -1;
  }
  for (const page of pages) {
    const source = JSON.parse(page.querySelector('script').textContent);
    const jump = page.querySelector('select');
    const history = [];
    const back = page.querySelector('.fg-browse button');
    const title = page.querySelector('h4[tabindex]');
    const routes = page.querySelector('.routes');
    for (const step of source) jump.add(new Option(step.title, step.id));
    function openStep(id) {
      const step = source.find((s) => s.id === id);
      jump.value = id;
      title.textContent = step.title;
      back.disabled = !history.length;
      routes.replaceChildren();
      if (!step.links.length) routes.textContent = 'End of this path';
      for (const edge of step.links) {
        const button = document.createElement('button');
        button.textContent = [
          edge.dotted ? 'Related step' : '',
          edge.condition,
          source.find((s) => s.id === edge.to).title,
        ]
          .filter(Boolean)
          .join(' → ');
        button.onclick = () => visit(edge.to);
        routes.append(button);
      }
    }
    let current = source[0].id;
    function visit(id, remember = true) {
      if (remember) history.push(current);
      current = id;
      openStep(id);
      title.focus();
    }
    back.onclick = () => visit(history.pop(), false);
    jump.onchange = () => visit(jump.value);
    openStep(current);
  }
})();

const select = document.querySelector('#jump');
const pages = [...document.querySelectorAll('article')];
const controls = document.querySelector('#scope');
const count = document.querySelector('#count');
function show() {
  const index = Math.max(
    0,
    pages.findIndex((p) => p.id === location.hash.slice(1)),
  );
  pages.forEach((p, i) => (p.hidden = i !== index));
  select.selectedIndex = index;
  count.textContent = index + 1 + ' of ' + pages.length;
  document.querySelector('#previous').disabled = index === 0;
  document.querySelector('#next').disabled = index === pages.length - 1;
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', show);
select.onchange = () => (location.hash = select.value);
document.querySelector('#previous').onclick = () =>
  (location.hash = pages[select.selectedIndex - 1].id);
document.querySelector('#next').onclick = () =>
  (location.hash = pages[select.selectedIndex + 1].id);
controls.onchange = () => document.body.classList.toggle('current', controls.value === 'current');
document.querySelector('#print').onclick = () => window.print();
show();

for (const page of pages) {
  const source = JSON.parse(page.querySelector('script').textContent);
  const jump = page.querySelector('select');
  const history = [];
  const back = page.querySelector('button');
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

const elements = {
  search: document.querySelector('#file-search'),
  count: document.querySelector('#file-count'),
  tree: document.querySelector('#file-tree'),
  heading: document.querySelector('#file-heading'),
  metadata: document.querySelector('#file-metadata'),
  status: document.querySelector('#source-status'),
  code: document.querySelector('#source-code code'),
  pre: document.querySelector('#source-code'),
  scroll: document.querySelector('#code-scroll'),
  toggle: document.querySelector('#line-toggle'),
  copyCode: document.querySelector('#copy-source'),
  copyLink: document.querySelector('#copy-link'),
  download: document.querySelector('#download-source'),
  view: document.querySelector('#code-view'),
  find: document.querySelector('#code-search'),
  matches: document.querySelector('#code-matches'),
};
let found = [];
let foundAt = -1;

// Find in the open file with the browser's highlight registry; the code's DOM is never changed.
function point(nodes, offset, end) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const [node, start] = nodes[i];
    if (end ? start < offset : start <= offset) return [node, offset - start];
  }
}

function find(step) {
  const query = elements.find.value.toLowerCase();
  if (!step) {
    found = [];
    for (const line of query ? elements.code.querySelectorAll('.line-text') : []) {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      const nodes = [];
      let text = '';
      for (let node; (node = walker.nextNode());) {
        nodes.push([node, text.length]);
        text += node.data;
      }
      text = text.toLowerCase();
      for (let at = text.indexOf(query); at >= 0; at = text.indexOf(query, at + query.length)) {
        const range = new Range();
        range.setStart(...point(nodes, at, false));
        range.setEnd(...point(nodes, at + query.length, true));
        found.push(range);
      }
    }
    foundAt = found.length ? 0 : -1;
  } else if (found.length) {
    foundAt = (foundAt + step + found.length) % found.length;
  }
  CSS.highlights.set('find', new Highlight(...found));
  CSS.highlights.set('find-current', new Highlight(...(found[foundAt] ? [found[foundAt]] : [])));
  found[foundAt]?.startContainer.parentElement.closest('.source-line').scrollIntoView({ block: 'center', inline: 'nearest' });
  elements.matches.textContent = !query ? '' : found.length ? `${foundAt + 1} of ${found.length}` : 'No matches';
}

const root = new URL('./', location.href);
const number = new Intl.NumberFormat();
const fileButtons = new Map();
const files = new Map();
let current;
let linkedLine;

function fileUrl(path, line) {
  const url = new URL(location.href);
  const params = new URLSearchParams({ file: path });
  if (line) params.set('line', String(line));
  url.hash = params.toString();
  return url;
}

function localFile(path) {
  const url = new URL(path, root);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) {
    throw new Error('Source endpoint is outside the explorer.');
  }
  return url;
}

async function getText(path, { signal } = {}) {
  const response = await fetch(localFile(path), { signal });
  if (!response.ok) throw new Error(`Could not read source (HTTP ${response.status}).`);
  return response.text();
}

function traverseTree(items) {
  const tree = { folders: new Map(), files: [] };
  for (const item of items) {
    const segments = item.path.split('/');
    const name = segments.pop();
    let branch = tree;
    for (const segment of segments) {
      if (!branch.folders.has(segment)) branch.folders.set(segment, { folders: new Map(), files: [] });
      branch = branch.folders.get(segment);
    }
    branch.files.push({ ...item, name });
  }
  return tree;
}

function treeList(branch, filtering, depth = 0) {
  const list = document.createElement('ul');
  if (depth === 0) list.className = 'source-tree';
  for (const [name, child] of branch.folders) {
    const item = document.createElement('li');
    const folder = document.createElement('details');
    const label = document.createElement('summary');
    label.textContent = name + '/';
    folder.open = filtering || (depth === 0 && name === 'src');
    folder.append(label, treeList(child, filtering, depth + 1));
    item.append(folder);
    list.append(item);
  }
  for (const file of branch.files) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = file.name;
    button.title = file.path;
    button.addEventListener('click', () => openLocation(file.path));
    item.append(button);
    list.append(item);
    fileButtons.set(file.path, button);
  }
  return list;
}

function indicateFile() {
  for (const [path, button] of fileButtons) {
    if (path !== current?.file.path) {
      button.removeAttribute('aria-current');
      continue;
    }
    button.setAttribute('aria-current', 'true');
    for (let group = button.closest('details'); group; group = group.parentElement.closest('details')) {
      group.open = true;
    }
  }
}

function renderTree() {
  const query = elements.search.value.trim().toLowerCase();
  const matching = [...files.values()].filter(file => file.path.toLowerCase().includes(query));
  fileButtons.clear();
  const branch = traverseTree(matching);
  elements.tree.replaceChildren(treeList(branch, Boolean(query)));
  const total = files.size;
  elements.count.textContent = query ? `${number.format(matching.length)} of ${number.format(total)} files`
    : `${number.format(total)} ${total === 1 ? 'file' : 'files'}`;
  if (!matching.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No files match your search.';
    elements.tree.append(empty);
  }
  indicateFile();
}

function normalize(text) {
  return text.replace(/\r\n?/g, '\n');
}

function codeTokens(raw, highlighted) {
  const source = normalize(raw);
  const template = document.createElement('template');
  if (highlighted) template.innerHTML = highlighted;
  const hasTokens = Boolean(highlighted) && normalize(template.content.textContent) === source;
  const lines = [[]];

  function appendText(text, classes) {
    const pieces = normalize(text).split('\n');
    for (const [index, piece] of pieces.entries()) {
      if (index !== 0) lines.push([]);
      if (piece) lines.at(-1).push({ text: piece, classes });
    }
  }

  function read(node, classes = []) {
    if (node.nodeType === Node.TEXT_NODE) {
      appendText(node.data, classes);
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const tokens = node.classList ? [...node.classList].filter(name => /^[a-zA-Z0-9_-]+$/.test(name)) : [];
      if (node.localName === 'span' && tokens.includes('token')) {
        for (const child of node.childNodes) read(child, [...classes, tokens.join(' ')]);
      } else {
        appendText(node.textContent, classes);
      }
    }
  }
  if (hasTokens) {
    for (const node of template.content.childNodes) read(node);
  } else {
    appendText(source, []);
  }

  if (lines.length > 1 && source.endsWith('\n')) lines.pop();
  return lines;
}

function renderCode(file, lines) {
  const content = document.createDocumentFragment();
  for (const [index, chunks] of lines.entries()) {
    const line = index + 1;
    const row = document.createElement('span');
    row.className = 'source-line';
    row.id = 'L' + line;
    const gutter = document.createElement('a');
    gutter.className = 'number';
    gutter.href = fileUrl(file.path, line).hash;
    gutter.textContent = String(line);
    gutter.tabIndex = -1;
    gutter.setAttribute('aria-label', `Link to line ${line}`);
    gutter.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
      event.preventDefault();
      openLocation(file.path, line);
    });
    const code = document.createElement('span');
    code.className = 'line-text';
    for (const { text, classes } of chunks) {
      let node = document.createTextNode(text);
      for (const name of [...classes].reverse()) {
        const span = document.createElement('span');
        span.className = name;
        span.append(node);
        node = span;
      }
      code.append(node);
    }
    row.append(gutter, code);
    content.append(row);
  }
  elements.code.replaceChildren(content);
  elements.code.className = /^[\w-]+$/.test(file.language) ? 'language-' + file.language : '';
  find();
}

function markLine(line) {
  linkedLine?.classList.remove('is-linked');
  linkedLine = line ? document.getElementById('L' + line) : undefined;
  if (linkedLine) {
    linkedLine.classList.add('is-linked');
    linkedLine.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function rowFromLocation() {
  const requested = Number(new URLSearchParams(location.hash.slice(1)).get('line'));
  return Number.isSafeInteger(requested) && requested > 0 ? requested : undefined;
}

function showFile(file) {
  if (current?.file.path === file.path && !current.failed) {
    if (current.raw !== undefined) markLine(rowFromLocation());
    return;
  }
  current?.request.abort();
  const request = new AbortController();
  const selected = { file, request };
  current = selected;
  elements.heading.textContent = file.path;
  elements.metadata.textContent = '';
  elements.status.textContent = 'Loading source…';
  elements.code.replaceChildren();
  elements.scroll.scrollTo(0, 0);
  elements.copyCode.disabled = true;
  elements.copyLink.disabled = false;
  elements.download.removeAttribute('href');
  elements.download.setAttribute('aria-disabled', 'true');
  indicateFile();

  Promise.all([
    getText(file.raw, request),
    file.highlighted ? getText(file.highlighted, request).catch(error => {
      if (request.signal.aborted) throw error;
    }) : undefined,
  ]).then(([raw, highlighted]) => {
    if (current !== selected) return;
    const lines = codeTokens(raw, highlighted);
    renderCode(file, lines);
    selected.raw = raw;
    elements.metadata.textContent = `${file.language || 'text'} · ${number.format(lines.length)} ${lines.length === 1 ? 'line' : 'lines'} · ${number.format(file.bytes)} bytes`;
    elements.status.textContent = '';
    elements.copyCode.disabled = false;
    elements.download.href = localFile(file.raw);
    elements.download.download = file.path.split('/').at(-1);
    elements.download.removeAttribute('aria-disabled');
    markLine(rowFromLocation());
  }).catch(error => {
    if (current !== selected || request.signal.aborted) return;
    selected.failed = true;
    elements.status.textContent = error.message;
  });
}

function route() {
  if (!files.size) return;
  const requested = new URLSearchParams(location.hash.slice(1)).get('file');
  const file = files.get(requested) ?? files.get('src/index.js') ?? files.values().next().value;
  if (file.path !== requested) history.replaceState(null, '', fileUrl(file.path));
  showFile(file);
}

function openLocation(path, line) {
  const target = fileUrl(path, line);
  if (target.hash !== location.hash) history.pushState(null, '', target);
  route();
  if (!line && matchMedia('(max-width: 555px)').matches) elements.view.scrollIntoView({ block: 'start' });
}

async function copy(value, button, confirmation) {
  try {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        elements.status.textContent = confirmation;
        return;
      } catch {
        // Retain a local fallback for WebViews without writable clipboard access.
      }
    }
    const text = document.createElement('textarea');
    text.value = value;
    text.readOnly = true;
    text.style.position = 'fixed';
    text.style.opacity = '0';
    document.body.append(text);
    try {
      text.select();
      if (!document.execCommand('copy')) throw new Error('Copy was unavailable.');
    } finally {
      text.remove();
      button.focus({ preventScroll: true });
    }
    elements.status.textContent = confirmation;
  } catch (error) {
    elements.status.textContent = error.message;
  }
}

elements.search.addEventListener('input', renderTree);
elements.find.addEventListener('input', () => find());
elements.find.addEventListener('keydown', event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  find(event.shiftKey ? -1 : 1);
});
document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'f') {
    event.preventDefault();
    elements.find.focus();
    elements.find.select();
  }
});
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  elements.scroll.focus();
});
elements.toggle.addEventListener('change', () => elements.pre.classList.toggle('hide-numbers', !elements.toggle.checked));
elements.copyCode.addEventListener('click', () => {
  if (current?.raw !== undefined) void copy(current.raw, elements.copyCode, 'Code copied.');
});
elements.copyLink.addEventListener('click', () => {
  if (current) void copy(fileUrl(current.file.path, rowFromLocation()).href, elements.copyLink, 'Link copied.');
});
window.addEventListener('popstate', route);
window.addEventListener('hashchange', route);

try {
  const manifest = JSON.parse(await getText('manifest.json'));
  for (const file of manifest.files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))) {
    files.set(file.path, file);
  }
  elements.search.disabled = false;
  renderTree();
  if (files.size === 0) elements.status.textContent = 'There are no files in this source snapshot.';
  else route();
} catch (error) {
  elements.count.textContent = 'File index unavailable.';
  elements.status.textContent = error.message;
}

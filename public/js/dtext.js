const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

function safeUrl(raw) {
  const value = String(raw || '').trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return 'https://e926.net' + value;
  if (/^www\./i.test(value)) return 'https://' + value;
  return null;
}

function linkHtml(href, label) {
  const url = safeUrl(href);
  const text = label == null ? escapeHtml(href) : label;
  if (!url) return text;
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`;
}

function transform(text) {
  let out = escapeHtml(text);

  // Links: [url=href]label[/url] and [url]href[/url]
  out = out.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, (_m, href, label) => linkHtml(href, label));
  out = out.replace(/\[url\]([\s\S]*?)\[\/url\]/gi, (_m, href) => linkHtml(href));

  // Wiki links: [[tag]] and [wiki]tag[/wiki]
  out = out.replace(/\[\[([^\]]+)\]\]/g, (_m, tag) =>
    `<a href="https://e926.net/wiki_pages/show_or_new?title=${encodeURIComponent(tag)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tag)}</a>`
  );
  out = out.replace(/\[wiki\]([\s\S]*?)\[\/wiki\]/gi, (_m, tag) =>
    `<a href="https://e926.net/wiki_pages/show_or_new?title=${encodeURIComponent(tag)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tag)}</a>`
  );

  // Post / user references.
  out = out.replace(/\[post\]([\s\S]*?)\[\/post\]/gi, (_m, id) => {
    const safe = escapeHtml(id.trim());
    return `<a href="https://e926.net/posts/${encodeURIComponent(id.trim())}" target="_blank" rel="noopener noreferrer">#${safe}</a>`;
  });
  out = out.replace(/\[user\]([\s\S]*?)\[\/user\]/gi, (_m, name) => {
    const safe = escapeHtml(name.trim());
    return `<a href="https://e926.net/users?search%5Bname_matches%5D=${encodeURIComponent(name.trim())}" target="_blank" rel="noopener noreferrer">@${safe}</a>`;
  });

  // Simple markup. Applied after links; link labels may themselves contain tags.
  const pairs = [
    ['b', 'strong'],
    ['i', 'em'],
    ['u', 'u'],
    ['s', 's'],
    ['sup', 'sup'],
    ['sub', 'sub'],
    ['code', 'code'],
    ['quote', 'blockquote'],
    ['spoiler', 'span class="spoiler"'],
  ];
  for (const [tag, html] of pairs) {
    const closeTag = html.split(' ')[0];
    out = out.replace(new RegExp(`\\[${tag}\\]`, 'gi'), `<${html}>`);
    out = out.replace(new RegExp(`\\[/${tag}\\]`, 'gi'), `</${closeTag}>`);
  }

  for (let level = 1; level <= 6; level++) {
    out = out.replace(new RegExp(`\\[h${level}\\]`, 'gi'), `<strong>`);
    out = out.replace(new RegExp(`\\[/h${level}\\]`, 'gi'), `</strong><br>`);
  }

  // Newlines.
  out = out.replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');

  return out;
}

export function renderDText(text) {
  const div = document.createElement('div');
  div.className = 'dtext';
  const raw = String(text == null ? '' : text);
  if (!raw.trim()) return div;
  div.innerHTML = transform(raw);
  linkifyTextNodes(div);
  return div;
}

function linkifyTextNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !/https?:\/\//i.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('a')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const targets = [];
  while (walker.nextNode()) targets.push(walker.currentNode);

  for (const node of targets) {
    const text = node.nodeValue;
    const frag = document.createDocumentFragment();
    const regex = /https?:\/\/[^\s<>"']+/gi;
    let last = 0;
    let match;
    while ((match = regex.exec(text))) {
      if (match.index > last) frag.append(document.createTextNode(text.slice(last, match.index)));
      const a = document.createElement('a');
      a.href = match[0];
      a.target = '_blank';
      a.rel = 'noopener noreferrer nofollow';
      a.textContent = match[0];
      frag.append(a);
      last = match.index + match[0].length;
    }
    if (last < text.length) frag.append(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }
}

// XMind <-> .km for the editor itself, so any host (web iframe, VS Code,
// JetBrains) can hand over raw .xmind bytes and get .xmind bytes back.
//
// Reading: every sheet of a new-format workbook (content.json) or an XMind 8
// workbook (content.xml) becomes one .km document. Topic ids are kept as node
// ids, which is what makes writing back possible.
//
// Writing (content.json only): we never regenerate the workbook. The original
// sheet JSON is the base and the edited .km tree is applied onto it as a patch:
// titles, notes, links, priority, fold state and the tree shape (add / delete /
// move / reorder). Everything the editor does not model — styles, themes, rich
// titles of untouched topics, images, summaries, floating topics, other sheets,
// resources — is carried over untouched.

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { KMJson } from '../engine/types';

type Json = Record<string, unknown>;

interface KmNode {
  data: Json & { id?: string; text?: string };
  children?: KmNode[];
}

export interface XmindSheet {
  title: string;
  doc: KMJson;
}

export interface XmindWorkbook {
  /** 'json' = XMind 2020+ (writable); 'xml' = XMind 8 (read-only). */
  format: 'json' | 'xml';
  sheets: XmindSheet[];
  /** Original zip entries, needed to write back. */
  entries: Record<string, Uint8Array>;
  /** Original content.json sheets (json format only). */
  base: Json[];
  /** Object URLs created for embedded images; revoke with disposeWorkbook. */
  objectUrls: string[];
}

// ---------------------------------------------------------------- reading

export function readXmind(bytes: Uint8Array): XmindWorkbook {
  const entries = unzipSync(bytes);
  const objectUrls: string[] = [];
  const imageUrl = (src: unknown): string | undefined => {
    if (typeof src !== 'string' || !src.startsWith('xap:')) return undefined;
    const data = entries[src.slice(4)];
    if (!data) return undefined;
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mimeOf(src) }));
    objectUrls.push(url);
    return url;
  };

  if (entries['content.json']) {
    const base = JSON.parse(strFromU8(entries['content.json'])) as Json[];
    const sheets = base.map((sheet, i) => ({
      title: str(sheet.title) || `画布 ${i + 1}`,
      doc: wrap(topicFromJson(sheet.rootTopic as Json, imageUrl)),
    }));
    return { format: 'json', sheets, entries, base, objectUrls };
  }
  if (entries['content.xml']) {
    const sheets = sheetsFromXml(strFromU8(entries['content.xml']), imageUrl);
    return { format: 'xml', sheets, entries, base: [], objectUrls };
  }
  throw new Error('不是 XMind 文件：缺少 content.json / content.xml');
}

export function disposeWorkbook(wb: XmindWorkbook): void {
  wb.objectUrls.forEach((u) => URL.revokeObjectURL(u));
  wb.objectUrls.length = 0;
}

function wrap(root: KmNode): KMJson {
  return { root, template: 'right', theme: 'fresh-blue', version: '1.4.43' };
}

function topicFromJson(t: Json, imageUrl: (s: unknown) => string | undefined): KmNode {
  const data: KmNode['data'] = { id: str(t.id), text: str(t.title) };
  const note = noteOfJson(t);
  if (note) data.note = note;
  if (typeof t.href === 'string' && t.href) data.hyperlink = t.href;
  const pr = markerNumber(t.markers, 'priority-');
  if (pr) data.priority = pr;
  const labels = t.labels;
  if (Array.isArray(labels) && labels.length) data.resource = labels.map(String);
  if (t.branch === 'folded') data.expandState = 'collapse';
  const img = t.image as Json | undefined;
  const url = img && imageUrl(img.src);
  if (url) {
    data.image = url;
    data.imageSize = { width: num(img.width) ?? 200, height: num(img.height) ?? 200 };
  }
  // Only attached children are part of the editable tree; detached (floating)
  // and summary topics stay in the base and are restored on write.
  const kids = ((t.children as Json | undefined)?.attached as Json[] | undefined) ?? [];
  return { data, children: kids.map((c) => topicFromJson(c, imageUrl)) };
}

function noteOfJson(t: Json): string {
  const notes = t.notes as Json | undefined;
  const plain = notes?.plain as Json | undefined;
  return typeof plain?.content === 'string' ? plain.content : '';
}

function markerNumber(markers: unknown, prefix: string): number | undefined {
  if (!Array.isArray(markers)) return undefined;
  for (const m of markers as Json[]) {
    const id = str(m.markerId);
    if (id.startsWith(prefix)) {
      const n = Number.parseInt(id.slice(prefix.length), 10);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function sheetsFromXml(xml: string, imageUrl: (s: unknown) => string | undefined): XmindSheet[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out: XmindSheet[] = [];
  const sheets = Array.from(doc.getElementsByTagName('sheet'));
  sheets.forEach((sheet, i) => {
    const root = childEl(sheet, 'topic');
    if (!root) return;
    out.push({
      title: childEl(sheet, 'title')?.textContent?.trim() || `画布 ${i + 1}`,
      doc: wrap(topicFromXml(root, imageUrl)),
    });
  });
  return out;
}

function topicFromXml(t: Element, imageUrl: (s: unknown) => string | undefined): KmNode {
  const data: KmNode['data'] = {
    id: t.getAttribute('id') ?? '',
    text: childEl(t, 'title')?.textContent ?? '',
  };
  const plain = childEl(childEl(t, 'notes'), 'plain')?.textContent?.trim();
  if (plain) data.note = plain;
  const href = t.getAttribute('xlink:href');
  if (href) data.hyperlink = href;
  if (t.getAttribute('branch') === 'folded') data.expandState = 'collapse';
  const markers = Array.from(childEl(t, 'marker-refs')?.children ?? []).map((m) => ({
    markerId: m.getAttribute('marker-id') ?? '',
  }));
  const pr = markerNumber(markers, 'priority-');
  if (pr) data.priority = pr;
  const img = childEl(t, 'xhtml:img');
  const url = img && imageUrl(img.getAttribute('xhtml:src'));
  if (url) {
    data.image = url;
    data.imageSize = {
      width: Number(img.getAttribute('svg:width')) || 200,
      height: Number(img.getAttribute('svg:height')) || 200,
    };
  }
  const attached = Array.from(childEl(t, 'children')?.children ?? []).find(
    (el) => el.tagName === 'topics' && el.getAttribute('type') === 'attached',
  );
  const kids = Array.from(attached?.children ?? []).filter((el) => el.tagName === 'topic');
  return { data, children: kids.map((c) => topicFromXml(c, imageUrl)) };
}

function childEl(parent: Element | null | undefined, tag: string): Element | null {
  if (!parent) return null;
  for (const el of Array.from(parent.children)) if (el.tagName === tag) return el;
  return null;
}

// ---------------------------------------------------------------- writing

/**
 * Apply an edited .km document onto the original sheet JSON. Pure: returns a
 * new sheet, the input is not mutated.
 */
export function patchSheet(sheet: Json, doc: KMJson): Json {
  const original = new Map<string, Json>();
  collectTopics(sheet.rootTopic as Json, original);

  const kept = new Set<string>();
  const rootTopic = patchTopic(doc.root as KmNode, original, kept);

  const next: Json = { ...sheet, rootTopic };
  // Relationships pointing at deleted topics would make XMind drop or choke.
  if (Array.isArray(sheet.relationships)) {
    const alive = new Set<string>();
    collectTopics(rootTopic, new Map(), alive);
    next.relationships = (sheet.relationships as Json[]).filter(
      (r) => alive.has(str(r.end1Id)) && alive.has(str(r.end2Id)),
    );
  }
  return next;
}

function collectTopics(t: Json, into: Map<string, Json>, ids?: Set<string>): void {
  if (!t) return;
  const id = str(t.id);
  into.set(id, t);
  ids?.add(id);
  const children = t.children as Json | undefined;
  if (!children) return;
  for (const key of Object.keys(children)) {
    const list = children[key];
    if (Array.isArray(list)) (list as Json[]).forEach((c) => collectTopics(c, into, ids));
  }
}

function patchTopic(node: KmNode, original: Map<string, Json>, kept: Set<string>): Json {
  const data = node.data ?? {};
  const id = str(data.id);
  // A node pasted twice in the editor can repeat an id; only the first one
  // inherits the original topic, the copy becomes a new topic.
  const base = id && !kept.has(id) ? original.get(id) : undefined;
  const t: Json = base ? { ...base } : { id: newId(), class: 'topic' };
  if (base) kept.add(id);

  const text = str(data.text);
  if (!base || str(base.title) !== text) {
    t.title = text;
    // The rich-text title would still show the old wording in XMind.
    delete t.attributedTitle;
    delete t.titleUnedited;
  }

  const note = str(data.note);
  if (note !== (base ? noteOfJson(base) : '')) {
    if (note) t.notes = { plain: { content: note } };
    else delete t.notes;
  }

  const href = str(data.hyperlink);
  if (href) t.href = href;
  else delete t.href;

  t.markers = setMarker(t.markers, 'priority-', num(data.priority));
  if (!(t.markers as Json[]).length) delete t.markers;

  if (data.expandState === 'collapse') t.branch = 'folded';
  else if (t.branch === 'folded') delete t.branch;

  const attached = (node.children ?? []).map((c) => patchTopic(c, original, kept));
  const baseChildren = (base?.children as Json | undefined) ?? {};
  const children: Json = {};
  // detached (floating) and summary topics are not in the editable tree.
  for (const key of Object.keys(baseChildren)) {
    if (key !== 'attached') children[key] = baseChildren[key];
  }
  if (attached.length) children.attached = attached;
  if (Object.keys(children).length) t.children = children;
  else delete t.children;

  remapSummaries(t, base, attached);
  return t;
}

function setMarker(markers: unknown, prefix: string, value: number | undefined): Json[] {
  const list = (Array.isArray(markers) ? (markers as Json[]) : []).filter(
    (m) => !str(m.markerId).startsWith(prefix),
  );
  if (value) list.push({ markerId: `${prefix}${value}` });
  return list;
}

/**
 * Summaries cover a range of attached children by index, e.g. "(0,2)". After
 * edits the indices shift, so re-anchor each range on the children it covered:
 * the new range spans the surviving ones. A summary whose children were all
 * deleted is dropped together with its summary topic.
 */
function remapSummaries(t: Json, base: Json | undefined, attached: Json[]): void {
  const summaries = base?.summaries;
  if (!Array.isArray(summaries) || !summaries.length) return;
  const oldIds = (((base?.children as Json | undefined)?.attached as Json[] | undefined) ?? []).map(
    (c) => str(c.id),
  );
  const newIndex = new Map(attached.map((c, i) => [str(c.id), i]));
  const keep: Json[] = [];
  for (const s of summaries as Json[]) {
    const m = /^\((\d+),(\d+)\)$/.exec(str(s.range));
    if (!m) continue;
    const surviving = oldIds
      .slice(Number(m[1]), Number(m[2]) + 1)
      .map((id) => newIndex.get(id))
      .filter((i): i is number => i !== undefined);
    if (!surviving.length) continue;
    keep.push({ ...s, range: `(${Math.min(...surviving)},${Math.max(...surviving)})` });
  }
  const children = (t.children as Json | undefined) ?? {};
  const keptTopicIds = new Set(keep.map((s) => str(s.topicId)));
  if (Array.isArray(children.summary)) {
    children.summary = (children.summary as Json[]).filter((c) => keptTopicIds.has(str(c.id)));
    if (!(children.summary as Json[]).length) delete children.summary;
  }
  if (keep.length) t.summaries = keep;
  else delete t.summaries;
  if (Object.keys(children).length) t.children = children;
  else delete t.children;
}

/**
 * Serialize the workbook with the given per-sheet edits. `edits[i]` is the
 * edited .km document of sheet i, or undefined if that sheet was not touched.
 */
export function writeXmind(wb: XmindWorkbook, edits: (KMJson | undefined)[]): Uint8Array {
  if (wb.format !== 'json') {
    throw new Error('XMind 8 格式只能查看，请先用 XMind 另存为新版本格式');
  }
  const sheets = wb.base.map((s, i) => (edits[i] ? patchSheet(s, edits[i]!) : s));
  const files: Zippable = {};
  for (const [name, data] of Object.entries(wb.entries)) {
    // The thumbnail stays (manifest.json lists it); it is stale until XMind
    // itself saves the file again.
    if (name !== 'content.json') files[name] = data;
  }
  files['content.json'] = strToU8(JSON.stringify(sheets));
  return zipSync(files, { level: 6 });
}

// ---------------------------------------------------------------- helpers

function str(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n !== 0 ? n : undefined;
}

function newId(): string {
  const a = new Uint8Array(13);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function mimeOf(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  return 'application/octet-stream';
}

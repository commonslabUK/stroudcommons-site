// Copies new articles from the Stroud Commons WordPress blog into src/stories/.
//
//   node tools/import_wordpress.mjs
//
// Runs through the day on GitHub (.github/workflows/wordpress-articles.yml). It only reads from WordPress.
//
// - Articles published after "since" in tools/wordpress.json are copied, pictures included.
//   Older ones are left alone: the 34 Stroud articles were brought over by hand in December 2026.
// - If a copied article is edited in WordPress, the copy is replaced. The topic, summary, picture
//   description and draft tick can be changed in Pages CMS, and those are kept.
// - If a copied article is unpublished or deleted in WordPress, the copy is removed.
// - If WordPress can't be reached, nothing changes and the next run tries again.
//
// tools/wordpress.json also remembers which articles have been copied. Its "site" is the address of
// WordPress: change it there if WordPress moves, for example to https://blog.stroudcommons.org.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sanitizeHtml from "sanitize-html";
import yaml from "js-yaml";

const ROOT = process.env.SITE_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STATE = path.join(ROOT, "tools", "wordpress.json");
const STORIES = path.join(ROOT, "src", "stories");
const PICTURES = path.join(ROOT, "src", "assets", "stories");
const HEADERS = { "User-Agent": "StroudCommonsSite/1.0 (copies new articles to the website)" };
const PICTURE_TYPES = { "image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp", "image/avif": ".avif" };
const MAX_PICTURE = 25 * 1024 * 1024;

// ---------- topics ----------

// A WordPress category or tag with one of these names decides the topic.
const TOPIC_NAMES = {
  climbing: ["climbing", "climbing commons"],
  housing: ["housing", "housing commons"],
  festival: ["festival", "festival of commoning"],
  "food-land": ["food & land", "food and land", "food", "land", "land commons"],
  "water-energy": ["water & energy", "water and energy", "water", "energy", "energy commons", "water commons"],
  stroud: ["commons in stroud", "stroud"],
};
// Otherwise it's worked out from words in the title. The first match wins.
const TOPIC_WORDS = [
  ["festival", /\bfestival\b/i],
  ["climbing", /\b(climb\w*|boulder\w*|crowdfund\w*)\b/i],
  ["housing", /\b(hous(e|es|ing)|homes?|rent\w*|tenan\w*|landlords?)\b/i],
  ["water-energy", /\b(water|energy|solar|electricity|rivers?|heat pumps?)\b/i],
  ["food-land", /\b(food|land|farm\w*|agro\w*|growing and feeding|town green|allotments?|orchards?)\b/i],
];

export function topicFor(title, terms = [], current = "") {
  const names = terms.map((t) => decode(t).trim().toLowerCase());
  for (const [topic, known] of Object.entries(TOPIC_NAMES)) if (known.some((k) => names.includes(k))) return topic;
  if (current) return current;
  return TOPIC_WORDS.find(([, words]) => words.test(title))?.[0] || "stroud";
}

// ---------- text ----------

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decode(text) {
  return String(text || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name) => NAMED[name]);
}
const plain = (html) => decode(String(html || "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const attr = (text) => String(text).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The article's address here: the same as in WordPress, limited to safe characters.
export function slugFor(slug) {
  let text = slug;
  try { text = decodeURIComponent(slug); } catch { /* keep it as it came */ }
  return text.normalize("NFKD").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 150);
}

// ---------- article HTML ----------

const YOUTUBE = /^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{6,})/;
const INLINE = new Set(["a", "strong", "b", "em", "i", "u", "s", "sup", "sub", "small", "code", "br"]);
const VOID = new Set(["br", "hr", "img"]);

// WordPress's HTML, reduced to plain content: no scripts, forms, classes or styling.
export function cleanArticle(html, { base, isHere = () => false }) {
  const site = new URL(base).hostname.replace(/^www\./, "");
  // A YouTube address in a paragraph of its own becomes a player when the site is built.
  html = html.replace(/<iframe\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>[\s\S]*?<\/iframe>/gi, (_, src) => {
    const address = decode(src);
    const video = address.match(YOUTUBE);
    if (video) return `<p>https://www.youtube.com/watch?v=${video[1]}</p>`;
    return /^https?:/.test(address) ? `<p><a href="${attr(address)}">Open the embedded video or page</a></p>` : "";
  });

  html = sanitizeHtml(html, {
    allowedTags: ["p", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "figure", "figcaption", "img", "hr", "pre",
      "table", "thead", "tbody", "tr", "th", "td", "audio", "video", ...INLINE],
    allowedAttributes: { a: ["href"], img: ["src", "alt"], ol: ["start"], th: ["colspan", "rowspan"], td: ["colspan", "rowspan"], audio: ["src", "controls"], video: ["src", "controls"] },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    nonTextTags: ["script", "style", "textarea", "option", "noscript", "form", "button", "svg"],
    transformTags: {
      h1: "h2",
      // A gallery becomes ordinary pictures, one after another ("div" isn't an allowed tag, so only its contents stay).
      figure: (tagName, a) => ({ tagName: /\bwp-block-gallery\b/.test(a.class || "") ? "div" : tagName, attribs: {} }),
      figcaption: (tagName, a) => ({ tagName: /\bblocks-gallery-caption\b/.test(a.class || "") ? "p" : tagName, attribs: {} }),
      a: (tagName, a) => ({ tagName, attribs: a.href ? { href: linkFor(a.href, base, site, isHere) } : {} }),
      img: (tagName, a) => ({ tagName, attribs: { src: absolute(a.src, base), alt: a.alt || "" } }),
      audio: (tagName, a) => ({ tagName, attribs: { src: absolute(a.src, base), controls: "" } }),
      video: (tagName, a) => ({ tagName, attribs: { src: absolute(a.src, base), controls: "" } }),
    },
    exclusiveFilter: (f) => f.tag === "img" && !/^https?:/.test(f.attribs.src || ""),
  });

  html = html
    // Pictures that link to a bigger copy of themselves.
    .replace(/<a href="[^"]+\.(?:jpe?g|png|gif|webp|avif)(?:\?[^"]*)?">\s*(<img [^>]*>)\s*<\/a>/gi, "$1")
    .replace(/<figure>\s*(<p>https:\/\/www\.youtube\.com\/watch\?v=[^<]+<\/p>)\s*<\/figure>/g, "$1");
  // Empty paragraphs, headings and links, including ones that only held other empty ones.
  for (let before; before !== html;) {
    before = html;
    html = html
      .replace(/<(p|h[2-6]|li|figure|figcaption)(?: [^>]*)?>(?:\s|&nbsp;|<br \/>)*<\/\1>/g, "")
      .replace(/<(a|strong|b|em|i)(?: [^>]*)?>((?:\s|&nbsp;)*)<\/\1>/g, "$2"); // a bold space is still a space
  }
  return blocks(html);
}

function absolute(address, base) {
  try { return new URL(address || "", base).href; } catch { return ""; }
}

// Links to articles that are on this site stay on this site.
function linkFor(href, base, site, isHere) {
  if (/^(#|mailto:|tel:)/i.test(href)) return href;
  const full = absolute(href, base);
  if (!full) return "";
  const url = new URL(full);
  if (url.hostname.replace(/^www\./, "") !== site) return full;
  const slug = slugFor(url.pathname.replace(/^\/|\/$/g, ""));
  return slug && !url.search && isHere(slug) ? `/${slug}/${url.hash}` : full;
}

// One blank line between top-level blocks and none inside them, which keeps the Markdown
// step in the build from touching the HTML. Stray text gets a paragraph of its own.
function blocks(html) {
  const out = [];
  let depth = 0, current = "", inline = "";
  const flush = () => {
    const text = inline.replace(/^(\s|<br \/>)+|(\s|<br \/>)+$/g, "");
    if (text) out.push(`<p>${text}</p>`);
    inline = "";
  };
  for (const token of html.split(/(<[^>]+>)/)) {
    if (!token) continue;
    const tag = token.match(/^<(\/?)([a-z0-9]+)/);
    if (depth === 0 && (!tag || INLINE.has(tag[2]))) { inline += token; continue; }
    if (depth === 0) flush();
    current += token;
    if (tag && !INLINE.has(tag[2]) && !VOID.has(tag[2])) depth += tag[1] ? -1 : 1;
    if (depth === 0) { out.push(current); current = ""; }
  }
  flush();
  if (current.trim()) out.push(current);
  return out.map((b) => b.trim().replace(/\n\s*\n/g, "\n")).filter(Boolean).join("\n\n") + "\n";
}

// ---------- pictures ----------

// "photo-1024x683.jpg" and "photo-scaled.jpg" are WordPress's resized copies of "photo.jpg".
const original = (address) => decode(address).split(/[?#]/)[0].replace(/(-\d+x\d+|-scaled)(?=\.\w+$)/, "");

function pictureName(address, type, taken) {
  let base = path.posix.basename(new URL(address).pathname);
  try { base = decodeURIComponent(base); } catch { /* keep it as it came */ }
  base = base.replace(/^.*[\\/]/, "").replace(/\.(jpe?g|png|gif|webp|avif)$/i, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(-80) || "picture";
  let name = base + PICTURE_TYPES[type];
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}${PICTURE_TYPES[type]}`;
  taken.add(name.toLowerCase());
  return name;
}

async function getPicture(address) {
  const r = await fetch(address, { headers: HEADERS, signal: AbortSignal.timeout(60000) });
  const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!r.ok || !PICTURE_TYPES[type]) throw new Error(`${r.status} ${type}`);
  const data = Buffer.from(await r.arrayBuffer());
  if (data.length > MAX_PICTURE) throw new Error("over 25 MB");
  return { type, data };
}

// Each article's pictures go in a folder named after its WordPress number. Article names can be
// long, and Windows can't open files whose whole path is over 260 characters.
const folderFor = (id) => `wp-${id}`;

// Fetches the article's pictures and points the article at the copies.
async function withPictures(body, featured, folder, site) {
  const saved = new Map(); // original address -> picture on this site
  const files = new Map(); // file name -> data
  const taken = new Set();
  const save = async (address) => {
    const key = original(address);
    if (saved.has(key)) return saved.get(key);
    let here = null;
    try {
      const { type, data } = await getPicture(address);
      const name = pictureName(address, type, taken);
      files.set(name, data);
      here = `/assets/stories/${folder}/${name}`;
    } catch (e) {
      // Our own pictures should always load, so try the whole article again next time.
      if (new URL(address).hostname.endsWith(site)) throw new Error(`picture ${address}: ${e.message}`);
      note("warning", `${folder}: linked to a picture instead of copying it (${e.message}): ${address}`);
    }
    saved.set(key, here);
    return here;
  };

  let image = featured ? await save(featured) : null;
  for (const address of new Set([...body.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]))) await save(decode(address));
  body = body.replace(/<img src="([^"]+)" alt="([^"]*)" \/>/g, (_, address, alt) => {
    const here = saved.get(original(address));
    // The build shrinks big pictures. It leaves moving GIFs and other sites' pictures alone.
    const asIs = !here || here.endsWith(".gif") ? " eleventy:ignore" : "";
    return `<img${asIs} src="${here || address}" alt="${alt}" loading="lazy">`;
  });
  image ??= body.match(/<img src="(\/assets\/[^"]+)"/)?.[1] || null;
  return { body, image, files };
}

// ---------- WordPress ----------

class Unreachable extends Error {}

async function ask(site, query) {
  let r, text;
  try {
    r = await fetch(`${site}/wp-json/wp/v2/${query}`, { headers: { ...HEADERS, Accept: "application/json" }, signal: AbortSignal.timeout(45000) });
    text = await r.text();
  } catch (e) {
    throw new Unreachable(e.cause?.code || e.message);
  }
  let json;
  try { json = JSON.parse(text); } catch { throw new Unreachable(`${r.status}, and the answer wasn't article data: ${text.slice(0, 80).replace(/\s+/g, " ")}`); }
  return { status: r.status, json, pages: Number(r.headers.get("x-wp-totalpages") || 1) };
}

async function published(site, since) {
  const list = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const answer = await ask(site, `posts?after=${encodeURIComponent(since)}&orderby=date&order=asc&per_page=100&page=${page}&_fields=id,modified_gmt`);
    if (answer.status !== 200 || !Array.isArray(answer.json)) throw new Unreachable(`${answer.status} ${answer.json?.code || ""}`);
    list.push(...answer.json);
    pages = answer.pages;
  }
  return list;
}

// WordPress says "forbidden" for a draft or binned article, and "invalid id" for a deleted one.
// Anything else, such as a firewall page, doesn't count as unpublished.
async function isGone(site, id) {
  const { status, json } = await ask(site, `posts/${id}?_fields=id,status`).catch(() => ({ json: {} }));
  return (status === 404 && json.code === "rest_post_invalid_id") || ([401, 403].includes(status) && json.code === "rest_forbidden");
}

// ---------- copying ----------

function note(level, message) {
  console.log(process.env.GITHUB_ACTIONS ? `::${level}::${message.replace(/\r?\n/g, " ")}` : `${level}: ${message}`);
}

function frontMatter(file) {
  const m = fs.existsSync(file) && fs.readFileSync(file, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return (m && yaml.load(m[1])) || {};
}

export async function convert(post, { site, current = {}, isHere }) {
  const title = plain(post.title.rendered);
  const embedded = post._embedded || {};
  const media = embedded["wp:featuredmedia"]?.[0];
  const clean = cleanArticle(post.content.rendered, { base: post.link || site, isHere });
  const { body, image, files } = await withPictures(clean, media?.source_url, folderFor(post.id), new URL(site).hostname.replace(/^www\./, ""));
  const fields = {
    title,
    author: plain(embedded.author?.[0]?.name) || "Stroud Commons",
    topic: topicFor(title, (embedded["wp:term"] || []).flat().map((t) => t?.name), current.topic),
    summary: current.summary,
    image,
    image_alt: image ? current.image_alt || plain(media?.alt_text) : null,
  };
  const lines = Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `${k}: ${k === "topic" ? v : JSON.stringify(v)}`);
  lines.splice(1, 0, `date: ${post.date.slice(0, 10)}`);
  if (current.draft) lines.push("draft: true");
  return { title, files, text: `---\n${lines.join("\n")}\n---\n${body}` };
}

function savePictures(id, files) {
  const folder = path.join(PICTURES, folderFor(id));
  fs.rmSync(folder, { recursive: true, force: true });
  if (!files.size) return;
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, data] of files) fs.writeFileSync(path.join(folder, name), data);
}

async function main() {
  const state = JSON.parse(fs.readFileSync(STATE, "utf8"));
  const site = state.site.replace(/\/+$/, "");
  const since = process.env.WORDPRESS_SINCE || state.since;
  const storyFile = (slug) => path.join(STORIES, `${slug}.md`);
  const isHere = (slug) => fs.existsSync(storyFile(slug));
  const done = [];
  let failed = 0;

  const list = await published(site, since);
  for (const { id, modified_gmt: modified } of list) {
    const known = state.articles[id];
    if (known?.modified === modified) continue;
    try {
      const { status, json: post } = await ask(site, `posts/${id}?_embed=author,wp:featuredmedia,wp:term`);
      if (status !== 200) throw new Error(`WordPress answered ${status} ${post.code || ""}`);
      const slug = known?.slug || slugFor(post.slug);
      if (post.content.protected) { note("notice", `Not copied, because it needs a password: ${slug}`); continue; }
      if (!slug) throw new Error("it has no web address");
      if (!known && isHere(slug)) {
        note("warning", `Not copied, because this site already has an article at /${slug}/`);
        continue;
      }
      const { title, text, files } = await convert(post, { site, current: known ? frontMatter(storyFile(slug)) : {}, isHere });
      savePictures(id, files);
      fs.writeFileSync(storyFile(slug), text);
      state.articles[id] = { slug, modified };
      done.push(`${known ? "Update" : "Add"} article from WordPress: ${title}`);
    } catch (e) {
      failed++;
      note("error", `Could not copy WordPress article ${id}: ${e.message}`);
    }
  }

  const listed = new Set(list.map((p) => String(p.id)));
  for (const [id, { slug }] of Object.entries(state.articles)) {
    if (listed.has(id) || !(await isGone(site, id))) continue;
    fs.rmSync(storyFile(slug), { force: true });
    savePictures(id, new Map());
    delete state.articles[id];
    done.push(`Remove article no longer published in WordPress: ${slug}`);
  }

  if (done.length) {
    fs.writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
    // The commit message, for the GitHub job.
    if (process.env.MESSAGE_FILE) fs.writeFileSync(process.env.MESSAGE_FILE, (done.length === 1 ? done[0] : `Update ${done.length} articles from WordPress\n\n${done.join("\n")}`) + "\n");
  }
  console.log(done.join("\n") || `Nothing new in WordPress (${list.length} published since ${since.slice(0, 10)}).`);
  if (failed) await fail();
}

// GitHub emails about every failed run, and these run many times a day. So only the first failure
// of the day counts as one, along with any run started by hand.
async function fail() {
  const { GITHUB_EVENT_NAME: event, GITHUB_API_URL: api, GITHUB_REPOSITORY: repo, GH_TOKEN: token } = process.env;
  if (event === "schedule") {
    const today = new Date().toISOString().slice(0, 10);
    const url = `${api}/repos/${repo}/actions/workflows/wordpress-articles.yml/runs?status=failure&created=%3E%3D${today}&per_page=1`;
    const runs = await fetch(url, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()).catch(() => ({}));
    if (runs.total_count > 0) return console.log("Already reported today, so this run isn't marked as failed.");
  }
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const unreachable = (e) => { if (!(e instanceof Unreachable)) throw e; return e; };
  const wait = Number(process.env.RETRY_SECONDS ?? 60) * 1000;
  main()
    // One more try after a minute, in case it was a brief hiccup.
    .catch((e) => unreachable(e) && new Promise((ok) => setTimeout(ok, wait)).then(main))
    .catch((e) => { note("error", `Could not read WordPress: ${unreachable(e).message}`); return fail(); });
}

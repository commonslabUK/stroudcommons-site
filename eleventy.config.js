// Builds the Stroud Commons website from the files in src/.
// Content (stories, homepage text, asks, directory, partners) is edited in Pages CMS; see .pages.yml.
import yaml from "js-yaml";
import { HtmlBasePlugin } from "@11ty/eleventy";
import { eleventyImageTransformPlugin } from "@11ty/eleventy-img";

const TOPICS = {
  climbing: "Climbing",
  housing: "Housing",
  festival: "Festival",
  "food-land": "Food & land",
  "water-energy": "Water & energy",
  stroud: "Commons in Stroud",
};
const THEMES = { food: "Food & land", spaces: "Community spaces", leisure: "Sport & culture" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const asDate = (d) => (d instanceof Date ? d : new Date(d));
const niceDate = (d) => { const x = asDate(d); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
const monthYear = (d) => { const x = asDate(d); return `${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", pound: "£" };
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&([a-z]+);/gi, (m, name) => NAMED[name.toLowerCase()] ?? m);

// The first real paragraph of a story, cut to about two lines, for story lists.
function excerpt(html, limit = 190) {
  for (const m of String(html || "").matchAll(/<p>([\s\S]*?)<\/p>/g)) {
    const text = decode(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (text.length < 80) continue;
    if (text.length <= limit) return text;
    const cut = text.slice(0, limit);
    return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:.]+$/, "") + "…";
  }
  return "";
}

// A YouTube link on a line of its own becomes a privacy-enhanced player.
const YOUTUBE = /<p>\s*(?:<a [^>]*href="([^"]*(?:youtube\.com\/watch\?v=|youtu\.be\/)[^"]*)"[^>]*>[^<]*<\/a>|(https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)\S+?))\s*<\/p>/g;
function embedVideos(html) {
  return html.replace(YOUTUBE, (match, href, bare) => {
    const id = (href || bare).match(/(?:v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (!id) return match;
    return `<iframe class="video" src="https://www.youtube-nocookie.com/embed/${id[1]}" title="YouTube video" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  });
}

const EMAIL = /([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
function atEmail(text) {
  return String(text || "").replace(EMAIL, "$1 at $2");
}
function hideEmails(html) {
  // Mailto links become plain text. If the link text was something else
  // ("email the team"), keep it and add the address after it.
  html = html.replace(/<a\b[^>]*href=["']mailto:([^"'?]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi, (m, address, inner) => {
    const text = inner.replace(/<[^>]+>/g, "").trim();
    const shown = atEmail(decodeURIComponent(address));
    return !text || text.includes("@") || text === address ? shown : `${inner} (${shown})`;
  });
  // Addresses in the page text (not in attributes such as placeholders).
  return html.replace(/>([^<]+)</g, (m, text) => ">" + atEmail(text) + "<");
}

export default function (eleventyConfig) {
  eleventyConfig.addDataExtension("yml,yaml", (contents) => yaml.load(contents));
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets", "src/styles.css": "styles.css", "src/site.js": "site.js" });

  // Root-relative links (/stories.html) get the site's address prefix added automatically.
  eleventyConfig.addPlugin(HtmlBasePlugin);
  // Big photos uploaded through the editor are shrunk to at most 1600px wide.
  // Pictures imported from the old blog are already web-sized and marked eleventy:ignore.
  eleventyConfig.addPlugin(eleventyImageTransformPlugin, {
    formats: ["auto"],
    widths: [1600],
    htmlOptions: { imgAttributes: { loading: "lazy", decoding: "async" } },
  });

  eleventyConfig.addCollection("stories", (api) =>
    api.getFilteredByGlob("src/stories/*.md").filter((s) => !s.data.draft).sort((a, b) => b.date - a.date));

  eleventyConfig.addGlobalData("topics", TOPICS);
  // The site's full address (set by the GitHub build), for the contact form's return page.
  // Changes with every build, so browsers fetch the new stylesheet and script instead of an old saved copy.
  eleventyConfig.addGlobalData("buildId", Date.now().toString(36));
  eleventyConfig.addGlobalData("siteUrl", (process.env.SITE_URL || "").replace(/\/$/, ""));
  eleventyConfig.addFilter("niceDate", niceDate);
  eleventyConfig.addFilter("monthYear", monthYear);
  eleventyConfig.addFilter("isoDate", (d) => asDate(d).toISOString().slice(0, 10));
  eleventyConfig.addFilter("topicLabel", (t) => TOPICS[t] || t);
  eleventyConfig.addFilter("themeLabel", (t) => THEMES[t] || t);
  eleventyConfig.addFilter("excerpt", excerpt);
  eleventyConfig.addFilter("withTopic", (items, topic) => items.filter((i) => i.data.topic === topic));
  eleventyConfig.addFilter("without", (items, url) => items.filter((i) => i.url !== url));
  eleventyConfig.addFilter("limit", (items, n) => (items || []).slice(0, n));
  // A project's colour (green, ochre, blue, red or grey), looked up by name in the homepage's project list.
  eleventyConfig.addFilter("projectColour", (name, home) => {
    const key = String(name || "").trim().toLowerCase();
    const projects = [home?.featured, ...(home?.projects || [])].filter(Boolean);
    return projects.find((p) => String(p.name || "").trim().toLowerCase() === key)?.colour || "";
  });
  eleventyConfig.addFilter("isExternal", (url) => /^https?:/.test(url || ""));
  // Festival page: every year anyone spoke, in order, and the speakers from one year.
  const yearsOf = (person) => (person?.years || []).map((y) => String(y).trim()).filter(Boolean);
  eleventyConfig.addFilter("speakerYears", (people) => [...new Set((people || []).flatMap(yearsOf))].sort());
  eleventyConfig.addFilter("spokeIn", (people, year) => (people || []).filter((p) => yearsOf(p).includes(String(year))));
  // Plain text from the editor, with a blank line between paragraphs, as HTML paragraphs.
  eleventyConfig.addFilter("paragraphs", (text) => String(text || "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`).join("\n        "));
  eleventyConfig.addFilter("byYear", (items) => {
    const groups = [];
    for (const item of items) {
      const year = asDate(item.date).getUTCFullYear();
      if (!groups.length || groups.at(-1).year !== year) groups.push({ year, items: [] });
      groups.at(-1).items.push(item);
    }
    return groups;
  });

  eleventyConfig.addTransform("youtube", function (content) {
    return (this.page.outputPath || "").endsWith(".html") ? embedVideos(content) : content;
  });

  // Email addresses are shown as "hello at stroudcommons.org", never as a
  // clickable mailto link, so spam bots can't harvest them. This covers
  // addresses typed into articles in Pages CMS too.
  eleventyConfig.addFilter("atEmail", atEmail);
  eleventyConfig.addTransform("hide-emails", function (content) {
    return (this.page.outputPath || "").endsWith(".html") ? hideEmails(content) : content;
  });

  return {
    dir: { input: "src", includes: "_includes", data: "_data", output: "_site" },
    markdownTemplateEngine: false,
    htmlTemplateEngine: "njk",
    pathPrefix: process.env.PATH_PREFIX || "/",
  };
}

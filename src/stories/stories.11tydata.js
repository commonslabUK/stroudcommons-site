// Every story uses the story layout and keeps the address it had on the old blog: /story-file-name/
// Stories marked as drafts in the editor aren't published.
export default {
  layout: "story.njk",
  nav: "stories",
  eleventyComputed: {
    permalink: (data) => (data.draft ? false : `/${data.page.fileSlug}/`),
  },
};

# How a design is made

Good design isn't a talent moment; it's a process of decisions, most of them made before any styling.

## 1. Purpose before beauty

- Ask why the page exists and who it's for, then build for that. A page is judged by whether it does its
  job, not by how beautiful it is. Plain sites that serve their purpose (Craigslist, Amazon, Google) beat
  beautiful ones that don't; Dribbble-style shots are mostly built to impress other designers, load slowly
  and break on small screens.
- Exception: a piece made to win an award or as art can put beauty first. Say so when that's the goal.
- The question for every screen: **what is the key function or main selling point?** Start the design
  from that element (for many pages: a heading, an input and a button), not from the header.

## 2. Website or web app

Decide first; it changes everything after.

| | Website (marketing, brand, information) | Web app (a tool or product) |
|---|---|---|
| Design | More design, less interaction: headings that catch, images, type with character | Simple and functional: obvious, consistent, fast, works on a phone |
| Content | Persuades and explains: what problem it solves, proof, an offer | Real data, placeholders for what's fetched |
| Research | Audience, competitors, search keywords | Also the users' tasks, the tech, performance, whether the idea is needed |
| Build | Days to weeks; HTML, CSS, a little JS is enough | Months to years, then maintenance |

Some products are both (a photo or music library). Both are built from the same design system.

## 3. References: copy the pattern, transform it, combine

- Originality is overrated: usable beats new. Don't invent navigation, controls or layouts; people
  already know tabs, sidebars, cards, a search field with a magnifying glass, a cart icon.
- **Copy → transform → combine.** Take a layout, interaction or pattern that works, make it better (faster,
  cleaner, more modern, for another audience), and combine ideas. Originality goes into small doses: the
  type, the accent, a micro-interaction, how images load, one signature element.
- Before designing a pattern, look at how strong real products solve the same problem (screen libraries,
  top sites in the category, competitors) and note what the good ones do differently. Don't drop an idea
  because a competitor has it: do it better.
- Design galleries (Dribbble, Behance) favour form over function; use them for small ideas, not structure.
- Judge any idea by three things: it looks good (or appropriate), it's easy and pleasant to use, and it's
  easy to build (less CSS and JS).

## 4. Content first, then structure

- Design before code, content before design. Settle the audience, the problem the page solves, the real
  content (headings, paragraphs, images, fields) and the structure (how many cards, how big) before markup.
  Code-first ends in a rebuild.
- For every section ask **what is its purpose**: answer a question users really have (find them by talking
  to users and reading competitors), or show off something true about the product. A section with no
  purpose goes.
- Write real copy. A heading that could sit on any company's page says nothing (see `landing-pages.md`).
- Sketch the layout at each screen size before coding (rough boxes are enough): what's one column on a
  phone, where the sidebar goes, how many pricing cards per row. Changing it later costs more than it
  saves (sunk cost makes people settle).
- Break a complex screen into small elements in rows and columns; build each repeated element once as a
  component, with its content as props.

## 5. The order of decisions

Work in this order, and fix one problem at a time:

1. **Purpose and the key element.** What the screen is for; the one element it exists for.
2. **Layout.** Where things go: the key content first, each control beside what it changes, groups formed
   by position. If something only holds together because of its box, fix the layout.
3. **Hierarchy.** One thing bold, one thing coloured, the rest muted; size last.
4. **Spacing.** One scale; inner smaller than outer; start too big, then reduce.
5. **Type.** One family (or a display + body pair with a job each), one base size, few sizes.
6. **Colour.** Greys first; one accent only where it means something.
7. **Depth.** Lighter = closer; shadows for raised things; sink the secondary.
8. **States.** Hover, focus, selected, disabled; for every data screen its five versions: loading,
   empty, error, overflow, loaded (`states.md`).
9. **Motion.** Only where it explains something.
10. **Craft.** Carry the same care to every section, not just the hero.

Set the decisions as variables (colours, type styles, spacing, radius) before styling, and use only
them: never a fixed value like black or 40px in a rule. Change the design by changing a variable.

## 6. Feedback and testing

- Don't fall in love with the design. Show it to friends or colleagues, then to real users; be open to
  changing it.
- **Test:** give a target user a first-time task in a competitor's product, then the same task in yours.
  If yours does better, it ships. This settles arguments better than opinions do.
- Compare versions by showing someone two screenshots and asking which is easier to read.
- Check on a real phone width, zoomed out, with long and short real values, in both themes.

## 7. Ship, then iterate

- Stop at good. Going from average to good costs little; from good to perfect costs a lot. Polish where
  it's cheap and visible (depth is a few lines).
- Version one will never be perfect; ship it, then improve from feedback and data.
- Several bad designs lead to a good one: finish things.
- If stuck: step away and do something else; check sleep and stress. Creativity is combining what exists,
  not waiting for a blank-page idea.

## Designing with an AI writing the code

- You set the direction and review; the AI types. What makes the result yours is the decisions: a page
  built from the AI's defaults is generic by definition. Trade every default for a decision.
- Describe the visible problem precisely (spacing, colour, hierarchy, type) and ask for one fix at a time;
  apply it, look at it, then the next. Tweak the values yourself when it looks wrong.
- Read the CSS it writes and check it makes sense. When a design breaks and you don't know why, stop
  re-prompting and learn the part you're missing.
- Feed it real references (how good products solve this) rather than letting it guess.

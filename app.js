// The lesson app frontend. The first half builds a lesson's DOM from its record and has no
// other browser dependency, so tools/test-lesson.mjs can run it against a minimal fake DOM.
// The second half (boot) wires the page: layout and drawers, outline and scroll spy, reading
// aloud, language, theme and the ask panel. Lesson and model text are data: every node is
// built with createElement and text nodes.
(function (root) {
  "use strict";

  const T = root.LessonText;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const PART_NAMES = { how: "How it works", example: "Example", relate: "Relate it", compare: "Compare", facts: "Numbers", exam: "On the exam", traps: "Traps" };
  const SECTION_NAMES = { big: "Big picture", cues: "Reading the scenario", scenarios: "Scenarios", takeaways: "Takeaways", corrections: "Corrections", coverage: "Coverage", sources: "Sources" };
  const EXTRA_MEANING = "Beyond the exam guide: study the other ideas first";
  const BANDS = [["problem", "The problem"], ["without", "Without it"], ["where", "Where it sits"]];
  const STATUS_LABEL = { confirmed: "Confirmed", corrected: "Corrected", added: "Added", judgment: "Course judgment", "not-verified": "Not verified", "out-of-scope": "Out of scope" };
  const ICONS = {
    play: "M8 5v14l11-7z",
    arrow: "M5 12h13M13 6l6 6-6 6",
    next: "M9 6l6 6-6 6",
    prev: "M15 6l-6 6 6 6",
  };

  // ---- building nodes ----

  function h(tag, attrs, ...kids) {
    const el = root.document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    append(el, kids);
    return el;
  }

  function append(el, kids) {
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.appendChild(typeof kid === "string" ? root.document.createTextNode(kid) : kid);
    }
    return el;
  }

  function icon(name, cls) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = root.document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (cls) svg.setAttribute("class", cls);
    const path = root.document.createElementNS(NS, "path");
    path.setAttribute("d", ICONS[name]);
    svg.appendChild(path);
    return svg;
  }

  // Marked text as nodes: <strong>, <mark>, <code> and <q class="xp"> for exam wording.
  // The quotation marks of an exam phrase are drawn by CSS, so they are never spoken.
  function marked(text) {
    const frag = root.document.createDocumentFragment();
    const build = (n) => {
      if (n.type === "text") return root.document.createTextNode(n.text);
      if (n.type === "code") return h("code", { text: n.text });
      if (n.type === "x") return h("q", { class: "xp", text: n.text });
      const el = h(n.type === "b" ? "strong" : "mark", {});
      n.children.forEach((c) => el.appendChild(build(c)));
      return el;
    };
    T.parseMarks(text).forEach((n) => frag.appendChild(build(n)));
    return frag;
  }

  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return iso || "";
    return Number(m[3]) + " " + MONTHS[Number(m[2]) - 1] + " " + m[1];
  }

  const has = (v) => typeof v === "string" && v.trim() !== "";
  const list = (v) => (Array.isArray(v) ? v : []);
  const anchorId = (key) => "s-" + key.replace(/[/.]/g, "-");

  // ---- the render context: what a rendering produced ----

  function context(lesson, vi, lang) {
    return { lesson, vi, lang, prose: [], blocks: [], anchors: [], plays: [] };
  }

  // An element showing marked text; with a key it is translatable and follows the language.
  function prose(ctx, tag, cls, text, key) {
    const el = h(tag, { class: cls || null });
    if (key) {
      ctx.prose.push({ el, key, text });
      fillProse(ctx, el, key, text);
    } else {
      el.appendChild(marked(text || ""));
    }
    return el;
  }

  function fillProse(ctx, el, key, text) {
    const vi = ctx.lang === "vi" ? T.viText(ctx.vi, key) : null;
    el.replaceChildren(marked(vi === null ? text : vi));
    if (vi === null) el.removeAttribute("lang");
    else el.setAttribute("lang", "vi");
    el._words = null;
  }

  // Registers `el` as a readable block. `nodes` maps each spoken part's role to its element.
  function block(ctx, el, kind, data, nodes, where) {
    const parts = T.blockParts(kind, data)
      .map((p) => Object.assign(p, { node: nodes[p.role] }))
      .filter((p) => p.node);
    el._block = { el, kind, data, parts, where };
    el.classList.add("rbx");
    ctx.blocks.push(el._block);
    return el;
  }

  // A header with its play control; the header is itself a readable block (a long pause
  // follows it). `scope` is filled in by the caller once the content element exists.
  function header(ctx, tag, text, opts) {
    const o = opts || {};
    const txt = o.key ? prose(ctx, "span", "h-text", text, o.key) : h("span", { class: "h-text", text });
    const hd = h(tag, { id: o.id || null, class: "hd " + (o.cls || "") }, o.before || null, txt, o.after || null);
    hd.setAttribute("data-level", String(o.level || 1));
    block(ctx, hd, "header", { text, say: o.say || "" }, { heading: txt }, o.where || text);
    hd.classList.add("rhead");
    const btn = h("button", { type: "button", class: "play-h", "aria-label": "Read " + (o.name || text) + " aloud", "aria-pressed": "false" }, icon("play"));
    ctx.plays.push(btn);
    const row = h("div", { class: "hrow hrow-" + tag }, hd, btn);
    row._btn = btn;
    return row;
  }

  function scopeFor(row, el) {
    row._btn._scope = el;
    return el;
  }

  function srcLinks(ctx, nums) {
    const known = new Set(list(ctx.lesson.sources).map((s) => s.n));
    const ok = list(nums).filter((n) => known.has(n));
    if (!ok.length) return null;
    return h("span", { class: "src" }, ok.map((n) => h("a", { href: "#" + ctx.lesson.id + "/sources", "data-src": String(n), "aria-label": "Source " + n, text: String(n) })));
  }

  // ---- lesson parts ----

  function renderHead(ctx) {
    const L = ctx.lesson;
    const meta = [h("span", { class: "chip mono", text: "Skill " + L.id })];
    meta.push(h("span", { class: "chip status-" + (L.status === "checked" ? "checked" : "draft"), text: L.status === "checked" ? "Checked" : "Draft" }));
    if (L.checked) meta.push(h("span", { class: "meta-txt", text: "Facts read " + fmtDate(L.checked) }));
    if (L.watch && /^https:\/\//.test(L.watch.url || "")) {
      meta.push(h("a", { class: "meta-link", href: L.watch.url, target: "_blank", rel: "noopener noreferrer", text: "Watch " + (L.watch.label || "the video") }));
    }
    return { meta, title: L.title || "" };
  }

  function renderBig(ctx) {
    const L = ctx.lesson;
    const big = L.big || {};
    const where = "Big picture";
    const sec = h("section", { id: anchorId("big"), class: "sec sec-big", "data-anchor": "big", "aria-labelledby": "h-big" });
    ctx.anchors.push({ key: "big", el: sec, at: { section: "big" } });
    const row = header(ctx, "h2", "Big picture", { id: "h-big", level: 1 });
    sec.appendChild(row);
    scopeFor(row, sec);

    if (has(big.core)) {
      const core = prose(ctx, "p", "core-text", big.core, "big/core");
      sec.appendChild(block(ctx, h("div", { class: "core" }, core), "para", { text: big.core }, { text: core }, where));
    }
    if (has(L.statement)) {
      const st = h("span", { class: "statement-text", text: L.statement });
      sec.appendChild(block(ctx, h("p", { class: "statement" }, h("span", { class: "lbl", text: "Exam guide" }), st), "para", { text: L.statement, say: "The exam guide says:" }, { text: st }, where));
    }

    const bands = h("div", { class: "bands" });
    BANDS.forEach(([k, title]) => {
      const items = list(big[k]);
      if (!items.length) return;
      const band = h("section", { class: "band band-" + k, "aria-label": title });
      const hr = header(ctx, "h3", title, { level: 2, where: where + ", " + title.toLowerCase() });
      const ul = h("ul", { class: "points" });
      items.forEach((it, i) => ul.appendChild(point(ctx, it, "big/" + k + "/" + i, where + ", " + title.toLowerCase())));
      band.append(hr, ul);
      scopeFor(hr, band);
      bands.appendChild(band);
    });
    if (bands.childNodes.length) sec.appendChild(bands);

    if (big.flow && list(big.flow.nodes).length) {
      const box = h("section", { class: "sub-block", "aria-label": "How it flows" });
      const hr = header(ctx, "h3", "How it flows", { level: 2, where: where + ", the flow" });
      box.append(hr, flow(ctx, big.flow, "big/flow", where + ", the flow"));
      scopeFor(hr, box);
      sec.appendChild(box);
    }
    if (big.map && list(big.map.branches).length) {
      const box = h("section", { class: "sub-block", "aria-label": "Map of the lesson" });
      box.append(h("h3", { class: "plain-h", text: "Map of the lesson" }), mindMap(ctx, big.map));
      sec.appendChild(box);
    }
    return sec;
  }

  // A point or a step: the lead, the more under it and an optional nested list.
  function point(ctx, it, key, where, n) {
    const lead = prose(ctx, "span", "lead", it.lead || "", key + "/lead");
    const nodes = { lead };
    const kids = [lead];
    if (has(it.more)) {
      nodes.more = prose(ctx, "span", "more", it.more, key + "/more");
      kids.push(nodes.more);
    }
    const sub = list(it.sub);
    if (sub.length) {
      const ul = h("ul", { class: "subs" });
      sub.forEach((s, i) => {
        nodes["sub" + i] = prose(ctx, "li", null, s, key + "/sub/" + i);
        ul.appendChild(nodes["sub" + i]);
      });
      kids.push(ul);
    }
    const li = h("li", { class: n ? "step" : "pt" }, n ? h("span", { class: "step-n", "aria-hidden": "true", text: String(n) }) : null, h("div", { class: "pt-body" }, kids));
    return block(ctx, li, n ? "step" : "point", { lead: it.lead, more: it.more, sub, n }, nodes, where);
  }

  // A row that never wraps: it scrolls sideways inside its own view, with a fade and an
  // arrow button on each side that has more. boot() wires it (initRow) and sizes the items
  // so the next one shows partly at the edge.
  function hRow(track, names) {
    const btn = (dir, label) => h("button", { type: "button", class: "hs-btn hs-" + dir, "aria-label": label, hidden: true }, icon(dir));
    return h("div", { class: "hs" }, h("div", { class: "hs-view" }, track), btn("prev", names[0]), btn("next", names[1]));
  }

  function flow(ctx, f, key, where) {
    const ol = h("ol", { class: "flow hs-track" });
    list(f.nodes).forEach((nd, i) => {
      const label = h("span", { class: "node-label", text: nd.label || "" });
      const nodes = { label };
      const kids = [h("span", { class: "node-n", "aria-hidden": "true", text: String(i + 1) }), label];
      if (has(nd.sub)) {
        nodes.sub = prose(ctx, "span", "node-sub", nd.sub, key + "/nodes/" + i + "/sub");
        kids.push(nodes.sub);
      }
      ol.appendChild(block(ctx, h("li", { class: "node" }, kids), "node", { n: i + 1, label: nd.label, sub: nd.sub }, nodes, where));
    });
    const wrap = h("div", { class: "flow-wrap" }, hRow(ol, ["Previous step", "Next step"]));
    if (has(f.note)) {
      const note = prose(ctx, "p", "flow-note", f.note, key + "/note");
      wrap.appendChild(block(ctx, h("div", { class: "note-box" }, note), "para", { text: f.note }, { text: note }, where));
    }
    return wrap;
  }

  // The mind map: the root, then one branch per idea with its leaves. Drawn as a tree with
  // connectors; boot() puts every branch's leaves either on its pill's line or under it
  // (initMap). On phones the same markup reads as an indented list.
  function mindMap(ctx, map) {
    const ideas = list(ctx.lesson.ideas);
    const branches = h("ul", { class: "mm-branches" });
    list(map.branches).forEach((b) => {
      const n = ideas.findIndex((x) => x.id === b.idea);
      const label = h("span", { class: "mm-label" }, n >= 0 ? h("span", { class: "mm-n", text: String(n + 1) }) : null, h("span", { text: b.label || "" }));
      const head = n >= 0 ? h("a", { class: "mm-branch", href: "#" + ctx.lesson.id + "/" + b.idea, title: ideas[n].q || "" }, label) : h("span", { class: "mm-branch" }, label);
      const leaves = h("ul", { class: "mm-leaves" }, list(b.leaves).map((l) => h("li", { text: l })));
      branches.appendChild(h("li", { class: "mm-item" }, head, leaves));
    });
    return h("div", { class: "mindmap", role: "group", "aria-label": "Mind map: " + (map.root || "") }, h("div", { class: "mm-root" }, h("span", { text: map.root || "" })), branches);
  }

  function table(ctx, cols, rows, key, where, caption, cls) {
    const plainCols = list(cols).map((c) => T.plain(c || ""));
    const widths = T.columnWidths(cols, rows);
    // Below this width the table scrolls inside its box, so no column drops under about 9rem.
    const t = h("table", { class: "tbl " + (cls || ""), style: "--tbl-min: " + (widths.length > 1 ? 7 + 9 * (widths.length - 1) : 0) + "rem" });
    t.appendChild(colgroup(widths));
    if (has(caption)) t.appendChild(h("caption", {}, prose(ctx, "span", null, caption, key + "/caption")));
    t.appendChild(
      h("thead", {}, h("tr", {}, list(cols).map((c, i) => h("th", { scope: "col" }, has(c) ? prose(ctx, "span", null, c, key + "/cols/" + i) : h("span", { class: "visually-hidden", text: "Aspect" })))))
    );
    const tbody = h("tbody", {});
    list(rows).forEach((row, r) => {
      const nodes = {};
      const tr = h("tr", {});
      list(row).forEach((cell, i) => {
        const node = prose(ctx, "span", null, cell, key + "/rows/" + r + "/" + i);
        nodes["cell" + i] = node;
        tr.appendChild(i === 0 ? h("th", { scope: "row" }, node) : h("td", { "data-label": plainCols[i] || "" }, node));
      });
      tbody.appendChild(block(ctx, tr, "row", { cols: plainCols, row: list(row) }, nodes, where));
    });
    t.appendChild(tbody);
    return h("div", { class: "tbl-wrap", role: "region", tabindex: "0", "aria-label": T.plain(caption || "") || "Table" }, t);
  }

  function colgroup(widths) {
    return h("colgroup", {}, widths.map((w) => h("col", { style: "width: " + (typeof w === "number" ? w + "%" : w) })));
  }

  function rule(ctx, r, key, where) {
    const nodes = {};
    const rows = [];
    const line = (lbl, role, text, k, cls) => {
      const node = prose(ctx, "span", "rule-t", text, k);
      nodes[role] = node;
      rows.push(h("div", { class: "rule-row " + (cls || "") }, h("span", { class: "rule-lbl", text: lbl }), node));
    };
    line("IF", "if", r.if || "", key + "/if");
    list(r.and).forEach((a, i) => line("AND", "and" + i, a, key + "/and/" + i));
    line("THEN", "then", r.then || "", key + "/then", "rule-then");
    if (has(r.else)) line("ELSE", "else", r.else, key + "/else", "rule-else");
    return block(ctx, h("div", { class: "rule" }, rows), "rule", r, nodes, where);
  }

  function claim(ctx, c, key, where) {
    const nodes = {};
    const rows = list(c.given).map((g, i) => {
      nodes["given" + i] = prose(ctx, "span", "rule-t", g, key + "/given/" + i);
      return h("div", { class: "rule-row" }, h("span", { class: "rule-lbl", text: i ? "AND" : "GIVEN" }), nodes["given" + i]);
    });
    nodes.so = prose(ctx, "span", "rule-t", c.so || "", key + "/so");
    rows.push(h("div", { class: "rule-row rule-then" }, h("span", { class: "rule-lbl", text: "SO" }), nodes.so));
    return block(ctx, h("div", { class: "rule claim" }, rows), "claim", c, nodes, where);
  }

  function para(ctx, cls, text, key, where, say) {
    const node = prose(ctx, "p", null, text, key);
    return block(ctx, h("div", { class: cls }, node), "para", { text, say }, { text: node }, where);
  }

  // A conclusion callout (tiebreaker, lesson, signal): the loudest line of its part.
  function conclusion(ctx, label, text, key, where, say) {
    const node = prose(ctx, "p", "concl-t", text, key);
    return block(ctx, h("div", { class: "concl" }, h("span", { class: "lbl", text: label }), node), "para", { text, say }, { text: node }, where);
  }

  function howBlock(ctx, b, key, where) {
    switch (b.type) {
      case "points":
        return h("ul", { class: "points" }, list(b.items).map((it, i) => point(ctx, it, key + "/items/" + i, where)));
      case "steps":
        return h("ol", { class: "steps" }, list(b.items).map((it, i) => point(ctx, it, key + "/items/" + i, where, i + 1)));
      case "table":
        return table(ctx, b.cols, b.rows, key, where, b.caption);
      case "flow":
        return flow(ctx, b, key, where);
      case "rule":
        return rule(ctx, b, key, where);
      case "claim":
        return claim(ctx, b, key, where);
      case "text":
        return para(ctx, "text-block", b.t || "", key + "/t", where);
      default:
        return null;
    }
  }

  // A "How it works" block under the label naming its form. The label sits outside every
  // readable block, so it is never read aloud, and it names the group for screen readers.
  function labelled(b, key, el) {
    const text = T.formLabel(b);
    if (!el || !text) return el;
    const id = anchorId(key) + "-form";
    return h("div", { class: "how-item", role: "group", "aria-labelledby": id }, h("p", { class: "form-lbl", id, "aria-hidden": "true", text }), el);
  }

  function partOf(ctx, idea, n, part, build) {
    const key = idea.id + "/" + part;
    const name = PART_NAMES[part];
    const where = "Idea " + (n + 1) + ", " + name.toLowerCase();
    const sec = h("section", { id: anchorId(key), class: "part part-" + part, "data-anchor": key, "aria-label": "Idea " + (n + 1) + ": " + name });
    ctx.anchors.push({ key, el: sec, at: { section: "ideas", idea: idea.id, part } });
    const row = header(ctx, "h3", name, { level: 2, where, name: name + " of idea " + (n + 1) });
    sec.appendChild(row);
    scopeFor(row, sec);
    append(sec, [build(where)]);
    return sec;
  }

  // The mark of an idea beyond what the exam guide names. An English label, outside the
  // header's spoken text; screen readers hear its meaning instead of the word.
  function extraTag(cls) {
    return h("span", { class: cls, title: EXTRA_MEANING }, h("span", { "aria-hidden": "true", text: "Extra" }), h("span", { class: "visually-hidden", text: " (" + EXTRA_MEANING + ")" }));
  }

  function idea(ctx, idea, n) {
    const id = idea.id;
    const base = "ideas/" + id;
    const art = h("article", { id: anchorId(id), class: "idea", "data-anchor": id, "aria-labelledby": "h-" + id });
    ctx.anchors.push({ key: id, el: art, at: { section: "ideas", idea: id } });
    const badge = h("span", { class: "idea-n", "aria-hidden": "true", text: String(n + 1) });
    const after = idea.extra === true ? extraTag("lbl idea-x") : null;
    const row = header(ctx, "h2", idea.q || "", { id: "h-" + id, level: 1, before: badge, after, say: "Idea " + (n + 1) + ".", where: "Idea " + (n + 1), name: "idea " + (n + 1) });
    art.appendChild(h("header", { class: "idea-head" }, h("span", { class: "visually-hidden", text: "Idea " + (n + 1) + ": " }), row));
    scopeFor(row, art);
    if (has(idea.answer)) {
      const ans = prose(ctx, "p", "answer-t", idea.answer, base + "/answer");
      art.appendChild(block(ctx, h("div", { class: "answer" }, h("span", { class: "lbl", text: "Answer" }), ans), "para", { text: idea.answer }, { text: ans }, "Idea " + (n + 1) + ", the answer"));
    }

    const parts = [];
    if (list(idea.how).length) {
      parts.push(partOf(ctx, idea, n, "how", (where) => h("div", { class: "how" }, list(idea.how).map((b, i) => labelled(b, base + "/how/" + i, howBlock(ctx, b, base + "/how/" + i, where))))));
    }
    const ex = idea.example;
    if (ex && (has(ex.title) || list(ex.given).length)) {
      parts.push(
        partOf(ctx, idea, n, "example", (where) => {
          const k = base + "/example";
          const card = h("div", { class: "case" });
          if (has(ex.title)) {
            const t = prose(ctx, "span", "h-text", ex.title, k + "/title");
            const hd = h("h4", { class: "case-title hd" }, t);
            hd.setAttribute("data-level", "3");
            block(ctx, hd, "header", { text: ex.title }, { heading: t }, where);
            hd.classList.add("rhead");
            card.appendChild(hd);
          }
          if (list(ex.given).length) {
            card.appendChild(h("p", { class: "lbl case-lbl", text: "Given" }));
            card.appendChild(h("ul", { class: "case-given" }, list(ex.given).map((g, i) => lineItem(ctx, g, k + "/given/" + i, where, i ? "" : "Given:"))));
          }
          if (list(ex.then).length) {
            card.appendChild(h("p", { class: "lbl case-lbl", text: "What happens" }));
            card.appendChild(h("ol", { class: "case-then" }, list(ex.then).map((g, i) => lineItem(ctx, g, k + "/then/" + i, where, i ? "" : "What happens:"))));
          }
          if (has(ex.lesson)) card.appendChild(conclusion(ctx, "The lesson", ex.lesson, k + "/lesson", where, "The lesson:"));
          return card;
        })
      );
    }
    const rel = idea.relate;
    if (rel && (has(rel.line) || list(rel.pairs).length)) {
      parts.push(
        partOf(ctx, idea, n, "relate", (where) => {
          const k = base + "/relate";
          const box = h("div", { class: "relate" });
          if (has(rel.line)) box.appendChild(para(ctx, "relate-line", rel.line, k + "/line", where));
          if (list(rel.pairs).length) {
            box.appendChild(
              h(
                "ul",
                { class: "pairs" },
                h("li", { class: "pairs-head", "aria-hidden": "true" }, h("span", { text: "Familiar" }), h("span", {}), h("span", { text: "On AWS" })),
                list(rel.pairs).map((p, i) => {
                  const a = prose(ctx, "span", "pair-a", p[0] || "", k + "/pairs/" + i + "/0");
                  const b = prose(ctx, "span", "pair-b", p[1] || "", k + "/pairs/" + i + "/1");
                  return block(ctx, h("li", { class: "pair" }, a, h("span", { class: "pair-arrow" }, icon("arrow"), h("span", { class: "visually-hidden", text: " is, on AWS, " })), b), "pair", { familiar: p[0], aws: p[1] }, { familiar: a, aws: b }, where);
                })
              )
            );
          }
          return box;
        })
      );
    }
    const cmp = idea.compare;
    if (cmp && list(cmp.rows).length) {
      parts.push(
        partOf(ctx, idea, n, "compare", (where) => {
          const k = base + "/compare";
          const box = h("div", { class: "compare" }, table(ctx, cmp.cols, cmp.rows, k, where, null, "tbl-compare"));
          if (has(cmp.tiebreaker)) box.appendChild(conclusion(ctx, "Tiebreaker", cmp.tiebreaker, k + "/tiebreaker", where, "Tiebreaker."));
          return box;
        })
      );
    }
    if (list(idea.facts).length) {
      parts.push(
        partOf(ctx, idea, n, "facts", (where) =>
          h(
            "div",
            { class: "tbl-wrap", role: "region", tabindex: "0", "aria-label": "Numbers" },
            h(
              "table",
              { class: "facts" },
              h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "Value" }), h("th", { scope: "col", text: "What it is" }), h("th", { scope: "col" }, h("span", { class: "visually-hidden", text: "Source" })))),
              h(
                "tbody",
                {},
                list(idea.facts).map((f, i) => {
                  const value = h("span", { text: f.value || "" });
                  const what = prose(ctx, "span", null, f.what || "", base + "/facts/" + i + "/what");
                  return block(ctx, h("tr", {}, h("td", { class: "fact-v" }, value), h("td", { class: "fact-w" }, what), h("td", { class: "fact-s" }, srcLinks(ctx, f.src))), "fact", { value: f.value, what: f.what }, { value, what }, where);
                })
              )
            )
          )
        )
      );
    }
    const exam = idea.exam;
    if (exam && (list(exam.cues).length || list(exam.rules).length || list(exam.tips).length)) {
      parts.push(
        partOf(ctx, idea, n, "exam", (where) => {
          const k = base + "/exam";
          const box = h("div", { class: "exam" });
          if (list(exam.cues).length) {
            box.appendChild(h("h4", { class: "plain-h", text: "Words that point here" }));
            box.appendChild(h("ul", { class: "cues" }, list(exam.cues).map((c, i) => cue(ctx, c, k + "/cues/" + i + "/1", where, "li"))));
          }
          if (list(exam.rules).length) {
            box.appendChild(h("h4", { class: "plain-h", text: "Decide it" }));
            box.appendChild(h("div", { class: "rules" }, list(exam.rules).map((r, i) => rule(ctx, r, k + "/rules/" + i, where))));
          }
          if (list(exam.tips).length) {
            box.appendChild(h("h4", { class: "plain-h", text: "Before you answer" }));
            box.appendChild(h("ul", { class: "tips" }, list(exam.tips).map((t, i) => lineItem(ctx, t, k + "/tips/" + i, where))));
          }
          return box;
        })
      );
    }
    if (list(idea.traps).length) {
      parts.push(
        partOf(ctx, idea, n, "traps", (where) =>
          h(
            "div",
            { class: "traps" },
            list(idea.traps).map((t, i) => {
              const k = base + "/traps/" + i;
              const nodes = {
                t: prose(ctx, "span", "trap-t", t.t || "", k + "/t"),
                why: prose(ctx, "span", "trap-why", t.why || "", k + "/why"),
                instead: prose(ctx, "span", "trap-instead", t.instead || "", k + "/instead"),
              };
              const card = h(
                "div",
                { class: "trap" },
                h("div", { class: "trap-row trap-move" }, h("span", { class: "lbl", text: "Tempting" }), nodes.t),
                h("div", { class: "trap-row" }, h("span", { class: "lbl", text: "Why it fails" }), nodes.why),
                has(t.instead) ? h("div", { class: "trap-row trap-do" }, h("span", { class: "lbl", text: "Instead" }), nodes.instead) : null
              );
              return block(ctx, card, "trap", t, nodes, where);
            })
          )
        )
      );
    }

    if (parts.length > 1) {
      art.appendChild(
        h(
          "nav",
          { class: "part-links", "aria-label": "Parts of idea " + (n + 1) },
          h("span", { class: "pl-n", "aria-hidden": "true", text: String(n + 1) }),
          h("ul", {}, parts.map((p) => h("li", {}, h("a", { href: "#" + ctx.lesson.id + "/" + p.getAttribute("data-anchor"), "data-key": p.getAttribute("data-anchor"), text: PART_NAMES[p.getAttribute("data-anchor").split("/")[1]] }))))
        )
      );
    }
    append(art, parts);
    const src = srcLinks(ctx, idea.src);
    if (src) art.appendChild(h("p", { class: "idea-src" }, h("span", { class: "lbl", text: "Sources" }), src));
    return art;
  }

  function lineItem(ctx, text, key, where, say) {
    const node = prose(ctx, "span", null, text, key);
    return block(ctx, h("li", {}, node), "para", { text, say }, { text: node }, where);
  }

  function cue(ctx, c, key, where, tag) {
    const phrase = h("q", { class: "xp", text: c[0] || "" });
    const means = prose(ctx, "span", "cue-means", c[1] || "", key);
    const el = tag === "tr" ? h("tr", {}, h("td", { class: "cue-p" }, phrase), h("td", {}, means)) : h("li", { class: "cue" }, h("span", { class: "cue-p" }, phrase), h("span", { class: "cue-arrow" }, icon("arrow"), h("span", { class: "visually-hidden", text: " tests " })), means);
    return block(ctx, el, "cue", { phrase: c[0], means: c[1] }, { phrase, means }, where);
  }

  function section(ctx, key, cls) {
    const sec = h("section", { id: anchorId(key), class: "sec sec-" + key + " " + (cls || ""), "data-anchor": key, "aria-labelledby": "h-" + key });
    ctx.anchors.push({ key, el: sec, at: { section: key } });
    const row = header(ctx, "h2", SECTION_NAMES[key], { id: "h-" + key, level: 1 });
    sec.appendChild(row);
    scopeFor(row, sec);
    return sec;
  }

  // A link to an idea: its number badge and "Idea n", or with `badgeOnly` just the badge,
  // named by the idea's question.
  function ideaLink(ctx, ideaId, badgeOnly) {
    const ideas = list(ctx.lesson.ideas);
    const n = ideas.findIndex((i) => i.id === ideaId);
    if (n < 0) return h("span", { class: "quiet", text: "Not taught" });
    const href = "#" + ctx.lesson.id + "/" + ideaId;
    const badge = h("span", { class: "mini-n", "aria-hidden": "true", text: String(n + 1) });
    if (badgeOnly) {
      const name = "Idea " + (n + 1) + ": " + (ideas[n].q || "");
      return h("a", { href, class: "idea-link idea-badge", "aria-label": name, title: name }, badge);
    }
    return h("a", { href, class: "idea-link" }, badge, "Idea " + (n + 1));
  }

  // The recap of every cue. Its meanings repeat the keys already shown in the ideas.
  function renderCues(ctx) {
    const sec = section(ctx, "cues");
    sec.appendChild(h("p", { class: "lede", text: "Words in a question that point to an idea." }));
    const tbody = h("tbody", {});
    list(ctx.lesson.ideas).forEach((idea) => {
      list(idea.exam && idea.exam.cues).forEach((c, i) => {
        const tr = cue(ctx, c, "ideas/" + idea.id + "/exam/cues/" + i + "/1", SECTION_NAMES.cues, "tr");
        tr.appendChild(h("td", { class: "cue-idea" }, ideaLink(ctx, idea.id, true)));
        tbody.appendChild(tr);
      });
    });
    sec.appendChild(
      h(
        "div",
        { class: "tbl-wrap", role: "region", tabindex: "0", "aria-label": "Cue words" },
        h("table", { class: "tbl tbl-cues" }, colgroup(cueWidths(ctx)), h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "When the question says" }), h("th", { scope: "col", text: "It is testing" }), h("th", { scope: "col", text: "Idea" }))), tbody)
      )
    );
    return sec;
  }

  function cueWidths(ctx) {
    const rows = [];
    list(ctx.lesson.ideas).forEach((idea) => list(idea.exam && idea.exam.cues).forEach((c) => rows.push([c[0], c[1]])));
    const w = T.columnWidths(["When the question says", "It is testing"], rows);
    // The idea column holds only a badge, so it takes the badge's width and no more.
    return [w[0], w[1], "2.75rem"];
  }

  // One scenario is shown at a time; the others stay in the page, hidden, so each keeps its
  // answer and is never read aloud. `ctx.showScenario(id)` shows one and returns its card.
  function renderScenarios(ctx) {
    const sec = section(ctx, "scenarios");
    const all = list(ctx.lesson.scenarios);
    const arts = all.map((s, n) => scenario(ctx, s, n));
    arts.forEach((art, n) => {
      art.hidden = n > 0;
      sec.appendChild(art);
    });
    let at = 0;
    // Each card carries Previous / Next at the end of its header row. Cards share one place
    // in the page, so changing card leaves the header row where it is.
    const said = h("p", { class: "visually-hidden", "aria-live": "polite" });
    const navs = arts.map((art, n) => {
      const btn = (dir, label, d) => h("button", { type: "button", class: "scn-btn", "aria-label": label, title: label, disabled: n + d < 0 || n + d >= arts.length, onclick: () => step(d, dir) }, icon(dir));
      const nav = { prev: btn("prev", "Previous scenario", -1), next: btn("next", "Next scenario", 1) };
      const pos = h("span", { class: "scn-pos" }, h("span", { "aria-hidden": "true", text: n + 1 + " / " + arts.length }), h("span", { class: "visually-hidden", text: "Scenario " + (n + 1) + " of " + arts.length }));
      if (arts.length > 1) art._row.appendChild(h("div", { class: "scn-nav" }, nav.prev, pos, nav.next));
      return nav;
    });
    const show = (n) => {
      const left = arts[at];
      at = n;
      arts.forEach((art, i) => (art.hidden = i !== n));
      if (left !== arts[n]) left.dispatchEvent(new root.CustomEvent("lesson:changed", { bubbles: true }));
      return arts[n];
    };
    const step = (d, dir) => {
      show(at + d);
      const nav = navs[at];
      (nav[dir].disabled ? nav[dir === "prev" ? "next" : "prev"] : nav[dir]).focus();
      said.textContent = "Scenario " + (at + 1) + " of " + arts.length;
    };
    sec.appendChild(said);
    show(0);
    ctx.showScenario = (id) => {
      const n = all.findIndex((s) => s.id === id);
      return n < 0 ? null : show(n);
    };
    return sec;
  }

  function scenario(ctx, s, n) {
    const base = "scenarios/" + s.id;
    const where = "Scenario " + (n + 1);
    const art = h("article", { class: "scenario", "aria-labelledby": "h-scn-" + n });
    const row = header(ctx, "h3", where, { id: "h-scn-" + n, level: 2, where, name: where });
    art.appendChild(row);
    art._row = row;
    scopeFor(row, art);

    // One spoken part across its paragraphs; the whitespace between them keeps the last word
    // of one paragraph apart from the first word of the next.
    const stem = h("div", { class: "stem" }, T.paragraphs(s.stem).flatMap((t, i) => [i ? "\n\n" : null, h("p", { text: t })]));
    const ask = h("p", { class: "ask-line", text: s.ask || "" });
    art.appendChild(block(ctx, h("div", { class: "stem-box" }, stem, ask), "stem", { stem: s.stem, ask: s.ask }, { stem, ask }, where));

    const name = "opt-" + n;
    // A multiple-response scenario (`pick`) uses check boxes and grades the chosen set.
    const pick = Number.isInteger(s.pick) && s.pick > 1 ? s.pick : 0;
    const fs = h("fieldset", { class: "options" }, h("legend", { class: "visually-hidden", text: s.ask || "Options" }));
    const check = h("button", { type: "button", class: "btn primary", disabled: true, text: "Check" });
    const again = h("button", { type: "button", class: "btn ghost", hidden: true, text: "Try again" });
    const status = pick ? h("p", { class: "pick-status", "aria-live": "polite" }) : null;
    const opts = [];
    const chosenKeys = () => opts.filter((x) => x.input.checked).map((x) => x.o.k);
    const onTick = () => {
      if (!pick) {
        check.disabled = false;
        return;
      }
      const st = T.pickStatus(chosenKeys().length, pick);
      status.textContent = st.text;
      status.classList.toggle("over", chosenKeys().length > pick);
      check.disabled = !st.ready;
    };
    list(s.options).forEach((o) => {
      const id = name + "-" + o.k;
      const t = h("span", { class: "opt-t", text: o.t || "" });
      const input = h("input", { type: pick ? "checkbox" : "radio", name, id, value: o.k, onchange: onTick });
      const why = prose(ctx, "p", "reason-t", o.why || "", base + "/options/" + o.k + "/why");
      const verdict = h("span", { class: "verdict" });
      const reason = block(ctx, h("div", { class: "reason", hidden: true }, verdict, why, srcLinks(ctx, o.src)), "reason", { k: o.k, ok: !!o.ok, why: o.why }, { why }, where + ", option " + o.k);
      const el = h("div", { class: "option" }, input, h("label", { for: id }, h("span", { class: "opt-k", "aria-hidden": "true", text: o.k }), h("span", { class: "visually-hidden", text: "Option " + o.k + ": " }), t), reason);
      fs.appendChild(block(ctx, el, "option", { k: o.k, t: o.t }, { t }, where + ", option " + o.k));
      opts.push({ o, el, input, reason, verdict });
    });
    art.appendChild(fs);
    const after = h("div", { class: "after", hidden: true });
    if (has(s.signal)) after.appendChild(conclusion(ctx, "Signal", s.signal, base + "/signal", where, "The signal:"));
    const ideas = list(ctx.lesson.ideas);
    const tested = ideas.find((i) => i.id === s.idea);
    if (tested) after.appendChild(h("p", { class: "back" }, "This tests ", ideaLink(ctx, s.idea), " ", h("span", { class: "quiet", text: tested.q || "" })));
    art.appendChild(h("div", { class: "scn-tools" }, check, again, status));
    art.appendChild(after);
    if (pick) onTick();

    const PICK_VERDICT = { "right-chosen": "Right, your choice", "right-missed": "Right, you missed it", "wrong-chosen": "Your choice, wrong", wrong: "Wrong" };
    check.addEventListener("click", () => {
      if (pick) {
        const keys = chosenKeys();
        if (keys.length !== pick) return;
        const g = T.gradePick(keys, opts.map((x) => x.o));
        for (const { o, el, input, reason, verdict } of opts) {
          const st = g.states[o.k];
          input.disabled = true;
          el.classList.add(o.ok ? "right" : "wrong");
          if (input.checked) el.classList.add("chosen");
          if (st === "right-missed") el.classList.add("missed");
          verdict.textContent = PICK_VERDICT[st];
          reason.hidden = false;
        }
        status.classList.remove("over");
        status.classList.toggle("is-right", g.right);
        status.classList.toggle("is-wrong", !g.right);
        status.textContent = g.right ? "Correct" : "Not correct: both right options are needed";
        after.hidden = false;
        check.hidden = true;
        again.hidden = false;
        art.dispatchEvent(new root.CustomEvent("lesson:changed", { bubbles: true }));
        return;
      }
      const chosen = opts.find((x) => x.input.checked);
      if (!chosen) return;
      for (const { o, el, input, reason, verdict } of opts) {
        input.disabled = true;
        el.classList.add(o.ok ? "right" : "wrong");
        if (input.checked) el.classList.add("chosen");
        verdict.textContent = o.ok ? (input.checked ? "Right, your choice" : "Right answer") : input.checked ? "Your choice, wrong" : "Wrong";
        reason.hidden = false;
      }
      after.hidden = false;
      check.hidden = true;
      again.hidden = false;
      art.dispatchEvent(new root.CustomEvent("lesson:changed", { bubbles: true }));
    });
    again.addEventListener("click", () => {
      for (const { el, input, reason } of opts) {
        input.disabled = false;
        input.checked = false;
        el.classList.remove("right", "wrong", "chosen", "missed");
        reason.hidden = true;
      }
      after.hidden = true;
      check.hidden = false;
      check.disabled = true;
      again.hidden = true;
      if (pick) {
        status.classList.remove("is-right", "is-wrong");
        onTick();
      }
      art.dispatchEvent(new root.CustomEvent("lesson:changed", { bubbles: true }));
    });
    return art;
  }

  function renderCorrections(ctx) {
    const sec = section(ctx, "corrections");
    const items = list(ctx.lesson.corrections);
    if (!items.length) {
      sec.appendChild(h("p", { class: "lede", text: "Nothing in the other material needed correcting." }));
      return sec;
    }
    items.forEach((c, i) => {
      const k = "corrections/" + i;
      const claimEl = prose(ctx, "span", "corr-claim", c.claim || "", k + "/claim");
      const now = prose(ctx, "span", "corr-now", c.now || "", k + "/now");
      sec.appendChild(
        block(
          ctx,
          h(
            "div",
            { class: "correction" },
            h("div", { class: "corr-row corr-old" }, h("span", { class: "lbl", text: "Older material says" }), claimEl),
            h("div", { class: "corr-row corr-new" }, h("span", { class: "lbl", text: c.since ? "AWS documentation, since " + c.since : "AWS documentation today" }), now, srcLinks(ctx, c.src))
          ),
          "correction",
          c,
          { claim: claimEl, now },
          SECTION_NAMES.corrections
        )
      );
    });
    return sec;
  }

  function renderCoverage(ctx) {
    const sec = section(ctx, "coverage");
    const tbody = h("tbody", {});
    const ideaIds = list(ctx.lesson.ideas).map((i) => i.id);
    list(ctx.lesson.coverage).forEach((row) => {
      const topic = h("span", { text: row.topic || "" });
      const note = prose(ctx, "span", null, row.note || "");
      const refs = T.ideaRefs(row.where, ideaIds);
      const where = refs.length ? h("span", { class: "cov-ideas" }, refs.map((id) => ideaLink(ctx, id, true))) : row.where ? ideaLink(ctx, row.where) : h("span", { class: "quiet", text: "Not taught" });
      const tr = h("tr", {}, h("th", { scope: "row" }, topic), h("td", {}, h("span", { class: "tag tag-" + row.status, text: STATUS_LABEL[row.status] || row.status || "" })), h("td", { class: "cov-where" }, where), h("td", {}, note));
      tbody.appendChild(block(ctx, tr, "coverage", row, { topic, note }, SECTION_NAMES.coverage));
    });
    sec.appendChild(
      h(
        "div",
        { class: "tbl-wrap", role: "region", tabindex: "0", "aria-label": "Coverage" },
        h("table", { class: "tbl tbl-coverage" }, h("thead", {}, h("tr", {}, ["Topic", "Status", "Where", "Note"].map((t) => h("th", { scope: "col", class: t === "Where" ? "cov-where" : null, text: t })))), tbody)
      )
    );
    return sec;
  }

  function renderTakeaways(ctx) {
    const sec = section(ctx, "takeaways");
    sec.appendChild(h("ol", { class: "takeaways" }, list(ctx.lesson.takeaways).map((t, i) => lineItem(ctx, t, "takeaways/" + i, SECTION_NAMES.takeaways))));
    return sec;
  }

  function renderSources(ctx) {
    const sec = h("section", { id: anchorId("sources"), class: "sec sec-sources", "data-anchor": "sources", "aria-labelledby": "h-sources" });
    ctx.anchors.push({ key: "sources", el: sec, at: { section: "sources" } });
    sec.appendChild(h("div", { class: "hrow hrow-h2" }, h("h2", { id: "h-sources", class: "hd" }, h("span", { class: "h-text", text: SECTION_NAMES.sources }))));
    sec.appendChild(
      h(
        "ol",
        { class: "sources" },
        list(ctx.lesson.sources).map((s) => {
          const safe = /^https?:\/\//.test(s.url || "");
          return h(
            "li",
            { id: "src-" + s.n, value: s.n },
            safe ? h("a", { href: s.url, target: "_blank", rel: "noopener noreferrer", text: s.title || s.url }) : h("span", { text: s.title || "" }),
            s.used ? h("span", { class: "used", text: s.used }) : null
          );
        })
      )
    );
    return sec;
  }

  // The whole lesson: the section elements in order, with what the rendering registered.
  function renderLesson(lesson, vi, lang) {
    const ctx = context(lesson, vi, lang);
    const nodes = [renderBig(ctx)];
    const ideas = list(lesson.ideas);
    if (ideas.length) nodes.push(h("div", { class: "ideas" }, ideas.map((x, n) => idea(ctx, x, n))));
    if (ideas.some((x) => list(x.exam && x.exam.cues).length)) nodes.push(renderCues(ctx));
    if (list(lesson.scenarios).length) nodes.push(renderScenarios(ctx));
    if (list(lesson.takeaways).length) nodes.push(renderTakeaways(ctx));
    nodes.push(renderCorrections(ctx));
    if (list(lesson.coverage).length) nodes.push(renderCoverage(ctx));
    if (list(lesson.sources).length) nodes.push(renderSources(ctx));
    ctx.head = renderHead(ctx);
    return { ctx, nodes };
  }

  // The outline tree: sections, and each idea opening to its parts.
  function renderOutline(ctx) {
    const L = ctx.lesson;
    const link = (key, label, cls) => h("a", { href: "#" + L.id + "/" + key, class: "o-link " + (cls || ""), "data-key": key }, label);
    const items = [];
    const parts = {};
    for (const a of ctx.anchors) if (a.at.part) (parts[a.at.idea] = parts[a.at.idea] || []).push(a);
    for (const a of ctx.anchors) {
      if (a.at.part) continue;
      if (a.at.idea) {
        const ideas = list(L.ideas);
        const n = ideas.findIndex((x) => x.id === a.at.idea);
        const id = "op-" + a.at.idea;
        const kids = parts[a.at.idea] || [];
        const twist = kids.length
          ? h("button", { type: "button", class: "o-twist", "aria-expanded": "false", "aria-controls": id, "aria-label": "Parts of idea " + (n + 1) }, h("span", { class: "chev", "aria-hidden": "true" }))
          : null;
        items.push(
          h(
            "li",
            { class: "o-idea", "data-idea": a.at.idea },
            h("div", { class: "o-row" }, link(a.key, [h("span", { class: "o-num", text: String(n + 1) }), h("span", { class: "o-q", text: ideas[n].q || "" }), ideas[n].extra === true ? extraTag("o-x") : null], "o-idea-link"), twist),
            kids.length ? h("ol", { class: "o-parts", id, hidden: true }, kids.map((p) => h("li", {}, link(p.key, h("span", { class: "o-txt", text: PART_NAMES[p.at.part] }))))) : null
          )
        );
      } else {
        const abbr = { big: "Big", cues: "Cue", scenarios: "Try", corrections: "Fix", coverage: "Cov", takeaways: "Keep", sources: "Src" }[a.key] || "";
        items.push(h("li", { class: "o-sec" + (a.key === "cues" ? " o-gap" : "") }, link(a.key, [h("span", { class: "o-abbr", "aria-hidden": "true", text: abbr }), h("span", { class: "o-txt", text: SECTION_NAMES[a.key] })])));
      }
    }
    return h("ol", { class: "toc" }, items);
  }

  // Where a place in the lesson is, in words ("Idea 3 · Compare").
  function atLabel(lesson, at) {
    if (!at || !at.section) return "this lesson";
    if (at.idea) {
      const n = list(lesson && lesson.ideas).findIndex((x) => x.id === at.idea);
      const name = "Idea " + (n + 1);
      return at.part ? name + " · " + PART_NAMES[at.part] : name;
    }
    return SECTION_NAMES[at.section] || at.section;
  }

  // The ask panel's answer, from the Markdown tree of LessonText.parseMarkdown.
  function markdownNodes(blocks) {
    const frag = root.document.createDocumentFragment();
    const inline = (nodes, el) => {
      for (const n of nodes) {
        if (n.type === "text") el.appendChild(root.document.createTextNode(n.text));
        else if (n.type === "code") el.appendChild(h("code", { text: n.text }));
        else if (n.type === "strong" || n.type === "em") el.appendChild(inline(n.children, h(n.type, {})));
        else if (n.type === "link") el.appendChild(inline(n.children, h("a", { href: n.href, target: "_blank", rel: "noopener noreferrer" })));
      }
      return el;
    };
    const blk = (b) => {
      switch (b.type) {
        case "p":
          return inline(b.inline, h("p", {}));
        case "h":
          return inline(b.inline, h("p", { class: "md-h" }));
        case "ul":
        case "ol":
          return h(b.type, { start: b.type === "ol" && b.start !== 1 ? b.start : null }, b.items.map((it) => append(inline(it.inline, h("li", {})), it.children.map(blk))));
        case "table":
        {
          const thead = h("thead", {}, h("tr", {}, b.head.map((c) => inline(c, h("th", {})))));
          const tbody = h("tbody", {}, b.rows.map((r) => h("tr", {}, r.map((c) => inline(c, h("td", {}))))));
          return h("div", { class: "md-table" }, h("table", {}, thead, tbody));
        }
        case "code":
          return h("pre", {}, h("code", { text: b.text }));
        case "quote":
          return h("blockquote", {}, b.children.map(blk));
        case "hr":
          return h("hr", {});
        default:
          return null;
      }
    };
    blocks.forEach((b) => {
      const el = blk(b);
      if (el) frag.appendChild(el);
    });
    return frag;
  }

  root.LessonRender = { renderLesson, renderOutline, fillProse, markdownNodes, atLabel, PART_NAMES, SECTION_NAMES };

  if (root.document && typeof root.document.getElementById === "function" && root.document.getElementById("lesson")) boot();

  // =====================================================================================
  // The page
  // =====================================================================================

  function boot() {
    const $ = (id) => root.document.getElementById(id);
    const doc = root.document;
    const body = doc.body;
    const GAP_SENTENCE = 120;
    const GAP_PART = 250;
    const GAP_BLOCK = 350;
    const GAP_HEADING = 700;
    // The server makes one sentence at a time; two waiting requests keep it busy and leave
    // the browser's connections to the host free for a click.
    const PREPARE_AT_ONCE = 2;
    const reducedMotion = root.matchMedia("(prefers-reduced-motion: reduce)");
    const mqWide = root.matchMedia("(min-width: 1280px)");
    const mqMid = root.matchMedia("(min-width: 900px)");
    const behavior = () => (reducedMotion.matches ? "auto" : "smooth");
    // The lesson pane is the scroll container of the lesson; the window never scrolls.
    const scroller = $("main");
    const view = () => scroller.getBoundingClientRect();

    const prefs = {
      get(key, fallback) {
        try {
          const v = root.localStorage.getItem("lesson-app." + key);
          return v === null ? fallback : v;
        } catch (e) {
          return fallback;
        }
      },
      set(key, value) {
        try {
          root.localStorage.setItem("lesson-app." + key, String(value));
        } catch (e) {
          /* the preference is not kept */
        }
      },
    };

    const state = {
      lessons: [],
      lesson: null,
      vi: null,
      ctx: null,
      lang: prefs.get("lang", "en") === "vi" ? "vi" : "en",
      theme: ["light", "dark"].includes(prefs.get("theme", "auto")) ? prefs.get("theme", "auto") : "auto",
      speed: Number(prefs.get("speed", "1")) || 1,
      voiceId: prefs.get("voice", ""),
      clickToRead: prefs.get("clickToRead", "on") !== "off",
      voice: { state: "missing", voices: [] },
      outlineCollapsed: prefs.get("outlineCollapsed", "no") === "yes",
      askCollapsed: true,
      audio: null,
      keepGoing: prefs.get("keepGoing", "on") !== "off",
      olW: Number(prefs.get("outlineWidth", "288")) || 288,
      askW: Number(prefs.get("askWidth", "384")) || 384,
      drawer: null,
      drawerReturn: null,
      current: null, // the anchor being read: {key, el, at}
      // After a jump, the place jumped to stays current until the page moves away from it:
      // {el, top}, where top is null while the jump is still scrolling.
      held: null,
      loadSeq: 0,
    };
    const results = new Map(); // sentence key -> {url, ms, starts}

    // ---- the answers of the lesson server, without a server ----

    const answer = (status, data) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
    const notesOf = (id) => {
      try {
        const v = JSON.parse(root.localStorage.getItem("lesson-app.notes." + id) || "[]");
        return Array.isArray(v) ? v : [];
      } catch (e) {
        return [];
      }
    };

    // The first visit runs before the service worker controls the page, so the page itself
    // keeps the texts it loads (same cache and keys as sw.js).
    async function getText(url, init) {
      const res = await root.fetch(url, init);
      if (res.ok && "caches" in root) {
        const copy = res.clone();
        root.caches
          .open("sap-lessons")
          .then(async (c) => {
            await c.delete(url, { ignoreSearch: true });
            await c.put(url, copy);
          })
          .catch(() => {});
      }
      return res;
    }

    async function fetch(url, opts) {
      const path = String(url);
      if (path === "/api/voice") return answer(200, { state: "ready", voice: "af_heart", voices: [{ id: "af_heart", label: "Heart (American)" }] });
      if (path === "/api/ask/status") return answer(200, { available: false, model: "" });
      if (path === "/api/lessons") return getText("data/lessons.json", { cache: "no-cache" });
      let m = /^\/api\/lessons\/([\d.]+)$/.exec(path);
      if (m) {
        const l = state.lessons.find((x) => x.id === m[1]);
        return getText("data/" + m[1] + ".json" + (l ? "?v=" + l.v : ""));
      }
      m = /^\/api\/notes\/([\d.]+)(\/delete)?$/.exec(path);
      if (!m) return answer(404, {});
      const [, id, remove] = m;
      let list = notesOf(id);
      if (!opts || opts.method !== "POST") return answer(200, { notes: list });
      const body = JSON.parse(opts.body);
      const now = new Date().toISOString();
      let saved = { ok: true };
      if (remove) list = list.filter((n) => n.id !== body.id);
      else if (body.id) {
        saved = list.find((n) => n.id === body.id);
        if (!saved) return answer(404, {});
        Object.assign(saved, { text: body.text, updated: now });
      } else {
        const bytes = root.crypto.getRandomValues(new Uint8Array(8));
        saved = Object.assign({}, body, { id: [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""), created: now, updated: now });
        list.push(saved);
      }
      try {
        root.localStorage.setItem("lesson-app.notes." + id, JSON.stringify(list));
      } catch (e) {
        return answer(507, {});
      }
      return answer(200, saved);
    }

    const layoutMode = () => (mqWide.matches ? "wide" : mqMid.matches ? "mid" : "narrow");

    // ---- theme ----

    function applyTheme() {
      if (state.theme === "auto") doc.documentElement.removeAttribute("data-theme");
      else doc.documentElement.setAttribute("data-theme", state.theme);
      $("theme-switch").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === state.theme)));
    }

    // ---- layout: panes, drawers and the bar ----

    function applyLayout() {
      const mode = layoutMode();
      body.classList.toggle("mode-wide", mode === "wide");
      body.classList.toggle("mode-mid", mode === "mid");
      body.classList.toggle("mode-narrow", mode === "narrow");
      body.classList.toggle("outline-collapsed", mode !== "narrow" && state.outlineCollapsed);
      body.classList.toggle("ask-collapsed", mode === "wide" && state.askCollapsed);
      const outlineDrawer = mode === "narrow";
      const askDrawer = mode !== "wide";
      body.classList.toggle("drawer-outline", state.drawer === "outline");
      body.classList.toggle("drawer-ask", state.drawer === "ask");
      $("scrim").hidden = !state.drawer;
      setDialog($("outline"), outlineDrawer, state.drawer === "outline");
      setDialog($("ask"), askDrawer, state.drawer === "ask");
      $("t-outline").setAttribute("aria-expanded", String(outlineDrawer ? state.drawer === "outline" : !state.outlineCollapsed));
      $("t-ask").setAttribute("aria-expanded", String(askDrawer ? state.drawer === "ask" : !state.askCollapsed));
      $("t-outline").setAttribute("aria-label", outlineDrawer ? "Open the outline" : state.outlineCollapsed ? "Expand the outline" : "Collapse the outline");
      $("t-ask").setAttribute("aria-label", askDrawer ? "Open the ask panel" : state.askCollapsed ? "Show the ask panel" : "Hide the ask panel");
      applyWidths();
    }

    // ---- pane widths ----

    const WIDTH = {
      outline: { min: 200, max: 440, def: 288 },
      ask: { min: 300, max: 600, def: 384 },
    };
    const COLLAPSED_W = 68;
    const LESSON_MIN = 480;
    const SPLIT_W = 9;
    const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    // The widths in use: the remembered ones, clamped so the lesson keeps its minimum.
    // Ask gives way first, then the outline.
    function widths() {
      const mode = layoutMode();
      const W = doc.documentElement.clientWidth;
      let ol = state.outlineCollapsed ? COLLAPSED_W : clampTo(state.olW, WIDTH.outline.min, WIDTH.outline.max);
      let ak = mode === "wide" && !state.askCollapsed ? clampTo(state.askW, WIDTH.ask.min, WIDTH.ask.max) : 0;
      if (mode === "narrow") return { ol, ak, W };
      let over = ol + ak + (ak ? 2 : 1) * SPLIT_W + LESSON_MIN - W;
      if (over > 0 && ak) {
        const d = Math.min(over, ak - WIDTH.ask.min);
        ak -= d;
        over -= d;
      }
      if (over > 0 && !state.outlineCollapsed) ol -= Math.min(over, ol - WIDTH.outline.min);
      return { ol, ak, W };
    }

    // The widest a pane may be now, given the other pane and the lesson's minimum.
    function maxWidth(which, w) {
      const other = which === "outline" ? w.ak : w.ol;
      const room = w.W - other - (w.ak ? 2 : 1) * SPLIT_W - LESSON_MIN;
      return Math.max(WIDTH[which].min, Math.min(WIDTH[which].max, room));
    }

    function applyWidths() {
      const w = widths();
      const rootStyle = doc.documentElement.style;
      rootStyle.setProperty("--ol-w", w.ol + "px");
      rootStyle.setProperty("--ask-w", (w.ak || state.askW) + "px");
      const so = $("split-outline");
      so.setAttribute("aria-valuemin", String(state.outlineCollapsed ? COLLAPSED_W : WIDTH.outline.min));
      so.setAttribute("aria-valuemax", String(maxWidth("outline", w)));
      so.setAttribute("aria-valuenow", String(w.ol));
      const sa = $("split-ask");
      sa.setAttribute("aria-valuemin", String(WIDTH.ask.min));
      sa.setAttribute("aria-valuemax", String(maxWidth("ask", w)));
      sa.setAttribute("aria-valuenow", String(w.ak || state.askW));
    }

    function setWidth(which, px, save) {
      const w = widths();
      if (which === "outline") {
        if (state.outlineCollapsed) {
          state.outlineCollapsed = false;
          prefs.set("outlineCollapsed", "no");
          applyLayout();
        }
        state.olW = clampTo(Math.round(px), WIDTH.outline.min, maxWidth("outline", w));
      } else {
        state.askW = clampTo(Math.round(px), WIDTH.ask.min, maxWidth("ask", w));
      }
      applyWidths();
      if (save) {
        prefs.set("outlineWidth", state.olW);
        prefs.set("askWidth", state.askW);
      }
    }

    // A divider: drag with the pointer, arrow keys when focused, double click to reset.
    function wireSplit(el, which) {
      const sign = which === "outline" ? 1 : -1;
      let start = null;
      el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const w = widths();
        start = { x: e.clientX, w: which === "outline" ? w.ol : w.ak };
        el.setPointerCapture(e.pointerId);
        el.classList.add("dragging");
        body.classList.add("resizing");
      });
      el.addEventListener("pointermove", (e) => {
        if (!start) return;
        const px = start.w + sign * (e.clientX - start.x);
        // A collapsed outline opens once it is dragged past its strip.
        if (which === "outline" && state.outlineCollapsed && px < COLLAPSED_W + 40) return;
        setWidth(which, px, false);
      });
      const end = (e) => {
        if (!start) return;
        start = null;
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
        el.classList.remove("dragging");
        body.classList.remove("resizing");
        prefs.set("outlineWidth", state.olW);
        prefs.set("askWidth", state.askW);
      };
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
      el.addEventListener("dblclick", () => setWidth(which, WIDTH[which].def, true));
      el.addEventListener("keydown", (e) => {
        const w = widths();
        const now = which === "outline" ? w.ol : w.ak;
        const step = e.shiftKey ? 64 : 16;
        let px = null;
        if (e.key === "ArrowRight") px = now + sign * step;
        else if (e.key === "ArrowLeft") px = now - sign * step;
        else if (e.key === "Home") px = WIDTH[which].min;
        else if (e.key === "End") px = maxWidth(which, w);
        if (px === null) return;
        e.preventDefault();
        if (which === "outline" && state.outlineCollapsed && px <= now) return;
        setWidth(which, px, true);
      });
    }

    function setDialog(el, isDrawer, open) {
      if (isDrawer) {
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-modal", open ? "true" : "false");
        el.classList.toggle("open", open);
        if (open) el.removeAttribute("inert");
        else el.setAttribute("inert", "");
      } else {
        el.removeAttribute("role");
        el.removeAttribute("aria-modal");
        el.removeAttribute("inert");
        el.classList.remove("open");
      }
      el.classList.toggle("is-drawer", isDrawer);
    }

    function openDrawer(which) {
      if (state.drawer === which) return;
      state.drawerReturn = doc.activeElement;
      state.drawer = which;
      closeSheet();
      applyLayout();
      const pane = $(which);
      const first = which === "ask" && !$("ask-q").disabled && !$("ask-form").hidden ? $("ask-q") : focusables(pane)[0];
      if (first) first.focus();
    }

    function closeDrawer() {
      if (!state.drawer) return;
      const back = state.drawerReturn;
      state.drawer = null;
      applyLayout();
      if (back && back.isConnected && typeof back.focus === "function") back.focus();
    }

    function focusables(el) {
      return [...el.querySelectorAll("a[href], button:not([disabled]), select, textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])")].filter((x) => x.getClientRects().length && !x.closest("[hidden]"));
    }

    function toggleOutline() {
      if (layoutMode() === "narrow") return state.drawer === "outline" ? closeDrawer() : openDrawer("outline");
      state.outlineCollapsed = !state.outlineCollapsed;
      prefs.set("outlineCollapsed", state.outlineCollapsed ? "yes" : "no");
      applyLayout();
    }

    function showAsk(focus) {
      if (layoutMode() === "wide") {
        if (state.askCollapsed) {
          state.askCollapsed = false;
          prefs.set("askCollapsed", "no");
          applyLayout();
        }
        if (focus && !$("ask-q").disabled) $("ask-q").focus();
      } else openDrawer("ask");
    }

    function toggleAsk() {
      if (layoutMode() !== "wide") return state.drawer === "ask" ? closeDrawer() : openDrawer("ask");
      state.askCollapsed = !state.askCollapsed;
      prefs.set("askCollapsed", state.askCollapsed ? "yes" : "no");
      applyLayout();
    }

    // The settings sheet: the whole settings group on phones, "Prepare this lesson" elsewhere.
    function openSheet(open) {
      $("bar").classList.toggle("sheet-open", open);
      $("r-more").setAttribute("aria-expanded", String(open));
    }
    function closeSheet(focusToggle) {
      if (!$("bar").classList.contains("sheet-open")) return;
      openSheet(false);
      if (focusToggle) $("r-more").focus();
    }

    function padForBar() {
      doc.documentElement.style.setProperty("--bar-h", $("bar").offsetHeight + "px");
    }

    // ---- rows that scroll sideways ----

    // Under 640 px the rows are laid out as columns or wrapped lines and do not scroll.
    const phone = root.matchMedia("(max-width: 639px)");
    let rowObservers = [];

    // Wires one .hs row: item widths with a peek, the fade and arrow on each side that has
    // more, kept current on scroll and on any change of size of the view or its content.
    function initRow(hs) {
      const viewEl = hs.querySelector(".hs-view");
      const track = viewEl.firstElementChild;
      const prev = hs.querySelector(".hs-prev");
      const next = hs.querySelector(".hs-next");
      const items = () => [...track.children];

      // Settles in one pass: a second call with the same view width sets the same value.
      const size = () => {
        const kids = items();
        if (phone.matches || !kids.length) {
          track.style.removeProperty("--item-w");
        } else {
          const pad = parseFloat(getComputedStyle(viewEl).paddingLeft) * 2;
          const min = parseFloat(getComputedStyle(kids[0]).minWidth) || 0;
          const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
          const w = T.rowItemWidth(viewEl.clientWidth - pad, min, gap, kids.length);
          track.style.setProperty("--item-w", Math.floor(w.width * 100) / 100 + "px");
        }
      };

      const cues = () => {
        const max = viewEl.scrollWidth - viewEl.clientWidth;
        const off = phone.matches || max <= 1;
        const start = !off && viewEl.scrollLeft > 1;
        const end = !off && viewEl.scrollLeft < max - 1;
        hs.classList.toggle("more-start", start);
        hs.classList.toggle("more-end", end);
        // A button that hides while focused hands focus to the other one.
        const focused = doc.activeElement;
        prev.hidden = !start;
        next.hidden = !end;
        if (focused === next && !end && start) prev.focus();
        else if (focused === prev && !start && end) next.focus();
      };

      // Scrolls so that one more item comes fully into view on that side.
      const step = (dir) => {
        const box = viewEl.getBoundingClientRect();
        const fade = parseFloat(getComputedStyle(hs).getPropertyValue("--hs-fade")) || 0;
        const kids = items();
        let delta = 0;
        if (dir > 0) {
          const it = kids.find((k) => k.getBoundingClientRect().right > box.right - fade + 1);
          if (it) delta = it.getBoundingClientRect().right - (box.right - fade);
        } else {
          const it = [...kids].reverse().find((k) => k.getBoundingClientRect().left < box.left + fade - 1);
          if (it) delta = it.getBoundingClientRect().left - (box.left + fade);
        }
        viewEl.scrollBy({ left: delta, behavior: behavior() });
      };

      prev.addEventListener("click", () => step(-1));
      next.addEventListener("click", () => step(1));
      viewEl.addEventListener("scroll", cues, { passive: true });
      const ro = new ResizeObserver(() => {
        size();
        cues();
      });
      ro.observe(viewEl);
      ro.observe(track);
      size();
      cues();
      return ro;
    }

    // Puts every branch's key words on the pill's line when all of them fit there, otherwise
    // every branch's key words go under its pill. The widths measured (the map's, each pill's
    // and each key word's) are the same in both layouts. Pills and key words are observed too,
    // because a web font that finishes loading resizes them without resizing the map.
    function initMap(mm) {
      const branches = mm.querySelector(".mm-branches");
      const update = () => {
        const items = [...branches.children];
        if (phone.matches || !items.length) return mm.classList.remove("mm-under");
        const cs = getComputedStyle(items[0]);
        const room = branches.clientWidth - parseFloat(cs.paddingLeft) - (parseFloat(getComputedStyle(branches).columnGap) || 0);
        const pills = items.map((it) => it.querySelector(".mm-branch").getBoundingClientRect().width);
        const rows = items.map((it) => [...it.querySelectorAll(".mm-leaves li")].map((li) => li.getBoundingClientRect().width));
        const ul = items[0].querySelector(".mm-leaves");
        const gap = ul ? parseFloat(getComputedStyle(ul).columnGap) || 0 : 0;
        mm.classList.toggle("mm-under", !T.leavesFitInline(room, pills, rows, gap));
      };
      const ro = new ResizeObserver(update);
      ro.observe(branches);
      branches.querySelectorAll(".mm-branch, .mm-leaves li").forEach((el) => ro.observe(el));
      update();
      return ro;
    }

    function initRows() {
      rowObservers.forEach((ro) => ro.disconnect());
      const lesson = $("lesson");
      rowObservers = [...lesson.querySelectorAll(".hs")].map(initRow).concat([...lesson.querySelectorAll(".mindmap")].map(initMap));
    }

    // Brings an item of a sideways row into view inside its row, without moving the pane.
    function revealInRow(el) {
      const viewEl = el.closest(".hs-view");
      if (!viewEl || phone.matches) return;
      const box = viewEl.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const fade = parseFloat(getComputedStyle(viewEl.parentElement).getPropertyValue("--hs-fade")) || 0;
      let delta = 0;
      if (r.left < box.left + fade) delta = r.left - box.left - fade;
      else if (r.right > box.right - fade) delta = r.right - box.right + fade;
      if (delta) viewEl.scrollBy({ left: delta, behavior: behavior() });
    }

    // ---- reading blocks ----

    const isVi = (part) => part.node.getAttribute("lang") === "vi";
    const visible = (el) => !el.closest("[hidden]") && el.getClientRects().length > 0;

    function readable(b) {
      if (!b) return false;
      return b.parts.some((p) => !isVi(p) && p.node.textContent.trim());
    }

    function canRead() {
      return !!state.audio;
    }

    function refreshBlocks() {
      const on = canRead();
      body.classList.toggle("has-voice", on);
      body.classList.toggle("can-read", on && state.clickToRead);
      if (!state.ctx) return;
      for (const b of state.ctx.blocks) {
        if (b.el.classList.contains("rhead")) continue;
        const ok = on && readable(b);
        b.el.classList.toggle("rb", ok);
        if (ok && state.clickToRead) {
          b.el.setAttribute("tabindex", "0");
          b.el.setAttribute("aria-describedby", "rb-hint");
        } else {
          b.el.removeAttribute("tabindex");
          b.el.removeAttribute("aria-describedby");
        }
      }
      for (const btn of state.ctx.plays) btn.disabled = !on || !btn._scope || ![...btn._scope.querySelectorAll(".rb")].some((el) => !el.closest("[hidden]"));
    }

    // The readable blocks under a scope, in order. A header whose content cannot be read
    // (Vietnamese, hidden) is left out with it.
    function collect(scope) {
      const els = [...scope.querySelectorAll(".rbx")].filter((el) => visible(el) && readable(el._block));
      const level = (el) => (el.classList.contains("rhead") ? Number(el.getAttribute("data-level")) || 1 : 0);
      const out = [];
      els.forEach((el, i) => {
        const lv = level(el);
        if (lv) {
          let content = false;
          for (let j = i + 1; j < els.length; j++) {
            const l2 = level(els[j]);
            if (l2 && l2 <= lv) break;
            if (!l2) {
              content = true;
              break;
            }
          }
          if (!content) return;
        }
        out.push(el._block);
      });
      return out;
    }

    // The words of a part as wrapped spans, wrapped once per rendering of the part.
    function partWords(part) {
      const node = part.node;
      if (node._words) return node._words;
      const texts = [];
      const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) texts.push(walker.currentNode);
      const { words, pieces } = T.wordPieces(texts.map((t) => t.data));
      const spans = words.map(() => []);
      texts.forEach((textNode, c) => {
        const frag = doc.createDocumentFragment();
        for (const run of pieces[c]) {
          if (run.w < 0) frag.appendChild(doc.createTextNode(run.text));
          else {
            const span = h("span", { class: "w", text: run.text });
            spans[run.w].push(span);
            frag.appendChild(span);
          }
        }
        textNode.parentNode.replaceChild(frag, textNode);
      });
      node._words = { words, spans };
      return node._words;
    }

    // The sentences of a block in reading order. With `wrap`, words are wrapped in spans so
    // they can be lit; without it only the text is used.
    function sentencesOf(b, wrap) {
      const out = [];
      const parts = b.parts.filter((p) => !isVi(p) && p.node.textContent.trim());
      parts.forEach((part, pi) => {
        const w = wrap ? partWords(part) : { words: T.words(part.node.textContent), spans: null };
        const ranges = T.splitSentences(w.words);
        ranges.forEach(([a, z], si) => {
          let gap = GAP_SENTENCE;
          if (si === ranges.length - 1) gap = part.heading ? GAP_HEADING : pi === parts.length - 1 ? GAP_BLOCK : GAP_PART;
          out.push({ block: b, say: si === 0 ? part.say : "", words: w.words.slice(a, z), spans: w.spans ? w.spans.slice(a, z) : null, gap });
        });
      });
      return out;
    }

    // ---- the recorded voice (mobile) ----
    // Replaces the sentence-by-sentence voice of lesson-app/web/app.js. Every section, idea
    // and scenario is one MP3 with its pauses in it, so a reading that follows the page is
    // plain playback: it needs no timers and goes on with the screen locked.

    const SAVED = "sap-audio-saved"; // lessons kept for offline use
    const RECENT = "sap-audio-recent"; // what was played lately
    const RECENT_MAX = 40;
    const canCache = "caches" in root;
    const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";
    const player = new Audio();
    player.preload = "auto";
    player.setAttribute("playsinline", "");
    const currentVoice = () => state.voice.voice;
    let unlocked = false;
    let loadedUrl = ""; // the chunk in the player
    let objectUrl = "";
    const fetching = new Map(); // chunk url -> promise of its download

    const chunkUrl = (c) => state.audio.base + state.audio.chunks[c][0];

    async function fromCache(url) {
      if (!canCache) return null;
      try {
        const hit = await root.caches.match(url);
        return hit ? await hit.blob() : null;
      } catch (e) {
        return null;
      }
    }

    async function keepRecent(url, blob) {
      if (!canCache) return;
      try {
        const cache = await root.caches.open(RECENT);
        await cache.put(url, new Response(blob, { headers: { "Content-Type": "audio/mpeg" } }));
        const keys = await cache.keys();
        for (const k of keys.slice(0, Math.max(0, keys.length - RECENT_MAX))) await cache.delete(k);
      } catch (e) {
        /* storage is full or not allowed: play without keeping */
      }
    }

    // A whole file. After the player has asked for a part of it, the browser may answer from its
    // own store with status 206, which may be cut short and cannot be kept; then ask the server.
    // A dropped connection is tried again.
    async function wholeFile(url, signal) {
      for (let turn = 0; ; turn++) {
        try {
          let res = await root.fetch(url, { signal });
          if (res.status === 206) res = await root.fetch(url, { signal, cache: "reload" });
          if (res.status !== 200) throw new Error("answered " + res.status);
          return await res.blob();
        } catch (err) {
          if (turn === 2 || (err && err.name === "AbortError")) throw err;
          await new Promise((r) => setTimeout(r, 1500 * (turn + 1)));
        }
      }
    }

    // Downloads the file that is read next, so it starts at once; the service worker then
    // answers the player from the cache.
    function prefetch(url) {
      if (!canCache || fetching.has(url)) return;
      const p = (async () => {
        if (await root.caches.match(url)) return;
        await keepRecent(url, await wholeFile(url));
      })();
      fetching.set(url, p);
      p.catch(() => fetching.delete(url));
    }

    function release() {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = "";
    }

    // Puts a source in the player; false when it cannot be loaded.
    function load(src) {
      return new Promise((done) => {
        const end = (ok) => () => {
          player.removeEventListener("loadedmetadata", good);
          player.removeEventListener("error", bad);
          done(ok);
        };
        const good = end(true);
        const bad = end(false);
        player.src = src;
        player.addEventListener("loadedmetadata", good);
        player.addEventListener("error", bad);
        player.load();
      });
    }

    // A file is played from its address. When that fails (offline before the service worker
    // is in charge) and the file is kept on the device, it is played from there.
    async function loadChunk(url) {
      loadedUrl = "";
      if (await load(url)) {
        release();
        return true;
      }
      const blob = await fromCache(url);
      if (!blob) return false;
      release();
      objectUrl = URL.createObjectURL(blob);
      return load(objectUrl);
    }

    // ---- reading ----

    let R = null;
    let readSeq = 0;
    // The block Play continues from: the one a stopped reading was on, or the one after a
    // reading that ran to its end.
    let resumeAt = null;

    // The sentences of blocks that have audio, in order. Words are wrapped only when lit.
    function itemsOf(blocks) {
      const out = [];
      if (!state.audio) return out;
      const index = (state.ctx._index = state.ctx._index || new Map(state.ctx.blocks.map((b, i) => [b, i])));
      for (const b of blocks) {
        const rec = state.audio.said[index.get(b)];
        if (!rec) continue;
        b.parts.forEach((part, pi) => {
          if (isVi(part) || !rec[pi]) return;
          const ranges = T.splitSentences(T.words(part.node.textContent));
          if (ranges.length !== rec[pi].length) return; // not the text that was recorded
          rec[pi].forEach(([c, start, ms, ...steps], si) => {
            out.push({ block: b, part, range: ranges[si], c, start, end: start + ms, steps });
          });
        });
      }
      return out;
    }

    // The next sentence follows in the same file with nothing but its pause between.
    const flows = (a, b) => a.c === b.c && b.start >= a.end && b.start - a.end <= 750;

    // The blocks from `block` to the end of the smallest part that holds it, or of the lesson.
    function blocksFrom(block) {
      if (!block || !block.el.isConnected || !state.ctx) return null;
      const holding = state.ctx.anchors.filter((a) => a.el.contains(block.el));
      const part = holding.find((a) => !holding.some((o) => o !== a && a.el.contains(o.el)));
      if (!part) return null;
      const scope = state.keepGoing ? $("lesson") : part.el;
      const blocks = collect(scope);
      const at = blocks.indexOf(block);
      return at < 0 ? null : { blocks: blocks.slice(at), owner: part.el };
    }

    // Reads `blocks` in order, then stops. `owner` is what started it (a block or a header's
    // play control), so a second press on the same thing stops it.
    function startReading(blocks, owner) {
      stopReading();
      const items = itemsOf(blocks);
      if (!items.length) {
        setBar("idle", "Nothing here can be read aloud in this language.");
        return;
      }
      if (!unlocked) {
        // Phones let a page play sound later only through an element played during a tap.
        player.src = SILENCE;
        loadedUrl = "";
        player.play().then(() => (unlocked = true), () => {});
      }
      R = { id: ++readSeq, items, owner, i: 0, audio: player, raf: 0, timer: 0, live: false, paused: false, block: null, lit: [], word: -1, starts: null, spans: null };
      if (owner && owner.classList && owner.classList.contains("play-h")) {
        owner.classList.add("playing");
        owner.setAttribute("aria-pressed", "true");
      }
      playItem(R, 0);
    }

    // Shows sentence i as the one being read.
    function enter(r, i) {
      const item = r.items[i];
      r.i = i;
      r.word = -1;
      lightBlock(r, item.block);
      let at = 0;
      r.starts = item.steps.map((d) => (at += d));
      const w = partWords(item.part);
      r.spans = w.spans.slice(item.range[0], item.range[1]);
      setBar(r.paused ? "paused" : "reading", item.block.where);
      showSession(item.block.where);
    }

    // Plays from sentence i: loads its file when another one is in the player, then seeks.
    async function playItem(r, i) {
      if (r !== R) return;
      const item = r.items[i];
      const url = chunkUrl(item.c);
      const turn = (r.turn = (r.turn || 0) + 1);
      r.live = false;
      clearTimeout(r.timer);
      r.timer = 0;
      enter(r, i);
      if (loadedUrl !== url) {
        if (!r.paused) setBar("preparing", item.block.where);
        const ok = await loadChunk(url);
        if (r !== R || turn !== r.turn) return;
        if (!ok) {
          fail(root.navigator.onLine === false ? "You are offline and this part is not downloaded." : "The audio could not be loaded. Check the connection, then press Continue.");
          return;
        }
        loadedUrl = url;
      }
      player.currentTime = item.start / 1000;
      player.playbackRate = state.speed;
      r.live = true;
      if (r.paused) {
        setBar("paused", item.block.where);
        return;
      }
      startAudio(r);
      const next = r.items.slice(i).find((x) => x.c !== item.c);
      if (next) prefetch(chunkUrl(next.c));
    }

    // The sound has started.
    function begin(r) {
      unlocked = true;
      if (r !== R || !r.starting) return;
      r.starting = false;
      if (r.paused) return;
      setBar("reading", r.block && r.block.where);
      watch(r);
    }

    function startAudio(r) {
      player.playbackRate = state.speed;
      r.starting = true;
      player.play().then(
        () => begin(r),
        (err) => {
          if (r !== R || (err && err.name === "AbortError")) return;
          if (err && err.name === "NotAllowedError") {
            // The browser wants a fresh tap before it plays sound.
            r.paused = true;
            setBar("paused", "Press Play to start the sound.");
            return;
          }
          fail("The audio could not be played. Reading stopped.");
        }
      );
    }

    function watch(r) {
      cancelAnimationFrame(r.raf);
      const loop = () => {
        if (r !== R || r.paused) return;
        follow(r);
        r.raf = requestAnimationFrame(loop);
      };
      r.raf = requestAnimationFrame(loop);
    }

    // Where the player is, on the page: called every frame, and by timeupdate when the page is
    // hidden and frames stop.
    function follow(r) {
      if (r !== R || !r.live || r.paused || player.seeking) return;
      const t = player.currentTime * 1000;
      let i = r.i;
      while (i + 1 < r.items.length && flows(r.items[i], r.items[i + 1]) && t >= r.items[i + 1].start) i++;
      if (i !== r.i) enter(r, i);
      const item = r.items[i];
      if (t >= item.end + 40 || player.ended) {
        lightWord(r, null);
        r.word = -1;
        const next = r.items[i + 1];
        if (!next) {
          finish(r);
          return;
        }
        if (player.ended || !flows(item, next)) jump(r, i + 1, item.part.heading ? 700 : 300);
        return;
      }
      let w = -1;
      while (w + 1 < r.starts.length && item.start + r.starts[w + 1] <= t) w++;
      if (w !== r.word) {
        r.word = w;
        lightWord(r, w >= 0 ? r.spans[w] : null);
      }
    }

    // Goes to a sentence elsewhere. In the background timers are slow, so it goes at once.
    function jump(r, i, gap) {
      r.live = false;
      if (doc.hidden) {
        playItem(r, i);
        return;
      }
      if (!player.ended) player.pause();
      r.timer = setTimeout(() => playItem(r, i), gap / state.speed);
    }

    function finish(r) {
      const rest = blocksFrom(r.block);
      stopReading("Finished.");
      resumeAt = (rest && rest.blocks[1]) || null;
      setBar("idle", "Finished.");
    }

    player.addEventListener("timeupdate", () => {
      if (!R) return;
      // WebKit now and then plays without ever settling the promise of play().
      if (R.starting && R.live && !player.paused && !player.seeking && player.currentTime * 1000 > R.items[R.i].start + 50) begin(R);
      if (doc.hidden) follow(R);
    });
    player.addEventListener("ended", () => R && R.live && follow(R));
    player.addEventListener("error", () => {
      if (!R || !R.live) return;
      loadedUrl = "";
      fail("The audio could not be played. Reading stopped.");
    });
    // A call or another app may pause the sound.
    player.addEventListener("pause", () => {
      if (R && R.live && !R.paused && !player.ended) pauseReading(false);
    });

    function lightBlock(r, b) {
      if (r.block === b) return;
      if (r.block) r.block.el.classList.remove("lit");
      r.block = b;
      b.el.classList.add("lit");
      revealInRow(b.el);
      const rect = b.el.getBoundingClientRect();
      const box = view();
      if (rect.top < box.top || rect.bottom > box.bottom) b.el.scrollIntoView({ block: rect.height > box.height * 0.8 ? "start" : "center", behavior: doc.hidden ? "auto" : behavior() });
    }

    function lightWord(r, spans) {
      r.lit.forEach((s) => s.classList.remove("on"));
      r.lit = spans || [];
      r.lit.forEach((s) => s.classList.add("on"));
    }

    function stopReading(message) {
      const r = R;
      if (r) {
        R = null;
        resumeAt = r.block;
        clearTimeout(r.timer);
        cancelAnimationFrame(r.raf);
        player.pause();
        r.lit.forEach((s) => s.classList.remove("on"));
        if (r.block) r.block.el.classList.remove("lit");
        if (r.owner && r.owner.classList && r.owner.classList.contains("play-h")) {
          r.owner.classList.remove("playing");
          r.owner.setAttribute("aria-pressed", "false");
        }
      }
      setBar("idle", message);
    }

    function fail(message) {
      stopReading();
      setBar("error", message);
    }

    function pauseReading(stopSound) {
      if (!R || R.paused) return;
      R.paused = true;
      cancelAnimationFrame(R.raf);
      if (R.timer) {
        // Paused inside a pause between two files or places: go on from the next sentence.
        clearTimeout(R.timer);
        R.timer = 0;
        if (!R.live && R.i + 1 < R.items.length) R.pending = R.i + 1;
      }
      if (stopSound !== false) player.pause();
      setBar("paused", R.block && R.block.where);
    }

    function resumeReading() {
      if (!R || !R.paused) return;
      R.paused = false;
      if (R.pending !== undefined) {
        const i = R.pending;
        R.pending = undefined;
        playItem(R, i);
      } else if (R.live) startAudio(R);
      else setBar("preparing", R.block && R.block.where);
    }

    function barPlay() {
      if (!R) {
        const rest = blocksFrom(resumeAt);
        const a = state.current || (state.ctx && state.ctx.anchors[0]);
        if (rest) startReading(rest.blocks, rest.owner);
        else if (a) {
          const own = collect(a.el);
          const from = state.keepGoing && own.length ? blocksFrom(own[0]) : null;
          startReading(from ? from.blocks : own, a.el);
        }
        return;
      }
      if (R.paused) resumeReading();
      else pauseReading();
    }

    // To the block before or after the one being read.
    function skip(d) {
      if (!R) return;
      const r = R;
      const here = r.items.findIndex((x) => x.block === r.block);
      let to = here;
      if (d > 0) {
        while (to < r.items.length && r.items[to].block === r.block) to++;
        if (to >= r.items.length) return;
      } else {
        const restart = player.currentTime * 1000 - r.items[here].start > 3000 || here === 0;
        if (!restart) {
          to = here - 1;
          while (to > 0 && r.items[to - 1].block === r.items[to].block) to--;
        }
      }
      lightWord(r, null);
      r.pending = undefined;
      playItem(r, to);
    }

    // The controls of the lock screen and of headphones.
    function showSession(where) {
      const ms = root.navigator.mediaSession;
      if (!ms || !root.MediaMetadata) return;
      const title = where || state.lesson.title;
      if (ms.metadata && ms.metadata.title === title) return;
      ms.metadata = new MediaMetadata({ title, artist: state.lesson.id + " " + state.lesson.title, album: "SAP-C03 lessons", artwork: [{ src: "icon-512.png", sizes: "512x512", type: "image/png" }] });
    }
    if (root.navigator.mediaSession) {
      const on = (name, fn) => {
        try {
          root.navigator.mediaSession.setActionHandler(name, fn);
        } catch (e) {
          /* this browser does not know the control */
        }
      };
      on("play", () => (R ? resumeReading() : barPlay()));
      on("pause", () => pauseReading());
      on("stop", () => stopReading());
      on("previoustrack", () => skip(-1));
      on("nexttrack", () => skip(1));
    }

    function setBar(mode, text) {
      const bar = $("bar");
      bar.dataset.mode = mode;
      $("r-stop").disabled = mode === "idle" || mode === "error";
      $("r-back").disabled = $("r-next").disabled = !R;
      const playing = mode === "reading" || mode === "preparing";
      if (root.navigator.mediaSession) root.navigator.mediaSession.playbackState = playing ? "playing" : mode === "paused" ? "paused" : "none";
      const canContinue = mode === "idle" && !!blocksFrom(resumeAt);
      const name = playing ? "Pause" : mode === "paused" ? "Resume" : canContinue ? "Continue" : "Play";
      $("r-play-txt").textContent = name;
      $("r-play").classList.toggle("is-playing", playing);
      let what;
      if (mode === "preparing") what = "Loading · " + (text || "");
      else if (mode === "reading") what = text || "";
      else if (mode === "paused") what = "Paused · " + (text || "");
      else if (!canRead()) what = text || (state.lesson ? "No audio for this lesson yet." : "");
      else if (canContinue && !text) what = "Stopped · Play goes on from " + (resumeAt.where || "there");
      else what = text || (state.clickToRead ? "Tap any item to hear it" : "Press Play to listen");
      $("r-what").textContent = what;
    }

    function onBlockActivate(el) {
      const b = el._block;
      if (!b) return;
      if (R && (R.owner === b || R.block === b)) stopReading();
      else if (R && R.owner && !R.owner.kind && R.items.some((x) => x.block === b)) {
        // A tap ahead or back inside a running reading moves the reading there.
        const r = R;
        r.pending = undefined;
        lightWord(r, null);
        r.paused = false;
        playItem(r, r.items.findIndex((x) => x.block === b));
      } else startReading([b], b);
    }

    // ---- keeping a lesson for offline use ----

    let P = null;
    const megabytes = (n) => Math.max(1, Math.round(n / 1e6)) + " MB";
    const lessonBytes = () => state.audio.chunks.reduce((s, c) => s + c[2], 0);

    async function savedCount() {
      if (!canCache || !state.audio) return 0;
      const cache = await root.caches.open(SAVED);
      const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
      return state.audio.chunks.filter((_, c) => have.has(new URL(chunkUrl(c), root.location.href).pathname)).length;
    }

    async function showSaved() {
      if (P) return;
      const btn = $("r-prepare");
      if (!state.audio || !canCache) {
        btn.hidden = true;
        $("r-prep").textContent = "";
        return;
      }
      btn.hidden = false;
      const seq = state.loadSeq;
      let n = 0;
      try {
        n = await savedCount();
      } catch (e) {
        n = 0;
      }
      if (seq !== state.loadSeq || P) return;
      const all = n === state.audio.chunks.length;
      btn.dataset.saved = all ? "yes" : "no";
      btn.textContent = all ? "Remove the download" : "Download for offline";
      $("r-prep").textContent = all ? "This lesson works offline (" + megabytes(lessonBytes()) + ")." : "Keeps the text and audio of this lesson on this device (" + megabytes(lessonBytes()) + ").";
      prefs.set("saved." + state.lesson.id, all ? "yes" : "");
    }

    async function prepare() {
      if (P) {
        cancelPrepare();
        showSaved();
        return;
      }
      if (!state.audio || !canCache) return;
      const id = state.lesson.id;
      const urls = state.audio.chunks.map((_, c) => chunkUrl(c));
      const cache = await root.caches.open(SAVED);
      if ($("r-prepare").dataset.saved === "yes") {
        for (const u of urls) await cache.delete(u);
        prefs.set("saved." + id, "");
        showSaved();
        return;
      }
      const p = (P = { ctrl: new AbortController(), done: 0 });
      const total = urls.length;
      $("r-prepare").textContent = "Cancel the download";
      const show = () => P === p && ($("r-prep").textContent = p.done + " of " + total + " parts downloaded");
      show();
      if (root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist().catch(() => {});
      let failed = null;
      const todo = urls.slice();
      const one = async () => {
        while (P === p && todo.length && !failed) {
          const url = todo.shift();
          try {
            if (!(await cache.match(url))) {
              const blob = await wholeFile(url, p.ctrl.signal);
              await cache.put(url, new Response(blob, { headers: { "Content-Type": "audio/mpeg" } }));
            }
            p.done++;
            show();
          } catch (err) {
            if (err && err.name === "AbortError") return;
            failed = err;
          }
        }
      };
      await Promise.all([one(), one(), one()]);
      if (P !== p) return;
      P = null;
      if (failed) {
        $("r-prepare").textContent = "Download for offline";
        $("r-prep").textContent = failed.name === "QuotaExceededError" ? "There is not enough storage on this device." : "The download stopped. Check the connection, then try again.";
      } else showSaved();
    }

    function cancelPrepare() {
      if (!P) return;
      P.ctrl.abort();
      P = null;
    }

    // ---- outline, scroll spy and the URL hash ----

    function parseHash() {
      const raw = decodeURIComponent(root.location.hash.slice(1));
      const i = raw.indexOf("/");
      return i < 0 ? { id: raw, key: "" } : { id: raw.slice(0, i), key: raw.slice(i + 1) };
    }

    function anchorByKey(key) {
      return state.ctx && state.ctx.anchors.find((a) => a.key === key);
    }

    let spyQueued = false;
    function queueSpy() {
      if (spyQueued) return;
      spyQueued = true;
      requestAnimationFrame(() => {
        spyQueued = false;
        spy();
      });
    }

    function spy() {
      if (!state.ctx || !state.ctx.anchors.length) return;
      const box = view();
      const line = box.top + Math.max(80, box.height * 0.28);
      if (state.held && state.current) {
        const t = state.held.el.getBoundingClientRect().top;
        if (state.held.top === null || Math.abs(t - state.held.top) < 4) return;
        state.held = null;
      }
      let cur = state.ctx.anchors[0];
      for (const a of state.ctx.anchors) {
        if (a.el.getBoundingClientRect().top <= line) cur = a;
        else break;
      }
      // At the end of the page the last sections never reach the line; take the last one in view.
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
        for (const a of state.ctx.anchors) if (a.el.getBoundingClientRect().top < box.bottom) cur = a;
      }
      setCurrent(cur);
    }

    function setCurrent(a) {
      if (state.current === a) return;
      state.current = a;
      const toc = $("toc");
      const ideaId = a.at.idea || "";
      toc.querySelectorAll(".o-link").forEach((l) => {
        const k = l.getAttribute("data-key");
        if (k === a.key) l.setAttribute("aria-current", "location");
        else l.removeAttribute("aria-current");
        l.classList.toggle("in-path", !!ideaId && k === ideaId && a.key !== ideaId);
      });
      toc.querySelectorAll(".o-idea").forEach((li) => {
        if (li._manual) return;
        setIdeaOpen(li, li.getAttribute("data-idea") === ideaId);
      });
      const cur = toc.querySelector("[aria-current]");
      if (cur) revealIn(toc.closest(".outline"), cur);
      doc.querySelectorAll(".part-links a").forEach((l) => {
        if (l.getAttribute("data-key") === a.key) l.setAttribute("aria-current", "location");
        else l.removeAttribute("aria-current");
      });
      const hash = "#" + state.lesson.id + "/" + a.key;
      if (root.location.hash !== hash) history.replaceState(null, "", hash);
      updateAskContext();
    }

    function setIdeaOpen(li, open) {
      const btn = li.querySelector(".o-twist");
      const ol = li.querySelector(".o-parts");
      if (!btn || !ol) return;
      btn.setAttribute("aria-expanded", String(open));
      ol.hidden = !open;
      li.classList.toggle("open", open);
    }

    // Scrolls the outline itself (never the page) so the marked entry is in view.
    function revealIn(pane, el) {
      if (!pane) return;
      const box = pane.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.top < box.top + 60 || r.bottom > box.bottom - 20) pane.scrollTo({ top: pane.scrollTop + r.top - box.top - box.height / 3, behavior: behavior() });
    }

    // A key is an anchor's key or "scenarios/<id>", which shows that scenario and lands on it.
    function goTo(key, smooth) {
      const a = anchorByKey(key.startsWith("scenarios/") ? "scenarios" : key);
      if (!a) return false;
      const card = a.key === key ? null : state.ctx.showScenario && state.ctx.showScenario(key.slice("scenarios/".length));
      const smoothly = smooth && behavior() === "smooth";
      hold(a.el, smoothly);
      (card || a.el).scrollIntoView({ block: "start", behavior: smoothly ? "smooth" : "auto" });
      if (!smoothly) settleHold();
      const hd = a.el.querySelector(".hd");
      if (hd) {
        hd.setAttribute("tabindex", "-1");
        hd.focus({ preventScroll: true });
      }
      setCurrentForce(a);
      return true;
    }

    function setCurrentForce(a) {
      state.current = null;
      setCurrent(a);
      const hash = "#" + state.lesson.id + "/" + a.key;
      if (root.location.hash !== hash) history.replaceState(null, "", hash);
    }

    let holdTimer = 0;
    function hold(el, scrolling) {
      state.held = { el, top: null };
      clearTimeout(holdTimer);
      // Fallback for browsers without the scrollend event.
      if (scrolling) holdTimer = setTimeout(settleHold, 2500);
    }

    function settleHold() {
      clearTimeout(holdTimer);
      if (state.held && state.held.top === null) state.held.top = state.held.el.getBoundingClientRect().top;
    }

    // ---- language ----

    function setLang(lang) {
      if (lang === state.lang) return;
      stopReading();
      const anchor = viewportAnchor();
      state.lang = lang;
      prefs.set("lang", lang);
      if (state.ctx) {
        state.ctx.lang = lang;
        for (const p of state.ctx.prose) fillProse(state.ctx, p.el, p.key, p.text);
      }
      updateLangSwitch();
      refreshBlocks();
      scheduleNotes();
      if (anchor) scroller.scrollTop += anchor.el.getBoundingClientRect().top - anchor.top;
    }

    function viewportAnchor() {
      const min = view().top;
      for (const el of doc.querySelectorAll("#lesson .hd, #lesson .rbx")) {
        if (!visible(el)) continue;
        const top = el.getBoundingClientRect().top;
        if (top >= min) return { el, top };
      }
      return null;
    }

    function updateLangSwitch() {
      const sw = $("lang-switch");
      sw.hidden = !state.vi;
      sw.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang)));
      body.classList.toggle("lang-vi", state.lang === "vi" && !!state.vi);
    }

    // ---- loading ----

    async function getJSON(url) {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw Object.assign(new Error(url + " answered " + res.status), { status: res.status });
      return res.json();
    }

    async function loadVoice() {
      try {
        state.voice = await getJSON("/api/voice");
      } catch (e) {
        state.voice = { state: "missing", voices: [] };
      }
      const sel = $("r-voice");
      sel.replaceChildren(...(state.voice.voices || []).map((v) => h("option", { value: v.id, text: v.label || v.id })));
      sel.value = currentVoice() || "";
      refreshBlocks();
      setBar("idle");
    }

    async function loadLessons() {
      try {
        state.lessons = await getJSON("/api/lessons");
      } catch (e) {
        $("load-status").textContent = "The lessons could not be loaded. Check the connection, then reload.";
        return;
      }
      const sel = $("lesson-select");
      sel.replaceChildren(...state.lessons.map((l) => h("option", { value: l.id, text: l.id + "  " + l.title })));
      if (!root.location.hash && prefs.get("last", "")) history.replaceState(null, "", "#" + prefs.get("last", ""));
      const want = parseHash();
      const id = state.lessons.some((l) => l.id === want.id) ? want.id : (state.lessons[0] || {}).id;
      if (!id) {
        $("load-status").textContent = "There are no lessons yet.";
        return;
      }
      await openLesson(id, want.id === id ? want.key : "");
    }

    async function openLesson(id, key) {
      const seq = ++state.loadSeq;
      stopReading();
      cancelPrepare("");
      $("load-status").textContent = "Loading the lesson…";
      let data;
      try {
        data = await getJSON("/api/lessons/" + encodeURIComponent(id));
      } catch (e) {
        if (seq === state.loadSeq) $("load-status").textContent = "This lesson could not be loaded. Check the connection, then reload.";
        return;
      }
      if (seq !== state.loadSeq) return;
      state.lesson = data.lesson;
      state.audio = data.audio || null;
      resumeAt = null;
      state.vi = data.vi && typeof data.vi === "object" && Object.keys(data.vi).length ? data.vi : null;
      const lang = state.vi ? state.lang : "en";
      const { ctx, nodes } = renderLesson(state.lesson, state.vi, lang);
      state.ctx = ctx;
      state.current = null;
      notes.list = [];
      renderNotesList();
      closeNote(false);
      $("lesson-select").value = id;
      $("load-status").textContent = "";
      doc.title = state.lesson.title + " · Lessons";
      $("head-meta").replaceChildren(...ctx.head.meta);
      $("lesson-title").textContent = ctx.head.title;
      $("lesson").replaceChildren(...nodes);
      initRows();
      $("toc").replaceChildren(renderOutline(ctx));
      updateLangSwitch();
      refreshBlocks();
      resetAsk();
      loadNotes(id, seq);
      afterOpen();
      setBar("idle");
      if (key && goTo(key, false)) {
        // Late fonts move everything; land again once they are in.
        const landed = state.held && state.held.el;
        if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(() => seq === state.loadSeq && state.held && state.held.el === landed && goTo(key, false));
      } else {
        scroller.scrollTop = 0;
        history.replaceState(null, "", "#" + id);
        spy();
      }
    }

    // ---- ask ----

    const SUGGEST = {
      default: ["Explain this more simply", "Give me another example", "Quiz me on this part"],
      compare: ["When would I pick each one?", "Explain the tiebreaker simply", "Quiz me on this comparison"],
      traps: ["Why is this trap so tempting?", "Give me a question that uses this trap", "Quiz me on these traps"],
      exam: ["How would the exam word this?", "Give me a practice question", "Quiz me on this part"],
      facts: ["Which of these numbers matter most?", "Where does AWS document these?", "Quiz me on these numbers"],
      scenarios: ["Walk me through how to read a stem", "Give me a harder scenario", "Which words decided the answer?"],
    };

    const ask = { available: null, model: "", thread: "", msgs: 0, ctrl: null, seq: 0, pinned: null, selection: "", busy: false };

    function askAt() {
      return ask.pinned || (state.current ? state.current.at : { section: "big" });
    }

    function updateAskContext() {
      const at = askAt();
      $("ask-where").textContent = atLabel(state.lesson, at);
      $("ask-pin").setAttribute("aria-pressed", String(!!ask.pinned));
      $("ask-pin").querySelector(".pin-txt").textContent = ask.pinned ? "Pinned" : "Pin";
      if (!ask.msgs) renderSuggestions();
    }

    function renderSuggestions() {
      const log = $("ask-log");
      if (ask.msgs) return;
      const at = askAt();
      const kind = at.part || at.section;
      const list3 = SUGGEST[kind] || SUGGEST.default;
      if (ask.available === false) {
        log.replaceChildren();
        return;
      }
      log.replaceChildren(
        h(
          "div",
          { class: "ask-empty" },
          h("p", { class: "ask-intro", text: "Ask anything about the part you are reading. Answers can search the web and link to what they use." }),
          h(
            "div",
            { class: "suggest" },
            list3.map((q) => h("button", { type: "button", class: "chip-btn", onclick: () => sendQuestion(q) }, q))
          )
        )
      );
    }

    function resetAsk() {
      if (ask.ctrl) ask.ctrl.abort();
      ask.ctrl = null;
      ask.seq++;
      ask.thread = "";
      ask.msgs = 0;
      ask.pinned = null;
      setSelection("");
      setBusy(false);
      $("ask-status").textContent = "";
      renderSuggestions();
      updateAskContext();
    }

    function setBusy(busy) {
      ask.busy = busy;
      const btn = $("ask-send");
      btn.textContent = busy ? "Stop" : "Send";
      btn.classList.toggle("stop", busy);
      btn.setAttribute("type", busy ? "button" : "submit");
    }

    function setSelection(text) {
      ask.selection = text.slice(0, 2000);
      $("ask-sel").hidden = !text;
      $("ask-sel-text").textContent = text.length > 280 ? text.slice(0, 280) + "…" : text;
    }

    async function loadAskStatus() {
      let st = null;
      let why = "";
      try {
        st = await getJSON("/api/ask/status");
      } catch (e) {
        why = e && e.status === 404 ? "old" : "down";
      }
      ask.available = !!(st && st.available);
      ask.model = (st && st.model) || "";
      $("ask-model").textContent = ask.model;
      const off = $("ask-off");
      off.hidden = ask.available;
      $("ask-form").hidden = !ask.available;
      if (!ask.available) {
        const msg =
          why === "old"
            ? ["This lesson server cannot answer questions.", "Restart it from the latest version of the app, then reload this page."]
            : why === "down"
              ? ["The lesson server is not answering.", "Start it, then reload this page."]
              : ["Asking needs the Claude command line tool on this computer, installed and signed in.", "Install it, run claude once in a terminal to sign in, then reload this page."];
        off.replaceChildren(h("p", { class: "off-lead", text: msg[0] }), h("p", { text: msg[1] }));
      }
      renderSuggestions();
    }

    function addMessage(role, nodes) {
      const log = $("ask-log");
      if (!ask.msgs) log.replaceChildren();
      ask.msgs++;
      const el = h("div", { class: "msg msg-" + role }, nodes);
      log.appendChild(el);
      log.scrollTop = log.scrollHeight;
      return el;
    }

    async function sendQuestion(text) {
      const question = String(text || "").trim();
      if (!question || ask.busy || !ask.available || !state.lesson) return;
      const at = askAt();
      const selection = ask.selection;
      addMessage("user", [
        h("p", { class: "msg-about" }, atLabel(state.lesson, at)),
        selection ? h("blockquote", { class: "msg-sel", text: selection.length > 280 ? selection.slice(0, 280) + "…" : selection }) : null,
        h("p", { class: "msg-q", text: question }),
      ]);
      setSelection("");
      $("ask-q").value = "";
      const answer = h("div", { class: "md", "aria-busy": "true" });
      const msg = addMessage("assistant", [answer]);
      const seq = ++ask.seq;
      const ctrl = new AbortController();
      ask.ctrl = ctrl;
      setBusy(true);
      $("ask-status").textContent = "Thinking…";
      let acc = "";
      let queued = false;
      const paint = () => {
        queued = false;
        if (seq !== ask.seq) return;
        const log = $("ask-log");
        const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
        answer.replaceChildren(markdownNodes(T.parseMarkdown(acc)));
        if (atEnd) log.scrollTop = log.scrollHeight;
      };
      const finish = (error) => {
        if (seq !== ask.seq) return;
        paint();
        answer.removeAttribute("aria-busy");
        setBusy(false);
        ask.ctrl = null;
        $("ask-status").textContent = "";
        if (error) msg.appendChild(h("p", { class: "msg-error", role: "alert", text: error }));
      };
      let res;
      try {
        res = await fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lesson: state.lesson.id, at: { section: at.section || "", idea: at.idea || "", part: at.part || "" }, selection, question, thread: ask.thread }),
          signal: ctrl.signal,
        });
      } catch (err) {
        if (err && err.name === "AbortError") return finish("Stopped.");
        return finish("The lesson server is not answering. Check that it is running, then try again.");
      }
      if (!res.ok || !res.body) {
        let detail = "";
        try {
          const j = await res.json();
          detail = (j && (j.message || j.error)) || "";
        } catch (e) {
          detail = "";
        }
        if (res.status === 404 && /lesson/.test(detail)) return finish("This lesson is no longer on the server. Reload the page.");
        if (res.status === 404) return finish("This lesson server cannot answer questions. Restart it from the latest version, then try again.");
        if (res.status === 503) return finish(detail || "Asking is not available right now. Check that the Claude command line tool is installed and signed in.");
        return finish(detail || "The question could not be answered (the server said " + res.status + "). Try again.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let error = "";
      const handle = (line) => {
        if (!line.trim()) return;
        let ev;
        try {
          ev = JSON.parse(line);
        } catch (e) {
          return;
        }
        if (ev.type === "delta" && typeof ev.text === "string") {
          acc += ev.text;
          $("ask-status").textContent = "";
          if (!queued) {
            queued = true;
            requestAnimationFrame(paint);
          }
        } else if (ev.type === "status") {
          $("ask-status").textContent = ev.text || "";
        } else if (ev.type === "done") {
          if (typeof ev.thread === "string") ask.thread = ev.thread;
        } else if (ev.type === "error") {
          error = ev.message || "The answer stopped with an error. Try again.";
        }
      };
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (seq !== ask.seq) return;
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let nl;
          while ((nl = buf.indexOf("\n")) >= 0) {
            handle(buf.slice(0, nl));
            buf = buf.slice(nl + 1);
          }
        }
        buf += decoder.decode();
        handle(buf);
      } catch (err) {
        if (seq !== ask.seq) return;
        return finish(err && err.name === "AbortError" ? "Stopped." : "The connection broke while the answer was coming in. Try again.");
      }
      if (!acc && !error) error = "No answer came back. Try again.";
      finish(error);
    }

    function stopAnswer() {
      if (ask.ctrl) ask.ctrl.abort();
    }

    // ---- selection menu: "Ask about this" and "Add note" ----

    function selectionInLesson() {
      const sel = root.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const text = sel.toString().replace(/\s+/g, " ").trim();
      if (!text) return null;
      const range = sel.getRangeAt(0);
      if (!$("lesson").contains(range.commonAncestorContainer)) return null;
      return { text, range, rect: range.getBoundingClientRect() };
    }

    // Puts a fixed-position element below a rect, or above it when the reader bar is in the way.
    function placeNear(el, rect) {
      const w = el.offsetWidth;
      const hgt = el.offsetHeight;
      const limit = root.innerHeight - $("bar").offsetHeight - 8;
      let top = rect.bottom + 8;
      if (top + hgt > limit) top = rect.top - hgt - 8;
      const left = Math.min(Math.max(8, rect.left + rect.width / 2 - w / 2), doc.documentElement.clientWidth - w - 8);
      el.style.top = Math.max(8, top) + "px";
      el.style.left = left + "px";
    }

    function placeSelMenu() {
      const menu = $("sel-menu");
      const s = ask.available || notes.available ? selectionInLesson() : null;
      if (!s) {
        menu.hidden = true;
        return;
      }
      $("sel-ask").hidden = !ask.available;
      $("sel-note").hidden = !notes.available;
      menu.hidden = false;
      placeNear(menu, s.rect);
    }

    // ---- notes on highlighted text ----
    // A note is anchored by its quoted text and the text around it, not by DOM position, and is
    // drawn with the CSS Custom Highlight API, so the lesson's text nodes are never touched.

    const NOTE_CONTEXT = 40;
    const NOTE_QUOTE_MAX = 2000;
    const canHighlight = !!(root.CSS && root.CSS.highlights && root.Highlight);
    const notes = { available: false, list: [], ranges: new Map(), frame: 0, pop: null };

    // The visible text of the lesson as one string, and where each text node sits in it.
    function lessonText() {
      const nodes = [];
      const starts = [];
      const ends = [];
      let flat = "";
      const walker = doc.createTreeWalker($("lesson"), NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.hasAttribute("hidden") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP),
      });
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        nodes.push(n);
        starts.push(flat.length);
        flat += n.data;
        ends.push(flat.length);
      }
      return { flat, nodes, starts, ends };
    }

    // Offset in the flat text of a range boundary; -1 when it is in text that is not part of it.
    function flatOffset(t, container, offset) {
      if (container.nodeType === 3) {
        const i = t.nodes.indexOf(container);
        return i < 0 ? -1 : t.starts[i] + offset;
      }
      const child = container.childNodes[offset];
      const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
      for (let i = 0; i < t.nodes.length; i++) {
        const n = t.nodes[i];
        const reached = child ? n === child || child.contains(n) || (child.compareDocumentPosition(n) & FOLLOWING) !== 0 : !container.contains(n) && (container.compareDocumentPosition(n) & FOLLOWING) !== 0;
        if (reached) return t.starts[i];
      }
      return t.flat.length;
    }

    // The quote and its surroundings for a selection, or null when there is nothing to quote.
    function noteAnchor(range) {
      const t = lessonText();
      let s = flatOffset(t, range.startContainer, range.startOffset);
      let e = flatOffset(t, range.endContainer, range.endOffset);
      if (s < 0 || e < 0) return null;
      e = Math.min(e, s + NOTE_QUOTE_MAX);
      while (s < e && /\s/.test(t.flat[s])) s++;
      while (e > s && /\s/.test(t.flat[e - 1])) e--;
      if (s >= e) return null;
      return {
        quote: t.flat.slice(s, e),
        prefix: t.flat.slice(Math.max(0, s - NOTE_CONTEXT), s),
        suffix: t.flat.slice(e, e + NOTE_CONTEXT),
      };
    }

    // Start of the occurrence of the note's quote whose surroundings match best, or -1.
    function findQuote(flat, n) {
      const prefix = n.prefix || "";
      const suffix = n.suffix || "";
      let best = -1;
      let bestScore = -1;
      for (let i = flat.indexOf(n.quote); i >= 0; i = flat.indexOf(n.quote, i + 1)) {
        const after = i + n.quote.length;
        let score = 0;
        while (score < prefix.length && flat[i - 1 - score] === prefix[prefix.length - 1 - score]) score++;
        for (let k = 0; k < suffix.length && flat[after + k] === suffix[k]; k++) score++;
        if (score > bestScore) {
          best = i;
          bestScore = score;
        }
      }
      return best;
    }

    // First index in 0..count-1 where `ok` holds, given that it holds from there on.
    function firstWhere(count, ok) {
      let lo = 0;
      let hi = count;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (ok(mid)) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    }

    function flatRange(t, s, e) {
      const i = firstWhere(t.nodes.length, (k) => t.ends[k] > s);
      const j = firstWhere(t.nodes.length, (k) => t.ends[k] >= e);
      if (i >= t.nodes.length || j >= t.nodes.length) return null;
      const r = doc.createRange();
      r.setStart(t.nodes[i], s - t.starts[i]);
      r.setEnd(t.nodes[j], e - t.starts[j]);
      return r;
    }

    function resolveNotes() {
      notes.frame = 0;
      notes.ranges.clear();
      if (!canHighlight) return renderNotesList();
      if (notes.list.length && state.lesson) {
        const t = lessonText();
        for (const n of notes.list) {
          const at = typeof n.quote === "string" && n.quote ? findQuote(t.flat, n) : -1;
          const r = at < 0 ? null : flatRange(t, at, at + n.quote.length);
          if (r) notes.ranges.set(n.id, r);
        }
      }
      if (notes.ranges.size) root.CSS.highlights.set("note", new root.Highlight(...notes.ranges.values()));
      else root.CSS.highlights.delete("note");
      renderNotesList();
    }

    const pageLang = () => (state.vi ? state.lang : "en");

    // Resolved notes in document order, then the rest oldest first.
    function orderedNotes() {
      const found = notes.list.filter((n) => notes.ranges.has(n.id));
      found.sort((a, b) => notes.ranges.get(a.id).compareBoundaryPoints(Range.START_TO_START, notes.ranges.get(b.id)));
      const rest = notes.list.filter((n) => !notes.ranges.has(n.id));
      rest.sort((a, b) => String(a.created).localeCompare(String(b.created)));
      return found.concat(rest);
    }

    // The outline's notes list.
    function renderNotesList() {
      const box = $("o-notes");
      box.hidden = !notes.available;
      if (!notes.available) return;
      const pane = $("outline");
      const top = pane.scrollTop;
      const active = doc.activeElement;
      const keep = active && active.closest && active.closest("#o-notes-list") ? active.dataset.note : null;
      const lang = pageLang();
      const items = orderedNotes().map((n) => {
        const nl = n.lang === "vi" ? "vi" : "en";
        const found = notes.ranges.has(n.id);
        const where = atLabel(state.lesson, n.at);
        const meta = [where];
        if (nl !== lang) meta.push(nl.toUpperCase());
        else if (canHighlight && !found) meta.push("text not found");
        const full = String(n.quote || "");
        const quote = full.length > 160 ? full.slice(0, 160) + "…" : full;
        const short = full.length > 60 ? full.slice(0, 60) + "…" : full;
        const label = "Note on “" + short + "” in " + where + (meta.length > 1 ? ", " + meta.slice(1).join(", ") : "");
        return h(
          "li",
          {},
          h("button", { type: "button", class: "o-note", "data-note": n.id, "aria-label": label }, [
            h("span", { class: "o-nq", text: quote }),
            n.text ? h("span", { class: "o-nt", text: n.text }) : null,
            h("span", { class: "o-nm", text: meta.join(" · ") }),
          ])
        );
      });
      $("o-notes-n").textContent = items.length ? String(items.length) : "";
      $("o-notes-empty").hidden = items.length > 0;
      $("o-notes-list").replaceChildren(...items);
      pane.scrollTop = top;
      if (keep) {
        const again = [...$("o-notes-list").querySelectorAll("button")].find((b) => b.dataset.note === keep);
        if (again) again.focus({ preventScroll: true });
      }
    }

    // The lesson key of a note's place; falls back to its section.
    function noteKey(at) {
      const keys = at ? [at.part && at.idea ? at.idea + "/" + at.part : "", at.idea || "", at.section || ""] : [];
      return keys.find((k) => k && anchorByKey(k)) || null;
    }

    function openNoteFromList(id, btn) {
      const n = notes.list.find((x) => x.id === id);
      if (!n) return;
      const box = scroller.getBoundingClientRect();
      const wasDrawer = state.drawer === "outline";
      const from = btn.getBoundingClientRect();
      const rect = wasDrawer ? { left: box.left + box.width / 2, width: 0, top: box.top + 80, bottom: box.top + 80 } : from;
      if (wasDrawer) closeDrawer();
      if (state.vi && n.lang !== pageLang() && !notes.ranges.has(id)) {
        if (notes.frame) root.cancelAnimationFrame(notes.frame);
        setLang(n.lang);
        resolveNotes();
      }
      const r = notes.ranges.get(id);
      if (r) {
        const top = scroller.scrollTop + r.getBoundingClientRect().top - box.top - box.height / 3;
        scroller.scrollTo({ top: Math.max(0, top), behavior: behavior() });
        openSavedNote(id);
        return;
      }
      const key = noteKey(n.at);
      if (key) goTo(key, true);
      openNote({ id, quote: n.quote, text: n.text || "", range: null, rect });
    }

    function scheduleNotes() {
      if (!notes.frame) notes.frame = root.requestAnimationFrame(resolveNotes);
    }

    async function loadNotes(id, seq) {
      let data = null;
      try {
        data = await getJSON("/api/notes/" + encodeURIComponent(id));
      } catch (e) {
        /* an older server has no notes */
      }
      if (seq !== state.loadSeq) return;
      notes.available = !!data && Array.isArray(data.notes);
      notes.list = notes.available ? data.notes : [];
      scheduleNotes();
    }

    function noteIdAt(x, y) {
      for (const [id, range] of notes.ranges) {
        for (const q of range.getClientRects()) {
          if (x >= q.left && x <= q.right && y >= q.top && y <= q.bottom) return id;
        }
      }
      return null;
    }

    // p: {id (null for a new note), quote, text, range, anchor and at (new notes only)}.
    function openNote(p) {
      closeNote(false);
      p.lesson = state.lesson.id;
      p.opener = doc.activeElement && doc.activeElement !== body ? doc.activeElement : null;
      notes.pop = p;
      $("note-quote").textContent = p.quote.length > 280 ? p.quote.slice(0, 280) + "…" : p.quote;
      $("note-text").value = p.text;
      $("note-err").textContent = "";
      $("note-delete").hidden = !p.id;
      $("note-close").textContent = p.id ? "Close" : "Cancel";
      $("note-pop").setAttribute("aria-label", p.id ? "Edit note" : "Add note");
      $("note-pop").hidden = false;
      placeNote();
      $("note-text").focus({ preventScroll: true });
    }

    function openSavedNote(id) {
      const n = notes.list.find((x) => x.id === id);
      if (n) openNote({ id, quote: n.quote, text: n.text || "", range: notes.ranges.get(id) });
    }

    function placeNote() {
      const p = notes.pop;
      if (!p) return;
      const range = (p.id && notes.ranges.get(p.id)) || p.range;
      placeNear($("note-pop"), range ? range.getBoundingClientRect() : p.rect);
    }

    function closeNote(restoreFocus = true) {
      const p = notes.pop;
      if (!p) return;
      notes.pop = null;
      $("note-pop").hidden = true;
      if (restoreFocus) (p.opener && p.opener.isConnected ? p.opener : scroller).focus({ preventScroll: true });
    }

    async function postNote(p, path, body) {
      p.busy = true;
      try {
        const res = await fetch("/api/notes/" + encodeURIComponent(p.lesson) + path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error("answered " + res.status);
        return await res.json();
      } catch (e) {
        if (notes.pop === p) $("note-err").textContent = "The note could not be saved: this device's storage is full or blocked.";
        return null;
      } finally {
        p.busy = false;
      }
    }

    async function saveNote() {
      const p = notes.pop;
      if (!p || p.busy) return;
      const text = $("note-text").value.trim();
      const body = p.id ? { id: p.id, text } : Object.assign({}, p.anchor, { lang: state.vi && state.lang === "vi" ? "vi" : "en", at: p.at, text });
      const saved = await postNote(p, "", body);
      if (!saved) return;
      if (state.lesson && state.lesson.id === p.lesson) {
        const i = notes.list.findIndex((n) => n.id === saved.id);
        if (i < 0) notes.list.push(saved);
        else notes.list[i] = saved;
        scheduleNotes();
      }
      if (notes.pop === p) closeNote();
    }

    async function deleteNote() {
      const p = notes.pop;
      if (!p || !p.id || p.busy) return;
      if (!(await postNote(p, "/delete", { id: p.id }))) return;
      if (state.lesson && state.lesson.id === p.lesson) {
        notes.list = notes.list.filter((n) => n.id !== p.id);
        scheduleNotes();
      }
      if (notes.pop === p) closeNote();
    }

    // ---- mobile additions: the lesson list, progress, touch selection ----

    // What the server of lesson-app/ did, from static files and this device's storage.
    // `api` is defined at the top of boot by the build.

    const doneKey = (id) => "done." + id;
    const isDone = (id) => prefs.get(doneKey(id), "") === "yes";

    function libraryRow(l) {
      const a = h("a", { class: "lib-row", href: "#" + l.id, "data-id": l.id });
      if (state.lesson && state.lesson.id === l.id) a.setAttribute("aria-current", "true");
      append(a, [
        h("span", { class: "lib-id", text: l.id }),
        h("span", { class: "lib-title", text: l.title }),
        prefs.get("saved." + l.id, "") === "yes" ? h("span", { class: "lib-tag", text: "Offline" }) : null,
        isDone(l.id) ? h("span", { class: "lib-done", text: "Done" }) : null,
      ]);
      return a;
    }

    function renderLibrary() {
      const words = $("lib-q").value.toLowerCase().split(/\s+/).filter(Boolean);
      const hit = (l) => words.every((w) => (l.id + " " + l.title + " " + l.text).toLowerCase().includes(w));
      const out = [];
      let domain = null;
      let task = null;
      const found = state.lessons.filter(hit);
      for (const l of found) {
        if (l.domain !== domain) {
          domain = l.domain;
          const all = state.lessons.filter((x) => x.domain === domain);
          out.push(h("h3", { class: "lib-domain" }, h("span", { text: domain }), h("span", { class: "lib-count", text: all.filter((x) => isDone(x.id)).length + " / " + all.length })));
        }
        if (l.task !== task) {
          task = l.task;
          out.push(h("p", { class: "lib-task", text: task }));
        }
        out.push(libraryRow(l));
      }
      if (!found.length) out.push(h("p", { class: "lib-none", text: "No lesson matches." }));
      $("lib-list").replaceChildren(...out);
    }

    function openLibrary() {
      closeSheet();
      closeDrawer();
      renderLibrary();
      const lib = $("library");
      if (!lib.open) lib.showModal();
      const cur = lib.querySelector("[aria-current]");
      if (cur) cur.scrollIntoView({ block: "center" });
      else $("lib-list").scrollTop = 0;
    }

    function closeLibrary() {
      if ($("library").open) $("library").close();
    }

    function neighbour(d) {
      const i = state.lessons.findIndex((l) => state.lesson && l.id === state.lesson.id);
      return i < 0 ? null : state.lessons[i + d] || null;
    }

    // The end of a lesson: mark it done, go to the next one.
    function renderEnd() {
      const next = neighbour(1);
      const id = state.lesson.id;
      const mark = h("button", { type: "button", class: "btn" });
      const label = () => {
        mark.textContent = isDone(id) ? "Marked as done" : "Mark as done";
        mark.setAttribute("aria-pressed", String(isDone(id)));
      };
      label();
      mark.addEventListener("click", () => {
        prefs.set(doneKey(id), isDone(id) ? "" : "yes");
        label();
      });
      $("lesson-end").replaceChildren(
        mark,
        ...(next ? [h("a", { class: "lib-next", href: "#" + next.id }, h("span", { class: "lbl", text: "Next lesson" }), h("span", { text: next.id + "  " + next.title }))] : [])
      );
    }

    function afterOpen() {
      renderEnd();
      showSaved();
    }

    function remember() {
      if (state.lesson) prefs.set("last", root.location.hash.slice(1));
    }

    function wireExtras() {
      $("t-library").addEventListener("click", openLibrary);
      $("open-library").addEventListener("click", openLibrary);
      $("lib-close").addEventListener("click", closeLibrary);
      $("lib-q").addEventListener("input", renderLibrary);
      $("lib-list").addEventListener("click", (e) => {
        const a = e.target.closest("a[data-id]");
        if (!a) return;
        closeLibrary();
        if (state.lesson && a.dataset.id === state.lesson.id) e.preventDefault();
      });
      $("library").addEventListener("click", (e) => e.target === $("library") && closeLibrary());
      $("r-back").addEventListener("click", () => skip(-1));
      $("r-next").addEventListener("click", () => skip(1));
      const go = $("r-going");
      const showGoing = () => go.setAttribute("aria-checked", String(state.keepGoing));
      showGoing();
      go.addEventListener("click", () => {
        state.keepGoing = !state.keepGoing;
        prefs.set("keepGoing", state.keepGoing ? "on" : "off");
        showGoing();
      });

      doc.addEventListener("visibilitychange", () => {
        remember();
        if (!doc.hidden && R && R.live && !R.paused) follow(R);
      });
      root.addEventListener("pagehide", remember);
      let rememberTimer = 0;
      scroller.addEventListener("scroll", () => {
        clearTimeout(rememberTimer);
        rememberTimer = setTimeout(remember, 800);
      }, { passive: true });

      // A touch selection ends without a mouse event.
      let selTimer = 0;
      doc.addEventListener("selectionchange", () => {
        if (!root.matchMedia("(pointer: coarse)").matches) return;
        clearTimeout(selTimer);
        selTimer = setTimeout(() => selectionInLesson() && placeSelMenu(), 350);
      });

      if ("serviceWorker" in root.navigator && root.location.protocol !== "file:") {
        root.navigator.serviceWorker.register("sw.js").catch(() => {});
      }
    }

    // ---- wiring ----

    function wire() {
      applyTheme();
      applyLayout();
      wireSplit($("split-outline"), "outline");
      wireSplit($("split-ask"), "ask");
      root.addEventListener("resize", applyWidths);
      const onMode = () => {
        state.drawer = null;
        closeSheet();
        applyLayout();
        padForBar();
      };
      mqWide.addEventListener("change", onMode);
      mqMid.addEventListener("change", onMode);

      $("lesson-select").addEventListener("change", (e) => {
        openLesson(e.target.value, "");
        if (state.drawer === "outline") closeDrawer();
      });
      $("lang-switch").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-lang]");
        if (b) setLang(b.dataset.lang);
      });
      $("theme-switch").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-theme-set]");
        if (!b) return;
        state.theme = b.dataset.themeSet;
        prefs.set("theme", state.theme);
        applyTheme();
      });
      $("r-play").addEventListener("click", barPlay);
      $("r-stop").addEventListener("click", () => stopReading());
      $("r-prepare").addEventListener("click", prepare);
      $("t-outline").addEventListener("click", toggleOutline);
      $("t-ask").addEventListener("click", toggleAsk);
      $("r-more").addEventListener("click", () => openSheet(!$("bar").classList.contains("sheet-open")));
      $("scrim").addEventListener("click", closeDrawer);

      const speed = $("r-speed");
      speed.value = String(state.speed);
      if (!speed.value) speed.value = "1";
      state.speed = Number(speed.value);
      speed.addEventListener("change", () => {
        state.speed = Number(speed.value) || 1;
        prefs.set("speed", state.speed);
        if (R && R.audio) R.audio.playbackRate = state.speed;
      });
      $("r-voice").addEventListener("change", (e) => {
        state.voiceId = e.target.value;
        prefs.set("voice", state.voiceId);
        stopReading();
        cancelPrepare("");
      });
      const sw = $("r-click");
      const showSwitch = () => sw.setAttribute("aria-checked", String(state.clickToRead));
      showSwitch();
      sw.addEventListener("click", () => {
        state.clickToRead = !state.clickToRead;
        prefs.set("clickToRead", state.clickToRead ? "on" : "off");
        showSwitch();
        refreshBlocks();
        if (!R) setBar("idle");
      });

      const lesson = $("lesson");
      lesson.addEventListener("click", (e) => {
        if (notes.ranges.size && !e.target.closest("a, button") && root.getSelection().isCollapsed) {
          const id = noteIdAt(e.clientX, e.clientY);
          if (id) {
            openSavedNote(id);
            return;
          }
        }
        const play = e.target.closest(".play-h");
        if (play) {
          if (R && R.owner === play) stopReading();
          else if (play._scope) startReading(collect(play._scope), play);
          return;
        }
        if (!state.clickToRead || !canRead()) return;
        if (e.target.closest("a, button, input, select, textarea, label, summary")) return;
        if (e.target.closest('[lang="vi"]')) return;
        const sel = root.getSelection();
        if (sel && !sel.isCollapsed && sel.toString().trim()) return;
        const el = e.target.closest(".rb");
        if (el) onBlockActivate(el);
      });
      lesson.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        if (!state.clickToRead || !e.target.classList || !e.target.classList.contains("rb")) return;
        e.preventDefault();
        onBlockActivate(e.target);
      });
      lesson.addEventListener("lesson:changed", (e) => {
        if (R && R.block && e.target.contains(R.block.el)) stopReading();
        refreshBlocks();
        scheduleNotes();
      });

      // In-page links: lesson sections, idea parts and source numbers.
      doc.addEventListener("click", (e) => {
        const a = e.target.closest("a[href^='#']");
        if (!a || !state.lesson) return;
        const href = a.getAttribute("href");
        const prefix = "#" + state.lesson.id + "/";
        if (!href.startsWith(prefix)) return;
        e.preventDefault();
        if (a.dataset.src) {
          const li = $("src-" + a.dataset.src);
          if (li) {
            li.scrollIntoView({ block: "center", behavior: behavior() });
            li.classList.add("flash");
            setTimeout(() => li.classList.remove("flash"), 1600);
            const s = anchorByKey("sources");
            if (s) {
              hold(s.el, behavior() === "smooth");
              setCurrentForce(s);
            }
          }
          return;
        }
        const key = href.slice(prefix.length);
        history.pushState(null, "", href);
        if (state.drawer === "outline") closeDrawer();
        goTo(key, true);
      });

      $("o-notes-list").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-note]");
        if (b) openNoteFromList(b.dataset.note, b);
      });

      $("toc").addEventListener("click", (e) => {
        const t = e.target.closest(".o-twist");
        if (!t) return;
        const li = t.closest(".o-idea");
        li._manual = true;
        setIdeaOpen(li, t.getAttribute("aria-expanded") !== "true");
      });

      root.addEventListener("hashchange", () => {
        const want = parseHash();
        if (!want.id) return;
        if (!state.lesson || want.id !== state.lesson.id) openLesson(want.id, want.key);
        else if (want.key && (!state.current || want.key !== state.current.key)) goTo(want.key, true);
      });
      root.addEventListener("popstate", () => {
        const want = parseHash();
        if (state.lesson && want.id === state.lesson.id && want.key) goTo(want.key, false);
      });

      scroller.addEventListener("scroll", queueSpy, { passive: true });
      // The window never scrolls; undo anything that moves it (focus, find in page, anchors).
      root.addEventListener("scroll", () => {
        if (root.scrollX || root.scrollY) root.scrollTo(0, 0);
      }, { passive: true });
      scroller.addEventListener("scrollend", settleHold);
      root.addEventListener("resize", queueSpy);
      for (const ev of ["wheel", "touchstart", "keydown"]) {
        root.addEventListener(
          ev,
          (e) => {
            if (ev !== "keydown" || ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) state.held = null;
          },
          { passive: true }
        );
      }

      // Drawers and the settings sheet: Escape closes, Tab stays inside an open drawer.
      doc.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          if (notes.pop) {
            closeNote();
            return;
          }
          if ($("bar").classList.contains("sheet-open")) {
            closeSheet($("bar").contains(doc.activeElement));
            return;
          }
          if (state.drawer) {
            closeDrawer();
            return;
          }
          if (!$("sel-menu").hidden) $("sel-menu").hidden = true;
        }
        if (e.key === "Tab" && state.drawer) {
          const f = focusables($(state.drawer));
          if (!f.length) return;
          const first = f[0];
          const last = f[f.length - 1];
          if (!$(state.drawer).contains(doc.activeElement)) {
            e.preventDefault();
            first.focus();
          } else if (e.shiftKey && doc.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && doc.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      });
      doc.addEventListener("pointerdown", (e) => {
        if ($("bar").classList.contains("sheet-open") && !$("bar").contains(e.target)) closeSheet(false);
        if (notes.pop && !$("note-pop").contains(e.target)) closeNote(false);
      });

      // The ask form.
      $("ask-form").addEventListener("submit", (e) => {
        e.preventDefault();
        sendQuestion($("ask-q").value);
      });
      $("ask-send").addEventListener("click", (e) => {
        if (ask.busy) {
          e.preventDefault();
          stopAnswer();
        }
      });
      $("ask-q").addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        if (!ask.busy) sendQuestion($("ask-q").value);
      });
      $("ask-q").addEventListener("input", () => {
        const q = $("ask-q");
        q.style.height = "auto";
        q.style.height = Math.min(q.scrollHeight, 200) + "px";
      });
      $("ask-new").addEventListener("click", () => {
        resetAsk();
        $("ask-q").focus();
      });
      $("ask-pin").addEventListener("click", () => {
        ask.pinned = ask.pinned ? null : Object.assign({}, state.current ? state.current.at : { section: "big" });
        updateAskContext();
      });
      $("ask-sel-clear").addEventListener("click", () => {
        setSelection("");
        $("ask-q").focus();
      });

      const selMenu = $("sel-menu");
      const onSelEnd = () => setTimeout(placeSelMenu, 0);
      $("main").addEventListener("mouseup", onSelEnd);
      $("main").addEventListener("keyup", (e) => {
        if (e.shiftKey) onSelEnd();
      });
      doc.addEventListener("selectionchange", () => {
        if (!selMenu.hidden && !selectionInLesson()) selMenu.hidden = true;
      });
      scroller.addEventListener("scroll", () => {
        if (!selMenu.hidden) placeSelMenu();
        placeNote();
      }, { passive: true });
      selMenu.addEventListener("mousedown", (e) => e.preventDefault());
      $("sel-ask").addEventListener("click", () => {
        const s = selectionInLesson();
        selMenu.hidden = true;
        if (!s) return;
        setSelection(s.text);
        showAsk(true);
        $("ask-q").focus();
      });
      $("sel-note").addEventListener("click", () => {
        const s = selectionInLesson();
        selMenu.hidden = true;
        const anchor = s && noteAnchor(s.range);
        if (!anchor) return;
        const at = Object.assign({}, state.current ? state.current.at : { section: "big" });
        openNote({ id: null, quote: anchor.quote, text: "", range: s.range.cloneRange(), anchor, at });
      });

      // The note popover: Ctrl/Cmd+Enter saves; Escape and a press outside close it.
      $("note-save").addEventListener("click", saveNote);
      $("note-delete").addEventListener("click", deleteNote);
      $("note-close").addEventListener("click", () => closeNote());
      $("note-text").addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
          e.preventDefault();
          saveNote();
        }
      });
      if ("MutationObserver" in root) new MutationObserver(scheduleNotes).observe(lesson, { childList: true, characterData: true, subtree: true });

      root.addEventListener("pagehide", () => {
        stopReading();
        cancelPrepare("");
        stopAnswer();
      });

      if ("ResizeObserver" in root) new ResizeObserver(padForBar).observe($("bar"));
      root.addEventListener("resize", padForBar);
      padForBar();
      if (!state.vi) updateLangSwitch();
    }

    wire();
    wireExtras();
    setBar("idle");
    loadVoice();
    loadAskStatus();
    loadLessons();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

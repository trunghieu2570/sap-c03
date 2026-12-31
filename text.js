// Pure helpers of the lesson app: inline marks, words and sentences, what is said for each
// kind of block, translation keys and the Markdown parser of the ask panel. No DOM, so
// tools/test-lesson.mjs can load it in node.
(function (root) {
  "use strict";

  // ---- inline marks: **term**, ==phrase==, `name`, [[exam phrase]] ----
  // A name may sit inside bold or highlight; nothing else nests.

  // Parses a marked string into nodes: {type: "text" | "code" | "x", text} at the top level
  // ("x" is an exam phrase), or {type: "b" | "h", children: [text and code nodes]}. Marks that
  // do not close, or that nest other than allowed, stay as literal text.
  function parseMarks(s) {
    s = String(s == null ? "" : s);
    const out = [];
    let group = null;
    let buf = "";
    const flush = () => {
      if (!buf) return;
      const target = group ? group.children : out;
      const last = target[target.length - 1];
      if (last && last.type === "text") last.text += buf;
      else target.push({ type: "text", text: buf });
      buf = "";
    };
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === "`") {
        const j = s.indexOf("`", i + 1);
        if (j > i + 1) {
          flush();
          (group ? group.children : out).push({ type: "code", text: s.slice(i + 1, j) });
          i = j + 1;
          continue;
        }
        buf += ch;
        i++;
        continue;
      }
      const tok = s.slice(i, i + 2);
      if (tok === "[[" && !group) {
        const j = s.indexOf("]]", i + 2);
        const inner = j > i + 2 ? s.slice(i + 2, j) : "";
        if (inner.trim() && !/\*\*|==|`|\[\[/.test(inner)) {
          flush();
          out.push({ type: "x", text: inner });
          i = j + 2;
          continue;
        }
      }
      if (tok === "**" || tok === "==") {
        const type = tok === "**" ? "b" : "h";
        if (group && group.type === type) {
          flush();
          out.push(group);
          group = null;
          i += 2;
          continue;
        }
        if (!group && closes(s, i + 2, tok)) {
          flush();
          group = { type, children: [] };
          i += 2;
          continue;
        }
      }
      buf += ch;
      i++;
    }
    flush();
    if (group) {
      out.push({ type: "text", text: group.type === "b" ? "**" : "==" });
      for (const c of group.children) out.push(c);
    }
    return mergeText(out);
  }

  // Whether `tok` closes later in s without crossing another mark first (names skipped).
  function closes(s, from, tok) {
    let i = from;
    while (i < s.length) {
      if (s[i] === "`") {
        const j = s.indexOf("`", i + 1);
        if (j > i + 1) {
          i = j + 1;
          continue;
        }
      }
      const two = s.slice(i, i + 2);
      if (two === tok) return i > from;
      if (two === "**" || two === "==" || two === "[[") return false;
      i++;
    }
    return false;
  }

  function mergeText(nodes) {
    const out = [];
    for (const n of nodes) {
      const last = out[out.length - 1];
      if (n.type === "text" && last && last.type === "text") last.text += n.text;
      else out.push(n);
    }
    return out;
  }

  // The text as it appears on screen, without the quotation marks drawn around exam phrases.
  function plain(s) {
    const walk = (nodes) => nodes.map((n) => (n.children ? walk(n.children) : n.text)).join("");
    return walk(parseMarks(s));
  }

  // The paragraphs of a text separated by blank lines, trimmed, empty ones dropped.
  function paragraphs(text) {
    return String(text == null ? "" : text).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  }

  // ---- words and sentences ----

  function words(text) {
    return String(text).split(/\s+/).filter(Boolean);
  }

  // Splits a run of text chunks (the text nodes of a rendered part, in order) into words.
  // A word may run across chunks, as when it straddles a mark boundary ("**term**s").
  // Returns {words, pieces}: pieces[c] lists the runs of chunk c as {text, w}, where w is the
  // index of the word the run belongs to, or -1 for whitespace.
  function wordPieces(chunks) {
    const wordsOut = [];
    const pieces = [];
    let open = false;
    for (const chunk of chunks) {
      const runs = [];
      const re = /\s+|\S+/g;
      let m;
      while ((m = re.exec(chunk))) {
        const run = m[0];
        if (/^\s/.test(run)) {
          runs.push({ text: run, w: -1 });
          open = false;
        } else {
          if (open) wordsOut[wordsOut.length - 1] += run;
          else wordsOut.push(run);
          runs.push({ text: run, w: wordsOut.length - 1 });
          open = true;
        }
      }
      pieces.push(runs);
    }
    return { words: wordsOut, pieces };
  }

  const CLOSERS = "\"')]}”’»";
  const NEVER_END = /^(e\.g|i\.e|vs|cf|approx|incl|esp|Mr|Mrs|Ms|Dr|St|Fig|No)\.$/i;
  const END_IF_CAPITAL = /^(etc\.|(?:[A-Za-z]\.){2,})$/;

  function stripClosers(word) {
    let w = word;
    while (w && CLOSERS.includes(w[w.length - 1])) w = w.slice(0, -1);
    return w;
  }

  // Whether `word` ends a sentence, given the word after it (undefined at the end).
  function endsSentence(word, next) {
    const w = stripClosers(word);
    if (!/[.?!]$/.test(w)) return false;
    if (next === undefined) return true;
    const core = w.replace(/^[("'“‘[]+/, "");
    if (NEVER_END.test(core)) return false;
    if (END_IF_CAPITAL.test(core)) return /^[("'“‘[]*[A-Z]/.test(next);
    return true;
  }

  // [start, end) word ranges of the sentences of a list of words.
  function splitSentences(list) {
    const out = [];
    let start = 0;
    for (let i = 0; i < list.length; i++) {
      if (endsSentence(list[i], list[i + 1])) {
        out.push([start, i + 1]);
        start = i + 1;
      }
    }
    if (start < list.length) out.push([start, list.length]);
    return out;
  }

  // ---- what is said for each kind of block (docs/LESSON-APP.md section 4) ----

  const STATUS_SAID = {
    confirmed: "Confirmed",
    corrected: "Corrected",
    added: "Added",
    judgment: "Course judgment",
    "not-verified": "Not verified",
    "out-of-scope": "Out of scope",
  };

  // The spoken parts of a block, in order: {role (names the field so the renderer can attach
  // its node), text (marked, on screen), say (spoken before the part's first sentence, not on
  // screen), heading (a long pause follows)}. Parts without text are dropped.
  function blockParts(kind, d) {
    const p = (role, text, say, heading) => ({ role, text: text == null ? "" : String(text), say: say || "", heading: !!heading });
    let parts;
    switch (kind) {
      case "header":
        parts = [p("heading", d.text, d.say, true)];
        break;
      case "para":
        parts = [p("text", d.text, d.say)];
        break;
      case "point":
        parts = [p("lead", d.lead), p("more", d.more)].concat((d.sub || []).map((s, i) => p("sub" + i, s)));
        break;
      case "step":
        parts = [p("lead", d.lead, "Step " + d.n + "."), p("more", d.more)];
        break;
      case "row":
        parts = d.row.map((cell, i) => p("cell" + i, cell, sayLabel(d.cols && d.cols[i])));
        break;
      case "node":
        parts = [p("label", d.label, d.n > 1 ? "Then" : ""), p("sub", d.sub)];
        break;
      case "rule":
        parts = [p("if", d.if, "If")]
          .concat((d.and || []).map((a, i) => p("and" + i, a, "and")))
          .concat([p("then", d.then, "then"), p("else", d.else, "otherwise")]);
        break;
      case "claim":
        parts = (d.given || []).map((g, i) => p("given" + i, g, i ? "and" : "Given")).concat([p("so", d.so, "so")]);
        break;
      case "pair":
        parts = [p("familiar", d.familiar), p("aws", d.aws, "In AWS,")];
        break;
      case "fact":
        parts = [p("value", d.value), p("what", d.what)];
        break;
      case "cue":
        parts = [p("phrase", d.phrase, "When the question says"), p("means", d.means, "it is testing")];
        break;
      case "trap":
        parts = [p("t", d.t, "Trap."), p("why", d.why, "Why it fails:"), p("instead", d.instead, "Instead:")];
        break;
      case "stem":
        parts = [p("stem", d.stem), p("ask", d.ask)];
        break;
      case "option":
        parts = [p("t", d.t, "Option " + d.k + ".")];
        break;
      case "reason":
        // "Option A, right." keeps the letter said as a letter; "Option A is" turns it into "a".
        parts = [p("why", d.why, "Option " + d.k + ", " + (d.ok ? "right." : "wrong."))];
        break;
      case "correction":
        parts = [p("claim", d.claim, "Older material says"), p("now", d.now, d.since ? "Since " + d.since + "," : "Today,")];
        break;
      case "coverage":
        parts = [p("topic", d.topic), p("note", d.note, (STATUS_SAID[d.status] || d.status) + ".")];
        break;
      default:
        throw new Error("unknown block kind " + kind);
    }
    return parts.filter((x) => plain(x.text).trim());
  }

  // The label shown above a "How it works" block, naming its form: the block's own `label`,
  // or the default for its type. A text block, or an unknown type, has none ("").
  const FORM_LABELS = { points: "Key points", steps: "In order", table: "Side by side", flow: "Path", rule: "Decision", claim: "Reasoning" };

  function formLabel(b) {
    if (!b || !Object.prototype.hasOwnProperty.call(FORM_LABELS, b.type)) return "";
    return typeof b.label === "string" && b.label.trim() ? b.label.trim() : FORM_LABELS[b.type];
  }

  // ---- multiple-response scenarios ----

  // What the status beside Check says while options are being ticked, and whether Check may
  // be pressed: only at exactly `pick` chosen.
  function pickStatus(chosen, pick) {
    if (chosen > pick) return { text: chosen + " chosen, only " + pick + " allowed: untick " + (chosen - pick), ready: false };
    return { text: chosen + " of " + pick + " chosen", ready: chosen === pick };
  }

  // All-or-nothing grading: `right` only when the chosen letters are exactly the right ones.
  // `states[k]` is "right-chosen", "right-missed", "wrong-chosen" or "wrong" for each option.
  function gradePick(chosen, options) {
    const picked = new Set(chosen);
    const states = {};
    let right = true;
    for (const o of options || []) {
      const ok = !!o.ok;
      const was = picked.has(o.k);
      states[o.k] = ok ? (was ? "right-chosen" : "right-missed") : was ? "wrong-chosen" : "wrong";
      if (ok !== was) right = false;
    }
    return { right, states };
  }

  function sayLabel(col) {
    const t = plain(col || "").trim();
    if (!t) return "";
    return /[.?!:,]$/.test(t) ? t : t + ":";
  }

  // The whole spoken text of a block, as one string (for tests and the reader bar).
  function spokenText(parts) {
    return parts.map((x) => (x.say ? x.say + " " : "") + plain(x.text)).join(" ");
  }

  // ---- table column widths ----

  // Column widths in percent from the longest cell of each column, so a long row name gets
  // room and a column of short values does not sit half empty. The first column stays
  // between 28 and 50 percent in a two-column table and between 18 and 40 percent in a wider
  // one; no other column drops below 60 percent of an even share.
  function columnWidths(cols, rows) {
    const n = Math.max(list(cols).length, ...list(rows).map((r) => list(r).length));
    if (n < 2) return n ? [100] : [];
    const longest = Array.from({ length: n }, (_, i) => {
      let m = plain((cols && cols[i]) || "").length;
      for (const r of list(rows)) m = Math.max(m, plain((r && r[i]) || "").length);
      return Math.min(90, Math.max(10, m));
    });
    const sum = longest.reduce((a, b) => a + b, 0);
    const [lo, hi] = n === 2 ? [28, 50] : [18, 40];
    const first = Math.min(hi, Math.max(lo, (longest[0] / sum) * 100));
    const restTotal = 100 - first;
    const restWeights = longest.slice(1);
    const restSum = restWeights.reduce((a, b) => a + b, 0);
    let rest = restWeights.map((w) => (w / restSum) * restTotal);
    const floor = (restTotal / (n - 1)) * 0.6;
    for (let pass = 0; pass < 3; pass++) {
      const low = rest.map((v) => v < floor);
      if (!low.some(Boolean)) break;
      const fixed = low.filter(Boolean).length * floor;
      const freeSum = rest.reduce((a, v, i) => (low[i] ? a : a + v), 0);
      rest = rest.map((v, i) => (low[i] ? floor : (v / freeSum) * (restTotal - fixed)));
    }
    const out = [first].concat(rest).map((v) => Math.round(v * 10) / 10);
    out[out.length - 1] = Math.round((100 - out.slice(0, -1).reduce((a, b) => a + b, 0)) * 10) / 10;
    return out;
  }

  function list(v) {
    return Array.isArray(v) ? v : [];
  }

  // ---- translations (docs/LESSON.md section 3a) ----

  // Paths that stay English; "*" matches one segment, a trailing "**" any rest.
  const NOT_TRANSLATED = [
    "id", "v", "title", "statement", "status", "checked", "watch/**", "coverage/**",
    "sources/**",
    "big/flow/nodes/*/label", "big/map/**",
    "ideas/*/id", "ideas/*/q", "ideas/*/how/*/type", "ideas/*/how/*/label",
    "ideas/*/how/*/nodes/*/label",
    "ideas/*/facts/*/value", "ideas/*/exam/cues/*/0",
    "scenarios/*/id", "scenarios/*/idea", "scenarios/*/pick", "scenarios/*/tests/**", "scenarios/*/stem",
    "scenarios/*/ask", "scenarios/*/options/*/k", "scenarios/*/options/*/t",
    "corrections/*/since",
  ].map((s) => s.split("/"));

  function excluded(segs) {
    for (const pattern of NOT_TRANSLATED) {
      let parts = pattern;
      if (parts[parts.length - 1] === "**") {
        parts = parts.slice(0, -1);
        if (segs.length < parts.length) continue;
      } else if (segs.length !== parts.length) continue;
      if (parts.every((p, i) => p === "*" || p === segs[i])) return true;
    }
    return false;
  }

  const ONE_HIGHLIGHT = [/^big\/core$/, /^ideas\/[^/]+\/answer$/, /^ideas\/[^/]+\/compare\/tiebreaker$/, /^scenarios\/[^/]+\/signal$/];

  // Every translatable string of a lesson, in the order of the record: [{key, text, one}],
  // where `one` says the field carries exactly one highlight. Ideas and scenarios are keyed by
  // id and options by letter; an item without a usable id is left out.
  function translatable(lesson) {
    const out = [];
    const walk = (value, segs) => {
      if (typeof value === "string") {
        if (value.trim() && !excluded(segs)) {
          const key = segs.join("/");
          out.push({ key, text: value, one: ONE_HIGHLIGHT.some((re) => re.test(key)) });
        }
      } else if (Array.isArray(value)) {
        let keyed = null;
        if (segs.length === 1 && (segs[0] === "ideas" || segs[0] === "scenarios")) keyed = "id";
        if (segs.length >= 2 && segs[segs.length - 1] === "options" && segs[0] === "scenarios") keyed = "k";
        value.forEach((item, i) => {
          let seg = String(i);
          if (keyed) {
            seg = item && typeof item === "object" ? item[keyed] : null;
            if (typeof seg !== "string" || !seg || seg.includes("/")) return;
          }
          walk(item, segs.concat([seg]));
        });
      } else if (value && typeof value === "object") {
        for (const k of Object.keys(value)) walk(value[k], segs.concat([k]));
      }
    };
    if (lesson && typeof lesson === "object") walk(lesson, []);
    return out;
  }

  // The Vietnamese of a key from the lesson API's map ({key: text} or {key: {vi}}), or null.
  function viText(vi, key) {
    if (!vi) return null;
    const v = vi[key];
    if (typeof v === "string" && v.trim()) return v;
    if (v && typeof v.vi === "string" && v.vi.trim()) return v.vi;
    return null;
  }

  // ---- Markdown of the ask panel's answers, parsed into a tree ----
  // Blocks: {type: "p" | "h", inline} | {type: "ul" | "ol", start, items: [{inline, children:
  // [blocks]}]} | {type: "table", head: [inline], rows: [[inline]]} | {type: "code", lang,
  // text} | {type: "quote", children: [blocks]} | {type: "hr"}.
  // Inline: {type: "text" | "code", text} | {type: "strong" | "em", children} |
  // {type: "link", href, children}. Links are kept only for http and https.

  const LIST_RE = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
  const FENCE_RE = /^\s*(```|~~~)\s*([\w+-]*)\s*$/;
  const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

  function parseMarkdown(src) {
    const lines = String(src == null ? "" : src).replace(/\r\n?/g, "\n").split("\n");
    return parseBlocks(lines);
  }

  function parseBlocks(lines) {
    const out = [];
    let para = [];
    const endPara = () => {
      if (para.length) out.push({ type: "p", inline: parseInline(para.join(" ")) });
      para = [];
    };
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const fence = FENCE_RE.exec(line);
      if (fence) {
        endPara();
        const body = [];
        i++;
        while (i < lines.length && !new RegExp("^\\s*" + fence[1] + "\\s*$").test(lines[i])) body.push(lines[i++]);
        i++;
        out.push({ type: "code", lang: fence[2] || "", text: body.join("\n") });
        continue;
      }
      if (!line.trim()) {
        endPara();
        i++;
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        endPara();
        out.push({ type: "hr" });
        i++;
        continue;
      }
      const head = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (head) {
        endPara();
        out.push({ type: "h", level: head[1].length, inline: parseInline(head[2]) });
        i++;
        continue;
      }
      if (line.includes("|") && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1]) && lines[i + 1].includes("-")) {
        endPara();
        const headCells = splitRow(line);
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(splitRow(lines[i++]));
        out.push({
          type: "table",
          head: headCells.map(parseInline),
          rows: rows.map((r) => headCells.map((_, k) => parseInline(r[k] || ""))),
        });
        continue;
      }
      if (/^\s*>/.test(line)) {
        endPara();
        const body = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
        out.push({ type: "quote", children: parseBlocks(body) });
        continue;
      }
      if (LIST_RE.test(line)) {
        endPara();
        const body = [];
        while (i < lines.length) {
          const l = lines[i];
          if (LIST_RE.test(l) || (/^\s{2,}\S/.test(l) && body.length)) body.push(l);
          else if (!l.trim() && i + 1 < lines.length && (LIST_RE.test(lines[i + 1]) || /^\s{2,}\S/.test(lines[i + 1]))) body.push("");
          else break;
          i++;
        }
        out.push(...parseList(body));
        continue;
      }
      para.push(line.trim());
      i++;
    }
    endPara();
    return out;
  }

  // One or more lists from consecutive list lines; deeper indentation nests under the item above.
  function parseList(lines) {
    const lists = [];
    let list = null;
    let base = -1;
    let item = null;
    let inner = [];
    const src = new Map();
    const endItem = () => {
      if (item) item.children = inner.length ? parseBlocks(inner.map((l) => l.slice(Math.min(base + 2, l.length - l.trimStart().length)))) : [];
      inner = [];
    };
    for (const l of lines) {
      const m = LIST_RE.exec(l);
      const indent = m ? m[1].length : l.length - l.trimStart().length;
      if (m && (base < 0 || indent <= base + 1)) {
        const ordered = /\d/.test(m[2]);
        endItem();
        if (!list || (list.type === "ol") !== ordered) {
          list = { type: ordered ? "ol" : "ul", start: ordered ? parseInt(m[2], 10) : 1, items: [] };
          lists.push(list);
        }
        base = indent;
        item = { inline: parseInline(m[3]), children: [] };
        src.set(item, m[3]);
        list.items.push(item);
      } else if (item) {
        if (!m && !l.trim()) continue;
        if (!m && indent > base && !inner.length) {
          // A wrapped continuation of the item's own text.
          src.set(item, src.get(item) + " " + l.trim());
          item.inline = parseInline(src.get(item));
          continue;
        }
        inner.push(l);
      }
    }
    endItem();
    return lists;
  }

  function splitRow(line) {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
    const cells = [];
    let cur = "";
    let code = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === "\\" && s[i + 1] === "|") {
        cur += "|";
        i++;
      } else if (ch === "`") {
        code = !code;
        cur += ch;
      } else if (ch === "|" && !code) {
        cells.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  const SAFE_URL = /^https?:\/\/[^\s<>"]+$/i;
  const AUTO_URL = /^https?:\/\/[^\s<>()"]*[^\s<>()".,;:!?'*_]/i;

  function parseInline(s) {
    s = String(s || "");
    const out = [];
    let buf = "";
    const flush = () => {
      if (buf) out.push({ type: "text", text: buf });
      buf = "";
    };
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      const rest = s.slice(i);
      if (ch === "\\" && i + 1 < s.length && /[\\`*_[\]()#|>-]/.test(s[i + 1])) {
        buf += s[i + 1];
        i += 2;
        continue;
      }
      if (ch === "`") {
        const j = s.indexOf("`", i + 1);
        if (j > i + 1) {
          flush();
          out.push({ type: "code", text: s.slice(i + 1, j) });
          i = j + 1;
          continue;
        }
      }
      if (rest.startsWith("**") || rest.startsWith("__")) {
        const tok = rest.slice(0, 2);
        const j = s.indexOf(tok, i + 2);
        if (j > i + 2 && s[i + 2] !== " ") {
          flush();
          out.push({ type: "strong", children: parseInline(s.slice(i + 2, j)) });
          i = j + 2;
          continue;
        }
      }
      if ((ch === "*" || ch === "_") && s[i + 1] && s[i + 1] !== " " && s[i + 1] !== ch) {
        const before = i > 0 ? s[i - 1] : " ";
        if (ch === "*" || !/\w/.test(before)) {
          let j = i + 1;
          while ((j = s.indexOf(ch, j)) > 0) {
            const after = s[j + 1] || " ";
            if (s[j - 1] !== " " && s[j + 1] !== ch && (ch === "*" || !/\w/.test(after))) break;
            j++;
          }
          if (j > i + 1) {
            flush();
            out.push({ type: "em", children: parseInline(s.slice(i + 1, j)) });
            i = j + 1;
            continue;
          }
        }
      }
      if (ch === "[") {
        const m = /^\[([^\]]+)\]\(\s*<?((?:[^()\s<>]|\([^()\s]*\))+)>?(?:\s+"[^"]*")?\s*\)/.exec(rest);
        if (m) {
          flush();
          if (SAFE_URL.test(m[2])) out.push({ type: "link", href: m[2], children: parseInline(m[1]) });
          else out.push(...parseInline(m[1]));
          i += m[0].length;
          continue;
        }
      }
      if ((ch === "h" || ch === "H") && (i === 0 || /[\s(]/.test(s[i - 1]))) {
        const m = AUTO_URL.exec(rest);
        if (m) {
          flush();
          out.push({ type: "link", href: m[0], children: [{ type: "text", text: m[0] }] });
          i += m[0].length;
          continue;
        }
      }
      buf += ch;
      i++;
    }
    flush();
    return mergeText(out);
  }

  // The width of each of `count` equal items in a row `view` px wide with `gap` px between
  // them. When all fit at `min` px they share the row. Otherwise the row scrolls, and the
  // width is chosen so that whole items fill the view and the next one shows by `peek` of
  // its width at the edge, never cut exactly at a gap.
  function rowItemWidth(view, min, gap, count, peek) {
    if (count <= 0 || view <= 0) return { width: min, fits: true };
    const p = peek === undefined ? 0.4 : peek;
    if (count * min + (count - 1) * gap <= view) return { width: (view - (count - 1) * gap) / count, fits: true };
    let whole = Math.max(1, Math.floor((view + gap) / (min + gap)));
    let width = (view - whole * gap) / (whole + p);
    while (width < min && whole > 1) {
      whole--;
      width = (view - whole * gap) / (whole + p);
    }
    return { width: Math.max(width, Math.min(min, view)), fits: false };
  }

  // Whether every branch's leaves fit on its pill's line in `room` px: the pills share one
  // column as wide as the widest pill, the leaves of each branch sit after it, `gap` px apart.
  function leavesFitInline(room, pills, rows, gap) {
    const pillCol = Math.max(0, ...pills);
    return rows.every((r) => {
      const w = r.reduce((a, b) => a + b, 0) + Math.max(0, r.length - 1) * gap;
      return pillCol + w <= room + 0.5;
    });
  }

  // The idea ids a coverage "where" names ("i5", "i3, i5" or ["i3", "i5"]), or [] when any
  // part of it is not one of `ids`.
  function ideaRefs(where, ids) {
    const parts = (Array.isArray(where) ? where : [where == null ? "" : where])
      .flatMap((w) => String(w).split(/[\s,;]+/))
      .filter(Boolean);
    return parts.length && parts.every((p) => ids.includes(p)) ? parts : [];
  }

  const api = {
    ideaRefs,
    rowItemWidth,
    leavesFitInline,
    parseMarks,
    plain,
    words,
    wordPieces,
    paragraphs,
    formLabel,
    pickStatus,
    gradePick,
    endsSentence,
    splitSentences,
    blockParts,
    spokenText,
    columnWidths,
    translatable,
    viText,
    parseMarkdown,
    parseInline,
  };
  root.LessonText = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

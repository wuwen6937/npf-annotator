# NPF Annotator

A web app for coding news and policy texts with the NPF (Narrative Policy Framework) codebook, built for the ChinaSpektrum project. Coders select a passage and pick a category; the coding sheet fills itself from what they mark. The app compares coders, computes intercoder reliability (Krippendorff's α), supports qualitative analysis, and exports everything in the column layout of the project's Results sheet.

It runs in any browser and on phones, and can be added to the home screen like an app.

## Two stages (since 15 December 2026)

The project first repeats the pre-screening on its own, then codes only the agreed texts. The current stage is stored in the database (`app_config`, key `stage`); the lead switches it under *Results*.

1. **Screening.** Coders see the headline and the opening of each text (first 2 sentences in Chinese, first 5 in English) and answer one question: *Is the text topically relevant for coding?* Yes (1) needs an energy-related topic **and** a PRC-related entity. *No* means the opening was readable and a criterion is missing. *Text problem* reports a technical fault, never doubts about relevance: the article text is missing or damaged (only credits or a menu, only a photo caption, garbled or cut off, or another problem they describe; stored as −1). Every readable text, even a short one, gets Yes or No. Such a text does not move on, and α ignores that answer. Nothing else is coded. Answers are private; a lead who also codes a language sees its results only after finishing their own texts.
2. **Full coding.** Only texts that **all** assigned coders (three per text) marked 1 are open. Topical relevance is fixed at 1; everything else works as described below. The database refuses codings of any other text.

The codings of round 1 are kept unchanged in `coding_archive` (*Export → Codings of round 1*). The opening is cut by `openingOf` in `screening.js`; a headline repeated at the start of a text is skipped, photo captions count as sentences.

## Using it

| Who | What |
|---|---|
| Coders | Open the link, enter your email, tap the sign-in link (or type the code from the email). They see only the articles assigned to them and only their own codings. Once **everyone** assigned to an article has submitted, it opens in their **Compare** tab. **Feedback** sends a message or bug report to the lead. |
| Project lead | **Progress**: who has coded what, feedback inbox, safety copies, automatic assignment. **Compare** for every article at any time; **Reliability / Analyse / Export**: lead only. **Team** and **Articles**: manage people and texts. |

**Step 1 is always the prescreening.** Coders answer three questions (topical relevance, characters, plot) above the text before they can mark anything. If the text is not relevant, or has neither characters nor a plot, they submit the prescreening and are done; inapplicable fields receive −1 in the Results sheets.

Codebook 2.3 limits texts to 1,000 non-whitespace characters for Chinese and 2,000 words for other languages. Code the first narrative. The Results sheets identify the coding version and include actions for each of the first four characters. Coding version 2.4 adds *Technology present* before *Technology as solution*: coders first say whether a technology in the codebook's sense appears at all (1/0), and only if it does, whether it is framed as a solution (1/0; otherwise −1). Submissions made under 2.3 keep their solution value and leave *Technology present* empty. *Western reference framed critically* (1 = critical, 0 = neutral or positive) is always visible under Level of ideology and opens once a Western reference is coded Yes. Earlier submissions retain their original passages and snapshots in the backup. Coders can open Codebook from the toolbar or click a field’s question mark for a short hint next to that field. The nine private chapters are stored in the book23 property of the team codebook setting.

**Discussions:** while coding, a coder can flag a passage (or ask about the whole article) and tag the other coders of that article or the lead. Threads appear in everyone's *My work*. Only people assigned to the article and the lead can read them. Reliability can leave out articles that were discussed before all coders had submitted.

**Compare** keeps the article text on screen beside the codes. Click any variable or character (or press *Next difference*, keyboard J/K) and the text shows which passages each coder marked for it, one coloured underline per coder; passages not marked by everyone are tinted. On a phone, Text and Comparison are two tabs.

**Comparing as a coder:** an article opens in a coder's *Compare* tab only when every coder assigned to it has submitted, so nobody can be influenced by the others while still coding. Coders then see each coder's **first** submission (never later edits), the other coders are anonymous (*Coder A*, *Coder B*, shuffled per article), and memos are left out. Only that coder sees their comparison page. If they change their coding afterwards, the change is recorded as *revised after comparing* (Memos sheet in the export); reliability always uses the first submissions, which nobody can change.

Before that point, coders never see each other's work. The database enforces this (functions `compare_status` and `peer_codings`), not just the screen. Articles that already have codings cannot be deleted, only archived.

**Safety copies:** the database copies all codings every night (kept 30 days) and makes a full copy including article texts every Sunday (last 6 kept). The lead can download any copy under *Progress*, and should also download a backup file now and then to keep outside Supabase.

## Setup (one time)

1. **Supabase** (done for project `npf-annotator`, Frankfurt): create a project, open *SQL Editor*, paste [`supabase/schema.sql`](supabase/schema.sql) and run it. The last line makes you the project lead; change the email there if needed.
2. **Supabase → Authentication → URL Configuration**: set *Site URL* to the GitHub Pages address (for example `https://wuwen6937.github.io/npf-annotator/`) and add the same address under *Redirect URLs*.
3. **Supabase → Authentication → Emails → Magic Link** (optional, recommended): add `{{ .Token }}` to the template, so the email also contains a code. This helps when someone opens the email on a different device from the one they're signing in on.
4. **Email sending** (recommended for a team): Supabase's built-in email service only sends a few emails per hour. Under *Authentication → Emails → SMTP Settings*, connect a free sender such as Brevo or Resend.
5. **`config.js`** (done): paste the project URL and the *anon public* key from *Project Settings → API*. The anon key is meant to be public; the database rules decide who can read and write what.
6. **GitHub → Settings → Pages**: *Deploy from a branch*, branch `main`, folder `/ (root)`.

Without `config.js` filled in, the app opens in practice mode, which saves to the current browser only.

## What is stored

| Table | Content |
|---|---|
| `members` | Team emails, coder numbers, roles |
| `articles` | Article ID, dataset (1 = CN, 2 = EN), URL, title, text, Ebene, assigned coders |
| `drafts` | Each coder's work in progress, private to that coder |
| `submissions` | Submitted codings. The database keeps the **first** submission unchangeable for reliability. |
| `submission_history` | Every submission ever made (audit trail) |
| `screenings` | Stage 1: each coder's answer per text (1/0), the first answer and the number of changes |
| `coding_archive` | Codings and drafts of finished rounds, unchanged (lead reads) |
| `finals` | Consensus values the lead set after discussion |
| `feedback` | Bug reports, questions and ideas from the team (lead reads) |
| `backups` | Nightly and weekly safety copies (lead reads) |

## Methods notes

- α is nominal for all variables and interval for the number of characters. Thresholds follow Krippendorff (2004): ≥ .800 reliable, .667–.799 tentative.
- 95% intervals are computed by bootstrapping articles (1,000 resamples).
- Characters are matched across coders by name or by overlapping text marks. Review the matches in *Compare* before reporting character-level figures.

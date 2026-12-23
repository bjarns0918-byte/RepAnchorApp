// Public competitor comparison pages. Facts below are limited to published
// vendor pricing or clearly labeled third-party reports.

export const COMPARE_SLUGS = ["podium", "birdeye", "marqii", "owner", "toast"];

const SHARED_NOTE =
  "Pricing and features change. Confirm current terms with each vendor before you buy. Third-party reported prices are labeled as reports, not official list prices.";

export const COMPARE_PAGES = {
  podium: {
    slug: "podium",
    name: "Podium",
    title: "RepAnchor vs Podium for restaurant Google reviews",
    description: "Compare RepAnchor and Podium for restaurant Google review replies. RepAnchor is $40/month with a 7-day free trial. Podium pricing is quote-only.",
    h1: "RepAnchor vs Podium",
    lead: "Podium is a messaging and reviews platform sold through a sales team. RepAnchor is self-serve Google review reply software for independent restaurants.",
    competitorPrice: "Official pricing is quote-only. Third-party reports put Core around $399/month and Pro around $599/month, typically on 12-month auto-renewing contracts, plus a reported $5/month US carrier fee.",
    competitorFit: "Built as a broader inbox, texting, and reviews suite for local businesses, usually bought after a sales conversation.",
    rows: [
      ["Price", "$40/month or $455/year", "Quote-only. Third-party reports: ~$399/mo Core, ~$599/mo Pro"],
      ["Contract", "Month-to-month or annual. Cancel anytime.", "Third-party reports: 12-month auto-renewing contracts"],
      ["Free trial", "7-day free trial", "Not a public self-serve trial"],
      ["Setup", "About 5 minutes after connecting Google", "Sales-led onboarding"],
      ["Google review replies", "Auto-posts 4–5★ replies. 1–3★ reviews get 2 drafts and one-tap approval.", "Review tools sit inside a larger messaging platform"],
      ["POS", "Works with any POS, including Toast, Square, and Clover", "Not a restaurant POS product"],
      ["Best for", "Independent restaurants that want Google replies handled", "Businesses that want texting, inbox, and reviews in one sales-led suite"]
    ],
    faqs: [
      ["Does Podium publish its prices?", "Podium's official pricing is quote-only. Third-party reports commonly cite about $399/month for Core and $599/month for Pro, often on 12-month auto-renewing contracts, plus a reported $5/month US carrier fee."],
      ["Is RepAnchor a Podium replacement for restaurants?", "If the job is answering Google reviews for an independent restaurant, RepAnchor is the narrower, self-serve tool: $40/month, 7-day free trial, and cancel anytime."],
      ["Does RepAnchor replace Podium texting?", "No. RepAnchor focuses on Google review replies, alerts, a monthly digest, and a website rating badge."]
    ]
  },
  birdeye: {
    slug: "birdeye",
    name: "Birdeye",
    title: "RepAnchor vs Birdeye for restaurant Google reviews",
    description: "Compare RepAnchor and Birdeye. RepAnchor is $40/month for restaurant Google review replies. Birdeye pricing is quote-only and built for multi-location brands.",
    h1: "RepAnchor vs Birdeye",
    lead: "Birdeye is a multi-location reputation platform sold by quote. RepAnchor is Google-only review reply software for independent restaurants.",
    competitorPrice: "Official pricing is quote-only. Third-party reports put plans around $299–$349 per location per month on annual contracts.",
    competitorFit: "Built for multi-location brands that want reviews, listings, and related marketing tools under one contract.",
    rows: [
      ["Price", "$40/month or $455/year", "Quote-only. Third-party reports: ~$299–$349/location/month"],
      ["Contract", "Cancel anytime", "Third-party reports: annual contracts"],
      ["Free trial", "7-day free trial", "Quote and sales process"],
      ["Setup", "About 5 minutes", "Implementation for a broader platform"],
      ["Google review replies", "Auto-posts 4–5★. Two drafts + one-tap approval for 1–3★.", "Part of a wider reputation suite"],
      ["Locations", "Independent and local restaurants, including multi-location operators", "Built for multi-location brands"],
      ["POS", "Works with any POS", "Not tied to a restaurant POS"]
    ],
    faqs: [
      ["Does Birdeye publish prices?", "No. Official Birdeye pricing is quote-only. Third-party reports commonly cite about $299–$349 per location per month on annual contracts."],
      ["Who is Birdeye built for?", "Birdeye is built for multi-location brands. RepAnchor is built for independent and local restaurants that want Google reviews answered without a sales cycle."],
      ["Can a single-location restaurant use RepAnchor?", "Yes. RepAnchor is $40/month or $455/year, with a 7-day free trial after signup is open."]
    ]
  },
  marqii: {
    slug: "marqii",
    name: "Marqii",
    title: "RepAnchor vs Marqii for restaurant Google reviews",
    description: "Compare RepAnchor and Marqii. Marqii lists $145, $180, and $250 per location per month on annual contracts. RepAnchor is $40/month with a 7-day free trial.",
    h1: "RepAnchor vs Marqii",
    lead: "Marqii sells listings, menus, and review tools per location on annual contracts. RepAnchor focuses on Google review replies for restaurants.",
    competitorPrice: "Official pricing is $145/month Growth (manual replies), $180/month Scale (AI-suggested replies requiring approval), and $250/month Full Suite (100 auto-replies per location per month), all per location on annual contracts.",
    competitorFit: "A listings and reputation suite for restaurants that also want menus, publishers, and related marketing tools.",
    rows: [
      ["Price", "$40/month or $455/year", "$145 Growth, $180 Scale, $250 Full Suite per location/month"],
      ["Contract", "Month-to-month or annual. Cancel anytime.", "Annual contracts"],
      ["Review replies", "Auto-posts 4–5★. Two drafts + one-tap approval for 1–3★.", "Growth: manual replies. Scale: AI suggestions that need approval. Full Suite: 100 auto-replies/location/month"],
      ["Scope", "Google-only", "Listings, menus, reviews, and higher-tier social/SEO tools"],
      ["Free trial", "7-day free trial", "Not listed as a public self-serve trial on the pricing page"],
      ["Setup", "About 5 minutes", "Onboarding for a broader listings suite"],
      ["POS", "Works with any POS", "POS integrations for menus and listings"]
    ],
    faqs: [
      ["How much does Marqii cost?", "Marqii publishes $145/month for Growth, $180/month for Scale, and $250/month for Full Suite, per location, on annual contracts."],
      ["Does Marqii auto-reply to reviews on the entry review plan?", "Growth includes review response. Scale adds AI-suggested replies that require approval. Full Suite adds 100 automated third-party review responses per location per month."],
      ["When is RepAnchor the better fit?", "When the job is Google review replies for an independent restaurant, without paying for a listings suite or signing an annual contract."]
    ]
  },
  owner: {
    slug: "owner",
    name: "Owner.com",
    title: "RepAnchor vs Owner.com for restaurant Google reviews",
    description: "Compare RepAnchor and Owner.com. Owner.com is $249/month + 5% per order or $499/month flat. RepAnchor is $40/month Google review reply software and works alongside Owner.com.",
    h1: "RepAnchor vs Owner.com",
    lead: "Owner.com is an online ordering and restaurant marketing platform. RepAnchor answers Google reviews and works alongside Owner.com.",
    competitorPrice: "Official pricing is $249/month + 5% per order, or $499/month flat, billed month-to-month.",
    competitorFit: "Built to run a restaurant website, online ordering, and review generation after orders. It does not include AI review reply drafting.",
    rows: [
      ["Price", "$40/month or $455/year", "$249/month + 5% per order, or $499/month flat"],
      ["Contract", "Cancel anytime", "Month-to-month"],
      ["Main job", "Google review replies, alerts, digest, rating badge", "Website, online ordering, and review generation after orders"],
      ["AI review replies", "Auto-posts 4–5★. Two drafts + one-tap approval for 1–3★.", "Does not include AI review reply drafting"],
      ["Works together", "Yes. RepAnchor sits beside Owner.com.", "Ordering and marketing platform"],
      ["Free trial", "7-day free trial", "See Owner.com for current offers"],
      ["POS", "Works with any POS", "Restaurant ordering platform"]
    ],
    faqs: [
      ["How much does Owner.com cost?", "Owner.com publishes $249/month plus 5% per order, or $499/month flat, on month-to-month billing."],
      ["Does Owner.com draft Google review replies?", "Owner.com focuses on generating reviews after online orders and does not include AI review reply drafting. RepAnchor handles the replies."],
      ["Can I use RepAnchor with Owner.com?", "Yes. RepAnchor works alongside Owner.com and any POS. It answers Google reviews; it does not replace ordering."]
    ]
  },
  toast: {
    slug: "toast",
    name: "Toast",
    title: "RepAnchor vs Toast for Google review replies",
    description: "Compare RepAnchor and Toast IQ Grow for Google review replies. Toast review replies require Toast IQ Grow, reported from $699/month, and Toast POS. RepAnchor is $40/month and works with any POS.",
    h1: "RepAnchor vs Toast",
    lead: "Toast is a restaurant POS. Google review replies in Toast require Toast IQ Grow. RepAnchor is Google review reply software that works with Toast or any other POS.",
    competitorPrice: "Google review replies require Toast IQ Grow, reported from $699/month, and Toast POS.",
    competitorFit: "Toast IQ Grow drafts Google review replies, then requires a manual Approve & send on every review. Toast currently lacks tone settings for those drafts.",
    rows: [
      ["Price", "$40/month or $455/year", "Toast IQ Grow reported from $699/month"],
      ["POS requirement", "Works with any POS, including Toast, Square, and Clover", "Toast POS only"],
      ["Google review replies", "Auto-posts 4–5★. Two drafts + one-tap approval for 1–3★.", "Drafts replies. Every review needs manual Approve & send"],
      ["Tone settings", "Tone, sign-off, and phrases to use or avoid", "Toast currently lacks tone settings"],
      ["Free trial", "7-day free trial", "Sold as part of Toast IQ Grow"],
      ["Setup", "About 5 minutes after connecting Google", "Requires Toast IQ Grow and a connected Google Business Profile"],
      ["Best for", "Restaurants that want Google replies handled without switching POS", "Restaurants already on Toast that want the full IQ Grow marketing package"]
    ],
    faqs: [
      ["Does Toast reply to Google reviews on the base POS?", "Google review replies require Toast IQ Grow, reported from $699/month, and Toast POS."],
      ["Does Toast auto-post review replies?", "Toast drafts replies but requires manual Approve & send on every review. It currently lacks tone settings."],
      ["Can a Toast restaurant use RepAnchor?", "Yes. RepAnchor works alongside Toast. You keep the POS and use RepAnchor for Google review replies."]
    ]
  }
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function faqHtml(faqs) {
  return faqs.map(([q, a]) => `    <div class="faq-item">
      <h3>${escapeHtml(q)}</h3>
      <p>${escapeHtml(a)}</p>
    </div>`).join("\n");
}

function chrome(title, description, canonicalPath, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="color-scheme" content="light">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="__ORIGIN__${canonicalPath}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="RepAnchor">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:image" content="__ORIGIN__/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="__ORIGIN__${canonicalPath}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="__ORIGIN__/og-image.png">
<!-- JSON_LD -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/marketing.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<div class="top-accent"></div>
<header class="container">
  <nav aria-label="Primary">
    <a class="brand-mark" href="/">
      <svg width="30" height="30" viewBox="0 0 34 34" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="17" cy="17" r="16" fill="#14213D"/>
        <circle cx="17" cy="9" r="2" fill="none" stroke="#E8A33D" stroke-width="1.6"/>
        <line x1="17" y1="11" x2="17" y2="20" stroke="#E8A33D" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="13" y1="14.5" x2="21" y2="14.5" stroke="#E8A33D" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M9.5,18 Q9.5,23 14,24" fill="none" stroke="#E8A33D" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M24.5,18 Q24.5,23 20,24" fill="none" stroke="#E8A33D" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
      <span>RepAnchor</span>
    </a>
    <div class="nav-links">
      <a href="/audit" class="login">Free audit</a>
      <a href="/compare" class="login">Compare</a>
      <a href="/login.html" class="login">Log in</a>
      <a href="/signup.html" class="btn" data-trial-cta>Start free trial</a>
    </div>
  </nav>
</header>
<main id="main" class="container marketing-main">
${body}
</main>
<footer class="site-footer-extended">
  <div class="footer-extended-inner">
    <div class="footer-col">
      <p class="footer-col-title">Product</p>
      <a href="/audit">Free Google review audit</a>
      <a href="/#pricing">Pricing</a>
      <a href="/compare">Compare</a>
      <a href="/signup.html">Sign up</a>
    </div>
    <div class="footer-col">
      <p class="footer-col-title">Company</p>
      <a href="/referrals">Referrals</a>
      <a href="/partners">Partners</a>
      <a href="/about.html">About</a>
      <a href="/contact.html">Contact</a>
    </div>
    <div class="footer-col">
      <p class="footer-col-title">Legal</p>
      <a href="/terms.html">Terms</a>
      <a href="/privacy.html">Privacy</a>
      <a href="/refunds.html">Refunds</a>
    </div>
  </div>
  <div class="footer-extended-bottom">&copy; 2026 RepAnchor</div>
</footer>
<script src="/marketing.js" defer></script>
<script src="/cookie-consent.js"></script>
<script src="/support-chat.js" defer></script>
</body>
</html>`;
}

export function renderCompareHub() {
  const cards = COMPARE_SLUGS.map((slug) => {
    const page = COMPARE_PAGES[slug];
    return `      <a class="compare-card" href="/compare/${page.slug}">
        <h2>RepAnchor vs ${escapeHtml(page.name)}</h2>
        <p>${escapeHtml(page.lead)}</p>
      </a>`;
  }).join("\n");

  const body = `  <p class="section-label">Compare</p>
  <h1>How RepAnchor compares for restaurant Google reviews</h1>
  <p class="lead">RepAnchor is $40/month or $455/year, with a 7-day free trial, about 5-minute setup, and cancel anytime. It auto-posts 4–5★ replies, holds 2 drafts for one-tap approval on 1–3★ reviews, stays Google-only, and works with any POS.</p>
  <div class="compare-grid">
${cards}
  </div>
  <p class="fine-print">${escapeHtml(SHARED_NOTE)}</p>
  <section class="faq">
    <h2>Common questions</h2>
    <div class="faq-item">
      <h3>What does RepAnchor cost?</h3>
      <p>RepAnchor is $40 per month or $455 per year. After a restaurant can sign up, there is a 7-day free trial, and the subscription can be canceled anytime.</p>
    </div>
    <div class="faq-item">
      <h3>Does RepAnchor work with my POS?</h3>
      <p>Yes. RepAnchor connects to Google, so it works alongside Toast, Square, Clover, Owner.com, and other restaurant tools.</p>
    </div>
  </section>
  <p class="cta-row"><a class="btn" href="/audit">Run a free Google review audit</a> <a class="btn secondary" href="/signup.html" data-trial-cta>Start free trial</a></p>`;

  return chrome(
    "Compare RepAnchor with Podium, Birdeye, Marqii, Owner.com, and Toast",
    "See how RepAnchor compares with Podium, Birdeye, Marqii, Owner.com, and Toast for restaurant Google review replies.",
    "/compare",
    body
  );
}

export function renderComparePage(slug) {
  const page = COMPARE_PAGES[slug];
  if (!page) return null;
  const rows = page.rows.map((row) => `        <tr><th scope="row">${escapeHtml(row[0])}</th><td>${escapeHtml(row[1])}</td><td data-competitor="${escapeHtml(page.name)}">${escapeHtml(row[2])}</td></tr>`).join("\n");
  const body = `  <p class="section-label">Compare</p>
  <h1>${escapeHtml(page.h1)}</h1>
  <p class="lead">${escapeHtml(page.lead)}</p>
  <div class="price-callout">
    <div>
      <p class="section-label">RepAnchor</p>
      <p>$40/month or $455/year. 7-day free trial. About 5-minute setup. Cancel anytime.</p>
    </div>
    <div>
      <p class="section-label">${escapeHtml(page.name)}</p>
      <p>${escapeHtml(page.competitorPrice)}</p>
    </div>
  </div>
  <div class="table-wrap">
    <table class="compare-table">
      <thead><tr><th>Topic</th><th>RepAnchor</th><th>${escapeHtml(page.name)}</th></tr></thead>
      <tbody>
${rows}
      </tbody>
    </table>
  </div>
  <p>${escapeHtml(page.competitorFit)}</p>
  <p class="fine-print">${escapeHtml(SHARED_NOTE)}</p>
  <section class="faq">
    <h2>Common questions</h2>
${faqHtml(page.faqs)}
  </section>
  <p class="cta-row"><a class="btn" href="/audit">Run a free Google review audit</a> <a class="btn secondary" href="/signup.html" data-trial-cta>Start free trial</a></p>
  <p class="fine-print"><a href="/compare">See all comparisons</a></p>`;

  return chrome(page.title, page.description, `/compare/${page.slug}`, body);
}

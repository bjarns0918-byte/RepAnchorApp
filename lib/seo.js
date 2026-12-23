const DEFAULT_SITE_URL = "https://reputation-pulse-test-1.onrender.com";

export const CONTENT_PAGES = {
  "compare-podium-birdeye": {
    path: "/compare/podium-birdeye-alternative-for-restaurants",
    file: "content/compare-podium-birdeye.html",
    kind: "webpage",
    title: "Podium and Birdeye Alternative for Restaurants",
    description: "RepAnchor is a self-serve Google review reply tool for independent restaurants: $40/month or $455/year, about 5-minute setup, no sales call.",
    breadcrumbName: "Podium and Birdeye alternative for restaurants"
  },
  "guide-negative-reviews": {
    path: "/guides/how-to-respond-to-negative-google-reviews-restaurants",
    file: "content/guide-negative-reviews.html",
    kind: "article",
    title: "How to Respond to Negative Google Reviews for Restaurants",
    description: "A calm 4-step framework and copy-paste replies for 1-star restaurant Google reviews, including slow service, cold food, and delivery issues.",
    breadcrumbName: "How to respond to negative Google reviews",
    datePublished: "2026-12-23",
    dateModified: "2026-12-23"
  }
};

export const PUBLIC_SITEMAP_PATHS = [
  "/",
  "/compare/podium-birdeye-alternative-for-restaurants",
  "/guides/how-to-respond-to-negative-google-reviews-restaurants",
  "/about.html",
  "/contact.html",
  "/support.html",
  "/changelog.html",
  "/status.html",
  "/signup.html",
  "/privacy.html",
  "/terms.html",
  "/refunds.html"
];

export const PUBLIC_PAGE_NAMES = [
  "signup",
  "login",
  "about",
  "contact",
  "support",
  "privacy",
  "terms",
  "refunds",
  "changelog",
  "status"
];

const NOINDEX_EXACT_PATHS = new Set([
  "/demo",
  "/index.html",
  "/settings.html",
  "/report.html",
  "/recap.html",
  "/get-reviews.html",
  "/badge-widget.html",
  "/admin-overview.html",
  "/admin-chats.html",
  "/admin-customer.html",
  "/google-pending",
  "/google-pending.html",
  "/forgot-password.html",
  "/reset-password.html",
  "/404.html",
  "/500.html"
]);

const CRAWLER_USER_AGENTS = [
  "*",
  "Googlebot",
  "Bingbot",
  "OAI-SearchBot",
  "GPTBot",
  "ChatGPT-User",
  "PerplexityBot",
  "ClaudeBot",
  "anthropic-ai",
  "Google-Extended",
  "Applebot",
  "Applebot-Extended"
];

const DISALLOWED_PATHS = [
  "/demo",
  "/index.html",
  "/settings.html",
  "/report.html",
  "/recap.html",
  "/get-reviews.html",
  "/badge-widget.html",
  "/admin-overview.html",
  "/admin-chats.html",
  "/admin-customer.html",
  "/google-pending",
  "/forgot-password.html",
  "/reset-password.html",
  "/api/"
];

function stripTrailingSlash(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

export function getSiteUrl(req) {
  const configured = [process.env.SITE_URL, process.env.CANONICAL_URL, process.env.BASE_URL]
    .map(stripTrailingSlash)
    .find(Boolean);
  if (configured) return configured;
  if (req) {
    const host = req.get("host");
    if (host) return `${req.protocol}://${host}`.replace(/\/+$/, "");
  }
  return DEFAULT_SITE_URL;
}

export function canonicalPathForPage(name) {
  if (!name || name === "landing") return "/";
  if (name === "google-pending") return "/google-pending";
  if (CONTENT_PAGES[name]) return CONTENT_PAGES[name].path;
  return `/${name}.html`;
}

export function shouldNoIndex(req) {
  const path = req.path || "";
  if (path.startsWith("/api/") || path.startsWith("/r/") || path.startsWith("/auth/") || path.startsWith("/webhook/") || path === "/demo" || path.startsWith("/demo/")) {
    return true;
  }
  if (NOINDEX_EXACT_PATHS.has(path)) return true;
  if (path === "/" && req.session && req.session.businessId) return true;
  return false;
}

export function applySecurityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (shouldNoIndex(req)) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
  next();
}

export function robotsTxt(siteUrl) {
  const blocks = CRAWLER_USER_AGENTS.map((agent) => {
    const lines = [`User-agent: ${agent}`, "Allow: /"];
    for (const path of DISALLOWED_PATHS) lines.push(`Disallow: ${path}`);
    return lines.join("\n");
  });
  return `${blocks.join("\n\n")}\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
}

export function sitemapXml(siteUrl) {
  const urls = PUBLIC_SITEMAP_PATHS.map((pagePath) => {
    const loc = pagePath === "/" ? `${siteUrl}/` : `${siteUrl}${pagePath}`;
    const priority = pagePath === "/"
      ? "1.0"
      : pagePath === "/signup.html"
        ? "0.8"
        : pagePath.startsWith("/compare/") || pagePath.startsWith("/guides/")
          ? "0.7"
          : "0.6";
    return `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <changefreq>weekly</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function llmsTxt(siteUrl, waitlistMode) {
  const access = waitlistMode
    ? "RepAnchor is currently in waitlist mode. Restaurants can join the waitlist with a business name and email. Joining is free and nothing is charged. When a spot opens, the restaurant gets a 7-day free trial."
    : "New restaurants can start a 7-day free trial. No credit card is charged until the trial ends. Cancel anytime.";
  return `# RepAnchor

> Google review reply automation software for independent and local restaurants.

RepAnchor connects to a restaurant's Google Business Profile, drafts and posts replies to Google reviews, and sends a monthly digest of what customers are saying. It is built for independent and local restaurants, including single-location and multi-location restaurants.

## Who it is for

- Independent and local restaurants
- Single-location and multi-location restaurant operators
- Owners who want Google reviews answered without writing every reply by hand

## Core features

- Automatic replies for 4 and 5-star Google reviews
- Drafted replies for 1 to 3-star reviews that wait for owner approval
- Instant email alerts for urgent low-star reviews
- Rating trend tracking
- Monthly digest split into what is working and what needs attention
- Embeddable live rating badge for the restaurant's own website
- Setup in about 5 minutes after connecting Google

## Pricing

- Monthly: $40 per month
- Annual: $455 per year
- 7-day free trial after a restaurant is able to sign up
- Cancel anytime from account settings
- Full refund available within 24 hours of a charge

## Current access

${access}

## Public pages

- [Home](${siteUrl}/): product overview, pricing, and FAQ
- [Podium and Birdeye alternative for restaurants](${siteUrl}/compare/podium-birdeye-alternative-for-restaurants): factual comparison of RepAnchor with enterprise review suites
- [How to respond to negative Google reviews](${siteUrl}/guides/how-to-respond-to-negative-google-reviews-restaurants): calm reply framework and restaurant examples
- [About](${siteUrl}/about.html): why RepAnchor exists
- [Support](${siteUrl}/support.html): product FAQ
- [Contact](${siteUrl}/contact.html): contact the team
- [Sign up or waitlist](${siteUrl}/signup.html): start a trial or join the waitlist
- [Changelog](${siteUrl}/changelog.html): product updates
- [Status](${siteUrl}/status.html): system status
- [Privacy](${siteUrl}/privacy.html): privacy policy
- [Terms](${siteUrl}/terms.html): terms of service
- [Refunds](${siteUrl}/refunds.html): refund and cancellation policy

## Contact

- Email: repanchorapp@gmail.com
- Website: ${siteUrl}/
`;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function decodeHtml(value) {
  return String(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&middot;/g, "·")
    .replace(/&mdash;/g, "—")
    .replace(/&ldquo;/g, "“")
    .replace(/&rdquo;/g, "”")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractFaqItems(html) {
  const items = [];
  const pattern = /<div class="faq-item">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g;
  let match;
  while ((match = pattern.exec(html))) {
    items.push({
      question: decodeHtml(match[1]),
      answer: decodeHtml(match[2])
    });
  }
  return items;
}

export function buildLandingJsonLd(siteUrl, faqItems) {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: "RepAnchor",
        url: `${siteUrl}/`,
        logo: `${siteUrl}/favicon.png`,
        email: "repanchorapp@gmail.com",
        description: "Google review reply automation software for independent and local restaurants."
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: "RepAnchor",
        url: `${siteUrl}/`,
        publisher: { "@id": `${siteUrl}/#organization` },
        description: "Google review reply software for restaurants."
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${siteUrl}/#software`,
        name: "RepAnchor",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        url: `${siteUrl}/`,
        image: `${siteUrl}/og-image.png`,
        description: "RepAnchor automatically drafts and posts Google review replies for independent and local restaurants.",
        audience: {
          "@type": "BusinessAudience",
          audienceType: "Independent and local restaurants"
        },
        offers: [
          {
            "@type": "Offer",
            name: "Monthly",
            price: "40.00",
            priceCurrency: "USD",
            url: `${siteUrl}/#pricing`,
            availability: "https://schema.org/OnlineOnly"
          },
          {
            "@type": "Offer",
            name: "Annual",
            price: "455.00",
            priceCurrency: "USD",
            url: `${siteUrl}/#pricing`,
            availability: "https://schema.org/OnlineOnly"
          }
        ],
        publisher: { "@id": `${siteUrl}/#organization` }
      },
      {
        "@type": "FAQPage",
        "@id": `${siteUrl}/#faq`,
        url: `${siteUrl}/`,
        mainEntity: faqItems.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer
          }
        }))
      }
    ]
  };
  return JSON.stringify(graph).replace(/</g, "\\u003c");
}

export function applyWaitlistLandingCopy(html) {
  return html
    .replace(
      "Try it free for 7 days—no charge until day 8, and you can cancel in two clicks.",
      "We're onboarding restaurants in small batches so every account gets personal setup help. Join the waitlist and we'll email you when your spot opens."
    )
    .replace(
      "Start a 7-day free trial, then connect Google once. Setup takes about 5 minutes.",
      "Join the waitlist with your restaurant name and email. We'll email you when a spot is ready. Setup then takes about 5 minutes."
    )
    .replace(
      '<span data-trial-copy>Connects to Google in 5 minutes. Cancel in 2 clicks.</span><span data-waitlist-copy hidden>Free to join the waitlist. We\'ll email you when your spot is ready.</span>',
      '<span data-trial-copy hidden>Connects to Google in 5 minutes. Cancel in 2 clicks.</span><span data-waitlist-copy>Free to join the waitlist. We\'ll email you when your spot is ready.</span>'
    )
    .replace(
      '<span data-trial-copy>Don\'t love it after your 7-day free trial? Cancel in two clicks, no questions asked.</span><span data-waitlist-copy hidden>Joining the waitlist is free. We\'ll email you when your spot is ready. Nothing is charged until you start.</span>',
      '<span data-trial-copy hidden>Don\'t love it after your 7-day free trial? Cancel in two clicks, no questions asked.</span><span data-waitlist-copy>Joining the waitlist is free. We\'ll email you when your spot is ready. Nothing is charged until you start.</span>'
    )
    .replace(
      "<h3>What does the 7-day free trial include?</h3>\n      <p>Everything—auto-replies, drafts for tough reviews, alerts when a low-star review lands, and your monthly recap. No stripped-down tier, no sales call, and no charge if you cancel before day 7.</p>",
      "<h3>How does the waitlist work?</h3>\n      <p>Join the waitlist with your restaurant name and email. We're opening RepAnchor to restaurants in small groups and will email you when your spot is ready. Joining is free and nothing is charged.</p>"
    )
    .replace(
      "<h3>What happens after the free trial?</h3>\n      <p>You're charged automatically at the end of 7 days, based on the plan you chose. You can cancel before then and you won't be charged at all.</p>",
      "<h3>What happens when my spot opens?</h3>\n      <p>We'll email you when it's your turn. You can then start a 7-day free trial of RepAnchor. After the trial, the plan you choose is $40/month or $455/year, and you can cancel anytime.</p>"
    )
    .replaceAll("Start your 7-day free trial", "Join the waitlist")
    .replaceAll("Start 7-day free trial", "Join the waitlist")
    .replaceAll("Start your free 7-day trial", "Join the waitlist")
    .replaceAll("Start free trial", "Join the waitlist");
}

export function applyWaitlistContentCopy(html) {
  return html
    .replaceAll("Start your 7-day free trial", "Join the waitlist")
    .replaceAll("Start free trial", "Join the waitlist")
    .replace(
      "Try it free for 7 days—no charge until day 8, and you can cancel in two clicks.",
      "We're onboarding restaurants in small batches so every account gets personal setup help. Join the waitlist and we'll email you when your spot opens."
    )
    .replace(
      '<span data-trial-copy>Start a 7-day free trial. No charge until day 8, and you can cancel anytime.</span><span data-waitlist-copy hidden>Join the waitlist for free. We\'ll email you when your spot is ready.</span>',
      '<span data-trial-copy hidden>Start a 7-day free trial. No charge until day 8, and you can cancel anytime.</span><span data-waitlist-copy>Join the waitlist for free. We\'ll email you when your spot is ready.</span>'
    )
    .replace(
      "<h3>How do I start using RepAnchor?</h3>\n      <p>Start a 7-day free trial, then connect your Google Business Profile. Setup takes about 5 minutes. After the trial, RepAnchor is $40 per month or $455 per year.</p>",
      "<h3>How does the waitlist work?</h3>\n      <p>Join the waitlist with your restaurant name and email. Joining is free and nothing is charged. When your spot opens, you can start a 7-day free trial. After that, RepAnchor is $40 per month or $455 per year.</p>"
    );
}

export function buildContentJsonLd(siteUrl, page, faqItems) {
  const canonicalUrl = `${siteUrl}${page.path}`;
  const pageNode = page.kind === "article"
    ? {
        "@type": "Article",
        "@id": `${canonicalUrl}#article`,
        headline: page.title,
        description: page.description,
        datePublished: page.datePublished,
        dateModified: page.dateModified,
        inLanguage: "en-US",
        mainEntityOfPage: canonicalUrl,
        image: `${siteUrl}/og-image.png`,
        author: { "@id": `${siteUrl}/#organization` },
        publisher: { "@id": `${siteUrl}/#organization` }
      }
    : {
        "@type": "WebPage",
        "@id": canonicalUrl,
        url: canonicalUrl,
        name: page.title,
        description: page.description,
        isPartOf: { "@id": `${siteUrl}/#website` },
        publisher: { "@id": `${siteUrl}/#organization` }
      };

  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: "RepAnchor",
        url: `${siteUrl}/`,
        logo: `${siteUrl}/favicon.png`,
        email: "repanchorapp@gmail.com"
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: "RepAnchor",
        url: `${siteUrl}/`,
        publisher: { "@id": `${siteUrl}/#organization` }
      },
      pageNode,
      {
        "@type": "BreadcrumbList",
        "@id": `${canonicalUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: `${siteUrl}/`
          },
          {
            "@type": "ListItem",
            position: 2,
            name: page.breadcrumbName,
            item: canonicalUrl
          }
        ]
      },
      {
        "@type": "FAQPage",
        "@id": `${canonicalUrl}#faq`,
        url: canonicalUrl,
        mainEntity: faqItems.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer
          }
        }))
      }
    ]
  };
  return JSON.stringify(graph).replace(/</g, "\\u003c");
}

export function applyWaitlistSignupCopy(html) {
  return html
    .replace("<title>Sign up — RepAnchor</title>", "<title>Join the waitlist — RepAnchor</title>")
    .replace(
      '<meta name="description" content="Start your free 7-day trial of RepAnchor - automatic Google review replies for restaurants.">',
      '<meta name="description" content="Join the RepAnchor waitlist for Google review reply software for restaurants. Joining is free and nothing is charged.">'
    )
    .replace('<meta property="og:title" content="Start your free trial — RepAnchor">', '<meta property="og:title" content="Join the waitlist — RepAnchor">')
    .replace(
      '<meta property="og:description" content="Google review reply software for restaurants. Auto-post 4-5 star replies, draft tougher reviews for approval, and send a monthly digest.">',
      '<meta property="og:description" content="Join the RepAnchor waitlist. Google review reply software for restaurants, opening in small groups.">'
    )
    .replace('<meta name="twitter:title" content="Start your free trial — RepAnchor">', '<meta name="twitter:title" content="Join the waitlist — RepAnchor">')
    .replace(
      '<meta name="twitter:description" content="Google review reply software for restaurants. Auto-post 4-5 star replies, draft tougher reviews for approval, and send a monthly digest.">',
      '<meta name="twitter:description" content="Join the RepAnchor waitlist. Google review reply software for restaurants, opening in small groups.">'
    )
    .replace('<h2 id="formTitle">Create your account</h2>', '<h2 id="formTitle">Join the waitlist</h2>')
    .replace(
      '<p class="sub" id="formSub">Start your 7-day free trial. No charge today. Cancel anytime.</p>',
      '<p class="sub" id="formSub">We\'re opening RepAnchor to restaurants in small groups. Leave your email and we\'ll let you know when your spot is ready.</p>'
    )
    .replace('<div class="plan-options" id="planOptions" role="radiogroup" aria-label="Billing plan">', '<div class="plan-options" id="planOptions" role="radiogroup" aria-label="Billing plan" style="display:none;">')
    .replace('<div id="passwordBlock">', '<div id="passwordBlock" style="display:none;">')
    .replace(
      '<input type="password" id="password" placeholder="At least 8 characters" minlength="8" required autocomplete="new-password">',
      '<input type="password" id="password" placeholder="At least 8 characters" minlength="8" disabled autocomplete="new-password">'
    )
    .replace(
      '<div id="stripeNote" style="display:flex; align-items:center; justify-content:center; gap:6px; margin-bottom:12px; font-size:12px; color:var(--muted);">',
      '<div id="stripeNote" style="display:none; align-items:center; justify-content:center; gap:6px; margin-bottom:12px; font-size:12px; color:var(--muted);">'
    )
    .replace('<button type="submit" id="submitBtn">Start your 7-day free trial</button>', '<button type="submit" id="submitBtn">Join the waitlist</button>')
    .replace(
      '<p class="pitch-foot" id="pitchFoot">No card is charged for 7 days. Cancel anytime, and a full refund is automatic within 24 hours of any payment.</p>',
      '<p class="pitch-foot" id="pitchFoot">Joining is free and nothing is charged. When your spot opens, you get a 7-day free trial, and you can cancel anytime.</p>'
    )
    .replace('<div class="next-steps" id="nextSteps">', '<div class="next-steps" id="nextSteps" hidden>');
}

export function injectCanonical(html, canonicalUrl) {
  const tag = `<link rel="canonical" href="${canonicalUrl}">`;
  if (/<link\s+rel=["']canonical["'][^>]*>/i.test(html)) {
    return html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, tag);
  }
  return html.replace("</head>", `${tag}\n</head>`);
}

export function injectJsonLd(html, jsonLd) {
  const script = `<script type="application/ld+json">${jsonLd}</script>`;
  if (html.includes("<!-- JSON_LD -->")) return html.replace("<!-- JSON_LD -->", script);
  return html.replace("</head>", `${script}\n</head>`);
}

export function renderPublicHtml(html, { siteUrl, pageName, waitlistMode }) {
  let output = html.split("__ORIGIN__").join(siteUrl);
  const contentPage = CONTENT_PAGES[pageName];
  if (pageName === "landing" && waitlistMode) output = applyWaitlistLandingCopy(output);
  if (pageName === "signup" && waitlistMode) output = applyWaitlistSignupCopy(output);
  if (contentPage && waitlistMode) output = applyWaitlistContentCopy(output);
  const canonicalUrl = pageName === "landing" ? `${siteUrl}/` : `${siteUrl}${canonicalPathForPage(pageName)}`;
  output = injectCanonical(output, canonicalUrl);
  if (pageName === "landing") {
    output = injectJsonLd(output, buildLandingJsonLd(siteUrl, extractFaqItems(output)));
  }
  if (contentPage) {
    output = injectJsonLd(output, buildContentJsonLd(siteUrl, contentPage, extractFaqItems(output)));
  }
  return output;
}

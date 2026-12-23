/* Demo mode: runs only on /demo. The real dashboard page is shown with made-up data for a fictional restaurant.
   Every /api call is answered here in the browser, so nothing touches a real account. */
(function () {
  // Demo pages: /demo (dashboard) plus /demo/settings, /demo/get-reviews, /demo/report and /demo/recap.
  var DEMO_PAGES = { '/demo/settings': 1, '/demo/get-reviews': 1, '/demo/report': 1, '/demo/recap': 1 };
  var here = location.pathname.replace(/\/+$/, '') || '/';
  var isDemoDashboard = here === '/demo';
  if (!isDemoDashboard && !DEMO_PAGES[here]) return;

  var DAY = 864e5, now = Date.now();
  function ago(d) { return new Date(now - d * DAY).toISOString(); }

  var reviews = [
    { reviewId: 'd1', reviewer: 'Jordan M.', starRating: 'FIVE', comment: 'Amazing food, in and out fast, best pizza in town.', createTime: ago(0.3), status: 'posted', postedReply: "Thanks, Jordan! Glad the kitchen got that pie out fast for you—see you next time.", postedAt: ago(0.25), postedBy: 'auto' },
    { reviewId: 'd2', reviewer: 'Alex R.', starRating: 'TWO', comment: 'Waited 40 minutes and nobody told me why. Pizza was fine once it came.', createTime: ago(0.8), status: 'pending_approval', draftReplies: [
      "Really sorry about that wait, Alex—and even more sorry nobody kept you in the loop. You shouldn't be left guessing for 40 minutes. If you're open to it, email me directly so I can follow up with you.",
      "Thanks for letting us know, Alex. A 40-minute wait without a heads-up isn't okay, and we're tightening up how we communicate on busy nights. Please reach out to me directly—I'd like to hear what happened and make it right." ] },
    { reviewId: 'd3', reviewer: 'Priya K.', starRating: 'FIVE', comment: 'Best pizza I\'ve had in years, the crust is perfect. Maria at the counter was lovely.', createTime: ago(1.5), status: 'posted', postedReply: "Appreciate that, Priya! Maria's going to love seeing this—and our dough team will too.", postedAt: ago(1.4), postedBy: 'auto' },
    { reviewId: 'd4', reviewer: 'Sam P.', starRating: 'FIVE', comment: 'Server mentioned the allergy menu without us asking. Felt really looked after.', createTime: ago(2.2), status: 'pending_approval', heldReason: 'sensitive', draftReplies: [
      "Thanks so much, Sam—I'm really glad our server caught that right away. Everyone at the table should be able to relax and enjoy their meal.",
      "Really appreciate you sharing this, Sam. We train the whole floor to stay on top of allergies, so hearing you felt taken care of means a lot." ] },
    { reviewId: 'd5', reviewer: 'Dana L.', starRating: 'FOUR', comment: 'Great garlic knots. Parking is a pain but worth it.', createTime: ago(3.1), status: 'posted', postedReply: "Thanks, Dana! Glad the garlic knots made the parking hunt worth it—we know the lot fills up fast. See you next time!", postedAt: ago(3), postedBy: 'auto' },
    { reviewId: 'd6', reviewer: 'Chris T.', starRating: 'FIVE', comment: 'Family-friendly and the kids loved the margherita.', createTime: ago(4.4), status: 'posted', postedReply: "Can't beat a kid-approved margherita! Thanks for bringing the family in, Chris. We'll have a table ready next time.", postedAt: ago(4.3), postedBy: 'auto' },
    { reviewId: 'd7', reviewer: 'Morgan B.', starRating: 'THREE', comment: 'Food was good but the dining room was loud and a little crowded.', createTime: ago(5.6), status: 'pending_approval', draftReplies: [
      "Thanks for the honest note, Morgan. Glad you enjoyed the food—our dining room definitely gets lively on peak nights. If you come back on a weeknight or ask for a corner booth, it's a lot quieter.",
      "Appreciate you coming in, Morgan. We're glad the food was good, and fair point on the noise—weekends get packed in here. We're looking at our table spacing and hope to give you a more relaxed visit next time." ] },
    { reviewId: 'd8', reviewer: 'Lee H.', starRating: 'FIVE', comment: 'Friendly staff, quick delivery, still hot when it arrived.', createTime: ago(6.8), status: 'posted', postedReply: "Thanks, Lee! Nothing beats pizza showing up actually hot—glad our driver got it to you fast.", postedAt: ago(6.7), postedBy: 'auto' }
  ];

  // Extra sample reviews so this month's list, star breakdown, and "27 reviews" hero all match.
  var extra = [
    ['Nina S.', 'FIVE', 'The pepperoni was crisp and the crust had a great chew.', 7.4],
    ['Omar F.', 'FIVE', 'Ordered for the office and everything arrived hot.', 8.1],
    ['Helen W.', 'FOUR', 'Tasty pies, though the dining room was a little warm.', 8.8],
    ['Luis G.', 'FIVE', 'Maria remembered our usual order. Felt like regulars.', 9.5],
    ['Kate B.', 'FIVE', 'Best garlic knots on this side of town.', 10.2],
    ['Jonah P.', 'THREE', 'Pizza was good, but we waited longer than the quote.', 11.0],
    ['Rita C.', 'FIVE', 'Quick lunch, friendly counter, and a perfect margherita.', 12.3],
    ['Evan D.', 'FIVE', 'The crust is the reason we keep coming back.', 13.1],
    ['Sofia M.', 'FOUR', 'Loved the salad, pizza was a little salty tonight.', 14.0],
    ['Ben A.', 'FIVE', 'Kids ate every slice. Easy weeknight dinner.', 15.2],
    ['Tara N.', 'FIVE', 'Delivery driver was kind and the food was still steaming.', 16.4],
    ['Will H.', 'FIVE', 'Great neighborhood spot. We will be back this weekend.', 17.6],
    ['Ivy R.', 'FOUR', 'Good pizza, parking took a few extra minutes.', 18.8],
    ['Noah K.', 'FIVE', 'The staff checked on our table without hovering.', 20.1],
    ['Amelia J.', 'FIVE', 'Fresh basil, blistered crust, really well done.', 21.5],
    ['Paul V.', 'FIVE', 'Called ahead and it was ready right on time.', 22.7],
    ['Gina L.', 'FIVE', 'Warm welcome and a pie that tasted homemade.', 24.0],
    ['Theo C.', 'FIVE', 'Consistently good. This is our Friday place.', 25.4],
    ['Maya E.', 'FIVE', 'Thank you for the extra napkins and a smile.', 27.2]
  ];
  var extraReplies = {
    'Nina S.': "Thanks, Nina! Glad the pepperoni had that crisp edge and the crust still had some chew.",
    'Omar F.': "Appreciate the office order, Omar. We'll keep packing everything so it lands hot.",
    'Helen W.': "Thanks for the note, Helen. Glad the pies hit the spot, and we'll keep an eye on the dining room temperature.",
    'Luis G.': "That means a lot, Luis. Maria loves when regulars walk in and she already knows the order.",
    'Kate B.': "Kate, the garlic knots thank you. We'll keep the garlic butter generous.",
    'Rita C.': "Thanks, Rita! A quick lunch with a proper margherita is exactly the visit we hope for.",
    'Evan D.': "Evan, the crust crew will be glad to hear that. It's the part we fuss over most.",
    'Sofia M.': "Thanks for saying so, Sofia. Glad the salad worked, and we'll watch the salt on the next pie.",
    'Ben A.': "Love hearing that, Ben. A clean-plate weeknight dinner is a win for us too.",
    'Tara N.': "Thanks, Tara! Glad the driver got it to you still steaming.",
    'Will H.': "Will, you're welcome anytime. We'll have a pie ready if you swing by this weekend.",
    'Ivy R.': "Thanks, Ivy. Sorry parking took a few extra minutes—glad the pizza still made it worth the stop.",
    'Noah K.': "Appreciate that, Noah. We try to check in without hovering, so this note helps.",
    'Amelia J.': "Amelia, fresh basil and a blistered crust is the goal every night. Thank you.",
    'Paul V.': "Thanks for calling ahead, Paul. Glad it was ready right when you walked in.",
    'Gina L.': "Gina, a warm welcome and a homemade-tasting pie is exactly what we're after.",
    'Theo C.': "Theo, Friday wouldn't be the same without you. Thanks for making us your regular spot.",
    'Maya E.': "Maya, thank you for noticing the little things. Extra napkins and a smile are always on the house."
  };
  extra.forEach(function (row, i) {
    var first = row[0].split(' ')[0];
    var pendingJonah = row[0] === 'Jonah P.';
    reviews.push({
      reviewId: 'd' + (9 + i),
      reviewer: row[0],
      starRating: row[1],
      comment: row[2],
      createTime: ago(row[3]),
      status: pendingJonah ? 'pending_approval' : 'posted',
      draftReplies: pendingJonah ? [
        "Thanks for the honest note, Jonah. Glad the pizza was good, and sorry the wait ran past the quote. We're tightening how we time orders on busy nights.",
        "Appreciate you telling us, Jonah. A longer wait than promised isn't the visit we want. If you come back, ask for me and I'll make sure your order is tracked closely."
      ] : undefined,
      postedReply: pendingJonah ? undefined : (extraReplies[row[0]] || ('Thanks, ' + first + '! Glad you stopped in.')),
      postedAt: pendingJonah ? undefined : ago(row[3] - 0.05),
      postedBy: pendingJonah ? undefined : 'auto'
    });
  });

  var history = [
    { label: 'May', avgRating: 4.2, reviewCount: 18 }, { label: 'Jun', avgRating: 4.3, reviewCount: 21 },
    { label: 'Jul', avgRating: 4.3, reviewCount: 22 }, { label: 'Aug', avgRating: 4.4, reviewCount: 25 },
    { label: 'Sep', avgRating: 4.5, reviewCount: 24 }, { label: 'Oct', avgRating: 4.6, reviewCount: 27 }
  ];
  var themeHistory = [
    { themes: [ { theme: 'Fast service', sentiment: 'positive', mentions: 5 }, { theme: 'Crust quality', sentiment: 'positive', mentions: 4 }, { theme: 'Wait times', sentiment: 'negative', mentions: 4 }, { theme: 'Friendly staff', sentiment: 'positive', mentions: 3 } ] },
    { themes: [ { theme: 'Fast service', sentiment: 'positive', mentions: 7 }, { theme: 'Crust quality', sentiment: 'positive', mentions: 6 }, { theme: 'Wait times', sentiment: 'negative', mentions: 2 }, { theme: 'Friendly staff', sentiment: 'positive', mentions: 5 }, { theme: 'Parking', sentiment: 'negative', mentions: 2 } ] }
  ];
  var competitors = [
    { placeId: 'demo-a', name: 'Corner Oven Pizzeria', address: '412 Lake Street, Oak Park, IL', rating: 4.4, count: 312 },
    { placeId: 'demo-b', name: 'Marigold Hearth', address: '88 Madison Street, Forest Park, IL', rating: 4.1, count: 188 },
    { placeId: 'demo-c', name: 'North Avenue Pie Co.', address: '7312 North Avenue, River Forest, IL', rating: 4.7, count: 96 }
  ];
  var API = {
    '/api/me': { ok: true, id: 'demo', email: 'demo@example.com', businessName: "Demo Restaurant", isAdmin: false, isStaff: false, subscriptionStatus: 'active' },
    '/api/status': { googleConnected: true, locationId: 'demo', locationCount: 1, subscriptionStatus: 'active', isAdmin: false, businessName: "Demo Restaurant", lastSyncedAt: new Date(now - 6 * 60000).toISOString(), settingsReviewed: true },
    '/api/rating-history': { ok: true, history: history, themeHistory: themeHistory,
      latestMentions: { people: [ { name: 'Maria', sentiment: 'positive', mentions: 4 }, { name: 'Dev', sentiment: 'positive', mentions: 2 } ], dishes: [ { name: 'Margherita', sentiment: 'positive', mentions: 6 }, { name: 'Garlic knots', sentiment: 'positive', mentions: 4 } ] },
      latestDigest: { strengths: 'Guests keep praising the crust and how fast orders come out. Maria is named in four reviews, and the margherita is the most mentioned dish.', improvements: 'Waits on busy Friday nights came up twice, and two guests mentioned parking. A quick text update when a table is running late could turn those 2 and 3 star reviews around.' } },
    '/api/benchmark': { ok: true, configured: true, available: true, enough: true, area: 'River Forest, IL', yourRating: 4.6, comparison: { diff: 0.3, percentile: 78 }, stats: { avgRating: 4.3, medianReviewCount: 96, n: 24 } },
    '/api/reviews': null,
    // Settings (read-only preview)
    '/api/settings': { ok: true, businessName: 'Demo Restaurant', replyTone: 'warm and casual', phone: '', email: 'demo@example.com', notifyUrgentReviews: true, digestFrequency: 'monthly', replySignOff: 'The Demo Restaurant team', replyAlwaysUse: '', replyNeverUse: '', noCompensation: true, approvalMode: 'auto', benchmarkArea: 'River Forest, IL', reviewLinkOverride: '' },
    '/api/team': { ok: true, members: [] },
    '/api/2fa/status': { ok: true, enabled: false },
    '/api/refund-eligibility': { ok: true, eligible: false },
    '/api/locations': { ok: true, connected: true, locations: [ { locationId: 'demo', title: 'Demo Restaurant', selected: true } ] },
    // Your results
    '/api/report': { ok: true, generatedAt: new Date(now).toISOString(),
      mentions: { people: [ { name: 'Maria', sentiment: 'positive', mentions: 4 }, { name: 'Dev', sentiment: 'positive', mentions: 2 } ], dishes: [ { name: 'Margherita', sentiment: 'positive', mentions: 6 }, { name: 'Garlic knots', sentiment: 'positive', mentions: 4 } ] },
      report: { periodLabel: 'Last 30 days', businessName: 'Demo Restaurant', reviewsReceived: 27, repliesPosted: 23, autoReplies: 20, approvedReplies: 3, waitingForApproval: 4, minutesSaved: 69, hoursSavedText: '1.2 hours', avgRating: 4.6, ratingChange: 0.1,
        bestReviews: [
          { reviewer: 'Priya K.', comment: "Best pizza I've had in years, the crust is perfect. Maria at the counter was lovely." },
          { reviewer: 'Sam P.', comment: 'Server mentioned the allergy menu without us asking. Felt really looked after.' },
          { reviewer: 'Jordan M.', comment: 'Amazing food, in and out fast, best pizza in town.' } ],
        needsAttention: { lowStarReviews: 1, lowStarReplied: 0 } } },
    // Your recap
    '/api/recap': { ok: true, available: true, isFullYear: false, periodCount: 6, firstLabel: 'May', latestLabel: 'Oct', firstRating: 4.2, latestRating: 4.6, ratingChange: 0.4, bestLabel: 'Oct', bestRating: 4.6, totalReviews: 137 }
  };

  // Sample QR code for the demo review sign (a placeholder link, not a real business).
  var DEMO_QR = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 31 31\" shape-rendering=\"crispEdges\"><path fill=\"#ffffff\" d=\"M0 0h31v31H0z\"/><path stroke=\"#000000\" d=\"M1 1.5h7m1 0h4m1 0h3m3 0h2m1 0h7M1 2.5h1m5 0h1m1 0h2m1 0h3m2 0h2m4 0h1m5 0h1M1 3.5h1m1 0h3m1 0h1m3 0h1m1 0h1m3 0h1m2 0h2m1 0h1m1 0h3m1 0h1M1 4.5h1m1 0h3m1 0h1m1 0h1m2 0h2m1 0h2m1 0h1m4 0h1m1 0h3m1 0h1M1 5.5h1m1 0h3m1 0h1m3 0h2m2 0h1m1 0h2m1 0h1m2 0h1m1 0h3m1 0h1M1 6.5h1m5 0h1m3 0h1m2 0h1m1 0h2m2 0h1m2 0h1m5 0h1M1 7.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M9 8.5h1m3 0h1m2 0h6M1 9.5h1m1 0h2m1 0h3m3 0h3m1 0h6m1 0h1m2 0h1m1 0h2M4 10.5h1m1 0h1m2 0h2m3 0h3m1 0h4m1 0h3m3 0h1M2 11.5h1m2 0h1m1 0h1m1 0h1m1 0h1m2 0h1m2 0h1m1 0h1m7 0h2M1 12.5h2m1 0h2m2 0h3m1 0h1m3 0h1m4 0h1m1 0h3m3 0h1M1 13.5h2m1 0h1m2 0h2m4 0h1m1 0h1m2 0h1m1 0h1m5 0h2M1 14.5h2m6 0h1m2 0h1m2 0h4m1 0h2m1 0h1m3 0h3M2 15.5h1m2 0h3m1 0h1m1 0h1m2 0h1m3 0h1m1 0h3m1 0h1m2 0h3M1 16.5h1m1 0h4m2 0h2m1 0h2m1 0h3m3 0h2m2 0h1m2 0h1M1 17.5h1m1 0h1m3 0h1m2 0h4m1 0h2m2 0h4m1 0h3m1 0h1M3 18.5h2m4 0h2m1 0h2m1 0h2m1 0h1m2 0h1m2 0h1m1 0h3M1 19.5h1m3 0h1m1 0h1m1 0h1m1 0h1m2 0h4m1 0h1m1 0h1m3 0h1m1 0h1M3 20.5h1m4 0h4m2 0h2m1 0h2m1 0h1m1 0h1m1 0h2m1 0h1M2 21.5h1m1 0h2m1 0h1m4 0h1m1 0h2m1 0h3m1 0h7M9 22.5h2m6 0h3m1 0h1m3 0h5M1 23.5h7m1 0h5m1 0h1m3 0h3m1 0h1m1 0h2m1 0h1M1 24.5h1m5 0h1m1 0h1m1 0h2m1 0h2m3 0h1m1 0h1m3 0h2M1 25.5h1m1 0h3m1 0h1m2 0h1m5 0h1m1 0h1m2 0h5m1 0h2M1 26.5h1m1 0h3m1 0h1m1 0h1m1 0h4m1 0h5m4 0h2m2 0h1M1 27.5h1m1 0h3m1 0h1m1 0h5m4 0h1m1 0h1m3 0h1m2 0h1m1 0h1M1 28.5h1m5 0h1m3 0h7m1 0h1m1 0h1m1 0h4m1 0h1M1 29.5h7m1 0h1m3 0h1m2 0h1m3 0h2m1 0h1m4 0h1\"/></svg>\n";

  function json(body, status) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: status || 200, headers: { 'Content-Type': 'application/json' } }));
  }
  var DEMO_MSG = 'Preview only. Saving changes is available in your RepAnchor account.';
  var waitlistMode = null; // null until /api/public/config answers
  function ctaLabel() { return waitlistMode === false ? 'Start your 7-day free trial' : 'Join the waitlist'; }
  function interceptMsg() {
    return waitlistMode === false
      ? 'That part needs an account. Start your 7-day free trial to try it.'
      : 'That part needs an account. Join the waitlist and we\'ll email you when your spot is ready.';
  }
  function demoMsg() {
    return waitlistMode === false
      ? 'This is a demo with sample data. Start your 7-day free trial to use it on your own reviews.'
      : 'This is a demo with sample data. Join the waitlist to use it on your own reviews.';
  }
  function previewOnlyMsg() {
    return 'Preview only. This action is available in your RepAnchor account.';
  }

  var realFetch = window.fetch.bind(window);
  var configReady = realFetch('/api/public/config').then(function (r) { return r.json(); }).then(function (cfg) {
    waitlistMode = !!(cfg && cfg.waitlistMode);
    return waitlistMode;
  }).catch(function () { waitlistMode = true; return true; });
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var path = url.split('?')[0];
    if (path.indexOf('http') === 0) {
      try { path = new URL(path).pathname; } catch (e) {}
    }
    if (path.indexOf('/api/') !== 0) return realFetch(input, init);
    if (path === '/api/public/config') return realFetch(input, init);
    if (path === '/api/reviews') return json(reviews);
    if (path === '/api/checkout-status') return json({ ok: true, subscriptionStatus: 'active', active: true });
    if (path === '/api/post-reply' || path === '/api/demo-post-reply') {
      try {
        var b = JSON.parse(init.body);
        reviews.forEach(function (r) { if (r.reviewId === b.reviewId) { r.status = 'posted'; r.postedReply = b.replyText; r.postedAt = new Date().toISOString(); r.postedBy = 'owner'; } });
      } catch (e) {}
      setTimeout(refreshNudge, 50);
      return json({ ok: true });
    }
    if (path === '/api/sync-now') return json({ ok: true, preview: true, message: 'Preview only. In your account this checks Google for new reviews.' });
    if (path === '/api/digest-now') return json({ ok: true, preview: true, message: 'Preview only. In your account this emails your digest.' });
    if (path === '/api/competitors/search') {
      var query = '';
      try { query = String(JSON.parse((init && init.body) || '{}').query || '').toLowerCase(); } catch (e) {}
      var results = [
        { placeId: 'demo-search-pizza', name: 'Slice House Pizza', address: '214 Chicago Avenue, Oak Park, IL' },
        { placeId: 'demo-search-pie', name: 'Lake Street Pie Co.', address: '90 Lake Street, Oak Park, IL' }
      ].filter(function (p) { return !query || p.name.toLowerCase().indexOf(query) !== -1 || query.indexOf('pizza') !== -1; });
      return json({ ok: true, results: results });
    }
    if (path === '/api/export-data') return json({ ok: false, error: previewOnlyMsg() }, 400);
    if (path === '/api/competitors') {
      return json({ ok: true, available: true, max: 5, yourRating: 4.6, competitors: competitors.slice() });
    }
    if (path === '/api/competitors/remove') {
      var removedName = '';
      try {
        var removeBody = JSON.parse((init && init.body) || '{}');
        competitors = competitors.filter(function (c) {
          if (c.placeId === removeBody.placeId) { removedName = c.name; return false; }
          return true;
        });
      } catch (e) {}
      if (typeof showToast === 'function') {
        showToast(removedName ? ('Removed ' + removedName + ' from this demo.') : 'Removed that sample competitor from this demo.');
      }
      return json({ ok: true });
    }
    if (path.indexOf('/api/support-') === 0) return realFetch(input, init); // the help chat is real, so visitors can ask questions
    var method = String((init && init.method) || (input && typeof input === 'object' && input.method) || 'GET').toUpperCase();
    var isDemoAction = path === '/api/post-reply' || path === '/api/demo-post-reply' || path === '/api/settings/preview-reply';
    if (method !== 'GET' && method !== 'HEAD' && !isDemoAction) return json({ ok: false, error: previewOnlyMsg() }); // nothing in the demo is saved or sent
    if (API[path]) return json(API[path]);
    if (path === '/api/public/config') return realFetch(input, init); // tells the demo whether the site is in waitlist mode
    if (path === '/api/review-link') return json({ ok: true, businessName: 'Demo Restaurant', hasLink: true, shortUrl: location.origin + '/r/demo', qrSvg: DEMO_QR, scans: 42, connected: true });
    if (path === '/api/settings/preview-reply') return json({ ok: true, sampleReview: 'The crust was perfect and the staff were so friendly.', reply: "Thanks so much for coming in! Glad the crust hit the mark, and I'll make sure the crew sees this. Hope to have you back soon." });
    return json({ ok: false, error: demoMsg() });
  };

  // Keep demo data out of the browser cache the real dashboard uses.
  var origGet = Storage.prototype.getItem, origSet = Storage.prototype.setItem;
  Storage.prototype.getItem = function (k) { return /^repanchor_(cached_reviews|cached_history|last_visited_reviews)/.test(k) ? null : origGet.call(this, k); };
  Storage.prototype.setItem = function (k, v) { if (/^repanchor_(cached_reviews|cached_history|last_visited_reviews)/.test(k)) return; return origSet.call(this, k, v); };

  // Where each account-only page lives inside the demo.
  var DEMO_LINKS = { '/settings.html': '/demo/settings', '/get-reviews.html': '/demo/get-reviews', '/report.html': '/demo/report', '/recap.html': '/demo/recap' };
  function demoHref(h) {
    if (!h) return null;
    if (h === '/' || h === '/index.html') return '/demo';
    var hash = '', i = h.indexOf('#');
    if (i >= 0) { hash = h.slice(i); h = h.slice(0, i); }
    return DEMO_LINKS[h] ? DEMO_LINKS[h] + hash : null;
  }
  function rewriteLinks(root) {
    (root || document).querySelectorAll('a[href]').forEach(function (a) {
      var d = demoHref(a.getAttribute('href'));
      if (d) a.setAttribute('href', d);
    });
  }

  function loadConfig() {
    return realFetch('/api/public/config').then(function (r) { return r.json(); }).then(function (cfg) {
      waitlistMode = !!(cfg && cfg.waitlistMode);
    }).catch(function () { waitlistMode = true; });
  }

  function applyBannerCopy(bar) {
    var cta = bar.querySelector('a');
    if (cta) cta.textContent = ctaLabel();
  }

  function applyDemoOffsets(bar) {
    var height = Math.ceil(bar.getBoundingClientRect().height) || 48;
    var panel = document.getElementById('reviewsPanel');
    if (panel) panel.style.scrollMarginTop = (height + 12) + 'px';
    document.documentElement.style.scrollPaddingTop = (height + 8) + 'px';
  }

  document.title = 'RepAnchor — Live demo';

  document.addEventListener('DOMContentLoaded', function () {
    var preview = document.getElementById('previewPanel');
    if (preview) {
      preview.hidden = true;
      preview.style.display = 'none';
      preview.setAttribute('aria-hidden', 'true');
    }

    var bar = document.createElement('div');
    bar.id = 'demoBanner';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Demo notice');
    var compactBanner = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
    bar.style.cssText = 'position:sticky; top:0; z-index:1001; background:#E8A33D; color:#14213D; text-align:center; font:600 13px "IBM Plex Sans",-apple-system,sans-serif; padding:' + (compactBanner ? '8px 12px' : '9px 14px') + '; display:flex; flex-wrap:wrap; gap:6px 14px; align-items:center; justify-content:center;';
    var barText = document.createElement('span');
    barText.textContent = isDemoDashboard
      ? "You're viewing a demo with sample data for a made-up restaurant."
      : "Demo preview with sample data. Changes here aren't saved.";
    var barCta = document.createElement('a');
    barCta.href = '/signup.html';
    barCta.style.cssText = 'background:#14213D; color:#fff; text-decoration:none; padding:10px 14px; border-radius:6px; min-height:44px; display:inline-flex; align-items:center;';
    barCta.textContent = ctaLabel();
    bar.appendChild(barText);
    bar.appendChild(barCta);
    if (!isDemoDashboard) {
      var back = document.createElement('a');
      back.href = '/demo';
      back.textContent = 'Back to demo dashboard';
      back.style.cssText = 'color:#14213D; text-decoration:underline; min-height:44px; display:inline-flex; align-items:center;';
      bar.appendChild(back);
    }
    document.body.insertBefore(bar, document.body.firstChild);
    applyDemoOffsets(bar);
    window.addEventListener('resize', function () { applyDemoOffsets(bar); });
    configReady.then(function () {
      applyBannerCopy(bar);
      applyDemoOffsets(bar);
    });

    rewriteLinks(document);
    // Pages add links later (for example inside rendered panels), so keep rewriting them.
    if (window.MutationObserver) {
      new MutationObserver(function () { rewriteLinks(document); }).observe(document.body, { childList: true, subtree: true });
    }

    loadConfig().then(function () { barCta.textContent = ctaLabel(); });

    // Logout and admin/Google-connect links have no meaning in the demo.
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var h = a.getAttribute('href') || '';
      if (a.id === 'logoutLink' || /^\/(admin|auth|api\/)/.test(h)) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof showToast === 'function') {
          showToast(/export-data/.test(h) ? previewOnlyMsg() : interceptMsg());
        }
      }
    }, true);

    if (isDemoDashboard) addNudge();
    else if (here === '/demo/settings') makeSettingsReadOnly();
  });

  function pendingCount() {
    var list = [];
    try { list = (typeof allReviews !== 'undefined' && allReviews && allReviews.length) ? allReviews : reviews; } catch (e) { list = reviews; }
    return list.filter(function (r) { return r.status === 'pending_approval'; }).length;
  }

  function refreshNudge() {
    var n = document.getElementById('demoNudge');
    if (!n) return;
    var count = pendingCount();
    var badge = document.getElementById('pendingCount');
    if (count === 0 && (!badge || badge.style.display === 'none' || badge.textContent === '0')) {
      n.hidden = true;
      n.style.display = 'none';
      return;
    }
    n.hidden = false;
    n.style.display = 'flex';
    var msg = n.querySelector('span');
    if (msg) {
      msg.innerHTML = count
        ? '<strong>Try it:</strong> ' + count + ' review' + (count === 1 ? ' is' : 's are') + ' waiting for owner approval. Open <strong>Needs approval</strong> to edit and post a reply, or use the links above to explore Settings, Get reviews, Your results and Your recap.'
        : '<strong>Try it:</strong> Use the links above to explore Settings, Get reviews, Your results and Your recap with sample data.';
    }
  }

  // Friendly nudge so first-time visitors know what to try.
  function addNudge() {
    var tries = 0;
    (function wait() {
      var reviews = [];
      try { reviews = (typeof allReviews !== 'undefined' && allReviews) || []; } catch (e) {}
      if (!reviews.length && tries++ < 40) return setTimeout(wait, 150);
      var count = pendingCount();
      var n = document.createElement('div');
      n.id = 'demoNudge';
      n.setAttribute('role', 'note');
      n.style.cssText = 'margin:14px 0 4px; padding:12px 16px; border:1px solid #E8A33D; background:#FDF6EA; border-radius:10px; display:flex; flex-wrap:wrap; gap:8px 14px; align-items:center; justify-content:space-between; font:14px "IBM Plex Sans",-apple-system,sans-serif; color:#14213D;';
      var msg = document.createElement('span');
      msg.innerHTML = count
        ? '<strong>Try it:</strong> ' + count + ' review' + (count === 1 ? ' is' : 's are') + ' waiting for owner approval. Open <strong>Needs approval</strong> to edit and post a reply, or use the links above to explore Settings, Get reviews, Your results and Your recap.'
        : '<strong>Try it:</strong> Use the links above to explore Settings, Get reviews, Your results and Your recap with sample data.';
      n.appendChild(msg);
      if (count) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Show the ' + count + ' waiting review' + (count === 1 ? '' : 's');
        btn.style.cssText = 'background:#14213D; color:#fff; border:none; cursor:pointer; padding:7px 14px; border-radius:6px; font:600 13px "IBM Plex Sans",-apple-system,sans-serif;';
        btn.addEventListener('click', function () {
          var f = document.querySelector('.filter-btn[data-filter="pending_approval"]');
          if (f) f.click();
          var rp = document.getElementById('reviewsPanel');
          if (rp) rp.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        n.appendChild(btn);
      }
      var anchor = document.querySelector('.wave-divider');
      if (anchor) anchor.parentNode.insertBefore(n, anchor.nextSibling);
      else document.body.appendChild(n);
    })();
  }

  // Settings in the demo: show the sample values, but make it clear nothing is saved.
  function makeSettingsReadOnly() {
    var note = document.createElement('p');
    note.id = 'demoSettingsNote';
    note.style.cssText = 'margin:0 0 16px; padding:10px 14px; border:1px solid #E8A33D; background:#FDF6EA; border-radius:8px; font-size:13px; color:#14213D;';
    note.textContent = 'Preview only. These are sample settings for the demo restaurant, and changes are not saved. Saving settings is available in your RepAnchor account.';
    var tabs = document.getElementById('tabBar');
    if (tabs) {
      tabs.parentNode.insertBefore(note, tabs);
      if (window.matchMedia && window.matchMedia('(max-width: 640px)').matches) {
        tabs.style.boxShadow = 'inset -18px 0 12px -12px rgba(20,33,61,0.28)';
        tabs.setAttribute('aria-description', 'Swipe sideways to see more settings tabs');
        var cue = document.createElement('p');
        cue.id = 'demoTabCue';
        cue.style.cssText = 'margin:-10px 0 14px; font-size:12px; color:#5B6472;';
        cue.textContent = 'Swipe the tabs sideways to see every settings section.';
        tabs.parentNode.insertBefore(cue, tabs.nextSibling);
      }
    }
    document.querySelectorAll('a[href="/api/export-data"], a[download="repanchor-data.json"]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        if (typeof showToast === 'function') showToast(previewOnlyMsg());
      });
    });
  }
})();

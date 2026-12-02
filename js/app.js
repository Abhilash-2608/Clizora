(function () {
  const STORAGE_KEY = "clizora_html_state_v1";

  function cloneSeed() {
    return JSON.parse(JSON.stringify(window.CLIZORA_SEED));
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.campaigns && parsed.users) return parsed;
      }
    } catch (e) {
      // fallback
    }
    const seed = cloneSeed();
    seed.currentUserId = "usr-clipper-1";
    return seed;
  }

  let state = loadState();
  let currentRoute = "overview";
  let filters = { q: "", category: "All", platform: "All", language: "All" };
  let creatorTab = "reviews";
  let clipperTab = "submissions";
  let adminTab = "safety";
  let simState = { newViews: 35000, paidViews: 10000, rate: 120, remBudget: 5000 };
  let authRole = "clipper";
  let authMode = "login";

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // ignore
    }
  }

  function currentUser() {
    return (
      state.users.find((u) => u.id === state.currentUserId) || state.users[0]
    );
  }

  function nowStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(
      d.getHours()
    )}:${p(d.getMinutes())}`;
  }

  function formatINR(num) {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: num % 1 === 0 ? 0 : 2,
    }).format(num);
  }

  function formatCompact(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
    return String(n);
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function calcIncrementalReward(newViews, paidViews, rate, remBudget) {
    const inc = Math.max(0, Math.floor(newViews) - Math.floor(paidViews));
    const uncapped = Math.round(((inc / 1000) * rate) * 100) / 100;
    const credited = Math.round(Math.min(uncapped, Math.max(0, remBudget)) * 100) / 100;
    return {
      incrementalViews: inc,
      uncappedReward: uncapped,
      creditedReward: credited,
      capped: uncapped > Math.max(0, remBudget),
    };
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function statusBadgeHtml(status) {
    const map = {
      active: ["badge-active", "Active"],
      paused: ["badge-paused", "Paused"],
      completed: ["badge-completed", "Completed"],
      pending_review: ["badge-pending", "Pending Review"],
      approved: ["badge-approved", "Approved"],
      revision_requested: ["badge-revision", "Revisions Needed"],
      rejected: ["badge-rejected", "Rejected"],
      frozen: ["badge-frozen", "Frozen (Safety)"],
    };
    const [cls, label] = map[status] || ["badge-completed", status];
    return `<span class="badge ${cls}">${esc(label)}</span>`;
  }

  function renderNavbarState() {
    const user = currentUser();
    document.querySelectorAll("[data-route]").forEach((btn) => {
      if (btn.classList.contains("nav-btn")) {
        btn.classList.toggle("active", btn.dataset.route === currentRoute);
      }
    });

    document.querySelectorAll("[data-switch-role]").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.switchRole === user.role);
    });

    const visibleNotifs = state.notifications.filter(
      (n) => n.role === "all" || n.role === user.role
    );
    const unread = visibleNotifs.filter((n) => !n.read).length;
    const badge = document.getElementById("notif-count");
    badge.textContent = unread;
    badge.style.display = unread > 0 ? "grid" : "none";

    const listEl = document.getElementById("notif-list");
    listEl.innerHTML = visibleNotifs.length
      ? visibleNotifs
          .map(
            (n) => `
          <div style="border:1px solid ${
            n.read ? "#e4e4e7" : "rgba(228,87,20,0.4)"
          }; background:${n.read ? "#fafafa" : "rgba(228,87,20,0.06)"}; border-radius:12px; padding:9px; font-size:12px;">
            <div style="display:flex; justify-content:space-between; gap:8px;">
              <strong>${esc(n.title)}</strong>
              <span class="mono" style="font-size:10px; color:#71717a;">${esc(
                n.timestamp
              )}</span>
            </div>
            <div style="color:#52525b; margin-top:3px;">${esc(n.message)}</div>
          </div>`
          )
          .join("")
      : `<p style="text-align:center; font-size:12px; color:#71717a;">No notifications.</p>`;
  }

  function renderCampaignCard(camp) {
    const remaining = Math.max(0, camp.totalBudget - camp.spentBudget);
    const pct = Math.min(100, Math.round((camp.spentBudget / camp.totalBudget) * 100));
    const clipCount = state.clips.filter((c) => c.campaignId === camp.id).length;

    return `
      <article class="campaign-card">
        <div class="campaign-thumb">
          <img src="${esc(camp.image)}" alt="${esc(camp.title)}" />
          <span class="thumb-overlay-rate mono">${formatINR(
            camp.ratePer1kViews
          )} / 1K</span>
          <span class="thumb-overlay-cat">${esc(camp.category)} · ${esc(
      camp.language
    )}</span>
        </div>
        <div class="campaign-body">
          <div>
            <div class="badge-row" style="justify-content:space-between;">
              <span style="font-size:12px; font-weight:700; color:#52525b;">${esc(
                camp.creatorName
              )} <span class="mono" style="color:#a1a1aa;">${esc(
      camp.creatorHandle
    )}</span></span>
              ${statusBadgeHtml(camp.status)}
            </div>
            <h3 style="margin:10px 0 6px; font-size:17px; font-weight:800; line-height:1.3;">${esc(
              camp.title
            )}</h3>
            <p style="margin:0; font-size:12.5px; color:#52525b;">${esc(
              camp.description
            )}</p>
            <div class="badge-row" style="margin-top:12px;">
              ${camp.platforms
                .map((p) => `<span class="platform-chip">${esc(p)}</span>`)
                .join("")}
            </div>
          </div>
          <div>
            <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:700; color:#52525b;">
              <span>Left: ${formatINR(remaining)} of ${formatINR(
      camp.totalBudget
    )}</span>
              <span>${clipCount} clips · Due ${esc(camp.deadline)}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${pct}%"></div>
            </div>
            <button class="btn btn-dark" style="width:100%; margin-top:14px;" data-open-campaign="${esc(
              camp.id
            )}">
              View Brief &amp; Submit Clip →
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function renderOverview() {
    const activeCount = state.campaigns.filter((c) => c.status === "active").length;
    const totalViews = state.clips.reduce((s, c) => s + c.verifiedViews, 0);
    const totalPool = state.campaigns.reduce((s, c) => s + c.totalBudget, 0);
    const simRes = calcIncrementalReward(
      simState.newViews,
      simState.paidViews,
      simState.rate,
      simState.remBudget
    );

    const steps = [
      ["Creator creates campaign", "Shares authorized video link, target platform, rules & rate per 1K views."],
      ["Creator funds budget", "Escrows maximum campaign budget to guarantee transparent payouts."],
      ["Clippers discover briefs", "Filter campaigns by category, language, platform & reward rate."],
      ["Clippers edit & publish", "Craft short vertical clips and publish on Shorts, Reels, or TikTok."],
      ["Creator reviews clips", "Approves clips, requests revisions, or rejects with clear reasons."],
      ["Views are verified", "Eligible view snapshots are recorded without double counting."],
      ["Rewards calculated", "Reward = (Incremental Views ÷ 1,000) × Rate, capped by budget."],
      ["Clipper gets paid", "Earnings credit to the simulated wallet and are withdrawable."],
    ];

    return `
      <section class="hero-section">
        <div class="container hero-grid">
          <div>
            <span class="eyebrow">✦ Creator-to-Clipper Marketplace</span>
            <h1 class="hero-title">Turn videos into views. <span>Turn editing into earnings.</span></h1>
            <p class="hero-desc">
              Clizora connects content creators with skilled short-form editors (<strong>clippers</strong>).
              Creators share authorized video links and set a payout per 1,000 eligible views;
              clippers edit, publish, and earn transparently from verified performance.
            </p>
            <div class="hero-actions">
              <button class="btn btn-primary" data-route="marketplace">Explore Campaigns →</button>
              <button class="btn btn-outline" data-route="creator">Open Creator Studio</button>
              <button class="btn btn-outline" data-route="auth">Role Login</button>
            </div>
            <div class="hero-stats">
              <div>
                <div class="stat-label">Active Campaigns</div>
                <div class="stat-val mono">${activeCount}</div>
              </div>
              <div>
                <div class="stat-label">Verified Views</div>
                <div class="stat-val mono">${formatCompact(totalViews)}</div>
              </div>
              <div>
                <div class="stat-label">Campaign Pool</div>
                <div class="stat-val mono" style="color:var(--accent);">${formatINR(
                  totalPool
                )}</div>
              </div>
            </div>
          </div>

          <div class="hero-visual-card">
            <div class="hero-img-wrap">
              <img src="images/hero-marketplace.jpg" alt="Clizora Creator to Clipper Marketplace Workflow" />
              <div class="hero-img-caption">
                <span><strong>Create · Clip · Publish · Earn</strong></span>
                <span class="mono" style="color:#ff8b54;">₹100–₹150 / 1K Views</span>
              </div>
            </div>
            <div class="sim-box">
              <div class="formula-pill mono">Reward = (Incremental Views ÷ 1,000) × Rate</div>
              <div class="grid-2" style="gap:10px;">
                <div>
                  <label class="field-label">Total Verified Views: <span class="mono">${simState.newViews.toLocaleString(
                    "en-IN"
                  )}</span></label>
                  <input type="range" min="1000" max="150000" step="1000" value="${
                    simState.newViews
                  }" id="sim-new-views" style="width:100%; accent-color:#e45714;" />
                </div>
                <div>
                  <label class="field-label">Already Paid Views: <span class="mono">${simState.paidViews.toLocaleString(
                    "en-IN"
                  )}</span></label>
                  <input type="range" min="0" max="100000" step="1000" value="${
                    simState.paidViews
                  }" id="sim-paid-views" style="width:100%; accent-color:#141416;" />
                </div>
              </div>
              <div class="grid-2" style="gap:10px; margin-top:10px;">
                <div>
                  <label class="field-label">Rate / 1K Views (₹)</label>
                  <input class="input mono" type="number" id="sim-rate" value="${
                    simState.rate
                  }" />
                </div>
                <div>
                  <label class="field-label">Remaining Budget (₹)</label>
                  <input class="input mono" type="number" id="sim-budget" value="${
                    simState.remBudget
                  }" />
                </div>
              </div>
              <div style="margin-top:12px; background:#f5f0e8; border-radius:12px; padding:12px; display:flex; justify-content:space-between; align-items:center;">
                <div style="font-size:12px;">
                  <div>Incremental Views: <strong class="mono">+${simRes.incrementalViews.toLocaleString(
                    "en-IN"
                  )}</strong></div>
                  <div style="color:#52525b; font-size:11px;">Prevents double-paying old views</div>
                </div>
                <div class="mono" style="font-size:22px; font-weight:800; color:#e45714;">
                  ${formatINR(simRes.creditedReward)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <span class="eyebrow">Live Opportunities</span>
              <h2>Featured Active Campaigns</h2>
            </div>
            <button class="btn btn-outline" data-route="marketplace">View All Campaigns →</button>
          </div>
          <div class="grid-3">
            ${state.campaigns.slice(0, 3).map(renderCampaignCard).join("")}
          </div>
        </div>
      </section>

      <section class="section-dark">
        <div class="container">
          <div class="section-head">
            <div>
              <span class="eyebrow" style="background:rgba(228,87,20,0.2); color:#ff8b54;">8-Step Workflow</span>
              <h2 style="color:#fff;">How Clizora Connects Creators &amp; Clippers</h2>
            </div>
          </div>
          <div class="grid-4">
            ${steps
              .map(
                ([title, desc], i) => `
              <div class="step-card">
                <span class="step-num mono">${i + 1}</span>
                <h3 style="margin:12px 0 6px; font-size:15px; font-weight:700;">${esc(
                  title
                )}</h3>
                <p style="margin:0; font-size:12.5px; color:#a1a1aa;">${esc(desc)}</p>
              </div>`
              )
              .join("")}
          </div>
        </div>
      </section>
    `;
  }

  function renderMarketplace() {
    const q = filters.q.trim().toLowerCase();
    const list = state.campaigns.filter((c) => {
      if (filters.category !== "All" && c.category !== filters.category) return false;
      if (filters.platform !== "All" && !c.platforms.includes(filters.platform))
        return false;
      if (filters.language !== "All" && c.language !== filters.language) return false;
      if (
        q &&
        !c.title.toLowerCase().includes(q) &&
        !c.description.toLowerCase().includes(q) &&
        !c.creatorName.toLowerCase().includes(q)
      )
        return false;
      return true;
    });

    return `
      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <span class="eyebrow">Campaign Discovery</span>
              <h2>Clizora Campaign Marketplace</h2>
            </div>
            <button class="btn btn-primary" id="open-create-campaign">+ Post a Campaign</button>
          </div>

          <div class="filter-bar">
            <div>
              <label class="field-label">Search Campaigns</label>
              <input class="input" id="flt-q" value="${esc(
                filters.q
              )}" placeholder="Search topic, creator, keyword..." />
            </div>
            <div>
              <label class="field-label">Category</label>
              <select class="select" id="flt-cat">
                ${["All", "Tech & AI", "Finance", "Gaming & Dev", "Podcasts", "Education"]
                  .map(
                    (x) =>
                      `<option ${filters.category === x ? "selected" : ""}>${x}</option>`
                  )
                  .join("")}
              </select>
            </div>
            <div>
              <label class="field-label">Platform</label>
              <select class="select" id="flt-plat">
                ${["All", "YouTube Shorts", "Instagram Reels", "TikTok", "X Video"]
                  .map(
                    (x) =>
                      `<option ${filters.platform === x ? "selected" : ""}>${x}</option>`
                  )
                  .join("")}
              </select>
            </div>
            <div>
              <label class="field-label">Language</label>
              <select class="select" id="flt-lang">
                ${["All", "English", "Hinglish", "Hindi", "Telugu"]
                  .map(
                    (x) =>
                      `<option ${filters.language === x ? "selected" : ""}>${x}</option>`
                  )
                  .join("")}
              </select>
            </div>
            <button class="btn btn-outline" id="clear-filters">Reset</button>
          </div>

          <div class="grid-3">
            ${
              list.length
                ? list.map(renderCampaignCard).join("")
                : `<div class="card" style="grid-column:1/-1; text-align:center;">No campaigns match those filters.</div>`
            }
          </div>
        </div>
      </section>
    `;
  }

  function renderCreator() {
    const pending = state.clips.filter((c) => c.status === "pending_review");
    const approved = state.clips.filter((c) => c.status === "approved");
    const totalBudget = state.campaigns.reduce((s, c) => s + c.totalBudget, 0);
    const totalSpent = state.campaigns.reduce((s, c) => s + c.spentBudget, 0);
    const totalViews = state.clips.reduce((s, c) => s + c.verifiedViews, 0);

    return `
      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <span class="eyebrow">Creator Studio</span>
              <h2>Manage Campaigns, Review Clips &amp; Verify Views</h2>
            </div>
            <button class="btn btn-primary" id="open-create-campaign">+ New Campaign</button>
          </div>

          <div class="grid-4" style="margin-bottom:24px;">
            <div class="card"><div class="stat-label">Campaigns</div><div class="stat-val mono">${
              state.campaigns.length
            }</div></div>
            <div class="card"><div class="stat-label">Pending Reviews</div><div class="stat-val mono" style="color:var(--accent);">${
              pending.length
            }</div></div>
            <div class="card"><div class="stat-label">Verified Views</div><div class="stat-val mono">${formatCompact(
              totalViews
            )}</div></div>
            <div class="card"><div class="stat-label">Remaining Escrow</div><div class="stat-val mono" style="color:var(--emerald);">${formatINR(
              Math.max(0, totalBudget - totalSpent)
            )}</div></div>
          </div>

          <div class="tabs">
            <button class="tab-btn ${
              creatorTab === "reviews" ? "active" : ""
            }" data-creator-tab="reviews">Clip Review Queue (${
      state.clips.length
    })</button>
            <button class="tab-btn ${
              creatorTab === "snapshots" ? "active" : ""
            }" data-creator-tab="snapshots">Verify Views &amp; Credit Wallet</button>
            <button class="tab-btn ${
              creatorTab === "campaigns" ? "active" : ""
            }" data-creator-tab="campaigns">My Campaigns (${
      state.campaigns.length
    })</button>
          </div>

          ${
            creatorTab === "reviews"
              ? `<div style="display:grid; gap:14px;">
                  ${state.clips
                    .map((cl) => {
                      const camp = state.campaigns.find((x) => x.id === cl.campaignId);
                      return `
                      <div class="card" style="display:flex; flex-wrap:wrap; justify-content:space-between; gap:14px; align-items:center;">
                        <div>
                          <div class="badge-row">
                            ${statusBadgeHtml(cl.status)}
                            <span class="platform-chip">${esc(cl.platform)}</span>
                            <span class="mono" style="font-size:11px; color:#71717a;">#${esc(
                              cl.id
                            )}</span>
                          </div>
                          <h3 style="margin:8px 0 4px; font-size:16px; font-weight:800;">${esc(
                            cl.title
                          )}</h3>
                          <div style="font-size:12px; color:#52525b;">
                            By <strong>${esc(cl.clipperName)}</strong> (${esc(
                        cl.clipperHandle
                      )}) · Campaign: <strong>${esc(camp ? camp.title : "")}</strong>
                          </div>
                          <div class="mono" style="font-size:12px; color:var(--accent); margin-top:4px;">${esc(
                            cl.clipUrl
                          )} · Claimed: ${cl.claimedViews.toLocaleString(
                        "en-IN"
                      )} views</div>
                        </div>
                        <div style="display:flex; gap:8px; flex-wrap:wrap;">
                          <button class="btn btn-emerald btn-sm" data-review-clip="${esc(
                            cl.id
                          )}" data-decision="approved">Approve</button>
                          <button class="btn btn-sky btn-sm" data-review-clip="${esc(
                            cl.id
                          )}" data-decision="revision_requested">Request Edit</button>
                          <button class="btn btn-rose btn-sm" data-review-clip="${esc(
                            cl.id
                          )}" data-decision="rejected">Reject</button>
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
              : creatorTab === "snapshots"
              ? `<div class="grid-2">
                  <div class="card">
                    <h3 style="margin:0 0 6px; font-size:17px; font-weight:800;">Record Incremental View Snapshot</h3>
                    <p style="margin:0 0 14px; font-size:12px; color:#52525b;">
                      Calculates Reward = (Incremental Views ÷ 1,000) × Rate, never paying twice for previously paid views.
                    </p>
                    <form id="snapshot-form" style="display:grid; gap:12px;">
                      <div>
                        <label class="field-label">Approved Clip</label>
                        <select class="select" name="clipId" required>
                          ${approved
                            .map(
                              (cl) =>
                                `<option value="${esc(cl.id)}">${esc(
                                  cl.title
                                )} (${esc(
                                  cl.clipperHandle
                                )}) — Paid: ${cl.paidViews.toLocaleString(
                                  "en-IN"
                                )} views</option>`
                            )
                            .join("")}
                        </select>
                      </div>
                      <div>
                        <label class="field-label">New Cumulative Verified Views</label>
                        <input class="input mono" type="number" name="views" required placeholder="e.g., 60000" />
                      </div>
                      <div>
                        <label class="field-label">Evidence / Analytics Note</label>
                        <input class="input" type="text" name="note" placeholder="YouTube Studio screenshot verified" />
                      </div>
                      <button class="btn btn-primary" type="submit">Verify Snapshot &amp; Credit Wallet</button>
                    </form>
                  </div>
                  <div class="card">
                    <h3 style="margin:0 0 12px; font-size:17px; font-weight:800;">Recent Verified Snapshots</h3>
                    <div style="display:grid; gap:10px;">
                      ${approved
                        .flatMap((cl) =>
                          cl.snapshots.map(
                            (s) => `
                          <div style="background:#fbf9f5; border:1px solid #e4e4e7; border-radius:12px; padding:10px; font-size:12px;">
                            <div style="display:flex; justify-content:space-between; font-weight:700;">
                              <span>${esc(cl.title)}</span>
                              <span class="mono" style="color:var(--emerald);">+${formatINR(
                                s.calculatedReward
                              )}</span>
                            </div>
                            <div style="color:#52525b; margin-top:2px;">Total: ${s.totalVerifiedViews.toLocaleString(
                              "en-IN"
                            )} (+${s.incrementalViews.toLocaleString(
                              "en-IN"
                            )} new) · ${esc(s.note)}</div>
                          </div>`
                          )
                        )
                        .join("")}
                    </div>
                  </div>
                </div>`
              : `<div class="grid-2">
                  ${state.campaigns
                    .map((camp) => {
                      const rem = Math.max(0, camp.totalBudget - camp.spentBudget);
                      const pct = Math.min(
                        100,
                        Math.round((camp.spentBudget / camp.totalBudget) * 100)
                      );
                      return `
                      <div class="card">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                          ${statusBadgeHtml(camp.status)}
                          <span class="mono" style="font-weight:800; color:var(--accent);">${formatINR(
                            camp.ratePer1kViews
                          )}/1K</span>
                        </div>
                        <h3 style="margin:10px 0 6px; font-size:16px; font-weight:800;">${esc(
                          camp.title
                        )}</h3>
                        <div style="display:flex; justify-content:space-between; font-size:12px; color:#52525b;">
                          <span>Spent: ${formatINR(camp.spentBudget)}</span>
                          <span>Left: ${formatINR(rem)}</span>
                        </div>
                        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                        <div style="display:flex; gap:8px; margin-top:14px;">
                          <button class="btn btn-outline btn-sm" data-toggle-camp="${esc(
                            camp.id
                          )}">${
                        camp.status === "active" ? "Pause" : "Resume"
                      }</button>
                          <button class="btn btn-outline btn-sm" data-topup-camp="${esc(
                            camp.id
                          )}">+₹5,000 Budget</button>
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
          }
        </div>
      </section>
    `;
  }

  function renderClipper() {
    const activeUser = currentUser();
    const clipperId =
      activeUser.role === "clipper" ? activeUser.id : "usr-clipper-1";
    const myClips = state.clips.filter((c) => c.clipperId === clipperId);
    const myTxns = state.transactions.filter((t) => t.userId === clipperId);
    const balance = myTxns.reduce((s, t) => s + t.amount, 0);
    const earned = myClips.reduce((s, c) => s + c.totalEarned, 0);
    const views = myClips.reduce((s, c) => s + c.verifiedViews, 0);

    const leaderboard = state.users
      .filter((u) => u.role === "clipper")
      .map((u) => {
        const uClips = state.clips.filter((c) => c.clipperId === u.id);
        return {
          user: u,
          views: uClips.reduce((s, c) => s + c.verifiedViews, 0),
          earned: uClips.reduce((s, c) => s + c.totalEarned, 0),
        };
      })
      .sort((a, b) => b.views - a.views);

    return `
      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <span class="eyebrow" style="background:var(--teal-soft); color:var(--teal); border-color:rgba(15,118,110,0.25);">Clipper Hub</span>
              <h2>My Clips, Verified Views &amp; Simulated Wallet</h2>
            </div>
            <button class="btn btn-primary" data-route="marketplace">Browse Campaigns →</button>
          </div>

          <div class="grid-4" style="margin-bottom:24px;">
            <div class="card"><div class="stat-label">Available Wallet</div><div class="stat-val mono" style="color:var(--emerald);">${formatINR(
              balance
            )}</div></div>
            <div class="card"><div class="stat-label">Lifetime Earned</div><div class="stat-val mono" style="color:var(--accent);">${formatINR(
              earned
            )}</div></div>
            <div class="card"><div class="stat-label">Verified Views</div><div class="stat-val mono">${formatCompact(
              views
            )}</div></div>
            <div class="card"><div class="stat-label">My Clips</div><div class="stat-val mono">${
              myClips.length
            }</div></div>
          </div>

          <div class="tabs">
            <button class="tab-btn ${
              clipperTab === "submissions" ? "active" : ""
            }" data-clipper-tab="submissions">My Submissions (${
      myClips.length
    })</button>
            <button class="tab-btn ${
              clipperTab === "wallet" ? "active" : ""
            }" data-clipper-tab="wallet">Simulated Wallet &amp; Payouts</button>
            <button class="tab-btn ${
              clipperTab === "leaderboard" ? "active" : ""
            }" data-clipper-tab="leaderboard">Clipper Leaderboard</button>
          </div>

          ${
            clipperTab === "submissions"
              ? `<div style="display:grid; gap:14px;">
                  ${myClips
                    .map((cl) => {
                      const camp = state.campaigns.find((x) => x.id === cl.campaignId);
                      return `
                      <div class="card">
                        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; gap:12px;">
                          <div>
                            <div class="badge-row">${statusBadgeHtml(
                              cl.status
                            )} <span class="platform-chip">${esc(
                        cl.platform
                      )}</span></div>
                            <h3 style="margin:8px 0 4px; font-size:16px; font-weight:800;">${esc(
                              cl.title
                            )}</h3>
                            <div style="font-size:12px; color:#52525b;">Campaign: <strong>${esc(
                              camp ? camp.title : ""
                            )}</strong></div>
                            <div class="mono" style="font-size:12px; color:var(--accent); margin-top:4px;">${esc(
                              cl.clipUrl
                            )}</div>
                          </div>
                          <div style="text-align:right;">
                            <div class="stat-label">Verified Views</div>
                            <div class="mono" style="font-size:18px; font-weight:800;">${cl.verifiedViews.toLocaleString(
                              "en-IN"
                            )}</div>
                            <div class="mono" style="font-size:15px; font-weight:800; color:var(--emerald);">Earned: ${formatINR(
                              cl.totalEarned
                            )}</div>
                          </div>
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
              : clipperTab === "wallet"
              ? `<div class="grid-2">
                  <div class="card">
                    <h3 style="margin:0 0 8px; font-size:17px; font-weight:800;">Request Simulated Withdrawal</h3>
                    <div style="background:var(--ink); color:#fff; border-radius:16px; padding:18px; margin-bottom:16px;">
                      <div class="stat-label" style="color:#a1a1aa;">Available Balance</div>
                      <div class="mono" style="font-size:30px; font-weight:800; color:#34d399;">${formatINR(
                        balance
                      )}</div>
                    </div>
                    <form id="withdraw-form" style="display:grid; gap:12px;">
                      <div>
                        <label class="field-label">Amount (₹)</label>
                        <input class="input mono" type="number" name="amount" value="1500" min="100" required />
                      </div>
                      <div>
                        <label class="field-label">Simulated UPI ID</label>
                        <input class="input mono" type="text" name="dest" value="meera@okaxis" required />
                      </div>
                      <button class="btn btn-primary" type="submit">Withdraw to Simulated Wallet</button>
                    </form>
                  </div>
                  <div class="card">
                    <h3 style="margin:0 0 12px; font-size:17px; font-weight:800;">Transaction History</h3>
                    <div style="display:grid; gap:10px;">
                      ${myTxns
                        .map(
                          (t) => `
                        <div style="display:flex; justify-content:space-between; align-items:center; background:#fbf9f5; border:1px solid #e4e4e7; border-radius:12px; padding:10px; font-size:12px;">
                          <div>
                            <strong>${esc(t.description)}</strong>
                            <div class="mono" style="font-size:11px; color:#71717a;">${esc(
                              t.timestamp
                            )} · ${esc(t.status)}</div>
                          </div>
                          <span class="mono" style="font-weight:800; color:${
                            t.amount >= 0 ? "var(--emerald)" : "var(--ink)"
                          };">${t.amount >= 0 ? "+" : ""}${formatINR(
                            t.amount
                          )}</span>
                        </div>`
                        )
                        .join("")}
                    </div>
                  </div>
                </div>`
              : `<div class="card">
                  <h3 style="margin:0 0 14px; font-size:17px; font-weight:800;">Top Clippers Leaderboard</h3>
                  <div style="display:grid; gap:10px;">
                    ${leaderboard
                      .map(
                        (row, i) => `
                      <div style="display:flex; justify-content:space-between; align-items:center; background:#fbf9f5; border:1px solid #e4e4e7; border-radius:12px; padding:12px;">
                        <div>
                          <span class="step-num mono" style="margin-right:10px;">#${
                            i + 1
                          }</span>
                          <strong>${esc(row.user.name)}</strong> <span class="mono" style="color:#71717a; font-size:12px;">${esc(
                          row.user.handle
                        )}</span>
                        </div>
                        <div style="text-align:right;">
                          <div class="mono" style="font-weight:800;">${formatCompact(
                            row.views
                          )} views</div>
                          <div class="mono" style="font-size:12px; color:var(--emerald);">${formatINR(
                            row.earned
                          )} earned</div>
                        </div>
                      </div>`
                      )
                      .join("")}
                  </div>
                </div>`
          }
        </div>
      </section>
    `;
  }

  function renderAdmin() {
    const flagged = state.clips.filter((c) => c.flagged || c.status === "frozen");
    const openDisputes = state.disputes.filter((d) => d.status === "open");

    return `
      <section class="section">
        <div class="container">
          <div class="section-head">
            <div>
              <span class="eyebrow">Admin Governance</span>
              <h2>Platform Safety, Flagged Activity &amp; Disputes</h2>
            </div>
          </div>

          <div class="grid-4" style="margin-bottom:24px;">
            <div class="card"><div class="stat-label">Open Disputes</div><div class="stat-val mono" style="color:var(--accent);">${
              openDisputes.length
            }</div></div>
            <div class="card"><div class="stat-label">Flagged Clips</div><div class="stat-val mono" style="color:var(--rose);">${
              flagged.length
            }</div></div>
            <div class="card"><div class="stat-label">Platform Users</div><div class="stat-val mono">${
              state.users.length
            }</div></div>
            <div class="card"><div class="stat-label">Audit Events</div><div class="stat-val mono">${
              state.auditLogs.length
            }</div></div>
          </div>

          <div class="tabs">
            <button class="tab-btn ${
              adminTab === "safety" ? "active" : ""
            }" data-admin-tab="safety">Flagged Clips &amp; Disputes</button>
            <button class="tab-btn ${
              adminTab === "users" ? "active" : ""
            }" data-admin-tab="users">User Accounts</button>
            <button class="tab-btn ${
              adminTab === "audit" ? "active" : ""
            }" data-admin-tab="audit">Audit Trail</button>
          </div>

          ${
            adminTab === "safety"
              ? `<div class="grid-2">
                  <div class="card">
                    <h3 style="margin:0 0 12px; font-size:17px; font-weight:800;">Flagged View Anomalies</h3>
                    ${flagged
                      .map(
                        (cl) => `
                      <div style="border:1px solid #fda4af; background:#fff1f2; border-radius:14px; padding:14px; margin-bottom:10px;">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                          <strong class="mono" style="font-size:12px;">#${esc(
                            cl.id
                          )} · ${esc(cl.clipperHandle)}</strong>
                          ${statusBadgeHtml(cl.status)}
                        </div>
                        <h4 style="margin:8px 0 4px;">${esc(cl.title)}</h4>
                        <p style="font-size:12px; color:#881337; margin:0 0 10px;">${esc(
                          cl.flagReason || "Anomaly flagged"
                        )}</p>
                        <button class="btn ${
                          cl.status === "frozen" ? "btn-emerald" : "btn-rose"
                        } btn-sm" data-toggle-freeze="${esc(cl.id)}">
                          ${
                            cl.status === "frozen"
                              ? "Clear & Unfreeze Clip"
                              : "Freeze Payout"
                          }
                        </button>
                      </div>`
                      )
                      .join("")}
                  </div>
                  <div class="card">
                    <h3 style="margin:0 0 12px; font-size:17px; font-weight:800;">Dispute Queue</h3>
                    ${state.disputes
                      .map(
                        (d) => `
                      <div style="border:1px solid #e4e4e7; background:#fbf9f5; border-radius:14px; padding:14px; margin-bottom:10px;">
                        <div style="display:flex; justify-content:space-between;">
                          <strong class="mono" style="font-size:12px;">#${esc(
                            d.id
                          )} · Clip #${esc(d.clipId)}</strong>
                          <span class="badge ${
                            d.status === "open" ? "badge-pending" : "badge-approved"
                          }">${esc(d.status)}</span>
                        </div>
                        <p style="font-size:12px; margin:8px 0;"><strong>${esc(
                          d.openedBy
                        )}:</strong> ${esc(d.reason)}</p>
                        ${
                          d.status === "open"
                            ? `<div style="display:flex; gap:8px;">
                                <button class="btn btn-emerald btn-sm" data-resolve-dispute="${esc(
                                  d.id
                                )}" data-outcome="resolved_clipper">Approve Clipper</button>
                                <button class="btn btn-dark btn-sm" data-resolve-dispute="${esc(
                                  d.id
                                )}" data-outcome="resolved_creator">Uphold Creator</button>
                              </div>`
                            : `<p style="font-size:12px; color:#065f46; margin:0;"><strong>Resolved:</strong> ${esc(
                                d.resolutionNote
                              )}</p>`
                        }
                      </div>`
                      )
                      .join("")}
                  </div>
                </div>`
              : adminTab === "users"
              ? `<div class="card">
                  <h3 style="margin:0 0 12px; font-size:17px; font-weight:800;">Registered Accounts</h3>
                  <div style="display:grid; gap:10px;">
                    ${state.users
                      .map(
                        (u) => `
                      <div style="display:flex; justify-content:space-between; align-items:center; background:#fbf9f5; border:1px solid #e4e4e7; border-radius:12px; padding:12px;">
                        <div>
                          <strong>${esc(u.name)}</strong> <span class="badge badge-completed">${esc(
                          u.role
                        )}</span>
                          <div class="mono" style="font-size:12px; color:#71717a;">${esc(
                            u.handle
                          )} · ${esc(u.email)}</div>
                        </div>
                        ${
                          u.role !== "admin"
                            ? `<button class="btn ${
                                u.status === "active" ? "btn-rose" : "btn-emerald"
                              } btn-sm" data-toggle-user="${esc(u.id)}">${
                                u.status === "active" ? "Suspend" : "Reinstate"
                              }</button>`
                            : `<span class="badge badge-active">Protected</span>`
                        }
                      </div>`
                      )
                      .join("")}
                  </div>
                </div>`
              : `<div class="card">
                  <h3 style="margin:0 0 12px; font-size:17px; font-weight:800;">Platform Audit Log</h3>
                  <div style="display:grid; gap:8px;">
                    ${state.auditLogs
                      .map(
                        (l) => `
                      <div style="display:flex; justify-content:space-between; background:#fbf9f5; border:1px solid #e4e4e7; border-radius:12px; padding:10px; font-size:12px;">
                        <div><strong>${esc(l.action)}</strong> — ${esc(
                          l.actor
                        )} (${esc(l.target)})</div>
                        <span class="mono" style="color:#71717a;">${esc(
                          l.timestamp
                        )}</span>
                      </div>`
                      )
                      .join("")}
                  </div>
                </div>`
          }
        </div>
      </section>
    `;
  }

  function renderAuth() {
    const user = currentUser();
    const demoMatches = state.users.filter((u) => u.role === authRole);

    return `
      <section class="section">
        <div class="container" style="max-width:960px;">
          <div class="section-head">
            <div>
              <span class="eyebrow">Separate Role Access</span>
              <h2>Sign In or Create Account</h2>
              <p style="font-size:13px; color:#52525b;">Currently active: <strong>${esc(
                user.name
              )}</strong> (${esc(user.role)})</p>
            </div>
          </div>

          <div class="tabs">
            ${["creator", "clipper", "admin"]
              .map(
                (r) =>
                  `<button class="tab-btn ${
                    authRole === r ? "active" : ""
                  }" data-auth-role="${r}">${r.toUpperCase()} ACCESS</button>`
              )
              .join("")}
          </div>

          <div class="grid-2">
            <div class="card">
              <div style="display:flex; gap:8px; margin-bottom:16px;">
                <button class="btn btn-sm ${
                  authMode === "login" ? "btn-dark" : "btn-outline"
                }" data-auth-mode="login">Sign In</button>
                <button class="btn btn-sm ${
                  authMode === "register" ? "btn-dark" : "btn-outline"
                }" data-auth-mode="register">Register</button>
              </div>
              <form id="auth-form" style="display:grid; gap:12px;">
                ${
                  authMode === "register"
                    ? `<div><label class="field-label">Full Name</label><input class="input" name="name" required placeholder="Priya Sharma" /></div>
                       <div><label class="field-label">Handle</label><input class="input" name="handle" required placeholder="@priyaedits" /></div>`
                    : ""
                }
                <div>
                  <label class="field-label">Email</label>
                  <input class="input" name="email" type="email" required placeholder="${
                    authRole === "creator"
                      ? "arjun@clizora.io"
                      : authRole === "clipper"
                      ? "meera@clizora.io"
                      : "admin@clizora.io"
                  }" />
                </div>
                <div>
                  <label class="field-label">Password</label>
                  <input class="input" type="password" value="clizora2026" required />
                </div>
                <button class="btn btn-primary" type="submit">
                  ${
                    authMode === "login"
                      ? `Sign In as ${authRole.toUpperCase()}`
                      : `Register ${authRole.toUpperCase()}`
                  }
                </button>
              </form>
            </div>

            <div class="card">
              <h3 style="margin:0 0 8px; font-size:16px; font-weight:800;">One-Click Demo Sign In (${esc(
                authRole
              )})</h3>
              <p style="font-size:12px; color:#52525b; margin:0 0 14px;">Test the full workflow instantly with pre-seeded accounts.</p>
              <div style="display:grid; gap:10px;">
                ${demoMatches
                  .map(
                    (acc) => `
                  <div style="background:#fbf9f5; border:1px solid #e4e4e7; border-radius:14px; padding:12px;">
                    <strong>${esc(acc.name)}</strong> <span class="mono" style="font-size:12px; color:#71717a;">${esc(
                      acc.handle
                    )}</span>
                    <p style="font-size:12px; color:#52525b; margin:4px 0 10px;">${esc(
                      acc.bio
                    )}</p>
                    <button class="btn btn-dark btn-sm" style="width:100%;" data-demo-user="${esc(
                      acc.id
                    )}">Continue as ${esc(acc.name)}</button>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function openCampaignModal(campId) {
    const camp = state.campaigns.find((c) => c.id === campId);
    if (!camp) return;
    const rem = Math.max(0, camp.totalBudget - camp.spentBudget);
    const modal = document.getElementById("campaign-modal");
    const body = document.getElementById("campaign-modal-body");

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; gap:12px; align-items:flex-start; border-bottom:1px solid #e4e4e7; padding-bottom:12px;">
        <div>
          <div class="badge-row">${statusBadgeHtml(
            camp.status
          )} <span class="platform-chip">${esc(camp.category)} · ${esc(
      camp.language
    )}</span></div>
          <h2 style="margin:8px 0 4px; font-size:21px; font-weight:800;">${esc(
            camp.title
          )}</h2>
          <div style="font-size:12px; color:#52525b;">By <strong>${esc(
            camp.creatorName
          )}</strong> (${esc(camp.creatorHandle)}) · Deadline: <span class="mono">${esc(
      camp.deadline
    )}</span></div>
        </div>
        <button class="btn btn-outline btn-sm" id="close-campaign-modal">Close</button>
      </div>

      <div class="grid-2" style="margin-top:16px;">
        <div>
          <img src="${esc(camp.image)}" alt="${esc(
      camp.title
    )}" style="width:100%; border-radius:14px; aspect-ratio:16/9; object-fit:cover; margin-bottom:12px;" />
          <p style="font-size:13px; color:#3f3f46; margin:0 0 10px;">${esc(
            camp.description
          )}</p>
          <div style="font-size:12px; font-weight:700;">Authorized Video Link:</div>
          <div class="mono" style="font-size:12px; color:var(--accent); margin-bottom:10px; word-break:break-all;">${esc(
            camp.sourceVideoUrl
          )} (${esc(camp.sourceDuration)})</div>
          <div style="font-size:12px; font-weight:700; margin-bottom:4px;">Editing Requirements:</div>
          <ul style="margin:0; padding-left:18px; font-size:12px; color:#3f3f46;">
            ${camp.requirements.map((r) => `<li>${esc(r)}</li>`).join("")}
          </ul>
          <div style="margin-top:12px; background:#fff; border:1px solid #e4e4e7; border-radius:12px; padding:10px; font-size:12px;">
            Rate: <strong class="mono" style="color:var(--accent);">${formatINR(
              camp.ratePer1kViews
            )} / 1K</strong> · Remaining: <strong class="mono">${formatINR(
      rem
    )}</strong>
          </div>
        </div>

        <div class="card">
          <h3 style="margin:0 0 6px; font-size:16px; font-weight:800;">Submit Published Clip Link</h3>
          <p style="margin:0 0 12px; font-size:12px; color:#52525b;">Edit &amp; publish on a target platform, then submit your link for creator review.</p>
          <form id="submit-clip-form" data-campaign-id="${esc(
            camp.id
          )}" style="display:grid; gap:10px;">
            <div>
              <label class="field-label">Clip Title / Hook</label>
              <input class="input" name="title" required placeholder="e.g., Why Startups Fail Without Distribution" />
            </div>
            <div>
              <label class="field-label">Platform</label>
              <select class="select" name="platform">
                ${camp.platforms
                  .map((p) => `<option value="${esc(p)}">${esc(p)}</option>`)
                  .join("")}
              </select>
            </div>
            <div>
              <label class="field-label">Published Clip URL</label>
              <input class="input" name="clipUrl" type="url" required placeholder="https://youtube.com/shorts/..." />
            </div>
            <div>
              <label class="field-label">Observed Views (Optional)</label>
              <input class="input mono" name="claimedViews" type="number" value="0" min="0" />
            </div>
            <button class="btn btn-primary" type="submit">Submit Clip for Review</button>
          </form>
        </div>
      </div>
    `;

    modal.classList.add("open");
    document
      .getElementById("close-campaign-modal")
      .addEventListener("click", () => modal.classList.remove("open"));
  }

  function render() {
    renderNavbarState();
    const root = document.getElementById("app-root");
    if (currentRoute === "overview") root.innerHTML = renderOverview();
    else if (currentRoute === "marketplace") root.innerHTML = renderMarketplace();
    else if (currentRoute === "creator") root.innerHTML = renderCreator();
    else if (currentRoute === "clipper") root.innerHTML = renderClipper();
    else if (currentRoute === "admin") root.innerHTML = renderAdmin();
    else if (currentRoute === "auth") root.innerHTML = renderAuth();

    bindDynamicEvents();
  }

  function bindDynamicEvents() {
    // Route buttons inside dynamic view
    document.querySelectorAll("#app-root [data-route], footer [data-route]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        currentRoute = el.dataset.route;
        window.scrollTo({ top: 0, behavior: "smooth" });
        render();
      });
    });

    // Simulator inputs
    const simNew = document.getElementById("sim-new-views");
    if (simNew) {
      simNew.addEventListener("input", (e) => {
        simState.newViews = Number(e.target.value);
        render();
      });
      document.getElementById("sim-paid-views").addEventListener("input", (e) => {
        simState.paidViews = Number(e.target.value);
        render();
      });
      document.getElementById("sim-rate").addEventListener("change", (e) => {
        simState.rate = Math.max(0, Number(e.target.value));
        render();
      });
      document.getElementById("sim-budget").addEventListener("change", (e) => {
        simState.remBudget = Math.max(0, Number(e.target.value));
        render();
      });
    }

    // Marketplace filters
    const fltQ = document.getElementById("flt-q");
    if (fltQ) {
      fltQ.addEventListener("input", (e) => {
        filters.q = e.target.value;
        render();
      });
      document.getElementById("flt-cat").addEventListener("change", (e) => {
        filters.category = e.target.value;
        render();
      });
      document.getElementById("flt-plat").addEventListener("change", (e) => {
        filters.platform = e.target.value;
        render();
      });
      document.getElementById("flt-lang").addEventListener("change", (e) => {
        filters.language = e.target.value;
        render();
      });
      document.getElementById("clear-filters").addEventListener("click", () => {
        filters = { q: "", category: "All", platform: "All", language: "All" };
        render();
      });
    }

    // Open campaign modal
    document.querySelectorAll("[data-open-campaign]").forEach((btn) => {
      btn.addEventListener("click", () => openCampaignModal(btn.dataset.openCampaign));
    });

    // Open create campaign modal
    const openCreate = document.getElementById("open-create-campaign");
    if (openCreate) {
      openCreate.addEventListener("click", () =>
        document.getElementById("create-campaign-modal").classList.add("open")
      );
    }

    // Creator tabs & actions
    document.querySelectorAll("[data-creator-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        creatorTab = b.dataset.creatorTab;
        render();
      });
    });

    document.querySelectorAll("[data-review-clip]").forEach((b) => {
      b.addEventListener("click", () => {
        const id = b.dataset.reviewClip;
        const dec = b.dataset.decision;
        const cl = state.clips.find((x) => x.id === id);
        if (!cl) return;
        cl.status = dec;
        cl.reviewNote = `Marked ${dec.replace("_", " ")} by ${currentUser().name}`;
        state.notifications.unshift({
          id: "ntf-" + Date.now(),
          role: "clipper",
          title: `Clip ${dec.replace("_", " ")}`,
          message: `'${cl.title}' was updated by creator.`,
          timestamp: nowStamp(),
          read: false,
        });
        saveState();
        showToast(`Clip marked ${dec.replace("_", " ")}`);
        render();
      });
    });

    const snapForm = document.getElementById("snapshot-form");
    if (snapForm) {
      snapForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(snapForm);
        const clipId = fd.get("clipId");
        const views = Number(fd.get("views"));
        const note = fd.get("note") || "Analytics screenshot verified";
        const cl = state.clips.find((x) => x.id === clipId);
        const camp = cl && state.campaigns.find((c) => c.id === cl.campaignId);
        if (!cl || !camp) return;
        if (views <= cl.paidViews) {
          showToast(
            `Views (${views}) must exceed already paid views (${cl.paidViews})!`
          );
          return;
        }
        const rem = Math.max(0, camp.totalBudget - camp.spentBudget);
        const calc = calcIncrementalReward(
          views,
          cl.paidViews,
          camp.ratePer1kViews,
          rem
        );
        cl.verifiedViews = views;
        cl.paidViews = views;
        cl.totalEarned += calc.creditedReward;
        cl.snapshots.push({
          id: "snp-" + Date.now(),
          recordedAt: nowStamp(),
          totalVerifiedViews: views,
          incrementalViews: calc.incrementalViews,
          calculatedReward: calc.creditedReward,
          note,
        });
        camp.spentBudget += calc.creditedReward;
        state.transactions.unshift({
          id: "txn-" + Date.now(),
          userId: cl.clipperId,
          type: "reward_credit",
          amount: calc.creditedReward,
          status: "completed",
          description: `Verified +${calc.incrementalViews.toLocaleString(
            "en-IN"
          )} views on '${cl.title}'`,
          timestamp: nowStamp(),
        });
        state.auditLogs.unshift({
          id: "aud-" + Date.now(),
          actor: currentUser().name,
          action: `Verified +${calc.incrementalViews.toLocaleString(
            "en-IN"
          )} views (${formatINR(calc.creditedReward)})`,
          target: cl.title,
          timestamp: nowStamp(),
        });
        saveState();
        showToast(`Credited ${formatINR(calc.creditedReward)} to clipper wallet!`);
        render();
      });
    }

    document.querySelectorAll("[data-toggle-camp]").forEach((b) => {
      b.addEventListener("click", () => {
        const c = state.campaigns.find((x) => x.id === b.dataset.toggleCamp);
        if (!c) return;
        c.status = c.status === "active" ? "paused" : "active";
        saveState();
        render();
      });
    });

    document.querySelectorAll("[data-topup-camp]").forEach((b) => {
      b.addEventListener("click", () => {
        const c = state.campaigns.find((x) => x.id === b.dataset.topupCamp);
        if (!c) return;
        c.totalBudget += 5000;
        saveState();
        showToast("Added ₹5,000 to campaign budget");
        render();
      });
    });

    // Clipper tabs & withdrawal
    document.querySelectorAll("[data-clipper-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        clipperTab = b.dataset.clipperTab;
        render();
      });
    });

    const withdrawForm = document.getElementById("withdraw-form");
    if (withdrawForm) {
      withdrawForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(withdrawForm);
        const amt = Number(fd.get("amount"));
        const dest = fd.get("dest");
        const clipperId =
          currentUser().role === "clipper" ? currentUser().id : "usr-clipper-1";
        const bal = state.transactions
          .filter((t) => t.userId === clipperId)
          .reduce((s, t) => s + t.amount, 0);
        if (amt <= 0 || amt > bal) {
          showToast(`Insufficient balance (${formatINR(bal)})`);
          return;
        }
        state.transactions.unshift({
          id: "txn-" + Date.now(),
          userId: clipperId,
          type: "withdrawal",
          amount: -amt,
          status: "processing",
          description: `Simulated UPI Payout to ${dest}`,
          timestamp: nowStamp(),
        });
        saveState();
        showToast(`Simulated payout of ${formatINR(amt)} initiated!`);
        render();
      });
    }

    // Admin tabs & actions
    document.querySelectorAll("[data-admin-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        adminTab = b.dataset.adminTab;
        render();
      });
    });

    document.querySelectorAll("[data-toggle-freeze]").forEach((b) => {
      b.addEventListener("click", () => {
        const cl = state.clips.find((x) => x.id === b.dataset.toggleFreeze);
        if (!cl) return;
        const freezing = cl.status !== "frozen";
        cl.status = freezing ? "frozen" : "approved";
        cl.flagged = freezing;
        state.auditLogs.unshift({
          id: "aud-" + Date.now(),
          actor: currentUser().name,
          action: freezing ? "Froze clip payout" : "Cleared & unfroze clip",
          target: cl.title,
          timestamp: nowStamp(),
        });
        saveState();
        showToast(freezing ? "Clip payout frozen" : "Clip cleared & unfrozen");
        render();
      });
    });

    document.querySelectorAll("[data-resolve-dispute]").forEach((b) => {
      b.addEventListener("click", () => {
        const d = state.disputes.find((x) => x.id === b.dataset.resolveDispute);
        if (!d) return;
        d.status = b.dataset.outcome;
        d.resolutionNote =
          d.status === "resolved_clipper"
            ? "Analytics verified; clip payout cleared."
            : "Campaign guideline upheld.";
        saveState();
        showToast("Dispute resolved");
        render();
      });
    });

    document.querySelectorAll("[data-toggle-user]").forEach((b) => {
      b.addEventListener("click", () => {
        const u = state.users.find((x) => x.id === b.dataset.toggleUser);
        if (!u) return;
        u.status = u.status === "active" ? "suspended" : "active";
        saveState();
        render();
      });
    });

    // Auth page handlers
    document.querySelectorAll("[data-auth-role]").forEach((b) => {
      b.addEventListener("click", () => {
        authRole = b.dataset.authRole;
        render();
      });
    });
    document.querySelectorAll("[data-auth-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        authMode = b.dataset.authMode;
        render();
      });
    });
    document.querySelectorAll("[data-demo-user]").forEach((b) => {
      b.addEventListener("click", () => {
        state.currentUserId = b.dataset.demoUser;
        const u = currentUser();
        currentRoute = u.role;
        saveState();
        showToast(`Signed in as ${u.name} (${u.role})`);
        render();
      });
    });

    const authForm = document.getElementById("auth-form");
    if (authForm) {
      authForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(authForm);
        const email = String(fd.get("email") || "").trim().toLowerCase();
        if (authMode === "login") {
          const found = state.users.find(
            (u) => u.email.toLowerCase() === email && u.role === authRole
          );
          if (!found) {
            showToast(`No ${authRole} found for ${email}. Try a demo card!`);
            return;
          }
          state.currentUserId = found.id;
        } else {
          const newUser = {
            id: "usr-" + Date.now(),
            name: String(fd.get("name") || "New User"),
            handle: String(fd.get("handle") || "@clizorauser"),
            email,
            role: authRole,
            status: "active",
            bio: `Registered ${authRole} on Clizora.`,
          };
          state.users.unshift(newUser);
          state.currentUserId = newUser.id;
        }
        currentRoute = authRole;
        saveState();
        showToast(`Welcome ${currentUser().name}!`);
        render();
      });
    }
  }

  // Global static listeners
  document.querySelectorAll("#nav-links [data-route], .brand[data-route]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      currentRoute = el.dataset.route;
      render();
    });
  });

  document.querySelectorAll("[data-switch-role]").forEach((pill) => {
    pill.addEventListener("click", () => {
      const targetRole = pill.dataset.switchRole;
      const match = state.users.find((u) => u.role === targetRole);
      if (match) {
        state.currentUserId = match.id;
        saveState();
        showToast(`Switched to ${match.name} (${match.role})`);
        render();
      }
    });
  });

  document.getElementById("notif-toggle").addEventListener("click", () => {
    document.getElementById("notif-popover").classList.toggle("open");
  });

  document.getElementById("mark-read-btn").addEventListener("click", () => {
    state.notifications.forEach((n) => (n.read = true));
    saveState();
    renderNavbarState();
  });

  document.getElementById("reset-demo-btn").addEventListener("click", () => {
    state = cloneSeed();
    state.currentUserId = "usr-clipper-1";
    saveState();
    showToast("Demo data reset to defaults");
    render();
  });

  document
    .getElementById("close-create-campaign")
    .addEventListener("click", () => {
      document.getElementById("create-campaign-modal").classList.remove("open");
    });

  document
    .getElementById("create-campaign-form")
    .addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const creator =
        currentUser().role === "creator" ? currentUser() : state.users[0];
      const newCamp = {
        id: "cmp-" + Math.floor(200 + Math.random() * 799),
        creatorId: creator.id,
        creatorName: creator.name,
        creatorHandle: creator.handle,
        title: String(fd.get("title")),
        description: String(fd.get("description")),
        sourceVideoUrl: String(fd.get("sourceVideoUrl")),
        sourceDuration: String(fd.get("sourceDuration") || "30m"),
        category: String(fd.get("category")),
        language: String(fd.get("language")),
        platforms: ["YouTube Shorts", "Instagram Reels"],
        ratePer1kViews: Number(fd.get("ratePer1kViews")),
        totalBudget: Number(fd.get("totalBudget")),
        spentBudget: 0,
        deadline: String(fd.get("deadline")),
        status: "active",
        image: String(fd.get("image")),
        requirements: String(fd.get("requirements"))
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      state.campaigns.unshift(newCamp);
      saveState();
      document.getElementById("create-campaign-modal").classList.remove("open");
      e.target.reset();
      currentRoute = "marketplace";
      showToast(`Published '${newCamp.title}'!`);
      render();
    });

  // Delegate submit inside campaign modal
  document.getElementById("campaign-modal").addEventListener("submit", (e) => {
    if (e.target.id !== "submit-clip-form") return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const clipper =
      currentUser().role === "clipper" ? currentUser() : state.users[2];
    const newClip = {
      id: "clp-" + Math.floor(300 + Math.random() * 699),
      campaignId: e.target.dataset.campaignId,
      clipperId: clipper.id,
      clipperName: clipper.name,
      clipperHandle: clipper.handle,
      title: String(fd.get("title")),
      platform: String(fd.get("platform")),
      clipUrl: String(fd.get("clipUrl")),
      submittedAt: nowStamp().slice(0, 10),
      status: "pending_review",
      reviewNote: "",
      claimedViews: Number(fd.get("claimedViews") || 0),
      verifiedViews: 0,
      paidViews: 0,
      totalEarned: 0,
      snapshots: [],
    };
    state.clips.unshift(newClip);
    state.notifications.unshift({
      id: "ntf-" + Date.now(),
      role: "creator",
      title: "New Clip Submitted",
      message: `${clipper.name} submitted '${newClip.title}' for review.`,
      timestamp: nowStamp(),
      read: false,
    });
    saveState();
    document.getElementById("campaign-modal").classList.remove("open");
    showToast("Clip submitted! Creator notified for review.");
    render();
  });

  render();
})();

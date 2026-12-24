/* Experiment 6A Main Controller (jsPsych 8 · Release v2)
 * - 2 (Clarity: Unambiguous Non-Default vs Deliberately Ambiguous) x 2 (Spatial Load: Low 1-dot vs High 4-dot)
 * - 4-List Latin-square counterbalancing in ABBA / BAAB block order (4 blocks x 12 trials = 48 items)
 * - 4 Anti-artifact safeguards: 12-chip equal-action allocator, neutral 4th excluded option,
 *   purely visuospatial 4x4 dot matrix load, strictly proper Brier score bonus
 * - Continuous moderators: Mini Symmetry Span (WM), 9-item SVG Progressive Matrices (Gf), Bilingual LEXTALE (Gc)
 * - v2 Production hardening: OSF DataPipe exact JSON payload + 3x backoff retry + condition API,
 *   clean participant vs ?mode=researcher/demo isolation, blur/viewport QC telemetry, zero silent data loss.
 */
(function () {
  "use strict";

  const CFG = Object.assign(
    {
      DATAPIPE_EXPERIMENT_ID: "",
      DATAPIPE_DATA_URL: "https://pipe.jspsych.org/api/data/",
      DATAPIPE_COND_URL: "https://pipe.jspsych.org/api/condition/",
      DEFAULT_LANG: "zh",
      COMPLETION_CODE: "EXP6A-2026-DONE",
      REDIRECT_URL: "",
      MIN_VIEWPORT_WIDTH: 760,
    },
    window.EXP6A_CONFIG || {}
  );
  const DATA = window.EXP6A_DATA;

  const ALLOWED_REDIRECT_PREFIXES = [
    "https://connect.cloudresearch.com/",
    "https://app.prolific.com/",
  ];

  function sanitizeId(raw) {
    return String(raw || "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 80);
  }

  function escapeHtml(raw) {
    return String(raw == null ? "" : raw)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Cryptographic random digits for auto-assigned participant_id (P + 6 digits),
  // with Math.random() fallback. Uses rejection sampling to avoid modulo bias.
  function randomDigits(nDigits) {
    const out = [];
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const limit = Math.floor(0x100000000 / 10) * 10;
      const buf = new Uint32Array(nDigits + 8);
      while (out.length < nDigits) {
        window.crypto.getRandomValues(buf);
        for (let i = 0; i < buf.length && out.length < nDigits; i++) {
          if (buf[i] < limit) out.push(String(buf[i] % 10));
        }
      }
      return out.join("");
    }
    while (out.length < nDigits) out.push(String(Math.floor(Math.random() * 10)));
    return out.join("");
  }

  function generateAutoPid() {
    return "P" + randomDigits(6);
  }

  // 32-char alphabet excludes visually ambiguous 0/O/1/I; 4 chars = 32^4 codes.
  const ZH_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function generateUniqueZhCode(participantId) {
    const safePid = sanitizeId(participantId) || generateAutoPid();
    let suffix = "";
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const buf = new Uint8Array(4);
      window.crypto.getRandomValues(buf);
      for (let i = 0; i < 4; i++) suffix += ZH_CODE_ALPHABET[buf[i] & 31];
    } else {
      for (let i = 0; i < 4; i++) {
        suffix += ZH_CODE_ALPHABET[Math.floor(Math.random() * ZH_CODE_ALPHABET.length)];
      }
    }
    return `ZH-${safePid}-${suffix}`;
  }

  function formatLocalTimestamp(d) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function buildZhVoucherHtml(completionCode, isDemoMode, timestampStr) {
    const demoBar = isDemoMode
      ? `<div class="voucher-demo-warn">⚠ 当前为演示模式，未上传数据，不发放领奖编号（DEMO-仅演示不可领奖）</div>`
      : "";
    return `<div id="zh-voucher-card" class="zh-voucher-card">
      ${demoBar}
      <div class="voucher-title">实验已完成 · 唯一领奖编号</div>
      <div class="voucher-code" id="voucher-code" data-completion-code="${escapeHtml(completionCode)}">${escapeHtml(completionCode)}</div>
      <button type="button" id="btn-copy-code" class="btn-secondary" style="margin:10px 0 12px 0;">一键复制编号</button>
      <div class="voucher-meta">
        <span>完成时间：<strong id="voucher-timestamp">${escapeHtml(timestampStr)}</strong></span>
        <span class="voucher-badge">数据已成功上传至服务器</span>
      </div>
      <p class="voucher-note">请将本页面完整截图（须清晰包含上方唯一编号与完成时间）发送给研究人员核验发放奖励。每个编号仅对应一份后台记录，不可重复使用。</p>
    </div>`;
  }

  function safeRedirectUrl(raw) {
    if (!raw) return "";
    const s = String(raw).trim();
    if (!ALLOWED_REDIRECT_PREFIXES.some((prefix) => s.startsWith(prefix))) return "";
    try {
      const u = new URL(s);
      if (u.protocol !== "https:") return "";
      if (u.username || u.password) return "";
      if (!ALLOWED_REDIRECT_PREFIXES.includes(u.origin + "/")) return "";
      return u.toString();
    } catch (_) {
      return "";
    }
  }

  function getUrlParams() {
    const p = new URLSearchParams(window.location.search);
    const mode = (p.get("mode") || "").toLowerCase();
    const langParam = (p.get("lang") || "").toLowerCase();
    const participantId = sanitizeId(p.get("participantId"));
    const assignmentId = sanitizeId(p.get("assignmentId"));
    const projectId = sanitizeId(p.get("projectId"));
    const prolificPid = sanitizeId(p.get("PROLIFIC_PID") || p.get("CREDAMO_ID"));
    const studyId = sanitizeId(p.get("STUDY_ID"));
    const sessionId = sanitizeId(p.get("SESSION_ID"));
    const pidParam = sanitizeId(
      p.get("pid") || p.get("participant_id") || participantId || prolificPid || ""
    );
    const cc = (p.get("cc") || "").trim().slice(0, 128);
    const platformRaw = (p.get("platform") || "").trim().toLowerCase();
    let platform = platformRaw;
    if (!platform) {
      if (participantId) platform = "connect";
      else if (prolificPid) platform = "prolific";
    }
    let platformPid = "";
    let platformStudyId = "";
    let platformSessionId = "";
    if (platform === "prolific") {
      platformPid = prolificPid;
      platformStudyId = studyId;
      platformSessionId = sessionId;
    } else if (platform === "connect") {
      platformPid = participantId;
      platformStudyId = projectId;
      platformSessionId = assignmentId;
    } else {
      platformPid = participantId || prolificPid;
      platformStudyId = projectId || studyId;
      platformSessionId = assignmentId || sessionId;
    }
    const redirectRaw = (p.get("redirect_url") || "").trim();
    const redirectAllowed = safeRedirectUrl(redirectRaw);
    let redirectUrl = redirectAllowed;
    if (!redirectUrl && platform === "prolific" && cc) {
      redirectUrl = safeRedirectUrl(
        "https://app.prolific.com/submissions/complete?cc=" + encodeURIComponent(cc)
      );
    }
    if (!redirectUrl && CFG.REDIRECT_URL) {
      redirectUrl = safeRedirectUrl(CFG.REDIRECT_URL);
    }
    const listRaw = p.get("list");
    const listParam =
      listRaw !== null && ["0", "1", "2", "3"].includes(listRaw)
        ? parseInt(listRaw, 10)
        : null;
    return {
      mode: mode,
      isResearcher: mode === "researcher" || mode === "demo",
      isDemoDefault: mode === "demo",
      langParam: langParam === "en" || langParam === "zh" ? langParam : null,
      pidParam: pidParam,
      listParam: listParam,
      participantId: participantId,
      assignmentId: assignmentId,
      projectId: projectId,
      prolificPid: prolificPid,
      studyId: studyId,
      sessionId: sessionId,
      platform: platform,
      platformPid: platformPid,
      platformStudyId: platformStudyId,
      platformSessionId: platformSessionId,
      cc: cc,
      completionCode: cc || CFG.COMPLETION_CODE || "",
      redirectRaw: redirectRaw,
      redirectUrl: redirectUrl,
      redirectBlocked: Boolean(redirectRaw && !redirectAllowed),
    };
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function sampleDots(k) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const pool = shuffle([...Array(16).keys()]).slice(0, k).sort((a, b) => a - b);
      if (k <= 1) return pool;
      const rows = new Set(pool.map((x) => Math.floor(x / 4)));
      const cols = new Set(pool.map((x) => x % 4));
      if (rows.size >= 3 && cols.size >= 3) return pool;
    }
    return shuffle([...Array(16).keys()]).slice(0, k).sort((a, b) => a - b);
  }

  function build4Blocks(listId, demoMode) {
    const halfA = shuffle(DATA.formal_48.filter((x) => x.half_set === "A"));
    const halfB = shuffle(DATA.formal_48.filter((x) => x.half_set === "B"));
    const A1 = halfA.slice(0, 12), A2 = halfA.slice(12, 24);
    const B1 = halfB.slice(0, 12), B2 = halfB.slice(12, 24);

    let blocks;
    if (listId === 0) blocks = [{ load: "low", items: A1 }, { load: "high", items: B1 }, { load: "high", items: B2 }, { load: "low", items: A2 }];
    else if (listId === 1) blocks = [{ load: "low", items: B1 }, { load: "high", items: A1 }, { load: "high", items: A2 }, { load: "low", items: B2 }];
    else if (listId === 2) blocks = [{ load: "high", items: A1 }, { load: "low", items: B1 }, { load: "low", items: B2 }, { load: "high", items: A2 }];
    else blocks = [{ load: "high", items: B1 }, { load: "low", items: A1 }, { load: "low", items: A2 }, { load: "high", items: B2 }];

    if (demoMode) {
      return [
        { load: "low", items: [A1.find((x) => x.condition === "unambig_nondefault"), A1.find((x) => x.condition === "delib_ambig")] },
        { load: "high", items: [B1.find((x) => x.condition === "unambig_nondefault"), B1.find((x) => x.condition === "delib_ambig")] },
      ];
    }
    return blocks;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function resolveLatinList(urlList, researcherOverride) {
    if (researcherOverride !== null) {
      return { listId: researcherOverride, listSource: "researcher_ui" };
    }
    if (urlList !== null) {
      return { listId: urlList, listSource: "url" };
    }
    const expId = (CFG.DATAPIPE_EXPERIMENT_ID || "").trim();
    if (expId) {
      try {
        const resp = await fetch(CFG.DATAPIPE_COND_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "*/*" },
          body: JSON.stringify({ experimentID: expId }),
        });
        if (resp.ok) {
          const body = await resp.json();
          const rawCond =
            body.condition !== undefined
              ? body.condition
              : body.message !== undefined
              ? body.message
              : null;
          const parsed = parseInt(String(rawCond), 10);
          if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 3) {
            return { listId: parsed, listSource: "datapipe" };
          }
        }
      } catch (err) {
        console.warn("DataPipe condition request failed; falling back to random list:", err);
      }
    }
    return { listId: Math.floor(Math.random() * 4), listSource: "random" };
  }

  async function uploadToDataPipe(filename, csvString) {
    const expId = (CFG.DATAPIPE_EXPERIMENT_ID || "").trim();
    if (!expId) {
      return { ok: false, mode: "offline_unconfigured", status: 0, error: "DATAPIPE_EXPERIMENT_ID not configured" };
    }
    const payload = JSON.stringify({
      experimentID: expId,
      filename: filename,
      data: csvString,
    });
    const delays = [1000, 2000, 4000];
    let lastError = "unknown error";
    let lastStatus = 0;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const resp = await fetch(CFG.DATAPIPE_DATA_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "*/*",
          },
          body: payload,
        });
        lastStatus = resp.status;
        if (resp.ok) {
          const respText = await resp.text().catch(() => "");
          let errField = null;
          try {
            const parsed = JSON.parse(respText);
            if (parsed && parsed.error) errField = String(parsed.error);
          } catch (_) {}
          if (!errField) {
            return { ok: true, mode: "datapipe", status: resp.status, attempts: attempt + 1 };
          }
          lastError = `API error: ${errField}`;
        }
        const txt = await resp.text().catch(() => "");
        lastError = `HTTP ${resp.status} ${txt.slice(0, 140)}`;
      } catch (err) {
        lastError = String(err && err.message ? err.message : err);
      }
      if (attempt < 2) {
        await sleep(delays[attempt]);
      }
    }
    return { ok: false, mode: "datapipe_failed", status: lastStatus, error: lastError, attempts: 3 };
  }

  function launchExperiment(runCfg) {
    const isZh = runCfg.lang === "zh";
    const urlMeta = getUrlParams();
    const isDemoMode = Boolean(urlMeta.isDemoDefault || runCfg.demoMode);
    const isZhVoucherScope = isZh && !urlMeta.cc;
    if (isZhVoucherScope) {
      // Assigned before any CSV is built or uploaded, so payload and voucher match 100%.
      urlMeta.completionCode = isDemoMode
        ? "DEMO-PREVIEW-NO-REWARD"
        : generateUniqueZhCode(runCfg.pid);
    }
    const blocks = build4Blocks(runCfg.listId, runCfg.demoMode);
    const totalTrials = blocks.reduce((acc, b) => acc + b.items.length, 0);

    // Online QC telemetry: track tab switches / window blurs during active experiment
    let windowBlurCount = 0;
    let experimentActive = true;
    const onBlur = () => {
      if (experimentActive) windowBlurCount += 1;
    };
    const onVisChange = () => {
      if (experimentActive && document.visibilityState === "hidden") {
        windowBlurCount += 1;
      }
    };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisChange);

    const jsPsych = initJsPsych({
      show_progress_bar: true,
      message_progress_bar: isZh ? "实验进度" : "Experiment Progress",
    });

    jsPsych.data.addProperties({
      participant_id: runCfg.pid,
      language: runCfg.lang,
      latin_list: runCfg.listId,
      list_source: runCfg.listSource,
      demo_mode: runCfg.demoMode,
      recruitment_platform: urlMeta.platform || "",
      platform_pid: urlMeta.platformPid || "",
      platform_study_id: urlMeta.platformStudyId || "",
      platform_session_id: urlMeta.platformSessionId || "",
      platform_assignment_id: urlMeta.assignmentId || "",
      platform_project_id: urlMeta.projectId || "",
      completion_code: urlMeta.completionCode || "",
      viewport_width: window.innerWidth,
      viewport_height: window.innerHeight,
      user_agent: navigator.userAgent,
      started_at_iso: new Date().toISOString(),
    });

    const timeline = [];

    // 1. Consent & Friendly Plain-Language Scoring Rules (v3)
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: isZh
        ? `<div class="exp-card">
            <div class="exp-header">
              <span>实验说明与知情同意</span>
              <span class="badge badge-neutral">约 20–25 分钟 · 匿名研究</span>
            </div>
            <h2 class="exp-title">生活情境判断与记忆小任务</h2>
            <p style="color:#334155;">欢迎参与！整个流程分为两段：<strong>(1) 48 道生活小场景题</strong>（每题前先看一眼蓝点位置，答完题后点出蓝点）；<strong>(2) 三组轻松的图形与词语小测验</strong>。</p>
            <h3 style="margin:14px 0 8px 0;font-size:16px;">怎么分 12 枚筹码最划算？（精准分配得分规则）</h3>
            <p style="color:#334155;margin-top:0;">每道题请把 <strong>12 枚筹码</strong>全部分配给 4 个选项——筹码越多，表示您越看好这一项：</p>
            <div class="guide-grid">
              <div class="guide-item">
                <div class="g-tag">情况 1 · 心里非常确定</div>
                <div class="g-main">全部压 12 枚 → 100 分</div>
                <div class="g-sub">如果短文已经说死唯一答案，把 12 枚全给它就能拿满分。</div>
              </div>
              <div class="guide-item">
                <div class="g-tag">情况 2 · 真的拿不准</div>
                <div class="g-main">按比例平分最划算</div>
                <div class="g-sub">如果有 2 个同等可能就分 <strong>6 / 6</strong>，有 3 个就分 <strong>4 / 4 / 4</strong>，盲目全赌一个猜错会扣很多分！</div>
              </div>
              <div class="guide-item">
                <div class="g-tag">情况 3 · 已被排除</div>
                <div class="g-main">明确排除的放 0 枚</div>
                <div class="g-sub">短文里已经否定掉的选项不要放筹码，留给真正可能的选项。</div>
              </div>
            </div>
            <table class="brier-table">
              <tr><th>故事真实情况</th><th>全压 1 项 (12/0)</th><th>如实平分 (6/6 或 4/4/4)</th><th>闭眼均分 (3/3/3/3)</th></tr>
              <tr><td>唯一确定答案</td><td><strong style="color:#0f766e;">100.0 分（最高）</strong></td><td>75.0 分</td><td>62.5 分</td></tr>
              <tr><td>2 种同等可能</td><td>50.0 分（盲猜吃亏）</td><td><strong style="color:#0f766e;">75.0 分（最高）</strong></td><td>62.5 分</td></tr>
              <tr><td>3 种同等可能</td><td>33.3 分（严重吃亏）</td><td><strong style="color:#0f766e;">66.7 分（最高）</strong></td><td>62.5 分</td></tr>
            </table>
            <p style="font-size:13px;color:#64748b;margin-bottom:4px;">请尽量保持专注、不要切换浏览器标签页。您的数据完全匿名，仅用于科研分析。点击下方按钮即表示知情同意，先做 2 道练习题热身。</p>
          </div>`
        : `<div class="exp-card">
            <div class="exp-header">
              <span>Instructions &amp; Consent</span>
              <span class="badge badge-neutral">~40–45 min · Anonymous</span>
            </div>
            <h2 class="exp-title">Everyday Scenarios &amp; Memory Study</h2>
            <p style="color:#334155;">Welcome! This study has two parts: <strong>(1) 48 short everyday stories</strong> paired with a quick blue-dot memory grid; <strong>(2) three brief visual and word mini-tasks</strong>.</p>
            <h3 style="margin:14px 0 8px 0;font-size:16px;">How to Score Highest with Your 12 Chips</h3>
            <p style="color:#334155;margin-top:0;">On each story, place all <strong>12 chips</strong> across the 4 options to match how likely each one feels:</p>
            <div class="guide-grid">
              <div class="guide-item">
                <div class="g-tag">Case 1 · Clearly Certain</div>
                <div class="g-main">All 12 on one → 100 pts</div>
                <div class="g-sub">When the story points to one clear answer, putting all 12 chips on it earns the top score.</div>
              </div>
              <div class="guide-item">
                <div class="g-tag">Case 2 · Genuinely Open</div>
                <div class="g-main">Split evenly to win more</div>
                <div class="g-sub">When 2 options are equally open, split <strong>6 / 6</strong> (or <strong>4 / 4 / 4</strong> for 3). Guessing all-in loses points!</div>
              </div>
              <div class="guide-item">
                <div class="g-tag">Case 3 · Ruled Out</div>
                <div class="g-main">Put 0 on ruled-out options</div>
                <div class="g-sub">Leave 0 chips on any option clearly ruled out by the story.</div>
              </div>
            </div>
            <table class="brier-table">
              <tr><th>What the Story Actually Allows</th><th>All-in (12/0)</th><th>Honest Split (6/6 or 4/4/4)</th><th>Flat Guess (3/3/3/3)</th></tr>
              <tr><td>One clear answer</td><td><strong style="color:#0f766e;">100.0 pts (Best)</strong></td><td>75.0 pts</td><td>62.5 pts</td></tr>
              <tr><td>2 equally open options</td><td>50.0 pts (Penalty)</td><td><strong style="color:#0f766e;">75.0 pts (Best)</strong></td><td>62.5 pts</td></tr>
              <tr><td>3 equally open options</td><td>33.3 pts (Heavy Penalty)</td><td><strong style="color:#0f766e;">66.7 pts (Best)</strong></td><td>62.5 pts</td></tr>
            </table>
            <p style="font-size:13px;color:#64748b;margin-bottom:4px;">Please stay focused and avoid switching tabs. Participation is voluntary and anonymous. Click below to consent and try 2 quick practice items.</p>
          </div>`,
      choices: [isZh ? "我明白了，先做 2 道练习题" : "Got It — Start 2 Practice Items"],
      button_html: (choice) => `<button type="button" class="btn-primary">${choice}</button>`,
    });

    // 2. Practice Trials (2 items)
    DATA.practice_2.forEach((pItem, pIdx) => {
      const pLoad = pIdx === 0 ? "low" : "high";
      const pDots = sampleDots(pLoad === "high" ? 4 : 1);

      timeline.push({
        type: jsPsychDotMatrixPlugin,
        mode: "encode",
        dots: pDots,
        duration_ms: 1500,
        load_level: pLoad,
        block_label: isZh ? `练习 ${pIdx + 1}/2` : `Practice ${pIdx + 1}/2`,
        title: pLoad === "high" ? (isZh ? "高负荷：记住 4 个蓝点" : "High Load: Memorize 4 dots") : (isZh ? "低负荷：记住 1 个蓝点" : "Low Load: Memorize 1 dot"),
        prompt: isZh ? "请记住蓝点在 4×4 方格中的位置（1.5 秒后自动消失）" : "Memorize the blue dot position(s) (1.5 seconds)",
      });

      timeline.push({
        type: jsPsychChipAllocatorPlugin,
        item: pItem,
        lang: runCfg.lang,
        load_level: pLoad,
        block_idx: -1,
        trial_num: pIdx + 1,
        total_trials: 2,
        is_practice: true,
      });

      timeline.push({
        type: jsPsychDotMatrixPlugin,
        mode: "recall",
        dots: pDots,
        load_level: pLoad,
        block_label: isZh ? `练习 ${pIdx + 1}/2` : `Practice ${pIdx + 1}/2`,
        title: isZh ? "还原刚刚的蓝点位置" : "Recall the Blue Dot(s)",
        prompt: isZh ? `请点出刚刚看到的 ${pDots.length} 个蓝点位置：` : `Click the ${pDots.length} blue dot position(s) you memorized:`,
        submit_label: isZh ? "提交位置" : "Submit Grid",
        clear_label: isZh ? "重选" : "Clear",
      });

      timeline.push({
        type: jsPsychHtmlButtonResponse,
        stimulus: () => {
          const alloc = jsPsych.data.get().filter({ task_part: "practice_allocator" }).last(1).values()[0];
          const dotRec = jsPsych.data.get().filter({ task_part: "dot_matrix_recall" }).last(1).values()[0];
          const expNote = pIdx === 0
            ? (isZh ? "本题存在明确的非默认事实（6点闭馆），将 12 枚全压正确项可拿满分 100 分。" : "This scenario had one unambiguous answer (6 PM), where 12/0 earns 100 pts.")
            : (isZh ? "本题 201 室与 202 室同等可能且 205 室已被排除；平分 6/6 可拿最高期望分 75 分，盲目全压会降到 50 分。" : "Both Room 201 and 202 were equally open while Room 205 was ruled out; splitting 6/6 maximizes expected score (75 pts vs 50 pts for 12/0).");
          return `<div class="exp-card">
            <h3 style="margin-top:0;">${isZh ? `练习 ${pIdx + 1} 反馈` : `Practice ${pIdx + 1} Feedback`}</h3>
            <p>${isZh ? "本题分配得分" : "Item Allocation Score"}: <strong>${alloc.brier_score} / 100</strong> &nbsp;|&nbsp;
               ${isZh ? "点阵记忆正确率" : "Dot Matrix Recall"}: <strong>${dotRec.dot_hits}/${dotRec.dot_n_target}</strong></p>
            <p style="color:#334155;">${expNote}</p>
          </div>`;
        },
        choices: [isZh ? "继续" : "Continue"],
        button_html: (choice) => `<button type="button" class="btn-primary">${choice}</button>`,
      });
    });

    // 3. Main Experiment (4 blocks x 12 trials = 48 unique items)
    let trialCounter = 0;
    blocks.forEach((blk, bIdx) => {
      const isHigh = blk.load === "high";
      timeline.push({
        type: jsPsychHtmlButtonResponse,
        stimulus: () => {
          const prevMain = jsPsych.data.get().filter({ task_part: "main_allocator" }).values();
          const avgBrier = prevMain.length > 0
            ? (prevMain.reduce((a, r) => a + r.brier_score, 0) / prevMain.length).toFixed(1)
            : null;
          return `<div class="exp-card">
            <h2 style="margin-top:0;">${isZh ? `正式实验 · 第 ${bIdx + 1} / ${blocks.length} 区块` : `Main Experiment · Block ${bIdx + 1} / ${blocks.length}`}</h2>
            <p>${isHigh
              ? (isZh ? "本区块为 <span class='badge badge-high'>高空间负荷</span>：每题前需记住 <strong>4 个蓝点</strong>位置，答完筹码题后立即还原。"
                      : "This block is <span class='badge badge-high'>High Spatial Load</span>: memorize <strong>4 blue dots</strong> before each item and recall them right after.")
              : (isZh ? "本区块为 <span class='badge badge-low'>低空间负荷</span>：每题前仅需记住 <strong>1 个蓝点</strong>位置，答完筹码题后立即还原。"
                      : "This block is <span class='badge badge-low'>Low Spatial Load</span>: memorize <strong>1 blue dot</strong> before each item and recall it right after.")}</p>
            ${avgBrier !== null ? `<p>${isZh ? "截至目前您的平均分配得分" : "Your average allocation score so far"}: <strong>${avgBrier}</strong></p>` : ""}
            <p style="font-size:13px;color:#475569;">${isZh ? "请同时认真完成空间点阵记忆与筹码分配（点阵正确率将计入数据质检）。" : "Please perform both the dot-matrix memory task and the chip allocation carefully."}</p>
          </div>`;
        },
        choices: [isZh ? `开始第 ${bIdx + 1} 区块` : `Start Block ${bIdx + 1}`],
        button_html: (choice) => `<button type="button" class="btn-primary">${choice}</button>`,
      });

      blk.items.forEach((item) => {
        trialCounter += 1;
        const tNum = trialCounter;
        const dots = sampleDots(isHigh ? 4 : 1);

        timeline.push({
          type: jsPsychDotMatrixPlugin,
          mode: "encode",
          dots: dots,
          duration_ms: 1500,
          load_level: blk.load,
          block_label: isZh ? `区块 ${bIdx + 1}/${blocks.length} · 第 ${tNum}/${totalTrials} 题` : `Block ${bIdx + 1}/${blocks.length} · Trial ${tNum}/${totalTrials}`,
          title: isHigh ? (isZh ? "高负荷（记住 4 点）" : "High Load (4 dots)") : (isZh ? "低负荷（记住 1 点）" : "Low Load (1 dot)"),
          prompt: isZh ? "请记住蓝点位置（1.5 秒）" : "Memorize the blue dot position(s) (1.5 s)",
        });

        timeline.push({
          type: jsPsychChipAllocatorPlugin,
          item: item,
          lang: runCfg.lang,
          load_level: blk.load,
          block_idx: bIdx,
          trial_num: tNum,
          total_trials: totalTrials,
          is_practice: false,
        });

        timeline.push({
          type: jsPsychDotMatrixPlugin,
          mode: "recall",
          dots: dots,
          load_level: blk.load,
          block_label: isZh ? `区块 ${bIdx + 1}/${blocks.length} · 第 ${tNum}/${totalTrials} 题` : `Block ${bIdx + 1}/${blocks.length} · Trial ${tNum}/${totalTrials}`,
          title: isZh ? "点阵还原" : "Dot Matrix Recall",
          prompt: isZh ? `请点击还原刚刚的 ${dots.length} 个蓝点位置：` : `Recall the ${dots.length} blue dot position(s):`,
          submit_label: isZh ? "确认" : "Submit",
          clear_label: isZh ? "重选" : "Clear",
        });
      });
    });

    // 4. Individual-Difference Moderators (Part 2)
    // 4a. Mini Symmetry Span (WM)
    const symSets = runCfg.demoMode ? DATA.symspan_trials.slice(0, 2) : DATA.symspan_trials;
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<div class="exp-card">
        <h2 style="margin-top:0;">${isZh ? "第二部分（1/3）：非言语空间工作记忆测验" : "Part 2 (1/3): Non-Verbal Symmetry Span"}</h2>
        <p>${isZh ? "每组将交替出现“判断黑白图形是否左右对称”和“记住红格位置”。每组结束时请按<strong>先后顺序</strong>点出红格位置。"
                  : "You will alternate between judging vertical symmetry of black/white grids and remembering red square positions. At the end of each set, recall the red squares in exact order."}</p>
      </div>`,
      choices: [isZh ? "开始空间工作记忆测验" : "Start Symmetry Span"],
      button_html: (choice) => `<button type="button" class="btn-primary">${choice}</button>`,
    });
    symSets.forEach((s, idx) => {
      timeline.push({
        type: jsPsychSymmetrySpanPlugin,
        targets: s.targets,
        lang: runCfg.lang,
        set_idx: idx + 1,
        total_sets: symSets.length,
      });
    });

    // 4b. 9-Item SVG Matrix Reasoning (Gf)
    const gfItems = runCfg.demoMode ? DATA.gf_9.slice(0, 3) : DATA.gf_9;
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<div class="exp-card">
        <h2 style="margin-top:0;">${isZh ? "第二部分（2/3）：图形矩阵推理测验（Gf）" : "Part 2 (2/3): Matrix Reasoning (Gf)"}</h2>
        <p>${isZh ? `共 ${gfItems.length} 题。每题请观察 3×3 图形矩阵的行列变化规律，从下方 6 个选项中点击最符合问号处的一项。`
                  : `${gfItems.length} items. Inspect the 3×3 pattern rules and click the best-fitting option for the missing '?' cell.`}</p>
      </div>`,
      choices: [isZh ? "开始图形推理测验" : "Start Matrix Reasoning"],
      button_html: (choice) => `<button type="button" class="btn-primary">${choice}</button>`,
    });
    gfItems.forEach((gf, idx) => {
      timeline.push({
        type: jsPsychHtmlButtonResponse,
        stimulus: `<div class="exp-card">
          <div class="exp-header">
            <span>${isZh ? `图形推理（${idx + 1}/${gfItems.length}）` : `Matrix Reasoning (${idx + 1}/${gfItems.length})`}</span>
            <span class="badge">${gf.id}</span>
          </div>
          <div class="gf-grid">
            ${gf.grid.join("")}
            <div class="gf-missing">?</div>
          </div>
          <div style="text-align:center;font-size:14px;color:#475569;margin-bottom:6px;">${isZh ? "请选择最符合规律的图形：" : "Select the option that completes the pattern:"}</div>
        </div>`,
        choices: gf.options,
        button_layout: "grid",
        grid_rows: 2,
        grid_columns: 3,
        button_html: (choice) => `<button type="button" class="gf-opt-btn">${choice}</button>`,
        data: { task_part: "gf_matrix", gf_id: gf.id, gf_rule: gf.rule, gf_answer: gf.answer },
        on_finish: (d) => { d.gf_correct = d.response === d.gf_answer ? 1 : 0; },
      });
    });

    // 4c. Bilingual LEXTALE (Gc)
    const lexPool = shuffle(isZh ? DATA.lextale_zh : DATA.lextale_en);
    const lexItems = runCfg.demoMode ? lexPool.slice(0, 6) : lexPool;
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: `<div class="exp-card">
        <h2 style="margin-top:0;">${isZh ? "第二部分（3/3）：词汇判断测验（Gc）" : "Part 2 (3/3): Lexical Decision Task (Gc)"}</h2>
        <p>${isZh ? `共 ${lexItems.length} 个词条。请快速判断屏幕中央出现的词是否为<strong>真实存在的标准汉语词</strong>（部分词条为生造假词）。`
                  : `${lexItems.length} items. Decide whether each string is an <strong>existing English word</strong> or a plausible non-word.`}</p>
      </div>`,
      choices: [isZh ? "开始词汇测验" : "Start Lexical Decision"],
      button_html: (choice) => `<button type="button" class="btn-primary">${choice}</button>`,
    });
    lexItems.forEach((lx, idx) => {
      timeline.push({
        type: jsPsychHtmlButtonResponse,
        stimulus: `<div class="exp-card" style="text-align:center;padding:34px 24px;">
          <div class="exp-header">
            <span>${isZh ? `词汇判断（${idx + 1}/${lexItems.length}）` : `Lexical Decision (${idx + 1}/${lexItems.length})`}</span>
            <span class="badge">LEXTALE-${isZh ? "ZH" : "EN"}</span>
          </div>
          <div class="lex-word-stage">${lx.item}</div>
        </div>`,
        choices: isZh ? ["是真实词汇", "不是真实词汇（假词）"] : ["Real Word", "Non-Word"],
        button_html: (choice, idx) => `<button type="button" class="${idx === 0 ? "btn-primary" : "btn-secondary"} lex-choice-btn">${choice}</button>`,
        data: { task_part: "gc_lextale", lex_item: lx.item, is_word: lx.is_word },
        on_finish: (d) => {
          const saidWord = d.response === 0;
          d.lex_correct = saidWord === d.is_word ? 1 : 0;
        },
      });
    });

    // 5. Final Upload, Debrief & Zero-Data-Loss Fallback Screen
    timeline.push({
      type: jsPsychHtmlButtonResponse,
      stimulus: () => {
        experimentActive = false;
        window.removeEventListener("blur", onBlur);
        document.removeEventListener("visibilitychange", onVisChange);

        const mainTrials = jsPsych.data.get().filter({ task_part: "main_allocator" }).values();
        const dotTrials = jsPsych.data.get().filter({ task_part: "dot_matrix_recall" }).values().slice(2);
        const ssTrials = jsPsych.data.get().filter({ task_part: "symspan" }).values();
        const gfTrials = jsPsych.data.get().filter({ task_part: "gf_matrix" }).values();
        const gcTrials = jsPsych.data.get().filter({ task_part: "gc_lextale" }).values();

        const meanBrier = mainTrials.length ? (mainTrials.reduce((a, r) => a + r.brier_score, 0) / mainTrials.length) : 0;
        const meanDot = dotTrials.length ? (dotTrials.reduce((a, r) => a + r.dot_prop_correct, 0) / dotTrials.length) : 0;
        const meanPd = mainTrials.length ? (mainTrials.reduce((a, r) => a + r.p_excluded_d, 0) / mainTrials.length) : 0;

        const ssHits = ssTrials.reduce((a, r) => a + r.serial_hits, 0);
        const ssTot = ssTrials.reduce((a, r) => a + r.set_size, 0);
        const gfHits = gfTrials.reduce((a, r) => a + r.gf_correct, 0);

        const words = gcTrials.filter((r) => r.is_word);
        const nonwords = gcTrials.filter((r) => !r.is_word);
        const wAcc = words.length ? words.filter((r) => r.lex_correct === 1).length / words.length : 0;
        const nwAcc = nonwords.length ? nonwords.filter((r) => r.lex_correct === 1).length / nonwords.length : 0;
        const lextaleScore = 50.0 * (wAcc + nwAcc);

        jsPsych.data.addProperties({
          symspan_score: ssTot ? Number((ssHits / ssTot).toFixed(4)) : 0,
          symspan_raw_hits: ssHits,
          gf_score: gfTrials.length ? Number((gfHits / gfTrials.length).toFixed(4)) : 0,
          gf_raw_hits: gfHits,
          gc_lextale_score: Number(lextaleScore.toFixed(2)),
          mean_brier_score: Number(meanBrier.toFixed(2)),
          mean_dot_recall: Number(meanDot.toFixed(4)),
          mean_p_excluded_d: Number(meanPd.toFixed(4)),
          window_blur_count: windowBlurCount,
          completion_code: urlMeta.completionCode || CFG.COMPLETION_CODE,
          finished_at_iso: new Date().toISOString(),
        });

        return `<div class="exp-card">
          <h2 style="margin-top:0;">${isZh ? "实验全部完成，衷心感谢！" : "Experiment Complete — Thank You!"}</h2>
          <div id="upload-status-box" class="status-box status-uploading">
            ${isZh ? "正在保存并上传您的匿名实验数据，请勿关闭页面……" : "Saving and uploading your anonymous data — please do not close this tab..."}
          </div>
          <div class="kpi-grid">
            <div class="kpi-tile">
              <div class="kpi-val">${meanBrier.toFixed(1)} / 100</div>
              <div class="kpi-lbl">${isZh ? "筹码分配得分" : "Allocation Score"}</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-val">${(meanDot * 100).toFixed(1)}%</div>
              <div class="kpi-lbl">${isZh ? "蓝点记忆正确率" : "Dot Memory Accuracy"}</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-val">${ssHits} / ${ssTot}</div>
              <div class="kpi-lbl">${isZh ? "空间记忆测验" : "Spatial Span"}</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-val">${gfHits} / ${gfTrials.length}</div>
              <div class="kpi-lbl">${isZh ? "图形规律推理" : "Pattern Reasoning"}</div>
            </div>
            <div class="kpi-tile">
              <div class="kpi-val">${lextaleScore.toFixed(1)} / 100</div>
              <div class="kpi-lbl">${isZh ? "词汇判断测验" : "Lexical Decision"}</div>
            </div>
          </div>
          <div id="debrief-actions" style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px;">
            <button type="button" id="btn-dl-csv" class="btn-secondary">${isZh ? "下载 CSV 备份" : "Download CSV Backup"}</button>
            <button type="button" id="btn-dl-json" class="btn-secondary">${isZh ? "下载 JSON 备份" : "Download JSON Backup"}</button>
            <span id="redirect-slot"></span>
          </div>
        </div>`;
      },
      choices: [],
      on_load: () => {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const safePid = runCfg.pid.replace(/[^a-zA-Z0-9_-]/g, "_");
        const base = `exp6a_${safePid}_L${runCfg.listId}_${runCfg.lang}_${stamp}`;
        const csvStr = jsPsych.data.get().csv();
        const jsonStr = jsPsych.data.get().json(true);
        const completionCode = urlMeta.completionCode || CFG.COMPLETION_CODE || "";

        const statusBox = document.getElementById("upload-status-box");
        const btnCsv = document.getElementById("btn-dl-csv");
        const btnJson = document.getElementById("btn-dl-json");
        const redirSlot = document.getElementById("redirect-slot");

        btnCsv.addEventListener("click", () => downloadFile(`${base}.csv`, csvStr, "text/csv;charset=utf-8;"));
        btnJson.addEventListener("click", () => downloadFile(`${base}.json`, jsonStr, "application/json;charset=utf-8;"));

        const attachCopyHandler = () => {
          const copyBtn = document.getElementById("btn-copy-code");
          if (!copyBtn) return;
          const codeEl = document.getElementById("voucher-code") || document.getElementById("completion-code-pill");
          const copyValue = (codeEl && codeEl.dataset.completionCode) ? codeEl.dataset.completionCode : completionCode;
          const originalLabel = copyBtn.textContent;
          copyBtn.addEventListener("click", () => {
            const done = () => {
              copyBtn.textContent = isZh ? "已复制" : "Copied";
              setTimeout(() => { copyBtn.textContent = originalLabel; }, 1500);
            };
            const fallbackCopy = () => {
              const ta = document.createElement("textarea");
              ta.value = copyValue;
              ta.style.position = "fixed";
              ta.style.opacity = "0";
              document.body.appendChild(ta);
              ta.select();
              try { document.execCommand("copy"); } catch (_) {}
              ta.remove();
              done();
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(copyValue).then(done).catch(fallbackCopy);
            } else {
              fallbackCopy();
            }
          });
        };

        const completionCodeHtml = completionCode
          ? (isZh
              ? `<div style="margin-top:8px;">您的实验完成码为：</div>
                 <div class="code-pill" id="completion-code-pill" data-completion-code="${escapeHtml(completionCode)}">${escapeHtml(completionCode)}</div>
                 <button type="button" id="btn-copy-code" class="btn-secondary" style="margin:6px 0 10px 0;">复制完成码</button>`
              : `<div style="margin-top:8px;">Your completion code is:</div>
                 <div class="code-pill" id="completion-code-pill" data-completion-code="${escapeHtml(completionCode)}">${escapeHtml(completionCode)}</div>
                 <button type="button" id="btn-copy-code" class="btn-secondary" style="margin:6px 0 10px 0;">Copy code</button>`)
          : "";

        const runUpload = (uploadFilename) => uploadToDataPipe(uploadFilename, csvStr).then((res) => {
          if (res.ok) {
            statusBox.className = "status-box status-success";
            const shownCodeBlock = isZhVoucherScope
              ? buildZhVoucherHtml(completionCode, isDemoMode, formatLocalTimestamp(new Date()))
              : completionCodeHtml;
            statusBox.innerHTML = isZh
              ? `<strong>✓ 数据已安全上传至研究服务器</strong>（第 ${res.attempts} 次尝试成功）。${shownCodeBlock}
                 <div style="font-size:13px;">${isZhVoucherScope ? "请完整截图上方领奖凭证卡片并发送给研究人员核验。" : "请复制上述完成码返回招募平台核销，或保留页面并关闭。"}</div>`
              : `<strong>✓ Data successfully uploaded to the research server</strong> (attempt ${res.attempts}).${shownCodeBlock}
                 <div style="font-size:13px;">Copy the code above to verify your participation.</div>`;
            attachCopyHandler();
            if (urlMeta.redirectUrl) {
              if (runCfg.demoMode) {
                redirSlot.innerHTML = `<div id="redirect-target" class="status-box status-warn" style="margin-top:10px;flex-basis:100%;">${isZh ? "Demo：仅展示目标回跳 URL（不触发真实外链跳转）" : "Demo only: redirect target shown, no external navigation"}: <code id="redirect-url-text">${escapeHtml(urlMeta.redirectUrl)}</code></div>`;
              } else {
                const platformLabel =
                  urlMeta.platform === "prolific"
                    ? "Return to Prolific"
                    : urlMeta.platform === "connect"
                    ? "Return to CloudResearch Connect"
                    : (isZh ? "返回招募平台" : "Return to Platform");
                redirSlot.innerHTML = `<a id="return-to-platform" href="${escapeHtml(urlMeta.redirectUrl)}" class="btn-highlight" style="text-decoration:none;display:inline-block;">${platformLabel}</a><span id="redirect-countdown" style="align-self:center;font-size:13px;color:#334155;"></span>`;
                let remaining = 5;
                const cd = document.getElementById("redirect-countdown");
                const tick = () => {
                  if (remaining <= 0) {
                    window.location.assign(urlMeta.redirectUrl);
                    return;
                  }
                  if (cd) cd.textContent = isZh ? `${remaining} 秒后自动返回招募平台…` : `Returning to platform in ${remaining}s…`;
                  remaining -= 1;
                  setTimeout(tick, 1000);
                };
                tick();
              }
            } else if (runCfg.demoMode && urlMeta.redirectBlocked) {
              redirSlot.innerHTML = `<div id="redirect-blocked" class="status-box status-warn" style="margin-top:10px;flex-basis:100%;">${isZh ? "回跳 URL 被白名单拒绝：" : "Redirect URL rejected by allowlist:"} <code>${escapeHtml(urlMeta.redirectRaw)}</code></div>`;
            }
          } else if (res.mode === "offline_unconfigured") {
            statusBox.className = "status-box status-warn";
            statusBox.innerHTML = isZh
              ? `<strong>本地/离线采集模式</strong>（尚未配置 OSF DataPipe Experiment ID）。<br/>
                 请务必点击下方高亮按钮下载您的 CSV 数据文件并发送至 yudongxing@sandau.edu.cn！`
              : `<strong>Local / Offline Mode</strong> (OSF DataPipe Experiment ID is not configured).<br/>
                 Please click the highlighted button below to save your CSV data file and email it to yudongxing@sandau.edu.cn.`;
            btnCsv.className = "btn-highlight";
          } else {
            statusBox.className = "status-box status-error";
            statusBox.innerHTML = isZh
              ? `<strong>⚠ 云端上传失败（已自动重试 3 次）</strong>：<code>${escapeHtml(res.error)}</code><br/>
                 <strong>请勿关闭页面！</strong>请立即点击下方绿色高亮按钮下载 CSV 数据备份并发送至 <strong>yudongxing@sandau.edu.cn</strong>${isZhVoucherScope ? "" : `，同时记下完成码 <strong>${escapeHtml(completionCode)}</strong>`}。`
              : `<strong>⚠ Cloud upload failed after 3 retries</strong>: <code>${escapeHtml(res.error)}</code><br/>
                 <strong>Do not close this tab!</strong> Click the highlighted button below to download your CSV backup and email it to <strong>yudongxing@sandau.edu.cn</strong> (completion code: <strong>${escapeHtml(completionCode)}</strong>).`;
            btnCsv.className = "btn-highlight";
          }
        });

        if (isZhVoucherScope ? isDemoMode : runCfg.demoMode) {
          statusBox.className = "status-box status-warn";
          statusBox.innerHTML = isZh
            ? `<strong>调试预览模式（Demo）</strong>：默认未自动上传，以免污染正式 Google Drive 数据目录。<br/>
               ${isZhVoucherScope ? `<span class="voucher-demo-warn">⚠ 当前为演示模式，未上传数据，不发放领奖编号（DEMO-仅演示不可领奖）</span><br/>` : ""}
               如需端到端验证 DataPipe → Google Drive 链路，请点击下方按钮发送 1 份带 <code>TEST_DEMO_</code> 前缀的测试文件。`
            : `<strong>Demo Preview Mode</strong>: Auto-upload skipped to keep your production Google Drive folder clean.<br/>
               Click the button below to send one <code>TEST_DEMO_</code> test file to verify the live DataPipe → Google Drive pipeline.`;
          const testBtn = document.createElement("button");
          testBtn.type = "button";
          testBtn.className = "btn-highlight";
          testBtn.textContent = isZh ? "发送测试文件到 DataPipe" : "Send TEST_DEMO to DataPipe";
          testBtn.addEventListener("click", () => {
            testBtn.disabled = true;
            statusBox.className = "status-box status-uploading";
            statusBox.textContent = isZh ? "正在向 DataPipe 发送 TEST_DEMO 测试文件……" : "Uploading TEST_DEMO file to DataPipe...";
            runUpload(`TEST_DEMO_${base}.csv`);
          });
          redirSlot.appendChild(testBtn);
        } else {
          runUpload(`${base}.csv`);
        }
      },
    });

    jsPsych.run(timeline);
  }

  // Initial Setup Screen (Clean Participant View by default; Researcher Controls ONLY via ?mode=researcher|demo)
  document.addEventListener("DOMContentLoaded", () => {
    const appEl = document.getElementById("launcher-root");

    // Guard if vendor scripts were not fetched yet
    if (typeof window.initJsPsych !== "function" || typeof window.jsPsychHtmlButtonResponse === "undefined") {
      appEl.innerHTML = `<div class="jspsych-content"><div class="exp-card">
        <h2 style="margin-top:0;color:#b91c1c;">Missing Self-Hosted jsPsych 8 Vendor Files</h2>
        <p>Please run <code>python fetch_vendor.py</code> once in the project root to download the self-hosted jsPsych 8 assets into <code>web/vendor/</code> and sync <code>docs/</code>.</p>
      </div></div>`;
      return;
    }

    const url = getUrlParams();
    const initLang = url.langParam || CFG.DEFAULT_LANG || "zh";
    const isZhInit = initLang === "zh";
    const autoPid = url.pidParam || generateAutoPid();
    const narrowScreen = window.innerWidth < (CFG.MIN_VIEWPORT_WIDTH || 760);

    const narrowBanner = narrowScreen
      ? `<div class="status-box status-warn">
          ${isZhInit
            ? `⚠ 检测到当前屏幕宽度较窄（${window.innerWidth}px < ${CFG.MIN_VIEWPORT_WIDTH}px）。本实验含 4×4 点阵与 12 枚筹码交互，强烈建议使用电脑或横屏平板访问。`
            : `⚠ Narrow viewport detected (${window.innerWidth}px < ${CFG.MIN_VIEWPORT_WIDTH}px). Please use a desktop/laptop or landscape tablet for the 4×4 dot matrix and 12-chip allocator.`}
         </div>`
      : "";

    if (url.isResearcher) {
      const randList = url.listParam !== null ? url.listParam : Math.floor(Math.random() * 4);
      appEl.innerHTML = `<div class="jspsych-content"><div class="exp-card">
        <div class="exp-header">
          <span><strong>Experiment 6A</strong> · Release v3.2 (Researcher / Debug Mode)</span>
          <span class="badge">${CFG.DATAPIPE_EXPERIMENT_ID ? "DataPipe Active" : "Offline / Local Mode"}</span>
        </div>
        <h2 style="margin-top:0;">实验 6A 调试控制台 / Researcher Launcher</h2>
        ${narrowBanner}
        <div class="form-grid">
          <div class="form-field">
            <label for="cfg-lang">实验语言 / Language</label>
            <select id="cfg-lang">
              <option value="zh" ${initLang === "zh" ? "selected" : ""}>中文（48 题 + LEXTALE-ZH）</option>
              <option value="en" ${initLang === "en" ? "selected" : ""}>English (48 EN Items + LEXTALE-EN)</option>
            </select>
          </div>
          <div class="form-field">
            <label for="cfg-pid">被试编号 / Participant ID</label>
            <input id="cfg-pid" type="text" value="${autoPid}" />
          </div>
          <div class="form-field">
            <label for="cfg-list">拉丁方列表 / Latin-Square List (0–3)</label>
            <select id="cfg-list">
              <option value="0" ${randList === 0 ? "selected" : ""}>List 0: A-Low / B-High (L-H-H-L)</option>
              <option value="1" ${randList === 1 ? "selected" : ""}>List 1: B-Low / A-High (L-H-H-L)</option>
              <option value="2" ${randList === 2 ? "selected" : ""}>List 2: A-High / B-Low (H-L-L-H)</option>
              <option value="3" ${randList === 3 ? "selected" : ""}>List 3: B-High / A-Low (H-L-L-H)</option>
            </select>
          </div>
          <div class="form-field">
            <label for="cfg-mode">运行模式 / Run Mode</label>
            <select id="cfg-mode">
              <option value="full" ${!url.isDemoDefault ? "selected" : ""}>正式完整版（48 主试次 + 全套调节测验）</option>
              <option value="demo" ${url.isDemoDefault ? "selected" : ""}>快速预览版（4 主试次 + 精简测验）</option>
            </select>
          </div>
        </div>
        <div style="margin-top:16px;">
          <button type="button" class="btn-primary" id="btn-launch">启动实验 / Launch jsPsych 8</button>
        </div>
      </div></div>`;

      document.getElementById("btn-launch").addEventListener("click", () => {
        const runCfg = {
          lang: document.getElementById("cfg-lang").value,
          pid: (document.getElementById("cfg-pid").value || autoPid).trim(),
          listId: parseInt(document.getElementById("cfg-list").value, 10),
          listSource: "researcher_ui",
          demoMode: document.getElementById("cfg-mode").value === "demo",
        };
        appEl.innerHTML = "";
        launchExperiment(runCfg);
      });
      return;
    }

    // Clean Participant Welcome Screen (v3.2: warm, balanced 3-tile layout, silent auto-ID, live ZH/EN switch)
    let currentLang = initLang;

    function renderWelcome() {
      const isZh = currentLang === "zh";
      const narrowMsg = narrowScreen
        ? `<div class="status-box status-warn">
            ${isZh
              ? `提示：当前屏幕宽度较窄（${window.innerWidth}px）。本体验包含 4×4 蓝点记忆格与筹码互动，建议使用电脑或横屏平板以获得最佳效果。`
              : `Note: Your screen is narrow (${window.innerWidth}px). For the best experience with the 4×4 grid and chip controls, we recommend a desktop, laptop, or landscape tablet.`}
           </div>`
        : "";

      const langSwitcher = url.langParam
        ? `<span class="badge">${isZh ? "约 20–25 分钟" : "~40–45 min"}</span>`
        : `<div class="lang-toggle-group" role="group" aria-label="Language">
             <button type="button" class="lang-pill ${isZh ? "active" : ""}" data-lang="zh">中文</button>
             <button type="button" class="lang-pill ${!isZh ? "active" : ""}" data-lang="en">English</button>
           </div>`;

      appEl.innerHTML = `<div class="jspsych-content"><div class="exp-card">
        <div class="exp-header">
          <span>${isZh ? "日常语言与认知互动研究" : "Everyday Language &amp; Cognition Study"}</span>
          ${langSwitcher}
        </div>
        <h2 class="exp-title">${isZh ? "欢迎参加生活小故事与记忆互动体验" : "Welcome to the Everyday Stories &amp; Memory Experience"}</h2>
        <p class="welcome-lead">
          ${isZh
            ? "这不是考试，不考专业知识，也没有答错扣分的压力——只需在安静环境下，凭日常阅读直觉轻松完成即可。"
            : "This is not a test and requires no specialist knowledge—simply relax in a quiet spot and respond using your everyday reading intuition."}
        </p>
        ${narrowMsg}
        <div class="welcome-highlights">
          <div class="welcome-tile">
            <div class="welcome-tile-head">${isZh ? "约 20–25 分钟" : "~40–45 Minutes"}</div>
            <div class="welcome-tile-body">${isZh ? "建议在电脑或横屏平板的浏览器中一次顺畅完成。" : "Best completed in one sitting on a desktop, laptop, or landscape tablet."}</div>
          </div>
          <div class="welcome-tile">
            <div class="welcome-tile-head">${isZh ? "两部分趣味任务" : "Two Short Parts"}</div>
            <div class="welcome-tile-body">${isZh ? "先做 48 个生活小场景筹码分配，再做 3 组简短的图形与词语小测验。" : "48 brief everyday stories with chip allocation, followed by 3 quick visual &amp; word mini-tasks."}</div>
          </div>
          <div class="welcome-tile">
            <div class="welcome-tile-head">${isZh ? "全程匿名自愿" : "Anonymous &amp; Voluntary"}</div>
            <div class="welcome-tile-body">${isZh ? "不收集姓名或联系方式，数据仅用于学术分析，随时可以退出。" : "No personal contact info is collected; data is used solely for academic research."}</div>
          </div>
        </div>
        <div class="welcome-footer">
          <span class="session-meta">${isZh ? `系统已自动生成匿名编号：${autoPid}` : `Auto-assigned anonymous ID: ${autoPid}`}</span>
          <button type="button" class="btn-primary" id="btn-launch">${isZh ? "查看玩法说明 →" : "See How It Works →"}</button>
        </div>
      </div></div>`;

      appEl.querySelectorAll(".lang-pill").forEach((el) => {
        el.addEventListener("click", () => {
          currentLang = el.dataset.lang;
          renderWelcome();
        });
      });

      document.getElementById("btn-launch").addEventListener("click", async () => {
        const btn = document.getElementById("btn-launch");
        btn.disabled = true;
        btn.textContent = isZh ? "正在准备……" : "Preparing...";
        const { listId, listSource } = await resolveLatinList(url.listParam, null);
        appEl.innerHTML = "";
        launchExperiment({
          lang: currentLang,
          pid: autoPid,
          listId: listId,
          listSource: listSource,
          demoMode: false,
        });
      });
    }

    renderWelcome();
  });
})();

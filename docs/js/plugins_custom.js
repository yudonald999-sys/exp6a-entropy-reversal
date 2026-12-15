/* Custom jsPsych 8 plugins for Experiment 6A:
 * 1) jsPsychDotMatrixPlugin      : 4x4 visuospatial dot-matrix encode & recall
 * 2) jsPsychChipAllocatorPlugin  : 12-chip equal-action probability allocator (anti-artifact)
 * 3) jsPsychSymmetrySpanPlugin   : Non-verbal Symmetry Span (WM moderator)
 */
(function () {
  "use strict";

  function shannonEntropyBits(probs) {
    let h = 0.0;
    for (let i = 0; i < probs.length; i++) {
      const p = probs[i];
      if (p > 0) h -= p * Math.log2(p);
    }
    return h;
  }

  function expectedBrierScore(qProbs, trueProbs) {
    // Strictly proper quadratic score in [0, 100]
    let ev = 0.0;
    for (let y = 0; y < trueProbs.length; y++) {
      if (trueProbs[y] <= 0) continue;
      let sq = 0.0;
      for (let k = 0; k < qProbs.length; k++) {
        const diff = qProbs[k] - (k === y ? 1.0 : 0.0);
        sq += diff * diff;
      }
      ev += trueProbs[y] * 100.0 * (1.0 - 0.5 * sq);
    }
    return ev;
  }

  // =========================================================================
  // 1. 4x4 Visuospatial Dot Matrix Plugin (Encode OR Recall)
  // =========================================================================
  class DotMatrixPlugin {
    static info = {
      name: "exp6a-dot-matrix",
      version: "1.0.0",
      parameters: {
        mode: { type: "STRING", default: "encode" }, // 'encode' | 'recall'
        dots: { type: "OBJECT", default: [] },       // array of cell indices 0..15
        duration_ms: { type: "INT", default: 1500 },
        title: { type: "STRING", default: "" },
        prompt: { type: "STRING", default: "" },
        submit_label: { type: "STRING", default: "Submit" },
        clear_label: { type: "STRING", default: "Clear" },
        load_level: { type: "STRING", default: "low" },
        block_label: { type: "STRING", default: "" },
      },
    };

    constructor(jsPsych) {
      this.jsPsych = jsPsych;
    }

    trial(display_element, trial) {
      const t0 = performance.now();
      const targetSet = new Set(trial.dots);
      const nTarget = trial.dots.length;
      const badgeCls = trial.load_level === "high" ? "badge badge-high" : "badge badge-low";

      const timerHtml = trial.mode === "encode"
        ? `<div class="encode-timer-track"><div class="encode-timer-bar" id="dm-timer-bar"></div></div>`
        : "";
      let html = `<div class="exp-card">
        <div class="exp-header">
          <span>${trial.block_label}</span>
          <span class="${badgeCls}">${trial.title}</span>
        </div>
        <div class="matrix-wrap">
          <div style="font-size:15px;font-weight:600;margin-bottom:4px;color:#1e293b;">${trial.prompt}</div>
          ${timerHtml}
          <div class="dot-grid" id="dm-grid">`;

      for (let i = 0; i < 16; i++) {
        const active = trial.mode === "encode" && targetSet.has(i) ? "active" : "";
        const ro = trial.mode === "encode" ? "readonly" : "";
        html += `<div class="dot-cell ${active} ${ro}" data-idx="${i}"><div class="dot-circle"></div></div>`;
      }
      html += `</div>`;

      if (trial.mode === "recall") {
        html += `<div id="dm-counter" style="font-size:14px;color:#475569;margin-bottom:12px;">0 / ${nTarget}</div>
          <div style="display:flex;gap:12px;">
            <button type="button" class="btn-secondary" id="dm-clear">${trial.clear_label}</button>
            <button type="button" class="btn-primary" id="dm-submit" disabled>${trial.submit_label}</button>
          </div>`;
      }
      html += `</div></div>`;
      display_element.innerHTML = html;

      if (trial.mode === "encode") {
        const barEl = display_element.querySelector("#dm-timer-bar");
        if (barEl) {
          barEl.style.transition = `width ${trial.duration_ms}ms linear`;
          requestAnimationFrame(() => { barEl.style.width = "0%"; });
        }
        this.jsPsych.pluginAPI.setTimeout(() => {
          this.jsPsych.finishTrial({
            task_part: "dot_matrix_encode",
            load_level: trial.load_level,
            target_dots: trial.dots.slice(),
            rt: Math.round(performance.now() - t0),
          });
        }, trial.duration_ms);
        return;
      }

      const selected = new Set();
      const cells = display_element.querySelectorAll(".dot-cell");
      const counter = display_element.querySelector("#dm-counter");
      const submitBtn = display_element.querySelector("#dm-submit");
      const clearBtn = display_element.querySelector("#dm-clear");

      const updateUI = () => {
        counter.textContent = `${selected.size} / ${nTarget}`;
        submitBtn.disabled = selected.size !== nTarget;
      };

      cells.forEach((cell) => {
        cell.addEventListener("click", () => {
          const idx = parseInt(cell.dataset.idx, 10);
          if (selected.has(idx)) {
            selected.delete(idx);
            cell.classList.remove("active");
          } else if (selected.size < nTarget) {
            selected.add(idx);
            cell.classList.add("active");
          }
          updateUI();
        });
      });

      clearBtn.addEventListener("click", () => {
        selected.clear();
        cells.forEach((c) => c.classList.remove("active"));
        updateUI();
      });

      submitBtn.addEventListener("click", () => {
        const resp = Array.from(selected).sort((a, b) => a - b);
        let hits = 0;
        resp.forEach((idx) => { if (targetSet.has(idx)) hits++; });
        const exact = hits === nTarget && resp.length === nTarget ? 1 : 0;
        const propCorrect = nTarget > 0 ? hits / nTarget : 1.0;
        this.jsPsych.finishTrial({
          task_part: "dot_matrix_recall",
          load_level: trial.load_level,
          target_dots: trial.dots.slice(),
          recalled_dots: resp,
          dot_hits: hits,
          dot_n_target: nTarget,
          dot_prop_correct: Number(propCorrect.toFixed(4)),
          dot_exact_correct: exact,
          rt: Math.round(performance.now() - t0),
        });
      });
    }
  }

  // =========================================================================
  // 2. 12-Chip Equal-Action Probability Allocator Plugin
  // =========================================================================
  class ChipAllocatorPlugin {
    static info = {
      name: "exp6a-chip-allocator",
      version: "1.0.0",
      parameters: {
        item: { type: "OBJECT", default: null },
        lang: { type: "STRING", default: "zh" },
        load_level: { type: "STRING", default: "low" },
        block_idx: { type: "INT", default: 0 },
        trial_num: { type: "INT", default: 1 },
        total_trials: { type: "INT", default: 48 },
        is_practice: { type: "BOOL", default: false },
        n_chips: { type: "INT", default: 12 },
      },
    };

    constructor(jsPsych) {
      this.jsPsych = jsPsych;
    }

    trial(display_element, trial) {
      const t0 = performance.now();
      const it = trial.item;
      const isZh = trial.lang === "zh";
      const N = trial.n_chips;

      // Randomize display order of the 4 options per trial (eliminates positional bias)
      const perm = [0, 1, 2, 3];
      for (let i = perm.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }

      const text = isZh ? it.zh_text : it.en_text;
      const question = isZh ? it.zh_question : it.en_question;
      const opts = isZh ? it.zh_options : it.en_options;
      const letters = ["A", "B", "C", "D"];

      const headerLeft = trial.is_practice
        ? (isZh ? `练习题 ${trial.trial_num} / ${trial.total_trials}` : `Practice ${trial.trial_num} / ${trial.total_trials}`)
        : (isZh ? `正式题 ${trial.trial_num} / ${trial.total_trials}（区块 ${trial.block_idx + 1}/4）`
                : `Trial ${trial.trial_num} / ${trial.total_trials} (Block ${trial.block_idx + 1}/4)`);
      const loadTag = trial.load_level === "high"
        ? (isZh ? "高空间负荷（记4点）" : "High Spatial Load (4 dots)")
        : (isZh ? "低空间负荷（记1点）" : "Low Spatial Load (1 dot)");
      const badgeCls = trial.load_level === "high" ? "badge badge-high" : "badge badge-low";

      const barHint = isZh
        ? `请点击 + / − 将全部 <strong>${N} 枚筹码</strong>分配给下方选项（每点击 +1 放置 1 枚，全部分完方可提交）`
        : `Click + / − to allocate all <strong>${N} chips</strong> across the options below (1 click = 1 chip; allocate all ${N} to submit)`;

      let html = `<div class="exp-card">
        <div class="exp-header">
          <span>${headerLeft}</span>
          <span class="${badgeCls}">${loadTag}</span>
        </div>
        <div class="scenario-box">${text}</div>
        <div class="question-line">${question}</div>
        <div class="chip-bar-header">
          <span>${barHint}</span>
          <span class="chip-remaining" id="chip-rem">${isZh ? `剩余：${N} 枚` : `Remaining: ${N}`}</span>
        </div>`;

      for (let dispIdx = 0; dispIdx < 4; dispIdx++) {
        const canonIdx = perm[dispIdx];
        html += `<div class="opt-row" id="opt-row-${dispIdx}">
          <div class="opt-top">
            <div class="opt-label"><span class="opt-letter">${letters[dispIdx]}</span><span>${opts[canonIdx]}</span></div>
            <div class="opt-controls">
              <button type="button" class="chip-btn minus" data-disp="${dispIdx}" aria-label="minus" disabled>−</button>
              <span class="chip-count" id="cnt-${dispIdx}">0 (0%)</span>
              <button type="button" class="chip-btn plus" data-disp="${dispIdx}" aria-label="plus">+</button>
            </div>
          </div>
          <div class="chip-track">
            <div class="chip-dots" id="dots-${dispIdx}">`;
        for (let k = 0; k < N; k++) {
          html += `<span class="chip-dot"></span>`;
        }
        html += `</div>
            <div class="chip-mini-bar"><div class="chip-mini-fill" id="bar-${dispIdx}"></div></div>
          </div>
        </div>`;
      }

      html += `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;">
          <button type="button" class="btn-secondary" id="chip-reset">${isZh ? "重置筹码" : "Reset Chips"}</button>
          <button type="button" class="btn-primary" id="chip-submit" disabled>${isZh ? "确认分配并继续" : "Confirm Allocation"}</button>
        </div>
      </div>`;

      display_element.innerHTML = html;

      const dispCounts = [0, 0, 0, 0];
      let totalClicks = 0;
      let firstClickRt = null;
      const clickTrace = [];

      const remEl = display_element.querySelector("#chip-rem");
      const submitBtn = display_element.querySelector("#chip-submit");
      const resetBtn = display_element.querySelector("#chip-reset");

      const refreshUI = () => {
        const used = dispCounts.reduce((a, b) => a + b, 0);
        const rem = N - used;
        remEl.textContent = rem === 0
          ? (isZh ? "✓ 12 枚已全部分完" : "✓ All 12 chips allocated")
          : (isZh ? `待分配：${rem} 枚` : `Remaining: ${rem}`);
        remEl.classList.toggle("done", rem === 0);
        submitBtn.disabled = rem !== 0;

        for (let d = 0; d < 4; d++) {
          const c = dispCounts[d];
          display_element.querySelector(`#cnt-${d}`).textContent = `${c} (${Math.round((c / N) * 100)}%)`;
          display_element.querySelector(`#opt-row-${d}`).classList.toggle("has-chips", c > 0);
          const minusBtn = display_element.querySelector(`.chip-btn.minus[data-disp="${d}"]`);
          const plusBtn = display_element.querySelector(`.chip-btn.plus[data-disp="${d}"]`);
          minusBtn.disabled = c === 0;
          plusBtn.disabled = rem === 0;
          const dots = display_element.querySelectorAll(`#dots-${d} .chip-dot`);
          dots.forEach((dot, idx) => dot.classList.toggle("filled", idx < c));
          const fillBar = display_element.querySelector(`#bar-${d}`);
          if (fillBar) fillBar.style.width = `${Math.round((c / N) * 100)}%`;
        }
      };

      display_element.querySelectorAll(".chip-btn.plus").forEach((btn) => {
        btn.addEventListener("click", () => {
          const d = parseInt(btn.dataset.disp, 10);
          const used = dispCounts.reduce((a, b) => a + b, 0);
          if (used < N) {
            const now = Math.round(performance.now() - t0);
            if (firstClickRt === null) firstClickRt = now;
            dispCounts[d] += 1;
            totalClicks += 1;
            clickTrace.push([now, perm[d], 1]);
            refreshUI();
          }
        });
      });

      display_element.querySelectorAll(".chip-btn.minus").forEach((btn) => {
        btn.addEventListener("click", () => {
          const d = parseInt(btn.dataset.disp, 10);
          if (dispCounts[d] > 0) {
            const now = Math.round(performance.now() - t0);
            dispCounts[d] -= 1;
            totalClicks += 1;
            clickTrace.push([now, perm[d], -1]);
            refreshUI();
          }
        });
      });

      resetBtn.addEventListener("click", () => {
        for (let d = 0; d < 4; d++) dispCounts[d] = 0;
        clickTrace.push([Math.round(performance.now() - t0), -1, 0]);
        refreshUI();
      });

      submitBtn.addEventListener("click", () => {
        const rt = Math.round(performance.now() - t0);
        // Map back from randomized display order to canonical order [0, 1, 2, 3]
        const canonChips = [0, 0, 0, 0];
        for (let d = 0; d < 4; d++) {
          canonChips[perm[d]] = dispCounts[d];
        }
        const canonProbs = canonChips.map((c) => c / N);
        const H_bits = shannonEntropyBits(canonProbs);
        const p_excluded = canonProbs[it.excluded_idx];
        const brier = expectedBrierScore(canonProbs, it.true_probs);
        const maxProb = Math.max(...canonProbs);
        const topCanon = canonProbs.indexOf(maxProb);
        const isUnambigCorrect = it.condition === "unambig_nondefault" ? (topCanon === 1 ? 1 : 0) : null;
        const p_heuristic_default = it.condition === "unambig_nondefault" ? canonProbs[0] : null;
        const p_true_nondefault = it.condition === "unambig_nondefault" ? canonProbs[1] : null;

        this.jsPsych.finishTrial({
          task_part: trial.is_practice ? "practice_allocator" : "main_allocator",
          item_id: it.id,
          condition: it.condition,
          subtype: it.subtype,
          domain: it.domain,
          half_set: it.half_set || "P",
          load_level: trial.load_level,
          block_idx: trial.block_idx,
          display_perm: perm,
          chips_c0: canonChips[0],
          chips_c1: canonChips[1],
          chips_c2: canonChips[2],
          chips_c3: canonChips[3],
          entropy_bits: Number(H_bits.toFixed(5)),
          target_H_bits: Number(it.target_H_bits.toFixed(5)),
          p_excluded_d: Number(p_excluded.toFixed(4)),
          p_heuristic_default: p_heuristic_default !== null ? Number(p_heuristic_default.toFixed(4)) : null,
          p_true_nondefault: p_true_nondefault !== null ? Number(p_true_nondefault.toFixed(4)) : null,
          unambig_top1_correct: isUnambigCorrect,
          brier_score: Number(brier.toFixed(2)),
          total_clicks: totalClicks,
          first_click_rt: firstClickRt,
          rt: rt,
          click_trace_len: clickTrace.length,
        });
      });

      refreshUI();
    }
  }

  // =========================================================================
  // 3. Mini Symmetry Span Plugin (Non-Verbal WM Continuous Moderator)
  // =========================================================================
  class SymmetrySpanPlugin {
    static info = {
      name: "exp6a-symmetry-span",
      version: "1.0.0",
      parameters: {
        targets: { type: "OBJECT", default: [] },
        lang: { type: "STRING", default: "zh" },
        set_idx: { type: "INT", default: 1 },
        total_sets: { type: "INT", default: 8 },
      },
    };

    constructor(jsPsych) {
      this.jsPsych = jsPsych;
    }

    _makeSymGrid(isSym) {
      // 8x8 black/white grid symmetric across vertical center line if isSym
      const grid = Array.from({ length: 8 }, () => Array(8).fill(0));
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 4; c++) {
          const val = Math.random() < 0.42 ? 1 : 0;
          grid[r][c] = val;
          grid[r][7 - c] = val;
        }
      }
      if (!isSym) {
        // Flip 3 cells on the right half to guarantee unambiguous asymmetry
        let flips = 0;
        while (flips < 3) {
          const r = Math.floor(Math.random() * 8);
          const c = 4 + Math.floor(Math.random() * 4);
          grid[r][c] = 1 - grid[r][c];
          flips++;
        }
      }
      return grid;
    }

    trial(display_element, trial) {
      const isZh = trial.lang === "zh";
      const targets = trial.targets;
      const setSize = targets.length;
      let step = 0;
      let symCorrect = 0;
      const t0 = performance.now();

      const showSymmetry = () => {
        const isSym = Math.random() < 0.5;
        const g = this._makeSymGrid(isSym);
        let cellsHtml = "";
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            cellsHtml += `<div class="sym-cell ${g[r][c] ? "blk" : ""}"></div>`;
          }
        }
        display_element.innerHTML = `<div class="exp-card">
          <div class="exp-header">
            <span>${isZh ? `空间工作记忆测验（第 ${trial.set_idx}/${trial.total_sets} 组）` : `Symmetry Span (Set ${trial.set_idx}/${trial.total_sets})`}</span>
            <span class="badge">${isZh ? `步骤 ${step + 1}/${setSize}` : `Item ${step + 1}/${setSize}`}</span>
          </div>
          <div class="matrix-wrap">
            <div style="font-weight:600;margin-bottom:4px;">${isZh ? "下图是否沿竖直中轴线左右对称？" : "Is this pattern vertically symmetrical (left = right)?"}</div>
            <div class="sym-grid">${cellsHtml}</div>
            <div style="display:flex;gap:14px;margin-top:10px;">
              <button type="button" class="btn-primary" id="sym-yes">${isZh ? "是（对称）" : "Yes (Symmetrical)"}</button>
              <button type="button" class="btn-secondary" id="sym-no">${isZh ? "否（不对称）" : "No (Asymmetrical)"}</button>
            </div>
          </div>
        </div>`;

        const handle = (ans) => {
          if (ans === isSym) symCorrect++;
          showRedSquare(targets[step]);
        };
        display_element.querySelector("#sym-yes").addEventListener("click", () => handle(true));
        display_element.querySelector("#sym-no").addEventListener("click", () => handle(false));
      };

      const showRedSquare = (cellIdx) => {
        let cellsHtml = "";
        for (let i = 0; i < 16; i++) {
          cellsHtml += `<div class="dot-cell readonly ${i === cellIdx ? "red-active" : ""}"></div>`;
        }
        display_element.innerHTML = `<div class="exp-card">
          <div class="exp-header">
            <span>${isZh ? `空间工作记忆测验（第 ${trial.set_idx}/${trial.total_sets} 组）` : `Symmetry Span (Set ${trial.set_idx}/${trial.total_sets})`}</span>
            <span class="badge badge-high">${isZh ? "记住红格位置与顺序" : "Remember red square & order"}</span>
          </div>
          <div class="matrix-wrap"><div class="dot-grid">${cellsHtml}</div></div>
        </div>`;

        this.jsPsych.pluginAPI.setTimeout(() => {
          step++;
          if (step < setSize) {
            showSymmetry();
          } else {
            showRecall();
          }
        }, 850);
      };

      const showRecall = () => {
        const seq = [];
        let cellsHtml = "";
        for (let i = 0; i < 16; i++) {
          cellsHtml += `<div class="dot-cell" data-idx="${i}"></div>`;
        }
        display_element.innerHTML = `<div class="exp-card">
          <div class="exp-header">
            <span>${isZh ? `按顺序还原红格位置（第 ${trial.set_idx}/${trial.total_sets} 组）` : `Recall Red Squares in Order (Set ${trial.set_idx}/${trial.total_sets})`}</span>
            <span class="badge">${isZh ? `需按顺序选 ${setSize} 格` : `Select ${setSize} in order`}</span>
          </div>
          <div class="matrix-wrap">
            <div style="font-size:15px;font-weight:600;">${isZh ? "请按刚刚出现的先后顺序点击红格位置：" : "Click the red square positions in the exact order they appeared:"}</div>
            <div class="dot-grid">${cellsHtml}</div>
            <div style="display:flex;gap:12px;margin-top:8px;">
              <button type="button" class="btn-secondary" id="ss-clear">${isZh ? "重选" : "Clear"}</button>
              <button type="button" class="btn-primary" id="ss-submit" disabled>${isZh ? "确认提交" : "Submit"}</button>
            </div>
          </div>
        </div>`;

        const cells = display_element.querySelectorAll(".dot-cell");
        const submitBtn = display_element.querySelector("#ss-submit");
        const clearBtn = display_element.querySelector("#ss-clear");

        const redraw = () => {
          cells.forEach((c) => {
            const idx = parseInt(c.dataset.idx, 10);
            const pos = seq.indexOf(idx);
            c.classList.toggle("selected", pos !== -1);
            c.textContent = pos !== -1 ? String(pos + 1) : "";
          });
          submitBtn.disabled = seq.length !== setSize;
        };

        cells.forEach((c) => {
          c.addEventListener("click", () => {
            const idx = parseInt(c.dataset.idx, 10);
            if (seq.includes(idx)) return;
            if (seq.length < setSize) {
              seq.push(idx);
              redraw();
            }
          });
        });

        clearBtn.addEventListener("click", () => {
          seq.length = 0;
          redraw();
        });

        submitBtn.addEventListener("click", () => {
          let serialHits = 0;
          for (let i = 0; i < setSize; i++) {
            if (seq[i] === targets[i]) serialHits++;
          }
          const exactSet = serialHits === setSize ? 1 : 0;
          this.jsPsych.finishTrial({
            task_part: "symspan",
            set_size: setSize,
            targets: targets.slice(),
            recalled: seq.slice(),
            serial_hits: serialHits,
            exact_set: exactSet,
            sym_correct: symCorrect,
            sym_total: setSize,
            rt: Math.round(performance.now() - t0),
          });
        });
      };

      showSymmetry();
    }
  }

  window.jsPsychDotMatrixPlugin = DotMatrixPlugin;
  window.jsPsychChipAllocatorPlugin = ChipAllocatorPlugin;
  window.jsPsychSymmetrySpanPlugin = SymmetrySpanPlugin;
  window.EXP6A_UTILS = { shannonEntropyBits, expectedBrierScore };
})();

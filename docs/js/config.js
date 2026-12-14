/* Experiment 6A Deployment Configuration
 * ---------------------------------------------------------------------------
 * 1. Fill in DATAPIPE_EXPERIMENT_ID with your 12-character OSF DataPipe ID
 *    from https://pipe.jspsych.org/ to activate automatic cloud CSV upload
 *    and balanced 4-list Latin-square condition assignment.
 * 2. Leave DATAPIPE_EXPERIMENT_ID as "" for local / offline laboratory mode
 *    (participants will be prompted to download their CSV/JSON at the end).
 */
window.EXP6A_CONFIG = {
  DATAPIPE_EXPERIMENT_ID: "E8Z8InbxgGRk",
  DATAPIPE_DATA_URL: "https://pipe.jspsych.org/api/data/",
  DATAPIPE_COND_URL: "https://pipe.jspsych.org/api/condition/",
  DEFAULT_LANG: "zh",
  COMPLETION_CODE: "EXP6A-2026-DONE",
  REDIRECT_URL: "",
  MIN_VIEWPORT_WIDTH: 760,
};

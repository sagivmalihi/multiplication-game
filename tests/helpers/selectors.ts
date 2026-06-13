/**
 * Centralized DOM selectors for Playwright tests
 */
export const selectors = {
  // Screens
  screens: {
    title: '#title-screen',
    story: '#story-screen',
    battle: '#battle-screen',
    victory: '#victory-screen',
    retry: '#retry-screen',
    complete: '#complete-screen',
    arcade: '#arcade-screen',
  },

  // Buttons
  buttons: {
    start: '#start-btn',
    continue: '#continue-btn',
    storyContinue: '#story-continue-btn',
    victoryContinue: '#victory-continue-btn',
    retry: '#retry-btn',
    playAgain: '#play-again-btn',
    submitAnswer: '#submit-answer-btn',
    musicToggle: '#music-toggle',
    sfxToggle: '#sfx-toggle',
    wolfRun: '#wolf-run-btn',
    wolfDefense: '#wolf-defense-btn',
    arcadeBack: '#arcade-back-btn',
    arcadeRestart: '#arcade-restart-btn',
    arcadeQuit: '#arcade-quit-btn',
  },

  // Arcade elements
  arcade: {
    canvasHost: '#arcade-canvas-host',
    canvas: '#arcade-canvas-host canvas',
    question: '#arcade-question',
    overlay: '#arcade-overlay',
    hudLeft: '#arcade-hud-left',
    hudRight: '#arcade-hud-right',
    defenseInput: '#defense-input',
    numpad: '.arcade-numpad',
  },

  // Battle elements
  battle: {
    answerOptions: '.answer-option',
    fillBlankInput: '#fill-blank-input',
    matchCards: '.match-card',
    monsterHpFill: '#monster-hp-fill',
    playerHpFill: '#player-hp-fill',
    problemDisplay: '#problem-display',
    timerDisplay: '#timer-display',
    timerFill: '#timer-fill',
    monsterName: '#monster-name',
  },

  // Match pairs specific
  matchPairs: {
    card: '.match-card',
    flipped: '.match-card.flipped',
    matched: '.match-card.matched',
  },

  // Story elements
  story: {
    chapterTitle: '#chapter-title',
    continueContainer: '#continue-container',
  },
} as const;

// localStorage keys
export const storageKeys = {
  save: 'arielle_multiplication_save',
  arcadeScores: 'arielle_arcade_scores',
  factMastery: 'arielle_fact_mastery',
} as const;

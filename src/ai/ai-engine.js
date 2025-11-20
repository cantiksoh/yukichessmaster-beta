const { Chess } = require('chess.js');
const { findKingSquare, getPieceValue, classifyMove, isForwardMove } = require('../utils/helpers');
const { evaluatePosition, evaluateEndgameMaster } = require('../evaluation/evaluation');
const {
  findObviousTacticalMove,
  analyzeThreatsCreated,
  analyzeThreatsReceived,
  analyzePositionChanges,
  calculateImmediateScore,
  analyzeImmediateConsequences
} = require('../tactics/tactics');

// Initialize global learning data structures
if (!global.positionHistory) {
  global.positionHistory = new Map();
}
if (!global.moveHistory) {
  global.moveHistory = new Map();
}
if (!global.opponentPatterns) {
  global.opponentPatterns = new Map();
}
if (!global.preparedResponses) {
  global.preparedResponses = new Map();
}

// Yukichessmaster-Beta: Advanced AI with opponent modeling and counter-strategy
function makeAIMove(game, color, moveCount = 0, gameMode = 'ai') {
  const startTime = Date.now();

  // AI Identity
  console.log(`🤖 Yukichessmaster-Beta analyzing position for ${color}...`);

  // Phase 1: Assess position and opponent modeling (moved up for opening logic)
  const positionType = assessPositionType(game, color, moveCount);
  const aiPersonality = adaptPersonality(positionType);

  // Phase 0: Early game with varied strategic opening play
  if (moveCount < 8) {
    const openingMove = getOpeningBookMove(game, color);
    if (openingMove) {
      // VARIETY STRATEGY: Mix book moves with creative play
      const rand = Math.random();

      if (rand < 0.6) { // 60% follow book for solid play
        console.log(`📚 Yukichessmaster-Beta plays opening book move: ${openingMove.san}`);
        return openingMove;
      } else if (rand < 0.8) { // 20% try different opening strategies
        // Choose a different opening by modifying the move selection
        const alternativeOpenings = getAlternativeOpeningMoves(game, color);
        if (alternativeOpenings.length > 0) {
          const chosenAlt = alternativeOpenings[Math.floor(Math.random() * alternativeOpenings.length)];
          console.log(`🎲 Yukichessmaster-Beta tries alternative opening: ${chosenAlt.san}`);
          return chosenAlt;
        }
      }
      // 20% fall through to AI analysis for creative play
    }

    // AI analysis for creative or when no book move available
    const aiCandidates = generateCandidateMoves(game, color, aiPersonality, positionType);
    if (aiCandidates.length > 0) {
      // Add some randomness to opening play
      const topCandidates = aiCandidates.slice(0, Math.min(3, aiCandidates.length));
      const chosenMove = topCandidates[Math.floor(Math.random() * topCandidates.length)].move;
      console.log(`🎨 Yukichessmaster-Beta plays creative opening: ${chosenMove.san}`);
      return chosenMove;
    }
  }

  // MASTER ADJUSTMENT: More aggressive when winning
  const currentEval = evaluatePosition(game, color);
  if (currentEval > 150) { // Winning by 1.5 pawns or more
    aiPersonality.aggression = Math.min(0.9, aiPersonality.aggression + 0.3);
    aiPersonality.defense = Math.max(0.1, aiPersonality.defense - 0.2);
    console.log(`🎯 Winning position detected (+${currentEval}), going aggressive!`);
  }

  // Phase 2: Opponent move prediction and counter-strategy planning
  const opponentModel = modelOpponentBehavior(game, color, moveCount);
  const counterStrategies = developCounterStrategies(game, opponentModel, color, aiPersonality);

  // Phase 2.5: Prepare responses to predicted opponent moves (for instant hints)
  prepareInstantResponses(game, color, moveCount);

  // Phase 3: Generate candidates with counter-strategy awareness
  const candidates = generateCounterAwareCandidates(game, color, aiPersonality, positionType, counterStrategies);

  if (candidates.length === 0) {
    console.log('⚠️ No candidates found, using fallback evaluation');
    const fallbackMoves = getMovesWithEvaluation(game, color);
    if (fallbackMoves.length > 0) {
      // Sort by evaluation and pick the best one (no random selection for safety)
      const bestMove = fallbackMoves.sort((a, b) => b.evaluation - a.evaluation)[0];
      console.log(`📋 Fallback move: ${bestMove.san} (eval: ${bestMove.evaluation})`);
      return bestMove;
    }
    return null;
  }

  // Phase 4: Ultra-fast evaluation for AI vs AI (speed over depth)
  const isAIVsAI = gameMode === 'ai-vs-ai';
  const baseTimeout = isAIVsAI ? 1200 : 2500; // Much faster for AI vs AI (1.2s vs 2.5s)
  const inCheck = game.inCheck();
  const adaptiveTimeout = inCheck ? Math.min(isAIVsAI ? 1800 : 4000, baseTimeout * 1.5) : baseTimeout;

  let strategicEvaluation = deepStrategicAnalysis(game, candidates, color, adaptiveTimeout, aiPersonality, isAIVsAI);

  // EMERGENCY CHECK ESCAPE: If in check and no move found, use simple escape
  if (inCheck && !strategicEvaluation.bestMove) {
    console.log(`🚨 EMERGENCY: King in check but deep analysis failed - finding simple escape...`);
    const escapeMoves = game.moves({ verbose: true }).filter(move => {
      const testGame = new Chess(game.fen());
      testGame.move(move);
      return !testGame.inCheck();
    });

    if (escapeMoves.length > 0) {
      // Choose the first legal escape move as emergency fallback
      const emergencyMove = escapeMoves[0];
      console.log(`✅ Emergency escape found: ${emergencyMove.san}`);
      strategicEvaluation = { bestMove: emergencyMove, strategicScore: 0 };
    } else {
      console.log(`💀 CHECKMATE: No legal moves found`);
      return null; // Checkmate
    }
  }

  // COUNTER-ATTACK BONUS: Extra evaluation for moves that create threats when under attack
  let finalScore = strategicEvaluation.strategicScore;
  if (strategicEvaluation.bestMove && (positionType === 'defensive' || positionType === 'defensive_crisis' || positionType === 'counter_attack')) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(strategicEvaluation.bestMove);
    const threatsCreated = evaluateCounterThreats(gameCopy, color, color === 'w' ? 'b' : 'w');
    const deceptionValue = evaluateDeceptivePotential(gameCopy, strategicEvaluation.bestMove, color);
    finalScore += threatsCreated * aiPersonality.deception * 50; // Counter-attack bonus
    finalScore += deceptionValue * aiPersonality.deception * 30; // Deception bonus
  }

  const thinkingTime = Date.now() - startTime;
  let chosenMove = strategicEvaluation.bestMove;

  if (chosenMove) {
    // FINAL LEGALITY CHECK: Ensure move doesn't leave king in check
    const legalityTest = new Chess(game.fen());
    legalityTest.move(chosenMove);
    if (legalityTest.inCheck()) {
      console.log(`🚫 ILLEGAL MOVE REJECTED: ${chosenMove.san} leaves king in check`);
      // Try next candidate
      if (candidates.length > 1) {
        chosenMove = candidates[1].move;
        console.log(`↪️ Using backup move: ${chosenMove.san}`);
      }
    }

    // SAFETY CHECK: Verify the move isn't obviously losing
    const currentEval = evaluatePosition(game, color);
    const gameAfterMove = new Chess(game.fen());
    gameAfterMove.move(chosenMove);
    const moveEval = evaluatePosition(gameAfterMove, color);

    let moveWasPunished = false;

    // KING SAFETY CHECK: Never make moves that severely endanger the king
    const kingSafetyBefore = evaluateKingSafetyAfterMove(game, null, color);
    const kingSafetyAfter = evaluateKingSafetyAfterMove(game, chosenMove, color);

    if (kingSafetyAfter < kingSafetyBefore - 3) {
      console.log(`👑 REJECTING king-unsafe move: ${chosenMove.san} (king safety: ${kingSafetyBefore} → ${kingSafetyAfter})`);
      moveWasPunished = true;
      // Try the next best candidate
      if (candidates.length > 1) {
        chosenMove = candidates[1].move;
        console.log(`↪️ Using king-safe backup move: ${chosenMove.san}`);
      }
    }

    // MATERIAL SAFETY CHECK: Don't lose significant material
    else if (moveEval < currentEval - 300) {
      console.log(`🚨 REJECTING bad move: ${chosenMove.san} (eval drop: ${currentEval} → ${moveEval})`);
      moveWasPunished = true;
      // Try the next best candidate
      if (candidates.length > 1) {
        chosenMove = candidates[1].move;
        console.log(`↪️ Using backup move: ${chosenMove.san}`);
      }
    }

    // Update history for learning
    updateMoveHistory(chosenMove, moveWasPunished);
    updatePositionHistory(game, chosenMove, moveWasPunished);

    const captureInfo = chosenMove.captured ? ` (captures ${chosenMove.captured})` : '';
    console.log(`🎯 Yukichessmaster-Beta chooses: ${chosenMove.san} (${chosenMove.from}-${chosenMove.to})${captureInfo}`);
    console.log(`   Evaluation: ${moveEval}, Position: ${positionType}, Personality: ${JSON.stringify(aiPersonality)}`);
    console.log(`   Thinking time: ${thinkingTime}ms`);

    // Special logging for winning captures
    if (chosenMove.captured) {
      const seeValue = calculateStaticExchangeEvaluation(game, chosenMove);
      if (seeValue >= 200) {
        console.log(`🏆 WINNING CAPTURE: SEE value +${seeValue} (excellent move!)`);
      } else if (seeValue < -50) {
        console.log(`❌ BAD CAPTURE: SEE value ${seeValue} (should avoid!)`);
      }
    }
  } else {
    console.log(`⚠️ Yukichessmaster-Beta couldn't find a move after ${thinkingTime}ms`);
  }

  return chosenMove;
}

// Assess position type for adaptive AI personality
function assessPositionType(game, color, moveCount) {
  const board = game.board();
  const opponentColor = color === 'w' ? 'b' : 'w';

  let pieceCount = 0;
  let openFiles = 0;
  let centerPawns = 0;
  let attacksOnKing = 0;
  let defendedSquares = 0;

  // Count pieces and assess position characteristics
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece) {
        pieceCount++;

        // Count center pawns (d4, d5, e4, e5)
        if (piece.type === 'p' && ['d4', 'd5', 'e4', 'e5'].includes(String.fromCharCode(97 + col) + (8 - row))) {
          centerPawns++;
        }
      }
    }

    // Count open files
    let fileHasPawn = false;
    for (let r = 0; r < 8; r++) {
      const piece = board[r][row];
      if (piece && piece.type === 'p') {
        fileHasPawn = true;
        break;
      }
    }
    if (!fileHasPawn) openFiles++;
  }

  // Assess king safety and attacks
  const kingSquare = findKingSquare(game, opponentColor);
  const ownKingSquare = findKingSquare(game, color);
  if (kingSquare) {
    attacksOnKing = game.moves({ verbose: true }).filter(move =>
      move.to === kingSquare && game.get(move.from).color === color
    ).length;
  }

  // Advanced threat assessment
  let ownKingAttacked = 0;
  let majorPiecesAttacked = 0;
  let opponentAttacks = 0;

  if (ownKingSquare) {
    ownKingAttacked = game.moves({ verbose: true }).filter(move =>
      move.to === ownKingSquare && game.get(move.from).color === opponentColor
    ).length;
  }

  // Count attacks on major pieces
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        const attackers = game.moves({ verbose: true }).filter(move =>
          move.to === square && game.get(move.from).color === opponentColor
        ).length;
        if (getPieceValue(piece.type) >= 300) { // Queen, rook, bishop, knight
          majorPiecesAttacked += attackers;
        }
      }
    }
  }

  // Count opponent's attacking moves
  opponentAttacks = game.moves({ verbose: true }).filter(move =>
    game.get(move.from).color === opponentColor &&
    (move.captured || game.isAttacked(move.to, color))
  ).length;

  // Determine position type with enhanced threat awareness
  if (ownKingAttacked >= 2 || majorPiecesAttacked >= 3) return 'defensive_crisis'; // Under heavy attack
  if (ownKingAttacked >= 1 || majorPiecesAttacked >= 2) return 'defensive'; // Under attack
  if (attacksOnKing >= 3 && opponentAttacks < 5) return 'counter_attack'; // Can counter opponent's attack
  if (attacksOnKing >= 3) return 'attacking'; // Strong attack on king
  if (pieceCount <= 12) return 'endgame'; // Endgame phase
  if (openFiles >= 3) return 'open'; // Open position
  if (centerPawns >= 3) return 'closed'; // Closed/positional
  if (moveCount < 10) return 'opening'; // Opening phase
  if (attacksOnKing >= 1) return 'initiative'; // Have initiative

  return 'balanced'; // Balanced middlegame
}

// Adapt AI personality based on position type
function adaptPersonality(positionType) {
  const personalities = {
    defensive_crisis: { aggression: -0.2, defense: 1.0, tactics: 0.2, position: 0.9, deception: 0.8 }, // Maximum defense, create counter-threats
    defensive: { aggression: 0.1, defense: 0.9, tactics: 0.3, position: 0.8, deception: 0.6 }, // Strong defense with counter-play
    counter_attack: { aggression: 0.8, defense: 0.4, tactics: 0.9, position: 0.5, deception: 0.9 }, // Aggressive counter-attacking
    attacking: { aggression: 0.7, defense: 0.3, tactics: 0.8, position: 0.6, deception: 0.4 }, // Aggressive when attacking
    open: { aggression: 0.6, defense: 0.4, tactics: 0.7, position: 0.5, deception: 0.7 }, // Active in open positions
    closed: { aggression: 0.3, defense: 0.7, tactics: 0.5, position: 0.9, deception: 0.1 }, // Positional in closed games
    endgame: { aggression: 0.5, defense: 0.5, tactics: 0.7, position: 0.8, deception: 0.5 }, // Balanced in endgame
    opening: { aggression: 0.2, defense: 0.8, tactics: 0.3, position: 0.95, deception: 0.2 }, // Safe opening
    initiative: { aggression: 0.8, defense: 0.2, tactics: 0.9, position: 0.4, deception: 0.5 }, // Very aggressive with initiative
    balanced: { aggression: 0.5, defense: 0.5, tactics: 0.6, position: 0.7, deception: 0.3 } // Balanced play
  };

  return personalities[positionType] || personalities.balanced;
}

// Opponent behavior modeling for Yukichessmaster-Beta
function modelOpponentBehavior(game, aiColor, moveCount) {
  const opponentColor = aiColor === 'w' ? 'b' : 'w';
  const history = game.history({ verbose: true });

  // Analyze opponent's playing style from recent moves
  const opponentStyle = {
    aggressive: 0,
    positional: 0,
    tactical: 0,
    defensive: 0,
    developing: 0,
    risky: 0
  };

  // Analyze last 6 moves
  const recentMoves = history.slice(-6);
  for (const move of recentMoves) {
    if (move.captured) {
      opponentStyle.aggressive += 0.2;
      if (getPieceValue(move.captured) >= 300) { // Captured valuable piece
        opponentStyle.tactical += 0.3;
      }
    }

    if (move.flags && move.flags.includes('q')) { // Queen side castling
      opponentStyle.positional += 0.2;
    }

    // Check for pawn advances (aggressive)
    if (move.piece === 'p' || move.piece === 'P') {
      const fromRank = 8 - parseInt(move.from[1]);
      const toRank = 8 - parseInt(move.to[1]);
      if (Math.abs(toRank - fromRank) >= 2) {
        opponentStyle.aggressive += 0.1;
      }
    }

    // Check for piece development
    if (['n', 'N', 'b', 'B'].includes(move.piece)) {
      const fromFile = move.from.charCodeAt(0) - 97;
      const fromRank = 8 - parseInt(move.from[1]);
      // Check if piece was on starting square
      if ((move.piece === 'n' && ((aiColor === 'w' && fromRank === 7) || (aiColor === 'b' && fromRank === 0))) ||
          (move.piece === 'b' && ((aiColor === 'w' && fromRank === 7) || (aiColor === 'b' && fromRank === 0)))) {
        opponentStyle.developing += 0.2;
      }
    }
  }

  // Predict likely opponent moves based on style
  const likelyMoves = predictOpponentMoves(game, opponentStyle, opponentColor);

  return {
    style: opponentStyle,
    predictedMoves: likelyMoves,
    confidence: calculateStyleConfidence(opponentStyle)
  };
}

// Develop counter-strategies based on opponent model
function developCounterStrategies(game, opponentModel, aiColor, aiPersonality) {
  const strategies = [];

  // Counter aggressive opponents
  if (opponentModel.style.aggressive > 0.4) {
    strategies.push({
      name: 'counter-aggression',
      priority: 0.8,
      moves: findCounterAggressiveMoves(game, aiColor, opponentModel.predictedMoves)
    });
  }

  // Counter tactical opponents
  if (opponentModel.style.tactical > 0.3) {
    strategies.push({
      name: 'anti-tactics',
      priority: 0.9,
      moves: findAntiTacticalMoves(game, aiColor)
    });
  }

  // Counter positional opponents
  if (opponentModel.style.positional > 0.4) {
    strategies.push({
      name: 'disrupt-structure',
      priority: 0.7,
      moves: findDisruptiveMoves(game, aiColor, opponentModel.predictedMoves)
    });
  }

  // Counter developing opponents
  if (opponentModel.style.developing > 0.3) {
    strategies.push({
      name: 'development-race',
      priority: 0.6,
      moves: findDevelopmentMoves(game, aiColor)
    });
  }

  return strategies.sort((a, b) => b.priority - a.priority);
}

// Generate candidates with counter-strategy awareness
function generateCounterAwareCandidates(game, color, personality, positionType, counterStrategies) {
  let candidates = generateCandidateMoves(game, color, personality, positionType);

  // Boost moves that align with counter-strategies
  candidates.forEach(candidate => {
    let strategyBonus = 0;

    for (const strategy of counterStrategies) {
      if (strategy.moves.some(move =>
        move.from === candidate.move.from && move.to === candidate.move.to)) {
        strategyBonus += strategy.priority * 20; // Significant bonus
      }
    }

    candidate.strategyScore = strategyBonus;
    candidate.finalScore = candidate.move.evaluation + strategyBonus;
  });

  // Re-sort by final score including strategy bonuses
  candidates.sort((a, b) => b.finalScore - a.finalScore);

  return candidates.slice(0, 12); // Return top 12 with strategy awareness
}

// Generate 15-20 candidate moves using efficient selection
function generateCandidateMoves(game, color, personality, positionType) {
  const allMoves = getMovesWithEvaluation(game, color);
  const candidates = [];

  // Sort moves by different criteria based on personality
  const sortedMoves = allMoves.sort((a, b) => {
    let scoreA = a.evaluation;
    let scoreB = b.evaluation;

    // Tactical priority (captures, checks, threats)
    if (a.captured) scoreA += getPieceValue(a.captured) * 2;
    if (b.captured) scoreB += getPieceValue(b.captured) * 2;

    // Check priority
    const gameCopyA = new Chess(game.fen());
    gameCopyA.move(a);
    if (gameCopyA.inCheck()) scoreA += 50;

    const gameCopyB = new Chess(game.fen());
    gameCopyB.move(b);
    if (gameCopyB.inCheck()) scoreB += 50;

    // Center control
    if (['d4', 'd5', 'e4', 'e5'].includes(a.to)) scoreA += 20 * personality.position;
    if (['d4', 'd5', 'e4', 'e5'].includes(b.to)) scoreB += 20 * personality.position;

    // Aggressive moves (forward, attacking)
    if (personality.aggression > 0.7) {
      if (isForwardMove(a, color)) scoreA += 15;
      if (isForwardMove(b, color)) scoreB += 15;
    }

    // Defensive moves
    if (personality.defense > 0.7) {
      if (isDefensiveMove(a, game, color)) scoreA += 15;
      if (isDefensiveMove(b, game, color)) scoreB += 15;
    }

    // Base evaluation
    scoreA += a.evaluation * 0.5;
    scoreB += b.evaluation * 0.5;

    return scoreB - scoreA;
  });

  // Select top 15-20 candidates, ensuring diversity
  const numCandidates = Math.min(20, Math.max(10, sortedMoves.length));
  candidates.push(...sortedMoves.slice(0, numCandidates));

  // Add some random moves for creativity (5-10% of candidates)
  if (sortedMoves.length > numCandidates) {
    const randomCount = Math.max(1, Math.floor(numCandidates * 0.1));
    const remainingMoves = sortedMoves.slice(numCandidates);

    for (let i = 0; i < randomCount && remainingMoves.length > 0; i++) {
      const randomIndex = Math.floor(Math.random() * remainingMoves.length);
      candidates.push(remainingMoves.splice(randomIndex, 1)[0]);
    }
  }

  return candidates.map(move => ({
    move: move,
    priority: candidates.indexOf(move),
    type: classifyMove(game, move, color)
  }));
}

// Deep strategic evaluation of candidates
function deepStrategicAnalysis(game, candidates, color, timeLimit, personality, isAIVsAI = false) {
  const startTime = Date.now();
  let bestMove = null;
  let bestScore = -Infinity;
  const inCheck = game.inCheck();

  for (const candidate of candidates) {
    if (Date.now() - startTime >= timeLimit) break;

    // Advanced strategic search with consequence analysis
    const remainingTime = timeLimit - (Date.now() - startTime);
    const strategicScore = advancedStrategicSearch(game, candidate, color, remainingTime, personality, isAIVsAI);

    if (strategicScore > bestScore) {
      bestScore = strategicScore;
      bestMove = candidate.move;
    }
  }

  return { bestMove, strategicScore: bestScore };
}

// MASTER-LEVEL STRATEGIC SEARCH (3400 ELO STRENGTH)
function advancedStrategicSearch(game, candidateAnalysis, color, timeLimit, personality, isAIVsAI = false) {
  const startTime = Date.now();
  let bestScore = -Infinity;
  let depth = 1;
  const baseMaxDepth = 10; // Increased base depth for master strength

  // OPTIMIZED ANALYSIS: Fast but strong 3400 ELO thinking
  const positionType = assessPositionType(game, color, game.history().length);
  const materialBalance = calculateMaterialBalance(game, color);
  let maxDepth = isAIVsAI ? Math.max(4, baseMaxDepth - 4) : Math.max(6, baseMaxDepth - 2); // Shallower for AI vs AI

  // Dynamic depth based on position complexity and time available
  const depthBonus = isAIVsAI ? 1 : 2; // Smaller bonuses for AI vs AI
  if (positionType === 'defensive_crisis') {
    maxDepth = Math.min(isAIVsAI ? 6 : 10, maxDepth + depthBonus);
  } else if (positionType === 'counter_attack') {
    maxDepth = Math.min(isAIVsAI ? 5 : 9, maxDepth + (isAIVsAI ? 0 : 1));
  } else if (game.inCheck()) {
    maxDepth = Math.min(isAIVsAI ? 5 : 8, maxDepth + (isAIVsAI ? 0 : 1));
  } else if (Math.abs(materialBalance) > 500) {
    maxDepth = Math.min(isAIVsAI ? 6 : 9, maxDepth + (isAIVsAI ? 0 : 1));
  } else if (game.history().length < 10) {
    maxDepth = Math.min(isAIVsAI ? 5 : 8, maxDepth + (isAIVsAI ? 0 : 1));
  }

  // Extend search time for complex positions
  if (positionType === 'defensive_crisis' || Math.abs(materialBalance) > 200) {
    timeLimit = Math.max(timeLimit, 6000); // 6 seconds for critical positions
  }

  let stableScore = -Infinity;
  let stableDepth = 0;

  while (Date.now() - startTime < timeLimit && depth <= maxDepth) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(candidateAnalysis.move);

    // Use advanced minimax with consequence analysis
    const score = -advancedMinimax(gameCopy, depth - 1, -Infinity, Infinity, true, color, candidateAnalysis, personality);

    if (score > bestScore) {
      bestScore = score;
    }

    // Check if score has stabilized (consistent for 2 depths)
    if (Math.abs(score - stableScore) < 50) { // Within 50 centipawns
      stableDepth++;
      if (stableDepth >= 2) {
        break; // Score is stable, can stop early
      }
    } else {
      stableScore = score;
      stableDepth = 0;
    }

    depth++;
  }

  return bestScore;
}

// Advanced minimax with consequence awareness
function advancedMinimax(game, depth, alpha, beta, maximizingPlayer, color, originalMoveAnalysis, personality, startTime = Date.now()) {
  if (depth === 0 || game.isGameOver()) {
    if (game.isGameOver()) {
      if (game.isCheckmate()) {
        return maximizingPlayer ? -99999 : 99999;
      }
      return 0;
    }
    return advancedQuiescenceSearch(game, alpha, beta, maximizingPlayer ? color : (color === 'w' ? 'b' : 'w'), originalMoveAnalysis, personality);
  }

  const currentColor = maximizingPlayer ? color : (color === 'w' ? 'b' : 'w');
  let bestEval = maximizingPlayer ? -Infinity : Infinity;

  // Get moves with advanced ordering (consequence-aware)
  const moves = getMovesWithAdvancedOrdering(game, currentColor, originalMoveAnalysis, personality);

  for (const move of moves) {
    // Proper time management - track from function start
    if (Date.now() - startTime > 1500) break; // 1.5 second limit per move

    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    const evaluation = advancedMinimax(gameCopy, depth - 1, alpha, beta, !maximizingPlayer, color, originalMoveAnalysis, personality);

    if (maximizingPlayer) {
      bestEval = Math.max(bestEval, evaluation);
      alpha = Math.max(alpha, evaluation);
    } else {
      bestEval = Math.min(bestEval, evaluation);
      beta = Math.min(beta, evaluation);
    }

    if (beta <= alpha) {
      break; // Alpha-beta pruning
    }
  }

  return bestEval;
}

// Advanced quiescence search with consequence awareness - MASTER LEVEL FOR 1000 ELO
function advancedQuiescenceSearch(game, alpha, beta, color, originalMoveAnalysis, personality, depth = 12) {
  let standPat = evaluatePosition(game, color);

  // MASTER-LEVEL STAND PAT: Comprehensive evaluation including all factors
  if (originalMoveAnalysis) {
    const consequenceBonus = analyzeTacticalConsequence(game, null, color, originalMoveAnalysis);
    const positionalBonus = evaluatePositionalFactors(game, color) * 0.5;
    const activityBonus = evaluatePieceActivity(game, color) * 0.3;
    standPat += consequenceBonus * 0.4 + positionalBonus + activityBonus;
  }

  // Add king safety and initiative evaluation
  const kingSafety = evaluateKingSafetyAfterMove(game, null, color === 'w' ? 'b' : 'w');
  standPat += kingSafety * 0.2;

  if (depth === 0) return standPat;

  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  // MASTER-LEVEL TACTICAL ANALYSIS: Every possible tactical opportunity
  const tacticalMoves = game.moves({ verbose: true }).filter(move => {
    if (move.captured) return true; // All captures
    if (move.promotion) return true; // All promotions
    const testGame = new Chess(game.fen());
    testGame.move(move);
    if (testGame.inCheck()) return true; // All checks
    if (testGame.isCheckmate()) return true; // Checkmates

    // Attack valuable pieces (queen, rook, bishop, knight)
    const attackedPiece = testGame.get(move.to);
    if (attackedPiece && getPieceValue(attackedPiece.type) >= 300) return true;

    // Major piece moves (queens, rooks)
    if (move.piece && getPieceValue(move.piece) >= 500) return true;

    // Pawn advances to promotion squares
    if (move.piece === 'p') {
      const targetRank = move.to[1];
      if ((color === 'w' && targetRank >= '6') || (color === 'b' && targetRank <= '3')) return true;
    }

    // King moves when in tactical situations
    if (move.piece === 'k' && (game.inCheck() || testGame.inCheck() || game.history().length > 40)) return true;

    // Moves that attack opponent king zone
    const opponentKingSquare = findKingSquare(testGame, color === 'w' ? 'b' : 'w');
    if (opponentKingSquare) {
      const kingZone = getKingZone(opponentKingSquare);
      if (kingZone.includes(move.to)) return true;
    }

    return false;
  });

  // Sort tactical moves by consequence importance
  const sortedTacticalMoves = tacticalMoves
    .map(move => ({
      move,
      consequenceScore: analyzeTacticalConsequence(game, move, color, originalMoveAnalysis)
    }))
    .sort((a, b) => b.consequenceScore - a.consequenceScore)
    .map(item => item.move);

  for (const move of sortedTacticalMoves) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    const score = -advancedQuiescenceSearch(gameCopy, -beta, -alpha, color === 'w' ? 'b' : 'w', originalMoveAnalysis, personality, depth - 1);

    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

// Analyze tactical consequences for move ordering
function analyzeTacticalConsequence(game, move, color, originalMoveAnalysis) {
  let consequenceScore = 0;

  const gameCopy = new Chess(game.fen());
  if (move) {
    gameCopy.move(move);
  }

  // Check if this move responds to threats from original move (only if analysis exists)
  if (originalMoveAnalysis && originalMoveAnalysis.threatsCreated && originalMoveAnalysis.threatsCreated.length > 0) {
    for (const threat of originalMoveAnalysis.threatsCreated) {
      if (gameCopy.get(threat.square)) {
        consequenceScore += threat.value * 0.5; // Responding to threat
      }
    }
  }

  // Check if this move creates new threats
  const newThreats = analyzeThreatsCreated(gameCopy, color);
  consequenceScore += newThreats.length * 10;

  return consequenceScore;
}

// Predict likely opponent moves based on playing style
function predictOpponentMoves(game, opponentStyle, opponentColor) {
  const opponentMoves = getMovesWithEvaluation(game, opponentColor);
  const predictions = [];

  for (const move of opponentMoves.slice(0, 8)) { // Top 8 moves
    let likelihood = 0.1; // Base likelihood

    // Style-based predictions
    if (opponentStyle.aggressive > 0.4 && move.captured) {
      likelihood += 0.3;
    }

    if (opponentStyle.tactical > 0.3 && move.captured && getPieceValue(move.captured) >= 300) {
      likelihood += 0.4;
    }

    if (opponentStyle.positional > 0.4 && ['d4', 'd5', 'e4', 'e5'].includes(move.to)) {
      likelihood += 0.25;
    }

    if (opponentStyle.developing > 0.3 && ['n', 'N', 'b', 'B'].includes(move.piece)) {
      likelihood += 0.2;
    }

    predictions.push({
      move: move,
      likelihood: Math.min(0.9, likelihood),
      styleMatch: likelihood > 0.3
    });
  }

  return predictions.filter(p => p.likelihood > 0.2).sort((a, b) => b.likelihood - a.likelihood);
}

// Calculate confidence in opponent style assessment
function calculateStyleConfidence(style) {
  const total = Object.values(style).reduce((sum, val) => sum + val, 0);
  const maxStyle = Math.max(...Object.values(style));
  return total > 0 ? maxStyle / total : 0;
}

// Counter-strategy helper functions
function findCounterAggressiveMoves(game, aiColor, predictedOpponentMoves) {
  const counterMoves = [];

  // Look for safe moves that attack back
  const aiMoves = getMovesWithEvaluation(game, aiColor);

  for (const move of aiMoves) {
    if (move.captured && move.evaluation > 100) { // Winning or equal captures
      const gameCopy = new Chess(game.fen());
      gameCopy.move(move);

      // Check if piece is safe after move
      if (!gameCopy.isAttacked(move.to, gameCopy.turn())) {
        counterMoves.push(move);
      }
    }
  }

  return counterMoves.slice(0, 5);
}

function findAntiTacticalMoves(game, aiColor) {
  const solidMoves = [];

  // Prefer moves that don't create weaknesses
  const aiMoves = getMovesWithEvaluation(game, aiColor);

  for (const move of aiMoves) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    // Check if move maintains king safety
    const kingSafe = !gameCopy.isAttacked(findKingSquare(gameCopy, aiColor), gameCopy.turn());

    // Check if major pieces are safe
    let majorPiecesSafe = true;
    const board = gameCopy.board();
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const piece = board[row][col];
        if (piece && piece.color === aiColor && ['q', 'Q', 'r', 'R'].includes(piece.type)) {
          const square = String.fromCharCode(97 + col) + (8 - row);
          if (gameCopy.isAttacked(square, gameCopy.turn())) {
            majorPiecesSafe = false;
            break;
          }
        }
      }
      if (!majorPiecesSafe) break;
    }

    if (kingSafe && majorPiecesSafe && move.evaluation > -50) {
      solidMoves.push(move);
    }
  }

  return solidMoves.slice(0, 5);
}

function findDisruptiveMoves(game, aiColor, predictedOpponentMoves) {
  const disruptiveMoves = [];

  // Target opponent's pawn structure and plans
  const aiMoves = getMovesWithEvaluation(game, aiColor);

  for (const move of aiMoves) {
    if (move.captured && ['p', 'P'].includes(move.captured)) {
      disruptiveMoves.push(move); // Pawn captures disrupt structure
    }

    // Moves that attack predicted opponent squares
    for (const predMove of predictedOpponentMoves) {
      if (move.to === predMove.move.to) {
        disruptiveMoves.push(move); // Contest opponent's intended squares
      }
    }
  }

  return [...new Set(disruptiveMoves)].slice(0, 5); // Remove duplicates
}

function findDevelopmentMoves(game, aiColor) {
  const developmentMoves = [];

  // Prioritize piece development
  const aiMoves = getMovesWithEvaluation(game, aiColor);

  for (const move of aiMoves) {
    if (['n', 'N', 'b', 'B'].includes(move.piece)) {
      // Check if piece was on starting square
      const fromFile = move.from.charCodeAt(0) - 97;
      const fromRank = 8 - parseInt(move.from[1]);

      if ((move.piece === 'n' && ((aiColor === 'w' && fromRank === 7) || (aiColor === 'b' && fromRank === 0))) ||
          (move.piece === 'b' && ((aiColor === 'w' && fromRank === 7) || (aiColor === 'b' && fromRank === 0)))) {
        developmentMoves.push(move);
      }
    }
  }

  return developmentMoves.slice(0, 5);
}

// Check if move is defensive
function isDefensiveMove(move, game, color) {
  // Check if move blocks an attack or defends a piece
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  // Count attacked pieces before and after
  const beforeAttacks = countAttackedPieces(game, color === 'w' ? 'b' : 'w');
  const afterAttacks = countAttackedPieces(gameCopy, color === 'w' ? 'b' : 'w');

  return afterAttacks < beforeAttacks;
}

// Count pieces under attack
function countAttackedPieces(game, byColor) {
  let count = 0;
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color !== byColor) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        if (game.isAttacked(square, byColor)) {
          count++;
        }
      }
    }
  }

  return count;
}

// Advanced move ordering based on consequences
function getMovesWithAdvancedOrdering(game, color, originalMoveAnalysis, personality) {
  let moves = getMovesWithEvaluation(game, color);

  // CRITICAL: If we're in check, ONLY consider legal moves that get out of check
  const inCheck = game.inCheck();
  if (inCheck) {
    console.log(`🔴 KING IN CHECK! Filtering moves to get out of check...`);
    const legalMoves = moves.filter(move => {
      const testGame = new Chess(game.fen());
      testGame.move(move);
      return !testGame.inCheck(); // Must get out of check
    });
    console.log(`✅ Found ${legalMoves.length} legal moves out of check`);
    return legalMoves;
  }

  // CATASTROPHE PREVENTION: Filter out moves that lead to immediate disaster
  const safeMoves = moves.filter(move => !isCatastrophicMove(game, move, color));
  if (safeMoves.length > 0) {
    console.log(`🛡️ Filtered out ${moves.length - safeMoves.length} catastrophic moves`);
    moves = safeMoves;
  }

  return moves.sort((a, b) => {
    let scoreA = a.evaluation;
    let scoreB = b.evaluation;

    // CRITICAL CONSEQUENCE ANALYSIS: Evaluate immediate outcomes
    const consequencesA = evaluateImmediateConsequences(game, a, color);
    const consequencesB = evaluateImmediateConsequences(game, b, color);

    scoreA += consequencesA * 2; // Heavily weight immediate consequences
    scoreB += consequencesB * 2;

    // ULTIMATE PRIORITY: Moves that get out of check
    const originalInCheck = game.inCheck();
    if (originalInCheck) {
      const testGameA = new Chess(game.fen());
      testGameA.move(a);
      const stillInCheckA = testGameA.inCheck();

      const testGameB = new Chess(game.fen());
      testGameB.move(b);
      const stillInCheckB = testGameB.inCheck();

      if (!stillInCheckA && stillInCheckB) return -1; // A gets out of check, B doesn't
      if (stillInCheckA && !stillInCheckB) return 1;  // B gets out of check, A doesn't
    }

    // MASTER PRIORITY: Moves that threaten checkmate
    const mateTestA = new Chess(game.fen());
    mateTestA.move(a);
    const threatensMateA = mateTestA.isCheckmate();

    const mateTestB = new Chess(game.fen());
    mateTestB.move(b);
    const threatensMateB = mateTestB.isCheckmate();

    if (threatensMateA && !threatensMateB) return -1; // A mates, B doesn't
    if (!threatensMateA && threatensMateB) return 1;  // B mates, A doesn't

    // DEEP POSITIONAL THINKING: Consider development, center control, king safety
    const positionalA = evaluatePositionalFactors(mateTestA, color);
    const positionalB = evaluatePositionalFactors(mateTestB, color);

    scoreA += positionalA * 0.8; // Weight positional factors
    scoreB += positionalB * 0.8;

    // LONG-TERM THINKING: Consider piece activity and coordination
    const activityA = evaluatePieceActivity(mateTestA, color);
    const activityB = evaluatePieceActivity(mateTestB, color);

    scoreA += activityA * 0.6;
    scoreB += activityB * 0.6;

    // REPETITION DETECTION: Avoid moves that lead to dangerous repeated positions
    const repetitionPenaltyA = detectPositionRepetition(game, a);
    const repetitionPenaltyB = detectPositionRepetition(game, b);
    scoreA -= repetitionPenaltyA * 50; // Stronger penalty for dangerous repetitions
    scoreB -= repetitionPenaltyB * 50;

    // UNSAFE MOVE HISTORY: Avoid moves that have been punished before
    const historyPenaltyA = checkMoveHistory(game, a, color);
    const historyPenaltyB = checkMoveHistory(game, b, color);
    scoreA -= historyPenaltyA * 40; // Learn from past mistakes
    scoreB -= historyPenaltyB * 40;

    // ULTIMATE PRIORITY: Obvious winning captures (queen takes pawn, etc.)
    if (a.captured) {
      const victimValue = getPieceValue(a.captured);
      const attackerValue = getPieceValue(a.piece);
      const materialGain = victimValue - attackerValue;

      // MASSIVE BONUS for obviously winning and safe captures
      if (materialGain >= 100 && isCaptureSafe(game, a)) {
        if (materialGain >= 400) { // Winning queen, rook, or major material
          scoreA += 1000; // Massive bonus to ensure these captures happen
        } else if (materialGain >= 200) { // Winning minor piece or rook
          scoreA += 600; // Strong bonus
        } else if (materialGain >= 100) { // Winning pawn or equal material safely
          scoreA += 300; // Good bonus for safe captures
        }
      }
    }

    // Tactical priority - BE PATIENT AND DEFENSIVE!
    if (a.captured) {
      const captureValue = getPieceValue(a.captured);
      const attackerValue = getPieceValue(a.piece);

      // ABSOLUTE NO-SACRIFICE POLICY
      const materialGain = captureValue - attackerValue;

      // ANY material loss gets nuclear penalty
      if (materialGain < 0) {
        scoreA -= Math.abs(materialGain) * 20; // 20x penalty for material loss
        scoreA -= 3000; // Additional base penalty for any sacrifice
      }

      // EXTREME penalties for sacrificing ANY valuable pieces
      if (attackerValue >= 900 && materialGain <= 0) { // Queen
        scoreA -= 15000; // Nuclear annihilation penalty
      } else if (attackerValue >= 500 && materialGain <= 0) { // Rook
        scoreA -= 12000; // Massive penalty
      } else if (attackerValue >= 300 && materialGain <= 0) { // Bishop/knight
        scoreA -= 8000; // Heavy penalty
      } else if (materialGain < 0) { // Any pawn sacrifice
        scoreA -= 4000; // Significant penalty
      }

      // EVEN CAUTIOUS with equal exchanges if risky
      if (materialGain === 0 && !isCaptureSafe(game, a)) {
        scoreA -= 500; // Penalty for equal but risky exchanges
      }

      // ONLY bonus for clearly winning and safe captures
      if (materialGain >= 200 && isCaptureSafe(game, a)) {
        scoreA += materialGain * 0.3; // Small bonus for safe winning captures
      }

      // DEFENSIVE FIRST: Only consider SEE if it's clearly advantageous
      const seeValue = calculateStaticExchangeEvaluation(game, a);
      if (seeValue >= 300) { // Only major winning exchanges
        scoreA += seeValue * 0.4; // Much reduced weight - be very cautious
      } else if (seeValue >= 100) { // Minor winning exchanges
        scoreA += seeValue * 0.2; // Very small bonus
      } else if (seeValue < 0) {
        scoreA -= Math.abs(seeValue) * 1.2; // Heavy penalty for losing exchanges
      }

      // Additional heavy penalty for hanging the capturing piece
      if (!isCaptureSafe(game, a)) {
        scoreA -= attackerValue * 1.0; // Full value penalty for unsafe captures
      }

      // BE PATIENT: Only reward huge advantages, penalize everything else
      if (seeValue >= 500) { // Only massive winning exchanges
        scoreA += 50; // Small bonus for clearly overwhelming captures
      } else if (seeValue <= -100) { // Losing or equal exchanges
        scoreA -= 400; // Heavy penalty - better to develop or defend
      }
    }
    if (b.captured) {
      const victimValue = getPieceValue(b.captured);
      const attackerValue = getPieceValue(b.piece);
      const materialGain = victimValue - attackerValue;

      // MASSIVE BONUS for obviously winning and safe captures
      if (materialGain >= 100 && isCaptureSafe(game, b)) {
        if (materialGain >= 400) { // Winning queen, rook, or major material
          scoreB += 1000; // Massive bonus to ensure these captures happen
        } else if (materialGain >= 200) { // Winning minor piece or rook
          scoreB += 600; // Strong bonus
        } else if (materialGain >= 100) { // Winning pawn or equal material safely
          scoreB += 300; // Good bonus for safe captures
        }
      }
    }

    if (b.captured) {
      const captureValue = getPieceValue(b.captured);
      const attackerValue = getPieceValue(b.piece);

      // ABSOLUTE NO-SACRIFICE POLICY
      const materialGain = captureValue - attackerValue;

      // ANY material loss gets nuclear penalty
      if (materialGain < 0) {
        scoreB -= Math.abs(materialGain) * 20; // 20x penalty for material loss
        scoreB -= 3000; // Additional base penalty for any sacrifice
      }

      // EXTREME penalties for sacrificing ANY valuable pieces
      if (attackerValue >= 900 && materialGain <= 0) { // Queen
        scoreB -= 15000; // Nuclear annihilation penalty
      } else if (attackerValue >= 500 && materialGain <= 0) { // Rook
        scoreB -= 12000; // Massive penalty
      } else if (attackerValue >= 300 && materialGain <= 0) { // Bishop/knight
        scoreB -= 8000; // Heavy penalty
      } else if (materialGain < 0) { // Any pawn sacrifice
        scoreB -= 4000; // Significant penalty
      }

      // EVEN CAUTIOUS with equal exchanges if risky
      if (materialGain === 0 && !isCaptureSafe(game, b)) {
        scoreB -= 500; // Penalty for equal but risky exchanges
      }

      // ONLY bonus for clearly winning and safe captures
      if (materialGain >= 200 && isCaptureSafe(game, b)) {
        scoreB += materialGain * 0.3; // Small bonus for safe winning captures
      }

      // DEFENSIVE FIRST: Only consider SEE if it's clearly advantageous
      const seeValue = calculateStaticExchangeEvaluation(game, b);
      if (seeValue >= 300) { // Only major winning exchanges
        scoreB += seeValue * 0.4; // Much reduced weight - be very cautious
      } else if (seeValue >= 100) { // Minor winning exchanges
        scoreB += seeValue * 0.2; // Very small bonus
      } else if (seeValue < 0) {
        scoreB -= Math.abs(seeValue) * 1.2; // Heavy penalty for losing exchanges
      }

      // Additional heavy penalty for hanging the capturing piece
      if (!isCaptureSafe(game, b)) {
        scoreB -= attackerValue * 1.0; // Full value penalty for unsafe captures
      }

      // BE PATIENT: Only reward huge advantages, penalize everything else
      if (seeValue >= 500) { // Only massive winning exchanges
        scoreB += 50; // Small bonus for clearly overwhelming captures
      } else if (seeValue <= -100) { // Losing or equal exchanges
        scoreB -= 400; // Heavy penalty - better to develop or defend
      }
    }

    // Promotion priority
    if (a.promotion) scoreA += getPieceValue(a.promotion) * 1.5;
    if (b.promotion) scoreB += getPieceValue(b.promotion) * 1.5;

    // Check priority and ILLEGAL MOVE PREVENTION
    const gameCopyA = new Chess(game.fen());
    gameCopyA.move(a);
    const leavesKingInCheckA = gameCopyA.inCheck();

    const gameCopyB = new Chess(game.fen());
    gameCopyB.move(b);
    const leavesKingInCheckB = gameCopyB.inCheck();

    // ILLEGAL: Cannot leave your own king in check!
    if (leavesKingInCheckA) scoreA -= 10000; // Massive penalty for illegal moves
    if (leavesKingInCheckB) scoreB -= 10000;

    // Bonus for putting opponent in check (higher for master play)
    if (gameCopyA.inCheck()) scoreA += 100; // Increased check bonus
    if (gameCopyB.inCheck()) scoreB += 100;

    // MASTER LEVEL: Bonus for checkmate threats
    if (gameCopyA.isCheckmate()) scoreA += 500; // Even higher for mate
    if (gameCopyB.isCheckmate()) scoreB += 500;

    // CRITICAL: Penalize moves that leave pieces hanging!
    const hangingPenaltyA = detectHangingPieces(game, a);
    const hangingPenaltyB = detectHangingPieces(game, b);
    scoreA -= hangingPenaltyA * 80; // Even heavier penalty
    scoreB -= hangingPenaltyB * 80;

    // CHECKMATE PREVENTION: Detect if move leads to checkmate
    const checkmatePenaltyA = detectCheckmateThreat(game, a, color);
    const checkmatePenaltyB = detectCheckmateThreat(game, b, color);
    scoreA -= checkmatePenaltyA * 200; // Huge penalty for moves leading to checkmate
    scoreB -= checkmatePenaltyB * 200;

    // QUEEN SACRIFICE PREVENTION: Extra scrutiny for queen captures
    if (a.captured === 'q' || a.captured === 'Q') {
      const attackerValue = getPieceValue(a.piece);
      if (attackerValue < 400) { // Captured by minor piece or pawn
        // Check if the queen is actually protected or if this leads to disaster
        const gameAfterCapture = new Chess(game.fen());
        gameAfterCapture.move(a);
        const queenLossEval = evaluatePosition(gameAfterCapture, color === 'w' ? 'b' : 'w');
        if (queenLossEval > 200) { // If opponent gets big advantage after queen loss
          scoreA -= 1500; // Even bigger penalty for disastrous queen sacrifices
        } else {
          scoreA -= 800; // Still significant penalty
        }
      }
    }
    if (b.captured === 'q' || b.captured === 'Q') {
      const attackerValue = getPieceValue(b.piece);
      if (attackerValue < 400) {
        const gameAfterCapture = new Chess(game.fen());
        gameAfterCapture.move(b);
        const queenLossEval = evaluatePosition(gameAfterCapture, color === 'w' ? 'b' : 'w');
        if (queenLossEval > 200) {
          scoreB -= 1500;
        } else {
          scoreB -= 800;
        }
      }
    }

    // KING SAFETY FIRST: Absolute priority - no sacrifices that endanger king
    const kingSafetyA = evaluateKingSafetyAfterMove(game, a, color);
    const kingSafetyB = evaluateKingSafetyAfterMove(game, b, color);
    const baseKingSafety = evaluateKingSafetyAfterMove(game, null, color); // Current position

    // Massive penalties for moves that worsen king safety significantly
    if (kingSafetyA < baseKingSafety - 2) scoreA -= 1000; // King safety is critical
    if (kingSafetyB < baseKingSafety - 2) scoreB -= 1000;

    // Extra scrutiny for any piece sacrifice
    if (a.captured) {
      const sacrificeValid = validateSacrifice(game, a, color);
      if (!sacrificeValid) scoreA -= 5000; // EXTREME penalty for invalid sacrifices
    }
    if (b.captured) {
      const sacrificeValid = validateSacrifice(game, b, color);
      if (!sacrificeValid) scoreB -= 5000; // EXTREME penalty for invalid sacrifices
    }

    // PATIENCE FACTOR: Favor safe, defensive moves over risky captures
    const safetyScoreA = calculateMoveSafety(game, a);
    const safetyScoreB = calculateMoveSafety(game, b);
    scoreA += safetyScoreA * personality.defense * 30; // Defensive personality favors safe moves
    scoreB += safetyScoreB * personality.defense * 30;

    // DECEPTION FACTOR: Reward moves that create threats, pins, and tactical distractions
    if (personality.deception > 0.3) {
      const deceptionScoreA = evaluateDeceptivePotential(game, a, color);
      const deceptionScoreB = evaluateDeceptivePotential(game, b, color);
      scoreA += deceptionScoreA * personality.deception * 20; // Create counter-threats and deception
      scoreB += deceptionScoreB * personality.deception * 20;
    }

    // Consequence analysis (if we have original move context)
    if (originalMoveAnalysis) {
      scoreA += analyzeTacticalConsequence(game, a, color, originalMoveAnalysis);
      scoreB += analyzeTacticalConsequence(game, b, color, originalMoveAnalysis);
    }

    // FINAL DEFENSIVE ADJUSTMENT: Heavily penalize ANY captures that aren't massive wins
    if (a.captured && !b.captured) {
      // Move A is a capture, B is not - penalize unless A is a huge material win
      const aGain = getPieceValue(a.captured) - getPieceValue(a.piece);
      if (aGain < 400 || !isCaptureSafe(game, a)) { // Must be at least rook advantage
        scoreA -= 2000; // Massive preference for non-capturing moves
      }
    } else if (b.captured && !a.captured) {
      // Move B is a capture, A is not - penalize unless B is a huge material win
      const bGain = getPieceValue(b.captured) - getPieceValue(b.piece);
      if (bGain < 400 || !isCaptureSafe(game, b)) { // Must be at least rook advantage
        scoreB -= 2000; // Massive preference for non-capturing moves
      }
    }

    // EXTRA penalty for any capture that could be seen as sacrificial
    if (a.captured) {
      const aGain = getPieceValue(a.captured) - getPieceValue(a.piece);
      if (aGain <= 0) { // Any sacrifice or equal exchange
        scoreA -= 1000; // Additional penalty
      }
    }
    if (b.captured) {
      const bGain = getPieceValue(b.captured) - getPieceValue(b.piece);
      if (bGain <= 0) { // Any sacrifice or equal exchange
        scoreB -= 1000; // Additional penalty
      }
    }

    // FINAL WINNING CAPTURE PRIORITY: If one move is a winning capture and the other isn't, always prefer the capture
    const aIsWinningCapture = a.captured && (getPieceValue(a.captured) - getPieceValue(a.piece) >= 100) && isCaptureSafe(game, a);
    const bIsWinningCapture = b.captured && (getPieceValue(b.captured) - getPieceValue(b.piece) >= 100) && isCaptureSafe(game, b);

    if (aIsWinningCapture && !bIsWinningCapture) {
      return -1; // A is winning capture, prefer A
    }
    if (bIsWinningCapture && !aIsWinningCapture) {
      return 1; // B is winning capture, prefer B
    }

    return scoreB - scoreA;
  });
}

// Check if a capture is safe (capturing piece won't be immediately lost)
function isCaptureSafe(game, move) {
  if (!move.captured) return true; // Not a capture

  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  const capturingPiece = move.piece;
  const capturingSquare = move.to;
  const opponentColor = game.turn(); // After move, opponent will move

  // Check if the capturing piece is attacked and not protected
  const isAttacked = gameCopy.isAttacked(capturingSquare, opponentColor);
  const isProtected = gameCopy.isAttacked(capturingSquare, game.turn());

  return !isAttacked || isProtected; // Safe if not attacked or protected
}

// CRITICAL: Evaluate immediate consequences of a move (checkmate, piece loss, etc.)
function evaluateImmediateConsequences(game, move, color) {
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  const opponentColor = color === 'w' ? 'b' : 'w';
  let consequenceScore = 0;

  // CHECKMATE DETECTION: Is this move checkmate?
  if (gameCopy.isCheckmate()) {
    return 10000; // Winning checkmate is best possible move
  }

  // OPPONENT CHECKMATE THREAT: Can opponent checkmate immediately?
  const opponentMoves = gameCopy.moves({ verbose: true });
  for (const oppMove of opponentMoves) {
    const oppGameCopy = new Chess(gameCopy.fen());
    oppGameCopy.move(oppMove);
    if (oppGameCopy.isCheckmate()) {
      return -10000; // This move allows opponent checkmate - DISASTER!
    }
  }

  // PIECE HANGING: Check if our moved piece is now attacked
  const movedPieceSquare = move.to;
  const pieceValue = getPieceValue(move.piece);
  const isAttacked = gameCopy.isAttacked(movedPieceSquare, opponentColor);
  const isProtected = gameCopy.isAttacked(movedPieceSquare, color);

  if (isAttacked && !isProtected) {
    consequenceScore -= pieceValue * 2; // Piece is hanging!
  }

  // OPPONENT PIECES HANGING: Check if opponent pieces are now attacked
  const myMoves = gameCopy.moves({ verbose: true });
  for (const myMove of myMoves) {
    if (myMove.captured) {
      const capturedValue = getPieceValue(myMove.captured);
      consequenceScore += capturedValue * 0.5; // Potential capture next move
    }
  }

  // KING SAFETY: Check if our king is now in more danger
  const myKingSquare = findKingSquare(gameCopy, color);
  const oppKingSquare = findKingSquare(gameCopy, opponentColor);

  if (myKingSquare) {
    const myKingAttackers = gameCopy.moves({ verbose: true }).filter(m =>
      m.to === myKingSquare && gameCopy.get(m.from).color === opponentColor
    ).length;
    consequenceScore -= myKingAttackers * 50; // King under attack
  }

  // OPPONENT KING ATTACKED: Check if we're attacking opponent's king
  if (oppKingSquare) {
    const oppKingAttackers = gameCopy.moves({ verbose: true }).filter(m =>
      m.to === oppKingSquare && gameCopy.get(m.from).color === color
    ).length;
    consequenceScore += oppKingAttackers * 30; // Pressuring opponent king
  }

  return consequenceScore;
}

// DETECT CATASTROPHIC MOVES: Moves that lead to immediate disaster
function isCatastrophicMove(game, move, color) {
  const consequences = evaluateImmediateConsequences(game, move, color);

  // Move allows opponent checkmate
  if (consequences <= -5000) return true;

  // Hanging major piece with no compensation
  if (consequences < -300 && !move.captured) return true;

  // Move exposes king to checkmate threat
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);
  const kingSquare = findKingSquare(gameCopy, color);
  if (kingSquare) {
    const checkmateThreat = gameCopy.moves({ verbose: true }).some(oppMove => {
      const threatGame = new Chess(gameCopy.fen());
      threatGame.move(oppMove);
      return threatGame.isCheckmate();
    });
    if (checkmateThreat) return true;
  }

  return false;
}

// Calculate overall move safety (higher = safer move)
function calculateMoveSafety(game, move) {
  let safetyScore = 0;

  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  const pieceValue = getPieceValue(move.piece);
  const moveTo = move.to;

  // Check if moving piece is safe after the move
  const opponentColor = game.turn(); // After move
  const playerColor = opponentColor === 'w' ? 'b' : 'w';

  const isPieceAttacked = gameCopy.isAttacked(moveTo, opponentColor);
  const isPieceProtected = gameCopy.isAttacked(moveTo, playerColor);

  if (!isPieceAttacked) {
    safetyScore += 2; // Completely safe
  } else if (isPieceProtected) {
    safetyScore += 1; // Protected, so somewhat safe
  } else {
    safetyScore -= 3; // Hanging piece!
  }

  // Bonus for moves that improve king safety
  const originalKingSafety = calculateSimpleKingSafety(game, playerColor);
  const newKingSafety = calculateSimpleKingSafety(gameCopy, playerColor);
  if (newKingSafety > originalKingSafety) {
    safetyScore += 1;
  }

  // Penalty for moves that expose the king
  if (newKingSafety < originalKingSafety) {
    safetyScore -= 2;
  }

  // Bonus for developing moves in opening
  if (game.history().length < 12) {
    if (move.piece === 'n' || move.piece === 'b') {
      safetyScore += 1; // Safe development
    }
  }

  return safetyScore;
}

// Simple king safety calculation for move safety evaluation
function calculateSimpleKingSafety(game, color) {
  const kingSquare = findKingSquare(game, color);
  if (!kingSquare) return 0;

  let safety = 0;
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Count attackers on king
  const attackers = game.moves({ verbose: true }).filter(move =>
    move.to === kingSquare && game.get(move.from).color === opponentColor
  ).length;

  safety -= attackers * 2; // Each attacker reduces safety

  // Count defenders around king
  const defenders = game.moves({ verbose: true }).filter(move =>
    move.to === kingSquare && game.get(move.from).color === color
  ).length;

  safety += defenders; // Each defender increases safety

  return safety;
}

// Evaluate positional factors for deep strategic thinking
function evaluatePositionalFactors(game, color) {
  let positionalScore = 0;
  const board = game.board();
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Center control (d4, d5, e4, e5 squares)
  const centerSquares = ['d4', 'd5', 'e4', 'e5'];
  for (const square of centerSquares) {
    const piece = game.get(square);
    if (piece) {
      if (piece.color === color) {
        positionalScore += getPieceValue(piece.type) * 0.1; // Bonus for controlling center
      } else {
        positionalScore -= getPieceValue(piece.type) * 0.1; // Penalty for opponent controlling center
      }
    }
  }

  // Development bonus (pieces not on starting squares in opening)
  if (game.history().length < 20) {
    const undevelopedPenalty = 10;
    // Check knights
    const knightSquares = color === 'w' ? ['b1', 'g1'] : ['b8', 'g8'];
    for (const square of knightSquares) {
      const piece = game.get(square);
      if (piece && piece.type === 'n') {
        positionalScore -= undevelopedPenalty;
      }
    }
    // Check bishops
    const bishopSquares = color === 'w' ? ['c1', 'f1'] : ['c8', 'f8'];
    for (const square of bishopSquares) {
      const piece = game.get(square);
      if (piece && piece.type === 'b') {
        positionalScore -= undevelopedPenalty;
      }
    }
  }

  // King safety (pawn shield, castling)
  const kingSquare = findKingSquare(game, color);
  if (kingSquare) {
    // Pawn shield evaluation
    const kingFile = kingSquare.charCodeAt(0) - 97;
    const kingRank = parseInt(kingSquare[1]);

    // Check pawns in front of king
    for (let f = Math.max(0, kingFile - 1); f <= Math.min(7, kingFile + 1); f++) {
      const pawnSquare = String.fromCharCode(97 + f) + (color === 'w' ? kingRank + 1 : kingRank - 1);
      const piece = game.get(pawnSquare);
      if (piece && piece.type === 'p' && piece.color === color) {
        positionalScore += 15; // Pawn shield bonus
      }
    }
  }

  return positionalScore;
}

// Evaluate piece activity and coordination for deep positional thinking
function evaluatePieceActivity(game, color) {
  let activityScore = 0;
  const opponentColor = color === 'w' ? 'b' : 'w';
  const board = game.board();

  // Count active pieces (pieces that attack squares)
  let activePieces = 0;
  let totalAttacks = 0;

  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const piece = board[rank][file];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + file) + (8 - rank);
        const attacks = game.moves({ square: square, verbose: true }).length;

        if (attacks > 0) {
          activePieces++;
          totalAttacks += attacks;

          // Bonus for pieces attacking center
          const centerSquares = ['d4', 'd5', 'e4', 'e5', 'c3', 'c6', 'f3', 'f6'];
          const centerAttacks = game.moves({ square: square, verbose: true })
            .filter(move => centerSquares.includes(move.to)).length;
          activityScore += centerAttacks * 10;
        }
      }
    }
  }

  // Average attacks per active piece
  if (activePieces > 0) {
    activityScore += (totalAttacks / activePieces) * 5;
  }

  // Coordination bonus: pieces attacking the same squares
  const attackMap = new Map();
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const piece = board[rank][file];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + file) + (8 - rank);
        const attacks = game.moves({ square: square, verbose: true });
        for (const attack of attacks) {
          const target = attack.to;
          attackMap.set(target, (attackMap.get(target) || 0) + 1);
        }
      }
    }
  }

  // Bonus for coordinated attacks
  for (const [square, attackers] of attackMap) {
    if (attackers >= 2) {
      activityScore += attackers * 3; // Multiple pieces attacking same square
    }
  }

  // Penalty for undeveloped pieces
  const moveCount = game.history().length;
  if (moveCount < 10) {
    // Check for knights still on starting squares
    const knightSquares = color === 'w' ? ['b1', 'g1'] : ['b8', 'g8'];
    for (const square of knightSquares) {
      const piece = game.get(square);
      if (piece && piece.type === 'n') {
        activityScore -= 20; // Penalty for undeveloped knights
      }
    }

    // Check for bishops still on starting squares
    const bishopSquares = color === 'w' ? ['c1', 'f1'] : ['c8', 'f8'];
    for (const square of bishopSquares) {
      const piece = game.get(square);
      if (piece && piece.type === 'b') {
        activityScore -= 15; // Penalty for undeveloped bishops
      }
    }
  }

  return activityScore;
}

// Advanced deception and counter-attack tactics
function evaluateDeceptivePotential(game, move, color) {
  let deceptionScore = 0;
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  const opponentColor = color === 'w' ? 'b' : 'w';

  // Check for pins created
  deceptionScore += checkForPins(gameCopy, color, opponentColor) * 50;

  // Check for discovered attacks
  deceptionScore += checkForDiscoveredAttacks(gameCopy, move, color) * 75;

  // Check for counter-threats created
  deceptionScore += evaluateCounterThreats(gameCopy, color, opponentColor) * 40;

  // Check for tactical distractions (threats that force responses)
  deceptionScore += evaluateTacticalDistractions(gameCopy, color, opponentColor) * 30;

  // Check for king harassment (especially in defensive positions)
  deceptionScore += evaluateKingHarassment(gameCopy, color, opponentColor) * 60;

  // Check for piece coordination (pieces working together deceptively)
  deceptionScore += evaluatePieceCoordination(gameCopy, color) * 25;

  return deceptionScore;
}

// King harassment for defensive deception
function evaluateKingHarassment(gameCopy, color, opponentColor) {
  let harassment = 0;
  const opponentKingSquare = findKingSquare(gameCopy, opponentColor);

  if (opponentKingSquare) {
    // Count pieces attacking king zone
    const kingZone = getKingZone(opponentKingSquare);
    for (const square of kingZone) {
      const attackers = gameCopy.moves({ verbose: true }).filter(move =>
        move.to === square && gameCopy.get(move.from).color === color
      ).length;
      harassment += attackers * 2;
    }

    // Bonus for checks and mate threats
    if (gameCopy.isCheck()) harassment += 20;
    if (gameCopy.isCheckmate()) harassment += 100;
  }

  return harassment;
}

// Evaluate piece coordination for deceptive attacks
function evaluatePieceCoordination(gameCopy, color) {
  let coordination = 0;
  const board = gameCopy.board();

  // Count pieces attacking the same squares (convergence of forces)
  const attackMap = new Map();

  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const piece = board[rank][file];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + file) + (8 - rank);
        const attacks = gameCopy.moves({ square: square, verbose: true });
        for (const attack of attacks) {
          const target = attack.to;
          attackMap.set(target, (attackMap.get(target) || 0) + 1);
        }
      }
    }
  }

  // Bonus for squares attacked by multiple pieces
  for (const [square, attackers] of attackMap) {
    if (attackers >= 2) {
      coordination += attackers * 5; // Multiple pieces attacking same square
    }
  }

  return coordination;
}

// Get king zone squares for harassment evaluation (expanded for master analysis)
function getKingZone(kingSquare) {
  const file = kingSquare.charCodeAt(0) - 97;
  const rank = parseInt(kingSquare[1]);

  const zone = [];
  // Inner ring (3x3 around king)
  for (let f = Math.max(0, file - 1); f <= Math.min(7, file + 1); f++) {
    for (let r = Math.max(1, rank - 1); r <= Math.min(8, rank + 1); r++) {
      zone.push(String.fromCharCode(97 + f) + r);
    }
  }

  // Outer ring for extended threats (5x5 minus inner 3x3)
  for (let f = Math.max(0, file - 2); f <= Math.min(7, file + 2); f++) {
    for (let r = Math.max(1, rank - 2); r <= Math.min(8, rank + 2); r++) {
      const square = String.fromCharCode(97 + f) + r;
      if (!zone.includes(square)) {
        zone.push(square);
      }
    }
  }

  return zone;
}

function checkForPins(gameCopy, color, opponentColor) {
  let pins = 0;
  const board = gameCopy.board();

  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const piece = board[rank][file];
      if (piece && piece.color === opponentColor) {
        const square = String.fromCharCode(97 + file) + (8 - rank);
        // Check if this piece is pinned against a more valuable piece
        if (isPinned(gameCopy, square, opponentColor)) {
          pins++;
        }
      }
    }
  }

  return pins;
}

function checkForDiscoveredAttacks(gameCopy, move, color) {
  let discovered = 0;
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Simulate removing the moving piece and see what attacks are revealed
  const board = gameCopy.board();
  const fromRank = 8 - parseInt(move.from[1]);
  const fromFile = move.from.charCodeAt(0) - 97;

  // Temporarily remove the piece
  const tempPiece = board[fromRank][fromFile];
  board[fromRank][fromFile] = null;

  // Check if any pieces now attack opponent pieces they couldn't before
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const piece = board[rank][file];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + file) + (8 - rank);
        const attacks = gameCopy.moves({ square: square, verbose: true });
        for (const attack of attacks) {
          if (attack.captured && gameCopy.get(attack.to).color === opponentColor) {
            discovered++;
          }
        }
      }
    }
  }

  // Restore the piece
  board[fromRank][fromFile] = tempPiece;

  return discovered;
}

function evaluateCounterThreats(gameCopy, color, opponentColor) {
  let threats = 0;

  // Count immediate threats created against opponent
  const moves = gameCopy.moves({ verbose: true });
  for (const move of moves) {
    if (gameCopy.get(move.from).color === color) {
      if (move.captured) threats += 2;
      if (gameCopy.isAttacked(move.to, opponentColor)) threats += 1;
    }
  }

  return threats;
}

function evaluateTacticalDistractions(gameCopy, color, opponentColor) {
  let distractions = 0;

  // Check for moves that attack multiple pieces or create forks
  const moves = gameCopy.moves({ verbose: true });
  for (const move of moves) {
    if (gameCopy.get(move.from).color === color) {
      const targets = gameCopy.moves({ square: move.to, verbose: true })
        .filter(m => m.captured && gameCopy.get(m.to).color === opponentColor);
      if (targets.length > 1) {
        distractions += targets.length; // Multiple targets = distraction potential
      }
    }
  }

  return distractions;
}

function isPinned(game, square, color) {
  // Simplified pin detection - check if moving this piece would expose a more valuable piece
  const piece = game.get(square);
  if (!piece) return false;

  const moves = game.moves({ square: square, verbose: true });
  for (const move of moves) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    // Check if a more valuable piece is now attacked
    const board = gameCopy.board();
    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const otherPiece = board[rank][file];
        if (otherPiece && otherPiece.color === color) {
          const otherSquare = String.fromCharCode(97 + file) + (8 - rank);
          const otherValue = getPieceValue(otherPiece.type);
          const pieceValue = getPieceValue(piece.type);

          if (otherValue > pieceValue && gameCopy.isAttacked(otherSquare, color === 'w' ? 'b' : 'w')) {
            return true; // This piece is pinned
          }
        }
      }
    }
  }

  return false;
}

// Static Exchange Evaluation (SEE) - calculates if a capture is actually winning
function calculateStaticExchangeEvaluation(game, move) {
  if (!move.captured) return 0;

  const from = move.from;
  const to = move.to;
  const attackerValue = getPieceValue(move.piece);
  const victimValue = getPieceValue(move.captured);

  // Start with the initial capture
  let balance = victimValue;

  // Create a copy of the board to simulate exchanges
  const board = game.board().map(row => [...row]);

  // Simulate the initial capture
  const fromRank = 8 - parseInt(from[1]);
  const fromFile = from.charCodeAt(0) - 97;
  const toRank = 8 - parseInt(to[1]);
  const toFile = to.charCodeAt(0) - 97;

  // Remove the capturing piece from its square
  board[fromRank][fromFile] = null;
  // The captured piece is already gone (simulated by the move)

  // Now simulate the exchange sequence
  let currentSquare = to;
  let currentColor = game.turn() === 'w' ? 'b' : 'w'; // Opponent's turn to recapture
  let exchangeDepth = 0;
  const maxExchangeDepth = 10; // Prevent infinite loops

  while (exchangeDepth < maxExchangeDepth) {
    // Find the least valuable attacker of the current color on the square
    let lowestAttacker = null;
    let lowestValue = Infinity;

    // Check all pieces of current color that can attack the square
    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const piece = board[rank][file];
        if (piece && piece.color === currentColor) {
          const square = String.fromCharCode(97 + file) + (8 - rank);
          // Simple check if piece can attack the target square
          if (canPieceAttackSquare(piece.type, square, currentSquare, board)) {
            const pieceValue = getPieceValue(piece.type);
            if (pieceValue < lowestValue) {
              lowestValue = pieceValue;
              lowestAttacker = { piece, rank, file, square, value: pieceValue };
            }
          }
        }
      }
    }

    if (!lowestAttacker) break; // No more attackers

    // Make the capture
    balance -= lowestAttacker.value; // Subtract the value of the capturing piece
    balance = -balance; // Flip the sign for the next player

    // Remove the capturing piece
    board[lowestAttacker.rank][lowestAttacker.file] = null;

    currentColor = currentColor === 'w' ? 'b' : 'w';
    exchangeDepth++;
  }

  return balance;
}

// Helper function to check if a piece can attack a square (simplified)
function canPieceAttackSquare(pieceType, fromSquare, toSquare, board) {
  // This is a simplified version - in a real engine, you'd use proper attack tables
  const fromFile = fromSquare.charCodeAt(0) - 97;
  const fromRank = 8 - parseInt(fromSquare[1]);
  const toFile = toSquare.charCodeAt(0) - 97;
  const toRank = 8 - parseInt(toSquare[1]);

  const fileDiff = Math.abs(toFile - fromFile);
  const rankDiff = Math.abs(toRank - fromRank);

  switch (pieceType.toLowerCase()) {
    case 'p':
      // Pawn attacks diagonally
      return fileDiff === 1 && ((pieceType === 'p' && toRank === fromRank - 1) ||
                               (pieceType === 'P' && toRank === fromRank + 1));
    case 'n':
      // Knight moves
      return (fileDiff === 2 && rankDiff === 1) || (fileDiff === 1 && rankDiff === 2);
    case 'b':
      // Bishop moves diagonally
      return fileDiff === rankDiff;
    case 'r':
      // Rook moves horizontally/vertically
      return fileDiff === 0 || rankDiff === 0;
    case 'q':
      // Queen moves like bishop or rook
      return fileDiff === rankDiff || fileDiff === 0 || rankDiff === 0;
    case 'k':
      // King moves one square in any direction
      return fileDiff <= 1 && rankDiff <= 1;
    default:
      return false;
  }
}

// Detect if a move leads to checkmate (simple tactical check)
function detectCheckmateThreat(game, move, color) {
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  // If the move we just made leads to checkmate, that's bad!
  if (gameCopy.isCheckmate()) {
    return 50; // High penalty for moves that allow checkmate
  }

  // Check if opponent can checkmate next move (simple check)
  const opponentColor = color === 'w' ? 'b' : 'w';
  const opponentMoves = gameCopy.moves({ verbose: true });

  for (const oppMove of opponentMoves.slice(0, 10)) { // Check first 10 moves for performance
    const oppGameCopy = new Chess(gameCopy.fen());
    oppGameCopy.move(oppMove);
    if (oppGameCopy.isCheckmate()) {
      return 30; // Penalty for moves that allow immediate checkmate
    }
  }

  return 0; // No immediate checkmate threat
}

// Detect if a move leads to a dangerous repeated position
function detectPositionRepetition(game, move) {
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  const positionKey = gameCopy.fen().split(' ')[0]; // Just the board position

  // Check if this position has been seen before and was dangerous
  if (global.positionHistory.has(positionKey)) {
    const history = global.positionHistory.get(positionKey);
    if (history.dangerous) {
      return history.penalty || 20; // Return penalty for dangerous repeated positions
    }
  }

  // Also check for king returning to same square
  const kingSquare = findKingSquare(gameCopy, gameCopy.turn() === 'w' ? 'b' : 'w');
  if (kingSquare) {
    const originalKingSquare = findKingSquare(game, game.turn());
    if (originalKingSquare === kingSquare) {
      // King returning to same square - likely unsafe!
      return 25;
    }
  }

  return 0; // No repetition detected
}

// Check move history to avoid repeating punished moves
function checkMoveHistory(game, move, color) {
  const moveKey = `${move.from}-${move.to}`;

  // Simple move history tracking (could be expanded with game outcomes)
  if (!global.moveHistory) {
    global.moveHistory = new Map();
  }

  if (global.moveHistory.has(moveKey)) {
    const history = global.moveHistory.get(moveKey);
    if (history.punished > 0) {
      return Math.min(history.punished * 10, 50); // Penalty based on how many times it was punished
    }
  }

  return 0;
}

// Update position history when moves are made
function updatePositionHistory(game, move, wasPunished = false) {
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);
  const positionKey = gameCopy.fen().split(' ')[0];

  if (!global.positionHistory.has(positionKey)) {
    global.positionHistory.set(positionKey, { count: 0, dangerous: false, penalty: 0 });
  }

  const history = global.positionHistory.get(positionKey);
  history.count++;

  if (wasPunished) {
    history.dangerous = true;
    history.penalty = Math.min((history.penalty || 0) + 10, 100);
  }
}

// Update move history for learning
function updateMoveHistory(move, wasPunished = false) {
  const moveKey = `${move.from}-${move.to}`;

  if (!global.moveHistory) {
    global.moveHistory = new Map();
  }

  if (!global.moveHistory.has(moveKey)) {
    global.moveHistory.set(moveKey, { count: 0, punished: 0, successful: 0 });
  }

  const history = global.moveHistory.get(moveKey);
  history.count++;

  if (wasPunished) {
    history.punished++;
  } else {
    history.successful++;
  }
}

// Track opponent move patterns for prediction
function trackOpponentPattern(game, opponentMove, moveNumber) {
  if (!global.opponentPatterns) {
    global.opponentPatterns = new Map();
  }

  // Create pattern key based on position and move number
  const positionKey = game.fen().split(' ')[0]; // Board position only
  const patternKey = `${positionKey}_${moveNumber}`;

  if (!global.opponentPatterns.has(patternKey)) {
    global.opponentPatterns.set(patternKey, new Map());
  }

  const patternMoves = global.opponentPatterns.get(patternKey);
  const moveKey = `${opponentMove.from}-${opponentMove.to}`;

  patternMoves.set(moveKey, (patternMoves.get(moveKey) || 0) + 1);
}

// Predict opponent moves based on learned patterns
function predictOpponentMoves(game, moveNumber) {
  const positionKey = game.fen().split(' ')[0];
  const patternKey = `${positionKey}_${moveNumber}`;

  if (!global.opponentPatterns || !global.opponentPatterns.has(patternKey)) {
    return [];
  }

  const patternMoves = global.opponentPatterns.get(patternKey);
  const predictions = [];

  // Convert to array and sort by frequency
  for (const [moveKey, count] of patternMoves.entries()) {
    const [from, to] = moveKey.split('-');
    predictions.push({
      from, to,
      probability: count / Array.from(patternMoves.values()).reduce((a, b) => a + b, 0),
      confidence: Math.min(count / 3, 1.0) // Higher confidence with more data
    });
  }

  return predictions
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 3); // Top 3 predictions
}

// Prepare responses to predicted opponent moves
function prepareResponses(game, color, predictedMoves) {
  const responses = [];

  for (const prediction of predictedMoves) {
    // Simulate opponent making the predicted move
    const gameAfterOpponent = new Chess(game.fen());
    const opponentMove = { from: prediction.from, to: prediction.to };

    // Check if move is legal
    try {
      gameAfterOpponent.move(opponentMove);
    } catch (e) {
      continue; // Skip illegal moves
    }

    // Find best response using fast analysis
    const responseMove = findBestResponse(gameAfterOpponent, color);

    if (responseMove) {
      responses.push({
        opponentMove,
        responseMove,
        probability: prediction.probability,
        confidence: prediction.confidence
      });
    }
  }

  return responses;
}

// Find best response using fast analysis
function findBestResponse(game, color) {
  const candidates = getMovesWithEvaluation(game, color)
    .sort((a, b) => b.evaluation - a.evaluation)
    .slice(0, 5); // Top 5 moves

  if (candidates.length === 0) return null;

  // Quick evaluation of top candidates
  let bestMove = null;
  let bestScore = -Infinity;

  for (const candidate of candidates) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(candidate);

    const score = evaluatePosition(gameCopy, color);

    // Bonus for captures and checks
    if (candidate.captured) score += getPieceValue(candidate.captured) * 0.5;
    if (gameCopy.inCheck()) score += 50;

    if (score > bestScore) {
      bestScore = score;
      bestMove = candidate;
    }
  }

  return bestMove;
}

// Prepare instant responses for predicted opponent moves
function prepareInstantResponses(game, color, moveCount) {
  if (!global.preparedResponses) {
    global.preparedResponses = new Map();
  }

  const gameKey = game.fen().split(' ')[0];

  // Skip if already prepared for this position
  if (global.preparedResponses.has(gameKey)) {
    return;
  }

  // Predict opponent moves and prepare responses
  const predictedMoves = predictOpponentMoves(game, moveCount);

  if (predictedMoves.length > 0) {
    const responses = prepareResponses(game, color, predictedMoves);
    if (responses.length > 0) {
      global.preparedResponses.set(gameKey, responses);
      console.log(`🎯 Prepared ${responses.length} instant responses for position`);
    }
  }
}

// Get instant prepared response for hints
function getInstantHint(game, color, moveNumber) {
  const gameKey = game.fen().split(' ')[0]; // Board position key

  // Check if we have prepared responses for this position
  if (global.preparedResponses && global.preparedResponses.has(gameKey)) {
    const prepared = global.preparedResponses.get(gameKey);

    // Return the highest probability response
    if (prepared.length > 0) {
      const bestResponse = prepared[0];
      console.log(`⚡ INSTANT HINT: Responding to predicted ${bestResponse.opponentMove.from}-${bestResponse.opponentMove.to} with ${bestResponse.responseMove.from}-${bestResponse.responseMove.to}`);

      return {
        from: bestResponse.responseMove.from,
        to: bestResponse.responseMove.to,
        evaluation: 0, // Instant response
        thinkingTime: 0,
        moveType: 'prepared_response',
        probability: bestResponse.confidence,
        predictedOpponent: bestResponse.opponentMove
      };
    }
  }

  return null; // No prepared response
}

// Track opponent moves for pattern learning
function trackOpponentMove(game, move, moveNumber) {
  trackOpponentPattern(game, move, moveNumber);
}

// Evaluate king safety after a move (critical for preventing sacrifices)
function evaluateKingSafetyAfterMove(game, move, color) {
  const testGame = new Chess(game.fen());
  if (move) testGame.move(move);

  const kingSquare = findKingSquare(testGame, color);
  if (!kingSquare) return -100; // King missing = disaster

  let safety = 20; // Base safety score
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Count immediate attackers on king
  const attackers = testGame.moves({ verbose: true }).filter(m =>
    m.to === kingSquare && testGame.get(m.from).color === opponentColor
  ).length;

  safety -= attackers * 5; // Each attacker is very dangerous

  // Check for open lines to king
  const kingRank = color === 'w' ? parseInt(kingSquare[1]) : 9 - parseInt(kingSquare[1]);
  const kingFile = kingSquare.charCodeAt(0) - 97;

  // Open files (rook attacks possible)
  let openFilePenalty = 0;
  for (let rank = 1; rank <= 8; rank++) {
    const square = String.fromCharCode(97 + kingFile) + rank;
    const piece = testGame.get(square);
    if (piece && piece.type === 'r' && piece.color === opponentColor) {
      openFilePenalty += 3; // Rook on open file to king
    }
  }
  safety -= openFilePenalty;

  // Pawn shield (critical for king safety)
  let pawnShield = 0;
  const shieldRanks = color === 'w' ? [7, 8] : [2, 1]; // Pawn shield ranks
  for (let file = Math.max(0, kingFile - 1); file <= Math.min(7, kingFile + 1); file++) {
    for (const rank of shieldRanks) {
      const square = String.fromCharCode(97 + file) + rank;
      const piece = testGame.get(square);
      if (piece && piece.color === color && piece.type === 'p') {
        pawnShield++;
      }
    }
  }
  safety += pawnShield * 2;

  // Penalty for king in center in middlegame
  const pieceCount = testGame.board().flat().filter(p => p).length;
  if (pieceCount > 16 && kingRank >= 4 && kingRank <= 5 && kingFile >= 3 && kingFile <= 4) {
    safety -= 3; // King in center is unsafe in middlegame
  }

  return safety;
}

// Validate if a capture/sacrifice is justified (allows winning moves, prevents bad ones)
function validateSacrifice(game, move, color) {
  // ULTRA CONSERVATIVE: Reject ALL sacrifices by default
  if (!move.captured) return true; // Not a capture

  const attackerValue = getPieceValue(move.piece);
  const victimValue = getPieceValue(move.captured);
  const materialGain = victimValue - attackerValue;

  // ONLY allow if it's a MASSIVE material win (at least a rook/queen advantage)
  if (materialGain >= 400) { // At least rook value advantage
    // Even then, check king safety
    const kingSafetyBefore = evaluateKingSafetyAfterMove(game, null, color);
    const kingSafetyAfter = evaluateKingSafetyAfterMove(game, move, color);
    return kingSafetyAfter >= kingSafetyBefore; // King must not be worse
  }

  // Use SEE as final check, but with VERY high threshold
  const seeValue = calculateStaticExchangeEvaluation(game, move);

  // Only allow if SEE shows massive advantage (equivalent to winning a major piece)
  if (seeValue >= 500) { // At least 5 pawns clear advantage
    // Multiple safety checks
    const kingSafetyBefore = evaluateKingSafetyAfterMove(game, null, color);
    const kingSafetyAfter = evaluateKingSafetyAfterMove(game, move, color);

    // King safety must be maintained
    if (kingSafetyAfter < kingSafetyBefore) return false;

    // Piece must not be left hanging
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);
    const kingSquare = findKingSquare(gameCopy, gameCopy.turn() === 'w' ? 'b' : 'w');
    if (kingSquare && gameCopy.isAttacked(kingSquare, gameCopy.turn())) {
      return false; // Don't leave king in check
    }

    return true;
  }

  // Special case: Allow checkmate sacrifices only
  const gameAfter = new Chess(game.fen());
  gameAfter.move(move);
  if (gameAfter.isCheckmate()) return true; // Sacrifice for checkmate ONLY

  // REJECT ALL other sacrifices - too risky!
  return false;
}

// Calculate material balance for a color
function calculateMaterialBalance(game, color) {
  let balance = 0;
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece) {
        const value = getPieceValue(piece.type);
        balance += piece.color === color ? value : -value;
      }
    }
  }

  return balance;
}

// Find square of a specific piece type
function findPieceSquare(game, pieceType) {
  const board = game.board();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type === pieceType) {
        return String.fromCharCode(97 + col) + (8 - row);
      }
    }
  }
  return null;
}

// Simple king safety calculation
function calculateSimpleKingSafety(game, color) {
  const kingSquare = findKingSquare(game, color);
  if (!kingSquare) return 0;

  let safety = 0;
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Count attackers on king
  const attackers = game.moves({ verbose: true }).filter(move =>
    move.to === kingSquare && game.get(move.from).color === opponentColor
  ).length;

  safety -= attackers * 2; // Each attacker reduces safety

  // Add points for pawn shield
  const kingRank = color === 'w' ? 7 : 0; // 7th rank for white, 0th for black
  for (let file = Math.max(0, kingSquare.charCodeAt(0) - 97 - 1);
       file <= Math.min(7, kingSquare.charCodeAt(0) - 97 + 1); file++) {
    const square = String.fromCharCode(97 + file) + (8 - (kingRank + (color === 'w' ? -1 : 1)));
    const piece = game.get(square);
    if (piece && piece.color === color && piece.type === 'p') {
      safety += 1;
    }
  }

  return safety;
}

// Detect if a move leaves pieces hanging (unprotected and attacked)
function detectHangingPieces(game, move) {
  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  let hangingCount = 0;
  const board = gameCopy.board();

  // Check all pieces of the moving color
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === game.turn()) { // Current turn's pieces (after move)
        const square = String.fromCharCode(97 + col) + (8 - row);

        // Check if piece is attacked by opponent and not protected
        const isAttacked = gameCopy.isAttacked(square, piece.color === 'w' ? 'b' : 'w');
        const isProtected = gameCopy.isAttacked(square, piece.color);

        if (isAttacked && !isProtected) {
          // Piece is hanging! Add penalty based on piece value
          hangingCount += Math.max(1, getPieceValue(piece.type) / 100);
        }
      }
    }
  }

  return hangingCount;
}

// Get moves with proper evaluation using the evaluation module
function getMovesWithEvaluation(game, color) {
  return game.moves({ verbose: true }).map(move => {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);
    const evaluation = evaluatePosition(gameCopy, color);

    return {
      ...move,
      evaluation: evaluation
    };
  });
}

// Get alternative opening moves for variety
function getAlternativeOpeningMoves(game, color) {
  try {
    const history = game.history({ verbose: true });
    if (history.length >= 2) return []; // Only for very early moves

    const { gameDatabase } = require('../utils/config');
    if (!gameDatabase || !gameDatabase.opening_book || !gameDatabase.opening_book.openings) {
      return [];
    }

    const openings = gameDatabase.opening_book.openings;
    const possibleMoves = game.moves({ verbose: true });

    // Get moves that lead to different opening types
    const alternativeMoves = [];

    for (const opening of openings.slice(0, 10)) { // Check first 10 openings
      const openingMoves = opening.moves;
      if (openingMoves.length > 0) {
        const firstMove = openingMoves[0];
        // Find if this opening's first move is possible
        const matchingMove = possibleMoves.find(move => move.san === firstMove);
        if (matchingMove && !alternativeMoves.some(m => m.san === matchingMove.san)) {
          alternativeMoves.push(matchingMove);
        }
      }
    }

    // Add some standard opening moves if not enough variety
    const standardMoves = ['e4', 'd4', 'Nf3', 'Nc3', 'c4', 'g3'];
    for (const san of standardMoves) {
      const matchingMove = possibleMoves.find(move => move.san === san);
      if (matchingMove && !alternativeMoves.some(m => m.san === matchingMove.san)) {
        alternativeMoves.push(matchingMove);
      }
    }

    return alternativeMoves.slice(0, 5); // Return up to 5 alternatives
  } catch (error) {
    console.error('Error getting alternative openings:', error);
    return [];
  }
}

// Get opening book move (placeholder - should be imported)
function getOpeningBookMove(game, color) {
  try {
    const history = game.history({ verbose: true });
    if (history.length === 0) return null;

    const { gameDatabase } = require('../utils/config');
    if (!gameDatabase || !gameDatabase.opening_book || !gameDatabase.opening_book.openings) {
      return null;
    }

    const openings = gameDatabase.opening_book.openings;

    // Convert current game moves to simple notation for matching
    const currentMoves = history.map(move => move.san);

    // Prioritize gambit openings for aggressive play, but also consider position type
    const gambitOpenings = openings.filter(opening =>
      opening.characteristics && opening.characteristics.includes('gambit')
    );

    const regularOpenings = openings.filter(opening =>
      !opening.characteristics || !opening.characteristics.includes('gambit')
    );

    // Check gambits first, then regular openings
    const allOpeningsToCheck = [...gambitOpenings, ...regularOpenings];

    // Check if current position matches any opening
    for (const opening of allOpeningsToCheck) {
      const openingMoves = opening.moves;
      if (currentMoves.length < openingMoves.length) {
        // Check if current moves match the beginning of this opening
        const matches = currentMoves.every((move, index) => move === openingMoves[index]);
        if (matches) {
          // Return the next move in the opening
          const nextMoveSAN = openingMoves[currentMoves.length];
          if (nextMoveSAN) {
            // Convert SAN to move object
            const possibleMoves = game.moves({ verbose: true });
            const matchingMove = possibleMoves.find(move => move.san === nextMoveSAN);
            if (matchingMove) {
              console.log(`📚 Opening book: ${opening.name || 'Unknown opening'} - move ${currentMoves.length + 1}`);
              return matchingMove;
            }
          }
        }
      }
    }

    return null; // No opening book move found
  } catch (error) {
    console.error('Error in opening book:', error);
    return null;
  }
}

module.exports = {
  makeAIMove,
  assessPositionType,
  adaptPersonality,
  modelOpponentBehavior,
  developCounterStrategies,
  generateCounterAwareCandidates,
  deepStrategicAnalysis,
  getOpeningBookMove,
  getInstantHint,
  trackOpponentMove,
  getMovesWithEvaluation,
  isCatastrophicMove,
  evaluateImmediateConsequences,
  evaluateKingSafetyAfterMove,
  evaluatePositionalFactors,
  evaluatePieceActivity
};

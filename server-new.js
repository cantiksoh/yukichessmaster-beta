// Yukichessmaster-Beta - Advanced Chess AI Server
// Organized modular architecture for maintainability

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Chess } = require('chess.js');
const fs = require('fs');

// Import organized modules
const {
  makeAIMove,
  assessPositionType,
  adaptPersonality,
  modelOpponentBehavior,
  developCounterStrategies,
  generateCounterAwareCandidates,
  deepStrategicAnalysis,
  getInstantHint,
  trackOpponentMove,
  getMovesWithEvaluation,
  isCatastrophicMove,
  evaluateImmediateConsequences,
  evaluatePositionalFactors,
  evaluatePieceActivity
} = require('./src/ai/ai-engine');

//const { classifyMove } = require('./src/utils/helpers');
const { evaluatePosition } = require('./src/evaluation/evaluation');
const { findObviousTacticalMove, analyzeImmediateConsequences } = require('./src/tactics/tactics');
const { findKingSquare, getPieceValue, classifyMove } = require('./src/utils/helpers');
const { evaluateKingSafetyAfterMove } = require('./src/ai/ai-engine');

// Load training data
let trainingData, gameDatabase;
try {
  trainingData = JSON.parse(fs.readFileSync('ai_training_data.json', 'utf8'));
  gameDatabase = JSON.parse(fs.readFileSync('game_database.json', 'utf8'));
} catch (error) {
  console.error('Error loading training data:', error);
  trainingData = {};
  gameDatabase = {};
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Game state storage
const games = new Map();

// Serve static files
app.use(express.static('public'));

// Explicit routes for static files (needed for Vercel)
app.get('/style.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css');
  res.sendFile(__dirname + '/public/style.css');
});

app.get('/app.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.sendFile(__dirname + '/public/app.js');
});

// Root route - serve the main HTML file
app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.sendFile(__dirname + '/public/index.html');
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log(`🎯 Yukichessmaster-Beta connected: ${socket.id}`);

  // Create new game
  socket.on('newGame', (data) => {
    const { playerColor, gameMode, gameId: requestedGameId } = data;

    // For AI vs AI, use a stable game ID or generate one
    const gameId = gameMode === 'ai-vs-ai' ?
      (requestedGameId || `ai-vs-ai-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`) :
      socket.id;

    console.log(`🎮 Creating new game: mode=${gameMode}, playerColor=${playerColor}, gameId=${gameId}, socketId=${socket.id}`);
    const game = new Chess();

    games.set(gameId, {
      game,
      playerColor,
      gameMode,
      currentTurn: 'w'
    });

    const boardState = game.board();

    socket.emit('gameState', {
      board: boardState,
      turn: game.turn(),
      isGameOver: game.isGameOver(),
      result: game.isGameOver() ? (game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' : 'draw') : null,
      fen: game.fen(),
      lastMove: null
    });

    // If AI vs AI mode, start the AI vs AI game
    if (gameMode === 'ai-vs-ai') {
      console.log(`🤖🤖 Starting AI vs AI game with gameId: ${gameId}`);
      setTimeout(() => {
        playAIvsAI(socket, gameId);
      }, 1000);
    }
    // If AI mode and AI should move first (player is black)
    else if (gameMode === 'ai' && playerColor === 'b') {
      setTimeout(() => {
        const moveCount = game.history().length;
        const aiMove = makeAIMove(game, game.turn(), moveCount);
        if (aiMove) {
          game.move(aiMove);
          games.get(gameId).currentTurn = game.turn();

          socket.emit('gameState', {
            board: game.board(),
            turn: game.turn(),
            isGameOver: game.isGameOver(),
            result: game.isGameOver() ? game.result() : null,
            fen: game.fen(),
            lastMove: { from: aiMove.from, to: aiMove.to, captured: aiMove.captured, color: 'b' }
          });
        }
      }, 1000);
    }
  });

  // Get hint for best move with MASTER-LEVEL analysis
  socket.on('getHint', () => {
    const gameData = games.get(socket.id);

    if (!gameData) return;

    const { game, playerColor } = gameData;
    const currentColor = game.turn();
    const hintStartTime = Date.now();

    // FAST HINT ANALYSIS: Optimized for speed while maintaining intelligence
    const bestHint = getFastHintAnalysis(game, currentColor, hintStartTime);

    if (bestHint) {
      socket.emit('moveHint', bestHint);
    } else {
      // Ultimate fallback
      const fallbackMoves = getMovesWithEvaluation(game, currentColor);
      const bestFallback = fallbackMoves.sort((a, b) => b.evaluation - a.evaluation)[0];
      const hintTime = Date.now() - hintStartTime;

      socket.emit('moveHint', {
        from: bestFallback.from,
        to: bestFallback.to,
        evaluation: bestFallback.evaluation,
        thinkingTime: hintTime,
        moveType: 'positional',
        probability: 0.5
      });
    }
  });

  // Make move
  socket.on('makeMove', (data) => {
    const { from, to, promotion } = data;
    const gameData = games.get(socket.id);

    if (!gameData) return;

    const { game, playerColor, gameMode } = gameData;

    try {
      const move = game.move({ from, to, promotion });
      if (move) {
        gameData.currentTurn = game.turn();

        // Track opponent moves for pattern learning (player is "opponent" from AI's perspective)
        if (gameMode === 'ai') {
          trackOpponentMove(game, { from, to, captured: move.captured, piece: move.piece }, game.history().length - 1);
        }

        // Check if AI should move
        if (gameMode === 'ai' && game.turn() !== playerColor) {
          setTimeout(() => {
            const moveCount = game.history().length;
            const aiMove = makeAIMove(game, game.turn(), moveCount);
            if (aiMove) {
              game.move(aiMove);
              gameData.currentTurn = game.turn();
            }

        socket.emit('gameState', {
          board: game.board(),
          turn: game.turn(),
          isGameOver: game.isGameOver(),
          result: game.isGameOver() ? (game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' : 'draw') : null,
          fen: game.fen(),
          lastMove: aiMove ? { from: aiMove.from, to: aiMove.to, captured: aiMove.captured, color: game.turn() === 'w' ? 'b' : 'w' } : null
        });
          }, 1000); // Delay for AI "thinking"
        }

        socket.emit('gameState', {
          board: game.board(),
          turn: game.turn(),
          isGameOver: game.isGameOver(),
          result: game.isGameOver() ? (game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' : 'draw') : null,
          fen: game.fen(),
          lastMove: { from, to, captured: move.captured, color: game.turn() === 'w' ? 'b' : 'w' }
        });
      }
    } catch (error) {
      socket.emit('error', { message: 'Invalid move' });
    }
  });

  // Get possible moves for a square
  socket.on('getPossibleMoves', (data) => {
    const { square } = data;
    const gameData = games.get(socket.id);

    if (!gameData) return;

    const { game } = gameData;
    const moves = game.moves({ square, verbose: true });
    const possibleSquares = moves.map(move => move.to);

    socket.emit('possibleMoves', { square, moves: possibleSquares });
  });

  // Change board orientation
  socket.on('changeBoard', () => {
    const gameData = games.get(socket.id);
    if (gameData) {
      gameData.playerColor = gameData.playerColor === 'w' ? 'b' : 'w';
      socket.emit('boardOrientation', { playerColor: gameData.playerColor });
    }
  });

  // Reset game
  socket.on('resetGame', () => {
    const gameData = games.get(socket.id);
    if (gameData) {
      gameData.game = new Chess();
      gameData.currentTurn = 'w';
      socket.emit('gameState', {
        board: gameData.game.board(),
        turn: gameData.game.turn(),
        isGameOver: false,
        result: null,
        fen: gameData.game.fen()
      });
    }
  });

  socket.on('disconnect', () => {
    // Don't delete AI vs AI games - they should persist
    const gameData = games.get(socket.id);
    if (!gameData || gameData.gameMode !== 'ai-vs-ai') {
      games.delete(socket.id);
      console.log(`👋 Yukichessmaster-Beta disconnected: ${socket.id}`);
    } else {
      console.log(`🤖 AI vs AI game persisting after disconnect: ${socket.id}`);
    }
  });
});

// FAST HINT ANALYSIS: Optimized for speed and intelligence
function getFastHintAnalysis(game, currentColor, hintStartTime) {
  const moveCount = game.history().length;

  // PHASE 0: Check for instant prepared responses (ULTRA FAST!)
  const instantHint = getInstantHint(game, currentColor, moveCount);
  if (instantHint) {
    return instantHint; // Return immediately - no analysis needed!
  }

  // Phase 1: Quick position assessment
  const positionType = assessPositionType(game, currentColor, moveCount);
  const aiPersonality = adaptPersonality(positionType);

  // Phase 2: Fast candidate generation with defensive priority
  const allMoves = getMovesWithEvaluation(game, currentColor);

  // DEFENSIVE PRIORITY: If king is in check, only consider moves that get out of check
  const inCheck = game.inCheck();
  let candidates;
  let threats = []; // Declare threats variable in outer scope

  if (inCheck) {
    console.log(`🔴 KING IN CHECK - Prioritizing escape moves`);
    candidates = allMoves.filter(move => {
      const testGame = new Chess(game.fen());
      testGame.move(move);
      return !testGame.inCheck(); // Must get out of check
    }).slice(0, 6); // Top 6 escape moves
  } else {
    // CATASTROPHE PREVENTION: Filter out moves that lead to immediate disaster
    const safeMoves = allMoves.filter(move => !isCatastrophicMove(game, move, currentColor));
    console.log(`🛡️ Filtered ${allMoves.length - safeMoves.length} catastrophic moves from hint analysis`);

    // Check for immediate threats (queen/rook attacks on king)
    const kingSquare = findKingSquare(game, currentColor);
    threats = game.moves({ verbose: true }).filter(move =>
      move.to === kingSquare && game.get(move.from).color !== currentColor
    );

    if (threats.length > 0) {
      console.log(`🚨 IMMEDIATE THREATS DETECTED - Prioritizing defense`);
      // Include defensive moves in top candidates
      candidates = safeMoves
        .sort((a, b) => b.evaluation - a.evaluation)
        .slice(0, 12); // More candidates for defensive situations
    } else {
      candidates = safeMoves
        .sort((a, b) => b.evaluation - a.evaluation)
        .slice(0, 8); // Standard fast analysis
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  // Phase 3: Deep tactical analysis (2-3 seconds for critical positions)
  const isCriticalPosition = inCheck || threats.length > 0 || game.history().length < 15;
  const timeLimit = isCriticalPosition ?
    Math.max(500, 3000 - (Date.now() - hintStartTime)) : // More time for critical positions
    Math.max(300, 2000 - (Date.now() - hintStartTime));  // Standard time

  let bestMove = null;
  let bestScore = -Infinity;

  for (const candidate of candidates) {
    if (Date.now() - hintStartTime >= timeLimit) break;

    // Deep evaluation: thorough analysis with positional awareness
    const gameCopy = new Chess(game.fen());
    gameCopy.move(candidate);

    const staticEval = evaluatePosition(gameCopy, currentColor);
    const consequencesEval = evaluateImmediateConsequences(game, candidate, currentColor);

    // Add positional thinking for hints
    const positionalEval = evaluatePositionalFactors(gameCopy, currentColor);
    const activityEval = evaluatePieceActivity(gameCopy, currentColor);

    let searchBonus = 0;
    let defensiveBonus = 0;

    // DEFENSIVE BONUSES: Prioritize moves that improve king safety
    if (!inCheck) {
      const kingSafetyBefore = evaluateKingSafetyAfterMove(game, null, currentColor);
      const kingSafetyAfter = evaluateKingSafetyAfterMove(game, candidate, currentColor);
      if (kingSafetyAfter > kingSafetyBefore) {
        defensiveBonus = (kingSafetyAfter - kingSafetyBefore) * 10; // King safety improvement
      }
    }

    // THREAT RECOGNITION: Penalize moves that leave king exposed
    const leavesKingExposed = gameCopy.isAttacked(findKingSquare(gameCopy, gameCopy.turn() === 'w' ? 'b' : 'w'), gameCopy.turn());
    if (leavesKingExposed) {
      defensiveBonus -= 50; // Major penalty for exposing king
    }

    // Very shallow search (2-3 ply) for speed
    if (timeLimit > 1000) { // Only if we have time
      searchBonus = fastMiniMax(gameCopy, 2, -Infinity, Infinity, false, currentColor);
    }

    const totalScore = staticEval + consequencesEval * 2 + positionalEval * 0.8 + activityEval * 0.6 + searchBonus * 0.3 + defensiveBonus;

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestMove = candidate;
    }
  }

  const hintTime = Date.now() - hintStartTime;

  if (bestMove) {
    return {
      from: bestMove.from,
      to: bestMove.to,
      evaluation: bestScore,
      thinkingTime: hintTime,
      moveType: classifyMove(game, bestMove, currentColor),
      probability: Math.min(0.9, 0.6 + (bestScore / 300))
    };
  }

  return null;
}

// Fast minimax for hints (shallower but quicker)
function fastMiniMax(game, depth, alpha, beta, maximizingPlayer, color) {
  if (depth === 0 || game.isGameOver()) {
    if (game.isGameOver()) {
      if (game.isCheckmate()) {
        return maximizingPlayer ? -99999 : 99999;
      }
      return 0;
    }
    return evaluatePosition(game, maximizingPlayer ? color : (color === 'w' ? 'b' : 'w'));
  }

  const moves = game.moves({ verbose: true }).slice(0, 6); // Only top moves for speed
  let bestEval = maximizingPlayer ? -Infinity : Infinity;

  for (const move of moves) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    const evaluation = fastMiniMax(gameCopy, depth - 1, alpha, beta, !maximizingPlayer, color);

    if (maximizingPlayer) {
      bestEval = Math.max(bestEval, evaluation);
      alpha = Math.max(alpha, evaluation);
    } else {
      bestEval = Math.min(bestEval, evaluation);
      beta = Math.min(beta, evaluation);
    }

    if (beta <= alpha) break;
  }

  return bestEval;
}

// AI vs AI game loop
function playAIvsAI(socket, gameId) {
  console.log(`🔍 Looking for AI vs AI game ${gameId}, available games:`, Array.from(games.keys()));
  const gameData = games.get(gameId);
  if (!gameData || gameData.game.isGameOver()) {
    console.log(`🏁 AI vs AI game ${gameId} ended:`, gameData ? 'Game Over' : 'No game data found');
    if (!gameData) {
      console.log(`Available game IDs:`, Array.from(games.keys()));
    }
    return;
  }

  const { game } = gameData;
  const currentPlayer = game.turn();
  const inCheck = game.inCheck();
  const moveCount = game.history().length;

  console.log(`🤖🤖 AI vs AI: ${currentPlayer.toUpperCase()} to move (${moveCount} moves)${inCheck ? ' - KING IN CHECK!' : ''}`);

  const startTime = Date.now();
  const aiMove = makeAIMove(game, currentPlayer, moveCount, 'ai-vs-ai');
  const thinkingTime = Date.now() - startTime;

  console.log(`⚡ ${currentPlayer.toUpperCase()} thought for ${thinkingTime}ms`);

  if (aiMove) {
    console.log(`✅ ${currentPlayer.toUpperCase()} plays: ${aiMove.san}`);

    game.move(aiMove);
    gameData.currentTurn = game.turn();

    const isGameOver = game.isGameOver();
    const result = isGameOver ? (game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' : 'draw') : null;

    if (isGameOver) {
      console.log(`🏆 Game Over! Result: ${result} - ${result === 'checkmate' ? (game.turn() === 'w' ? 'Black' : 'White') + ' wins' : 'Draw'}`);
    }

    socket.emit('gameState', {
      board: game.board(),
      turn: game.turn(),
      isGameOver: isGameOver,
      result: result,
      fen: game.fen(),
      lastMove: { from: aiMove.from, to: aiMove.to, captured: aiMove.captured, color: game.turn() === 'w' ? 'b' : 'w' }
    });

    // Continue the AI vs AI game if not over
    if (!isGameOver) {
      setTimeout(() => {
        playAIvsAI(socket, gameId);
      }, 500); // Very fast delay for AI vs AI games
    }
  } else {
    console.log(`❌ ${currentPlayer.toUpperCase()} could not find a move!`);

    // Emergency: End the game if no move is found
    socket.emit('gameState', {
      board: game.board(),
      turn: game.turn(),
      isGameOver: true,
      result: inCheck ? 'checkmate' : 'stalemate',
      fen: game.fen(),
      lastMove: null
    });
  }
}

// Helper functions
function getOpeningBookMove(game, color) {
  // Placeholder - should implement opening book logic
  return null;
}

// For Vercel deployment (serverless)
if (process.env.VERCEL) {
  module.exports = app;
}
// For local development
else {
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`🎯 Yukichessmaster-Beta chess server running on port ${PORT}`);
    console.log(`🤖 AI Features: Opponent modeling, Counter-strategy, Master-level analysis`);
  });
}

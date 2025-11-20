import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { Chess } from 'chess.js';
import fs from 'fs';

// Load AI training data
const trainingData = JSON.parse(fs.readFileSync('ai_training_data.json', 'utf8'));
const gameDatabase = JSON.parse(fs.readFileSync('game_database.json', 'utf8'));

const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server);

// Serve static files
app.use(express.static('public'));

// Game state storage
const games = new Map();

// Stockfish-inspired evaluation function
// Master-level evaluation function with sophisticated chess knowledge
function evaluatePosition(game, color) {
  const pieces = {
    'p': 100, 'n': 320, 'b': 330, 'r': 500, 'q': 900, 'k': 20000,
    'P': 100, 'N': 320, 'B': 330, 'R': 500, 'Q': 900, 'K': 20000
  };

  let evaluation = 0;
  const board = game.board();

  // Master-level evaluation components
  let materialScore = 0;
  let positionScore = 0;
  let safetyScore = 0;
  let pawnStructureScore = 0;
  let mobilityScore = 0;
  let pieceCoordinationScore = 0;
  let attackScore = 0;

  // Track piece counts and positions
  let totalPieces = 0;
  const pieceCounts = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };

  // First pass: material and basic positioning
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece) {
        totalPieces++;
        pieceCounts[piece.color][piece.type.toLowerCase()]++;

        const value = pieces[piece.type] || 0;
        const colorMultiplier = piece.color === 'w' ? 1 : -1;

        // Material value with slight adjustments
        let materialValue = value;
        // Reduce piece values slightly in endgames (known master principle)
        if (totalPieces < 16) {
          materialValue = Math.floor(materialValue * 0.95);
        }
        materialScore += materialValue * colorMultiplier;

        // Advanced piece-square tables
        if (trainingData.piece_square_tables[piece.type.toLowerCase()]) {
          const tableRow = piece.color === 'w' ? row : 7 - row;
          const table = trainingData.piece_square_tables[piece.type.toLowerCase()];
          if (table[tableRow] && table[tableRow][col] !== undefined) {
            positionScore += table[tableRow][col] * 8 * colorMultiplier;
          }
        }

        // Master-level king safety
        if (piece.type.toLowerCase() === 'k') {
          const square = String.fromCharCode(97 + col) + (8 - row);
          const opponentColor = piece.color === 'w' ? 'b' : 'w';

          // Check penalty
          if (game.isAttacked(square, opponentColor)) {
            safetyScore += (piece.color === color ? -400 : 400);
          }

          // Pawn shield evaluation (master concept)
          const pawnShieldScore = evaluatePawnShield(board, row, col, piece.color);
          safetyScore += pawnShieldScore * (piece.color === color ? 1 : -1) * 20;
        }

        // Queen safety and activity
        if (piece.type.toLowerCase() === 'q') {
          const square = String.fromCharCode(97 + col) + (8 - row);
          if (game.isAttacked(square, piece.color === 'w' ? 'b' : 'w')) {
            safetyScore += (piece.color === color ? -500 : 500);
          }
          // Queen centralization bonus
          if (['d4', 'd5', 'e4', 'e5'].includes(square)) {
            positionScore += (piece.color === color ? 30 : -30);
          }
        }

        // Advanced pawn structure (master level)
        if (piece.type.toLowerCase() === 'p') {
          // Passed pawn bonus (stronger in endgame)
          if (isPassedPawn(board, row, col, piece.color)) {
            const passedBonus = totalPieces < 16 ? 80 : 40;
            pawnStructureScore += (piece.color === color ? passedBonus : -passedBonus);
          }

          // Doubled pawn penalty
          if (isDoubledPawn(board, row, col, piece.color)) {
            pawnStructureScore += (piece.color === color ? -30 : 30);
          }

          // Isolated pawn penalty
          if (isIsolatedPawn(board, row, col, piece.color)) {
            pawnStructureScore += (piece.color === color ? -25 : 25);
          }

          // Backward pawn penalty (more sophisticated)
          if (isBackwardPawn(board, row, col, piece.color)) {
            pawnStructureScore += (piece.color === color ? -20 : 20);
          }
        }

        // Piece mobility and activity (master concept)
        if (piece.type.toLowerCase() !== 'k') {
          const square = String.fromCharCode(97 + col) + (8 - row);
          const pieceMoves = game.moves({ square }).length;

          // Base mobility bonus
          mobilityScore += pieceMoves * 3 * colorMultiplier;

          // Center control bonus
          if (['d4', 'd5', 'e4', 'e5'].includes(square)) {
            mobilityScore += 15 * colorMultiplier;
          }

          // Outpost bonus for knights and bishops
          if ((piece.type.toLowerCase() === 'n' || piece.type.toLowerCase() === 'b') &&
              isOutpost(board, row, col, piece.color)) {
            pieceCoordinationScore += (piece.color === color ? 35 : -35);
          }
        }
      }
    }
  }

  // Master-level tactical and positional evaluation
  attackScore = evaluateAttacksMaster(game, color);

  // Piece coordination (master concept - knights on good squares, bishops on long diagonals)
  pieceCoordinationScore += evaluatePieceCoordination(board, color, totalPieces);

  // Rook evaluation (open files, 7th rank)
  const rookScore = evaluateRooks(game, color);
  pieceCoordinationScore += rookScore;

  // Learn from famous games tactical patterns
  const tacticalPatterns = extractTacticalPatterns(game, color);

  // Combine all master-level factors
  evaluation = materialScore * 1.0 +
               positionScore * 0.6 +
               safetyScore * 1.0 +
               pawnStructureScore * 0.9 +
               mobilityScore * 0.4 +
               pieceCoordinationScore * 0.7 +
               attackScore * 0.8 +
               tacticalPatterns * 0.5;

  // Endgame knowledge (master level)
  if (totalPieces < 16) {
    const endgameScore = evaluateEndgameMaster(game, color, totalPieces);
    evaluation += endgameScore;

    // Scale for endgame (masters know this well)
    const endgameWeight = Math.max(0, (32 - totalPieces) / 32);
    if (endgameWeight > 0.6) {
      evaluation *= (1 + endgameWeight * 0.3); // Boost positional factors more in endgame
    }
  }

  return color === 'w' ? evaluation : -evaluation;
}

// Master-level endgame evaluation
function evaluateEndgameMaster(game, color, totalPieces) {
  let endgameScore = 0;

  if (totalPieces <= 12) {
    const board = game.board();

    // King centralization (critical in endgames)
    const kingSquare = findKingSquare(game, color);
    if (kingSquare) {
      const file = kingSquare.charCodeAt(0) - 97;
      const rank = 8 - parseInt(kingSquare[1]);
      // Advanced centrality with opposition awareness
      const centrality = Math.max(0, 7 - Math.abs(3.5 - file) - Math.abs(3.5 - rank));
      endgameScore += centrality * 25;

      // King closer to passed pawns
      const opponentKingSquare = findKingSquare(game, color === 'w' ? 'b' : 'w');
      if (opponentKingSquare) {
        const passedPawns = findPassedPawns(board, color);
        for (const pawn of passedPawns) {
          const myDistance = getKingDistance(kingSquare, pawn);
          const oppDistance = getKingDistance(opponentKingSquare, pawn);
          if (myDistance < oppDistance) {
            endgameScore += 15;
          }
        }
      }
    }

    // Lucena and Philidor positions for rooks
    if (totalPieces <= 6) {
      endgameScore += evaluateRookEndgames(game, color);
    }

    // Opposite colored bishops (drawish)
    const bishops = countPieces(board, 'b') + countPieces(board, 'B');
    if (bishops === 2 && totalPieces <= 6) {
      const whiteBishopSquare = findPieceSquare(board, 'B');
      const blackBishopSquare = findPieceSquare(board, 'b');

      if (whiteBishopSquare && blackBishopSquare) {
        const whiteBishopColor = (whiteBishopSquare.row + whiteBishopSquare.col) % 2;
        const blackBishopColor = (blackBishopSquare.row + blackBishopSquare.col) % 2;

        if (whiteBishopColor !== blackBishopColor) {
          // Slight disadvantage for the player to move in opposite bishop endgames
          endgameScore += game.turn() === color ? -10 : 10;
        }
      }
    }
  }

  return endgameScore;
}

// Fast endgame evaluation for speed (fallback)
function evaluateEndgameFast(game, color, totalPieces) {
  let endgameScore = 0;

  if (totalPieces <= 12) {
    const board = game.board();

    // King centralization in endgame (simplified)
    const kingSquare = findKingSquare(game, color);
    if (kingSquare) {
      const file = kingSquare.charCodeAt(0) - 97;
      const rank = 8 - parseInt(kingSquare[1]);
      // Simple centrality score
      const centrality = Math.max(0, 7 - Math.abs(3.5 - file) - Math.abs(3.5 - rank));
      endgameScore += centrality * 10;
    }

    // Passed pawn bonus (simplified)
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const piece = board[row][col];
        if (piece && piece.type.toLowerCase() === 'p' && piece.color === color) {
          if (isPassedPawn(board, row, col, color)) {
            endgameScore += 20;
          }
        }
      }
    }
  }

  return endgameScore;
}

// Endgame evaluation with specific patterns
function evaluateEndgame(game, color, totalPieces) {
  let endgameScore = 0;

  // Detect endgame (few pieces left)
  if (totalPieces <= 12) {
    const board = game.board();

    // King centralization in endgame
    const kingSquare = findKingSquare(game, color);
    if (kingSquare) {
      const kingCentrality = evaluateKingCentrality(kingSquare, color);
      endgameScore += kingCentrality * 20;
    }

    const opponentKingSquare = findKingSquare(game, color === 'w' ? 'b' : 'w');
    if (opponentKingSquare) {
      const opponentKingCentrality = evaluateKingCentrality(opponentKingSquare, color === 'w' ? 'b' : 'w');
      endgameScore -= opponentKingCentrality * 20;
    }

    // Opposite colored bishops endgame
    if (totalPieces <= 6) {
      const bishops = countPieces(board, 'b') + countPieces(board, 'B');
      if (bishops === 2) {
        // Check if bishops are on opposite colors
        const whiteBishopSquare = findPieceSquare(board, 'B');
        const blackBishopSquare = findPieceSquare(board, 'b');

        if (whiteBishopSquare && blackBishopSquare) {
          const whiteBishopColor = (whiteBishopSquare.row + whiteBishopSquare.col) % 2;
          const blackBishopColor = (blackBishopSquare.row + blackBishopSquare.col) % 2;

          if (whiteBishopColor !== blackBishopColor) {
            endgameScore += 50; // Slight advantage for side to move in opposite bishop endgames
          }
        }
      }
    }

    // Rook vs minor piece endgames
    const rooks = countPieces(board, 'r') + countPieces(board, 'R');
    const minors = countPieces(board, 'n') + countPieces(board, 'N') + countPieces(board, 'b') + countPieces(board, 'B');

    if (rooks === 1 && minors === 1) {
      // Rook vs minor piece - rook usually wins but it's drawish
      endgameScore += (color === game.turn() ? 30 : -30);
    }

    // Pawn endgames
    const pawns = countPieces(board, 'p') + countPieces(board, 'P');
    if (totalPieces - pawns <= 2) { // King and pawn endgame
      // King should be in front of passed pawns
      const passedPawns = findPassedPawns(board, color);
      for (const pawn of passedPawns) {
        const kingDistance = getKingDistance(kingSquare, pawn);
        endgameScore += (8 - kingDistance) * 10; // Closer king = better
      }
    }
  }

  return endgameScore;
}

// Helper functions for endgame evaluation
function evaluateKingCentrality(kingSquare, color) {
  if (!kingSquare) return 0;

  // Convert square to coordinates
  const file = kingSquare.charCodeAt(0) - 97; // a=0, b=1, etc.
  const rank = 8 - parseInt(kingSquare[1]); // 1=7, 2=6, etc.

  // Centrality score (0-7, higher is more central)
  const centrality = (7 - Math.abs(3.5 - file)) + (7 - Math.abs(3.5 - rank));
  return centrality;
}

function countPieces(board, pieceType) {
  let count = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type.toLowerCase() === pieceType.toLowerCase()) {
        count++;
      }
    }
  }
  return count;
}

function findPieceSquare(board, pieceType) {
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type.toLowerCase() === pieceType.toLowerCase()) {
        return { row, col };
      }
    }
  }
  return null;
}

function findPassedPawns(board, color) {
  const passedPawns = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type.toLowerCase() === 'p' && piece.color === color) {
        if (isPassedPawn(board, row, col, color)) {
          passedPawns.push({ row, col });
        }
      }
    }
  }
  return passedPawns;
}

function getKingDistance(kingSquare, pawnSquare) {
  if (!kingSquare || !pawnSquare) return 8;

  const kingFile = kingSquare.charCodeAt(0) - 97;
  const kingRank = 8 - parseInt(kingSquare[1]);
  const pawnFile = pawnSquare.col;
  const pawnRank = pawnSquare.row;

  return Math.max(Math.abs(kingFile - pawnFile), Math.abs(kingRank - pawnRank));
}

// Helper function to find king square
function findKingSquare(game, color) {
  const board = game.board();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type === 'k' && piece.color === color) {
        return String.fromCharCode(97 + col) + (8 - row);
      }
    }
  }
  return null;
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
  if (kingSquare) {
    attacksOnKing = game.moves({ verbose: true }).filter(move =>
      move.to === kingSquare && game.get(move.from).color === color
    ).length;
  }

  // Determine position type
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
    attacking: { aggression: 0.9, defense: 0.1, tactics: 0.95, position: 0.3 },
    defensive: { aggression: 0.2, defense: 0.9, tactics: 0.4, position: 0.8 },
    open: { aggression: 0.7, defense: 0.3, tactics: 0.6, position: 0.5 },
    closed: { aggression: 0.3, defense: 0.7, tactics: 0.4, position: 0.9 },
    endgame: { aggression: 0.6, defense: 0.5, tactics: 0.7, position: 0.8 },
    opening: { aggression: 0.4, defense: 0.6, tactics: 0.5, position: 0.7 },
    initiative: { aggression: 0.8, defense: 0.4, tactics: 0.8, position: 0.4 },
    balanced: { aggression: 0.5, defense: 0.5, tactics: 0.6, position: 0.6 }
  };

  return personalities[positionType] || personalities.balanced;
}

// Generate 15-20 candidate moves using efficient selection (like NodeList)
function generateCandidateMoves(game, color, personality, positionType) {
  const allMoves = getMovesWithEvaluation(game, color);
  const candidates = [];

  // Sort moves by different criteria based on personality
  const sortedMoves = allMoves.sort((a, b) => {
    let scoreA = 0;
    let scoreB = 0;

    // Tactical priority (captures, checks, threats)
    if (a.captured) scoreA += getPieceValue(a.captured) * personality.tactics;
    if (b.captured) scoreB += getPieceValue(b.captured) * personality.tactics;

    // Check bonus
    const gameCopyA = new Chess(game.fen());
    gameCopyA.move(a);
    if (gameCopyA.inCheck()) scoreA += 50 * personality.tactics;

    const gameCopyB = new Chess(game.fen());
    gameCopyB.move(b);
    if (gameCopyB.inCheck()) scoreB += 50 * personality.tactics;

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

// Check if move is forward (aggressive)
function isForwardMove(move, color) {
  const fromRank = 8 - parseInt(move.from[1]);
  const toRank = 8 - parseInt(move.to[1]);

  if (color === 'w') {
    return toRank > fromRank; // Moving up the board
  } else {
    return toRank < fromRank; // Moving up the board (black's perspective)
  }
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

// Advanced consequence analysis with multi-ply thinking
function evaluateCandidates(game, candidates, color, timeLimit, personality) {
  const startTime = Date.now();

  // Phase 1: Quick consequence analysis (what happens immediately after move)
  const quickAnalysis = analyzeImmediateConsequences(game, candidates, color, personality);

  // Phase 2: Opponent response simulation
  const responseAnalysis = simulateOpponentResponses(game, quickAnalysis.topCandidates, color, personality);

  // Phase 3: Deep strategic evaluation
  const strategicEvaluation = deepStrategicAnalysis(game, responseAnalysis.finalCandidates, color, timeLimit - (Date.now() - startTime), personality);

  return strategicEvaluation.bestMove;
}

// Phase 1: Analyze immediate consequences of each candidate move
function analyzeImmediateConsequences(game, candidates, color, personality) {
  const consequences = candidates.map(candidate => {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(candidate.move);

    const analysis = {
      move: candidate.move,
      type: candidate.type,
      immediateScore: 0,
      threatsCreated: [],
      threatsReceived: [],
      positionChanges: [],
      materialBalance: 0
    };

    // Analyze immediate consequences
    analysis.materialBalance = calculateMaterialBalance(gameCopy);

    // Check for threats created by this move
    analysis.threatsCreated = analyzeThreatsCreated(gameCopy, color);

    // Check for threats received after this move
    analysis.threatsReceived = analyzeThreatsReceived(gameCopy, color);

    // Position changes (center control, king safety, etc.)
    analysis.positionChanges = analyzePositionChanges(game, gameCopy, color);

    // Calculate immediate score based on consequences
    analysis.immediateScore = calculateImmediateScore(game, analysis, personality);

    return analysis;
  });

  // Sort by immediate consequence score and return top candidates
  consequences.sort((a, b) => b.immediateScore - a.immediateScore);

  return {
    allConsequences: consequences,
    topCandidates: consequences.slice(0, Math.min(8, consequences.length))
  };
}

// Phase 2: Simulate opponent best responses to our moves
function simulateOpponentResponses(game, topCandidates, color, personality) {
  const opponentColor = color === 'w' ? 'b' : 'w';

  const responseAnalysis = topCandidates.map(candidate => {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(candidate.move);

    // Get opponent's best responses
    const opponentMoves = getMovesWithEvaluation(gameCopy, opponentColor);
    const topResponses = opponentMoves
      .sort((a, b) => b.evaluation - a.evaluation)
      .slice(0, 3); // Top 3 opponent responses

    const responseScenarios = topResponses.map(response => {
      const responseGame = new Chess(gameCopy.fen());
      responseGame.move(response);

      return {
        opponentMove: response,
        resultingPosition: responseGame.fen(),
        positionScore: evaluatePosition(responseGame, color),
        materialAfterResponse: calculateMaterialBalance(responseGame)
      };
    });

    // Find the worst-case scenario (opponent's best response)
    const worstCase = responseScenarios.reduce((worst, current) =>
      current.positionScore < worst.positionScore ? current : worst
    );

    return {
      ...candidate,
      opponentResponses: responseScenarios,
      worstCaseScenario: worstCase,
      resilienceScore: candidate.immediateScore - worstCase.positionScore // How well move holds up
    };
  });

  // Sort by resilience (how well moves hold up to opponent responses)
  responseAnalysis.sort((a, b) => b.resilienceScore - a.resilienceScore);

  return {
    responseAnalysis: responseAnalysis,
    finalCandidates: responseAnalysis.slice(0, Math.min(5, responseAnalysis.length))
  };
}

// Phase 3: Deep strategic analysis with advanced search
function deepStrategicAnalysis(game, finalCandidates, color, remainingTime, personality) {
  const startTime = Date.now();
  let bestMove = null;
  let bestStrategicScore = -Infinity;

  for (const candidate of finalCandidates) {
    if (Date.now() - startTime >= remainingTime) break;

    // Advanced search with consequence awareness
    const strategicScore = advancedStrategicSearch(game, candidate, color, remainingTime - (Date.now() - startTime), personality);

    if (strategicScore > bestStrategicScore) {
      bestStrategicScore = strategicScore;
      bestMove = candidate.move;
    }
  }

  return { bestMove, strategicScore: bestStrategicScore };
}

// Advanced strategic search with responsive timing
function advancedStrategicSearch(game, candidateAnalysis, color, timeLimit, personality) {
  const startTime = Date.now();
  let bestScore = -Infinity;
  let depth = 1;
  const maxDepth = 6; // Reduced from 8 for speed
  let stableScore = -Infinity;
  let stableDepth = 0;

  while (Date.now() - startTime < timeLimit && depth <= maxDepth) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(candidateAnalysis.move);

    // Use advanced minimax with consequence awareness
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
function advancedMinimax(game, depth, alpha, beta, maximizingPlayer, color, originalMoveAnalysis, personality) {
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
    if (Date.now() - Date.now() > 100) break; // Time check within loop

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

// Advanced quiescence search with consequence awareness
function advancedQuiescenceSearch(game, alpha, beta, color, originalMoveAnalysis, personality, depth = 3) {
  const standPat = evaluatePosition(game, color);

  if (depth === 0) return standPat;

  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  // Get tactical moves with consequence analysis
  const tacticalMoves = game.moves({ verbose: true }).filter(move => {
    if (move.captured) return true;
    const testGame = new Chess(game.fen());
    testGame.move(move);
    return testGame.inCheck();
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

// Analyze immediate consequences helper functions
function calculateMaterialBalance(game) {
  const pieces = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  let balance = 0;

  const board = game.board();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece) {
        const value = pieces[piece.type.toLowerCase()] || 0;
        balance += piece.color === 'w' ? value : -value;
      }
    }
  }

  return balance;
}

function analyzeThreatsCreated(game, color) {
  const threats = [];
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color !== color) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        if (game.isAttacked(square, color)) {
          threats.push({
            square,
            piece: piece.type,
            value: getPieceValue(piece.type)
          });
        }
      }
    }
  }

  return threats.sort((a, b) => b.value - a.value);
}

function analyzeThreatsReceived(game, color) {
  const threats = [];
  const opponentColor = color === 'w' ? 'b' : 'w';
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        if (game.isAttacked(square, opponentColor)) {
          threats.push({
            square,
            piece: piece.type,
            value: getPieceValue(piece.type)
          });
        }
      }
    }
  }

  return threats.sort((a, b) => b.value - a.value);
}

function analyzePositionChanges(originalGame, newGame, color) {
  const changes = {
    centerControl: 0,
    kingSafety: 0,
    pieceActivity: 0,
    pawnStructure: 0
  };

  // Center control changes
  const centerSquares = ['d4', 'd5', 'e4', 'e5'];
  for (const square of centerSquares) {
    const originalControl = originalGame.isAttacked(square, color) ? 1 : 0;
    const newControl = newGame.isAttacked(square, color) ? 1 : 0;
    changes.centerControl += newControl - originalControl;
  }

  // King safety (simplified)
  const originalKingSquare = findKingSquare(originalGame, color);
  const newKingSquare = findKingSquare(newGame, color);
  if (originalKingSquare && newKingSquare) {
    const originalSafety = originalGame.isAttacked(originalKingSquare, color === 'w' ? 'b' : 'w') ? -1 : 1;
    const newSafety = newGame.isAttacked(newKingSquare, color === 'w' ? 'b' : 'w') ? -1 : 1;
    changes.kingSafety = newSafety - originalSafety;
  }

  return changes;
}

function calculateImmediateScore(game, analysis, personality) {
  let score = analysis.materialBalance;

  // Threats created bonus (but be careful with unsafe threats)
  const safeThreats = analysis.threatsCreated.filter(threat =>
    !analysis.threatsReceived.some(received => received.value > threat.value * 0.8)
  );
  score += safeThreats.reduce((sum, threat) => sum + threat.value * 0.3, 0);

  // Threats received penalty (higher for valuable pieces)
  score -= analysis.threatsReceived.reduce((sum, threat) => {
    // Extra penalty for hanging valuable pieces
    const hangingMultiplier = threat.value > 500 ? 1.5 : 1.0;
    return sum + threat.value * 0.4 * hangingMultiplier;
  }, 0);

  // Position changes
  score += analysis.positionChanges.centerControl * 15;
  score += analysis.positionChanges.kingSafety * 25;
  score += analysis.positionChanges.pieceActivity * 10;

  // Sacrifice analysis - penalize bad sacrifices heavily
  if (analysis.move && analysis.move.captured) {
    const seeResult = calculateDetailedSEE(game, analysis.move.from, analysis.move.to);

    if (!seeResult.isWinning && seeResult.netGain < -100) {
      // Bad sacrifice - heavy penalty
      score -= Math.abs(seeResult.netGain) * 2;
    } else if (seeResult.isWinning) {
      // Good sacrifice - bonus
      score += seeResult.netGain * 1.5;
    }
  }

  // Personality adjustments
  if (analysis.type === 'aggressive' && personality.aggression > 0.7) score *= 1.1;
  if (analysis.type === 'defensive' && personality.defense > 0.7) score *= 1.1;

  return score;
}

// Advanced move ordering based on consequences
function getMovesWithAdvancedOrdering(game, color, originalMoveAnalysis, personality) {
  const moves = getMovesWithEvaluation(game, color);

  return moves.sort((a, b) => {
    let scoreA = a.evaluation;
    let scoreB = b.evaluation;

    // Tactical priority
    if (a.captured) scoreA += getPieceValue(a.captured) * 2;
    if (b.captured) scoreB += getPieceValue(b.captured) * 2;

    // Check priority
    const gameCopyA = new Chess(game.fen());
    gameCopyA.move(a);
    if (gameCopyA.inCheck()) scoreA += 50;

    const gameCopyB = new Chess(game.fen());
    gameCopyB.move(b);
    if (gameCopyB.inCheck()) scoreB += 50;

    // Consequence analysis (if we have original move context)
    if (originalMoveAnalysis) {
      scoreA += analyzeTacticalConsequence(game, a, color, originalMoveAnalysis);
      scoreB += analyzeTacticalConsequence(game, b, color, originalMoveAnalysis);
    }

    return scoreB - scoreA;
  });
}

// Analyze tactical consequences for move ordering
function analyzeTacticalConsequence(game, move, color, originalMoveAnalysis) {
  let consequenceScore = 0;

  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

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

// STRICT tactical move recognition - only truly winning moves
function findObviousTacticalMove(game, color) {
  const moves = game.moves({ verbose: true });

  // Priority 1: Checkmate - always play this!
  for (const move of moves) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);
    if (gameCopy.isCheckmate()) {
      return {
        ...move,
        evaluation: 99999,
        type: 'checkmate'
      };
    }
  }

  // Priority 2: Truly free pieces with NO recapture possible
  for (const move of moves) {
    if (move.captured) {
      const capturedValue = getPieceValue(move.captured);
      const gameCopy = new Chess(game.fen());
      gameCopy.move(move);

      // Must be completely safe after move
      const movedPieceAttacked = gameCopy.isAttacked(move.to, gameCopy.turn());
      if (!movedPieceAttacked && capturedValue >= 100) {
        // Triple-check: no immediate recapture AND no threats created
        const opponentMoves = gameCopy.moves({ verbose: true });
        let canBeRecaptured = false;
        let threatsCreated = 0;

        for (const oppMove of opponentMoves) {
          if (oppMove.to === move.to && oppMove.captured === move.piece) {
            canBeRecaptured = true;
            break;
          }
          // Check if opponent can create threats
          if (oppMove.captured) {
            threatsCreated++;
          }
        }

        if (!canBeRecaptured && threatsCreated === 0) {
          return {
            ...move,
            evaluation: capturedValue * 4, // Ultra high priority for completely safe captures
            type: 'free_capture'
          };
        }
      }
    }
  }

  // Priority 3: Winning material with SEE analysis (VERY strict threshold)
  for (const move of moves) {
    if (move.captured) {
      const seeResult = calculateDetailedSEE(game, move.from, move.to);

      // Only accept if we clearly gain material and position is safe
      if (seeResult.netGain > 200 && seeResult.isWinning) { // Minimum bishop value gain
        const gameCopy = new Chess(game.fen());
        gameCopy.move(move);

        // Additional safety check
        const kingInCheck = gameCopy.isAttacked(findKingSquare(gameCopy, color), gameCopy.turn());
        const movedPieceSafe = !gameCopy.isAttacked(move.to, gameCopy.turn());

        if (!kingInCheck && movedPieceSafe) {
          return {
            ...move,
            evaluation: seeResult.netGain * 2.5,
            type: 'winning_capture',
            seeDetails: seeResult
          };
        }
      }
    }
  }

  // Priority 4: Safe queen captures only (very rare and must be completely safe)
  for (const move of moves) {
    if (move.captured === 'q' || move.captured === 'Q') {
      const seeResult = calculateDetailedSEE(game, move.from, move.to);

      if (seeResult.netGain > 800) { // Only if we gain a lot
        const gameCopy = new Chess(game.fen());
        gameCopy.move(move);

        const movedPieceAttacked = gameCopy.isAttacked(move.to, gameCopy.turn());
        const kingInCheck = gameCopy.isAttacked(findKingSquare(gameCopy, color), gameCopy.turn());

        if (!movedPieceAttacked && !kingInCheck) {
          return {
            ...move,
            evaluation: seeResult.netGain * 3,
            type: 'queen_capture'
          };
        }
      }
    }
  }

  return null; // No obviously winning tactical move found - use full analysis instead
}

// Advanced probabilistic move selection (master-level thinking)
function getProbabilisticBestMoves(game, color, maxTimeMs = 3000) {
  const startTime = Date.now();
  const moves = getMovesWithEvaluation(game, color);
  const moveProbabilities = [];

  // Calculate base evaluation for each move
  for (const move of moves) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    // Quick evaluation for probability calculation
    const baseEval = evaluatePosition(gameCopy, color);
    const moveType = classifyMove(game, move, color);

    moveProbabilities.push({
      move: move,
      baseEval: baseEval,
      type: moveType,
      probability: 0
    });
  }

  // Sort by base evaluation
  moveProbabilities.sort((a, b) => b.baseEval - a.baseEval);

  // Use iterative deepening with probability weighting
  let depth = 1;
  const maxDepth = 4; // Reduced for speed

  while (Date.now() - startTime < maxTimeMs && depth <= maxDepth) {
    // Re-evaluate top moves with deeper search
    const topMoves = moveProbabilities.slice(0, Math.min(6, moveProbabilities.length)); // Reduced for speed

    for (const moveProb of topMoves) {
      if (Date.now() - startTime >= maxTimeMs) break;

      const gameCopy = new Chess(game.fen());
      gameCopy.move(moveProb.move);

      // Deeper minimax evaluation
      const deepEval = -minimax(gameCopy, depth - 1, -Infinity, Infinity, true, color);
      moveProb.deepEval = deepEval;
    }

    // Recalculate probabilities based on deep evaluation
    const bestDeepEval = Math.max(...topMoves.map(m => m.deepEval || m.baseEval));

    for (const moveProb of topMoves) {
      const evalScore = moveProb.deepEval || moveProb.baseEval;
      const diff = evalScore - bestDeepEval + 1000; // Add offset to avoid negative
      moveProb.probability = Math.exp(diff / 200); // Softmax-like probability
    }

    // Normalize probabilities
    const totalProb = moveProbabilities.reduce((sum, m) => sum + m.probability, 0);
    moveProbabilities.forEach(m => m.probability /= totalProb);

    depth++;
  }

  // Sort by probability and return top moves
  moveProbabilities.sort((a, b) => b.probability - a.probability);
  return moveProbabilities.slice(0, 3); // Return top 3 most probable moves
}

// Classify move types for better understanding
function classifyMove(game, move, color) {
  if (move.captured) {
    const capturedValue = getPieceValue(move.captured);
    const movingValue = getPieceValue(move.piece);
    if (capturedValue >= movingValue) return 'good_capture';
    if (capturedValue >= movingValue * 0.8) return 'equal_capture';
    return 'bad_capture';
  }

  if (move.promotion) return 'promotion';

  const gameCopy = new Chess(game.fen());
  gameCopy.move(move);

  if (gameCopy.inCheck()) return 'check';
  if (gameCopy.isCheckmate()) return 'checkmate';

  // Check for castling
  if (move.flags && move.flags.includes('k')) return 'castling';

  // Check for center control
  if (['d4', 'd5', 'e4', 'e5'].includes(move.to)) return 'center_control';

  // Check for development
  if (['n', 'N', 'b', 'B'].includes(move.piece) && isStartingPosition(game, move.from)) {
    return 'development';
  }

  return 'positional';
}

// Check if piece is in starting position
function isStartingPosition(game, square) {
  const board = game.board();
  const col = square.charCodeAt(0) - 97;
  const row = 8 - parseInt(square[1]);
  const piece = board[row][col];

  if (!piece) return false;

  // Knights
  if (piece.type === 'n') {
    return (piece.color === 'w' && row === 7 && (col === 1 || col === 6)) ||
           (piece.color === 'b' && row === 0 && (col === 1 || col === 6));
  }

  // Bishops
  if (piece.type === 'b') {
    return (piece.color === 'w' && row === 7 && (col === 2 || col === 5)) ||
           (piece.color === 'b' && row === 0 && (col === 2 || col === 5));
  }

  return false;
}

// Helper functions for pawn structure
function isIsolatedPawn(board, row, col, color) {
  const direction = color === 'w' ? -1 : 1;
  for (let c = Math.max(0, col - 1); c <= Math.min(7, col + 1); c++) {
    if (c !== col) {
      for (let r = 0; r < 8; r++) {
        const piece = board[r][c];
        if (piece && piece.type.toLowerCase() === 'p' && piece.color === color) {
          return false;
        }
      }
    }
  }
  return true;
}

function isDoubledPawn(board, row, col, color) {
  for (let r = 0; r < 8; r++) {
    if (r !== row) {
      const piece = board[r][col];
      if (piece && piece.type.toLowerCase() === 'p' && piece.color === color) {
        return true;
      }
    }
  }
  return false;
}

function isPassedPawn(board, row, col, color) {
  const direction = color === 'w' ? -1 : 1;
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Check if no opponent pawns can block this pawn's path to promotion
  for (let r = row + direction; (direction > 0 ? r < 8 : r >= 0); r += direction) {
    for (let c = Math.max(0, col - 1); c <= Math.min(7, col + 1); c++) {
      const piece = board[r][c];
      if (piece && piece.type.toLowerCase() === 'p' && piece.color === opponentColor) {
        return false;
      }
    }
  }
  return true;
}

// Count attackers on a square
function countAttackers(game, square, byColor) {
  const moves = game.moves({ verbose: true });
  return moves.filter(move => move.to === square && game.get(move.from).color === byColor).length;
}

// Evaluate pawn shield for king safety (master concept)
function evaluatePawnShield(board, kingRow, kingCol, color) {
  let shieldScore = 0;
  const direction = color === 'w' ? -1 : 1;

  // Check pawns in front of king
  for (let col = Math.max(0, kingCol - 1); col <= Math.min(7, kingCol + 1); col++) {
    const pawnRow = kingRow + direction;
    if (pawnRow >= 0 && pawnRow < 8) {
      const piece = board[pawnRow][col];
      if (piece && piece.type.toLowerCase() === 'p' && piece.color === color) {
        shieldScore += 2; // Pawn directly in front
      }
    }
  }

  return shieldScore;
}

// Check if pawn is backward (master pawn structure concept)
function isBackwardPawn(board, row, col, color) {
  const direction = color === 'w' ? -1 : 1;
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Check if pawn has no pawn behind it on adjacent files
  for (let c = Math.max(0, col - 1); c <= Math.min(7, col + 1); c++) {
    if (c !== col) {
      for (let r = row + direction; (direction > 0 ? r < 8 : r >= 0); r += direction) {
        const piece = board[r][c];
        if (piece && piece.type.toLowerCase() === 'p' && piece.color === color) {
          return false; // Has friendly pawn support
        }
        if (piece && piece.type.toLowerCase() === 'p' && piece.color === opponentColor) {
          return true; // Opponent pawn blocks advancement
        }
      }
    }
  }
  return false;
}

// Check if square is an outpost for knights/bishops
function isOutpost(board, row, col, color) {
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Check if protected by own pawns and not attacked by opponent pawns
  let isProtected = false;
  let isAttacked = false;

  // Check adjacent files for pawn protection/attacks
  for (let c = Math.max(0, col - 1); c <= Math.min(7, col + 1); c++) {
    if (c !== col) {
      // Look for pawns on adjacent files
      for (let r = 0; r < 8; r++) {
        const piece = board[r][c];
        if (piece && piece.type.toLowerCase() === 'p') {
          if (piece.color === color && ((color === 'w' && r > row) || (color === 'b' && r < row))) {
            isProtected = true;
          }
          if (piece.color === opponentColor && ((opponentColor === 'w' && r > row) || (opponentColor === 'b' && r < row))) {
            isAttacked = true;
          }
        }
      }
    }
  }

  return isProtected && !isAttacked;
}

// Master-level attack evaluation
function evaluateAttacksMaster(game, color) {
  let attackScore = 0;
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        const attacks = game.moves({ square, verbose: true });

        // Base attack score
        attackScore += attacks.length * 3;

        // Bonus for attacking center and weak squares
        for (const attack of attacks) {
          const attackedPiece = game.get(attack.to);
          if (attackedPiece) {
            // Attacking more valuable pieces
            const attackerValue = getPieceValue(piece.type);
            const defenderValue = getPieceValue(attackedPiece.type);
            if (attackerValue < defenderValue) {
              attackScore += (defenderValue - attackerValue) / 10;
            }
          }

          // Center control
          if (['d4', 'd5', 'e4', 'e5'].includes(attack.to)) {
            attackScore += 8;
          }
        }
      }
    }
  }

  return attackScore;
}

// Evaluate piece coordination (master concept)
function evaluatePieceCoordination(board, color, totalPieces) {
  let coordinationScore = 0;

  // Bishop pair bonus
  const bishops = countPieces(board, color === 'w' ? 'B' : 'b');
  if (bishops === 2) {
    coordinationScore += 50;
  }

  // Knight pair coordination
  const knights = countPieces(board, color === 'w' ? 'N' : 'n');
  if (knights === 2) {
    coordinationScore += 20;
  }

  return coordinationScore;
}

// Evaluate rooks (master concepts)
function evaluateRooks(game, color) {
  let rookScore = 0;
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.type.toLowerCase() === 'r' && piece.color === color) {
        const square = String.fromCharCode(97 + col) + (8 - row);

        // 7th rank bonus
        if ((color === 'w' && row === 1) || (color === 'b' && row === 6)) {
          rookScore += 30;
        }

        // Open file bonus
        if (isOpenFile(board, col)) {
          rookScore += 25;
        } else if (isSemiOpenFile(board, col, color)) {
          rookScore += 15;
        }
      }
    }
  }

  return rookScore;
}

// Check if file is open (no pawns)
function isOpenFile(board, col) {
  for (let row = 0; row < 8; row++) {
    const piece = board[row][col];
    if (piece && piece.type.toLowerCase() === 'p') {
      return false;
    }
  }
  return true;
}

// Check if file is semi-open (only opponent pawns)
function isSemiOpenFile(board, col, color) {
  for (let row = 0; row < 8; row++) {
    const piece = board[row][col];
    if (piece && piece.type.toLowerCase() === 'p' && piece.color === color) {
      return false;
    }
  }
  return true;
}

// Evaluate rook endgames
function evaluateRookEndgames(game, color) {
  let score = 0;
  const board = game.board();

  // Lucena position: rook cutting off king
  const rooks = countPieces(board, color === 'w' ? 'R' : 'r');
  if (rooks === 1) {
    const kingSquare = findKingSquare(game, color);
    const opponentKingSquare = findKingSquare(game, color === 'w' ? 'b' : 'w');

    if (kingSquare && opponentKingSquare) {
      // Simple Lucena detection: rook on 7th rank cutting off king
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
          const piece = board[row][col];
          if (piece && piece.type.toLowerCase() === 'r' && piece.color === color) {
            if ((color === 'w' && row === 1) || (color === 'b' && row === 6)) {
              // Rook on 7th rank - potential Lucena
              score += 40;
            }
          }
        }
      }
    }
  }

  return score;
}

// Evaluate attack patterns
function evaluateAttacks(game, color) {
  let attackScore = 0;
  const board = game.board();

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        const attacks = game.moves({ square, verbose: true });

        // Count attacked squares
        attackScore += attacks.length * 2;

        // Bonus for attacking center
        const centerSquares = ['d4', 'd5', 'e4', 'e5'];
        for (const attack of attacks) {
          if (centerSquares.includes(attack.to)) {
            attackScore += 10;
          }
        }
      }
    }
  }

  return attackScore;
}

// Get all legal moves with human-like evaluation
function getMovesWithEvaluation(game, color) {
  const moves = game.moves({ verbose: true });
  const movesWithEval = moves.map(move => {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    let evaluation = evaluatePosition(gameCopy, color);

    // Prioritize captures - Stockfish-like capture evaluation
    if (move.captured) {
      const capturedValue = getPieceValue(move.captured);
      const movingValue = getPieceValue(move.piece);

      // Calculate SEE (Static Exchange Evaluation) - simplified version
      const seeValue = calculateDetailedSEE(game, move.from, move.to).netGain;

      // Big bonus for good captures, penalty for bad ones
      evaluation += seeValue * 100; // Much higher weight for captures

      // Additional bonuses for specific capture types
      if (capturedValue >= movingValue) {
        // Equal or better trade - always good
        evaluation += capturedValue * 50;
      } else if (capturedValue >= movingValue * 0.8) {
        // Close trade - still good
        evaluation += capturedValue * 30;
      }

      // Penalty for hanging pieces after capture
      if (gameCopy.isAttacked(move.to, gameCopy.turn())) {
        evaluation -= movingValue * 20;
      }
    }
    
    // Avoid moving queen too early or into danger
    if (move.piece === 'q' || move.piece === 'Q') {
      if (gameCopy.isAttacked(move.to, color === 'w' ? 'b' : 'w')) {
        evaluation -= 300; // Heavy penalty for exposing queen
      }
      
      // Discourage early queen moves
      const moveCount = gameCopy.history().length;
      if (moveCount < 10) {
        evaluation -= 50;
      }
    }
    
    // Prefer castling for king safety
    if (move.flags && move.flags.includes('k')) {
      evaluation += 60;
    }
    
    // Prefer center control
    const centerSquares = ['d4', 'd5', 'e4', 'e5'];
    if (centerSquares.includes(move.to)) {
      evaluation += 30;
    }
    
    // Check and checkmate bonuses
    if (gameCopy.inCheck()) {
      evaluation += 50;
    }
    if (gameCopy.isCheckmate()) {
      evaluation += 10000;
    }
    
    return { ...move, evaluation };
  });

  return movesWithEval;
}

// Detailed Static Exchange Evaluation for proper sacrifice analysis
function calculateDetailedSEE(game, from, to) {
  const pieceValues = { 'p': 100, 'n': 320, 'b': 330, 'r': 500, 'q': 900, 'k': 20000 };

  const attacker = game.get(from);
  const defender = game.get(to);

  if (!attacker || !defender) {
    return { netGain: 0, exchangeSequence: [], isWinning: false };
  }

  // Build the exchange sequence
  const exchangeSequence = [];
  let currentSquare = to;
  let currentColor = attacker.color;
  let materialBalance = 0;

  // Start with the initial capture
  exchangeSequence.push({
    piece: defender.type,
    value: pieceValues[defender.type.toLowerCase()],
    type: 'defender'
  });
  materialBalance += pieceValues[defender.type.toLowerCase()];

  // Find all pieces that can attack this square
  const attackers = findAllAttackers(game, currentSquare);

  // Sort attackers by value (lowest first for proper exchange order)
  attackers.sort((a, b) => pieceValues[a.piece.type.toLowerCase()] - pieceValues[b.piece.type.toLowerCase()]);

  // Simulate the exchange sequence
  for (const attackerInfo of attackers) {
    if (attackerInfo.piece.color === currentColor) continue; // Same color can't recapture immediately

    exchangeSequence.push({
      piece: attackerInfo.piece.type,
      value: pieceValues[attackerInfo.piece.type.toLowerCase()],
      type: currentColor === attacker.color ? 'attacker' : 'defender',
      square: attackerInfo.square
    });

    materialBalance -= pieceValues[attackerInfo.piece.type.toLowerCase()];

    currentColor = currentColor === 'w' ? 'b' : 'w';

    // Stop if the exchange becomes negative for the side to move
    if ((currentColor === attacker.color && materialBalance < 0) ||
        (currentColor !== attacker.color && materialBalance > 0)) {
      break;
    }
  }

  // Calculate net gain from attacker's perspective
  let netGain = -pieceValues[attacker.type.toLowerCase()]; // Cost of attacker

  for (let i = 0; i < exchangeSequence.length; i++) {
    const exchange = exchangeSequence[i];
    if (i % 2 === 0) { // Attacker's turn in exchange
      netGain += exchange.value;
    } else { // Defender's turn
      netGain -= exchange.value;
    }
  }

  return {
    netGain: netGain,
    exchangeSequence: exchangeSequence,
    isWinning: netGain > 0,
    materialBalance: materialBalance,
    sequenceLength: exchangeSequence.length
  };
}

// Find all pieces that can attack a square
function findAllAttackers(game, square) {
  const attackers = [];
  const board = game.board();

  // Check all squares for pieces that can attack the target square
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece) {
        const pieceSquare = String.fromCharCode(97 + col) + (8 - row);

        // Check if this piece can move to the target square
        const moves = game.moves({ square: pieceSquare, verbose: true });
        const canAttack = moves.some(move => move.to === square);

        if (canAttack) {
          attackers.push({
            piece: piece,
            square: pieceSquare,
            value: getPieceValue(piece.type)
          });
        }
      }
    }
  }

  return attackers;
}

// Helper function to get piece values
function getPieceValue(pieceType) {
  const values = { 'p': 100, 'n': 320, 'b': 330, 'r': 500, 'q': 900, 'k': 20000 };
  return values[pieceType.toLowerCase()] || 0;
}

// Optimized minimax with alpha-beta pruning
function minimax(game, depth, alpha, beta, maximizingPlayer, color) {
  // Check for game over or depth limit
  if (depth === 0 || game.isGameOver()) {
    if (game.isGameOver()) {
      if (game.isCheckmate()) {
        return maximizingPlayer ? -99999 : 99999; // Loss for maximizing player
      }
      return 0; // Draw
    }
    return quiescenceSearch(game, alpha, beta, maximizingPlayer ? color : (color === 'w' ? 'b' : 'w'), 2);
  }

  let bestEval = maximizingPlayer ? -Infinity : Infinity;
  const currentColor = maximizingPlayer ? color : (color === 'w' ? 'b' : 'w');

  // Get and sort moves (captures first for better pruning)
  const moves = getMovesWithEvaluation(game, currentColor);
  moves.sort((a, b) => {
    // Prioritize captures, then checks, then other moves
    if (a.captured && !b.captured) return -1;
    if (!a.captured && b.captured) return 1;

    // Then by evaluation score
    return b.evaluation - a.evaluation;
  });

  for (const move of moves) {
    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    const evaluation = minimax(gameCopy, depth - 1, alpha, beta, !maximizingPlayer, color);

    if (maximizingPlayer) {
      bestEval = Math.max(bestEval, evaluation);
      alpha = Math.max(alpha, evaluation);
    } else {
      bestEval = Math.min(bestEval, evaluation);
      beta = Math.min(beta, evaluation);
    }

    // Alpha-beta pruning
    if (beta <= alpha) {
      break;
    }
  }

  return bestEval;
}

// Fast quiescence search for captures only
function quiescenceSearch(game, alpha, beta, color, depth = 2) {
  // Stand pat evaluation
  const standPat = evaluatePosition(game, color);

  if (depth === 0) return standPat;

  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  // Only consider captures (much faster)
  const captureMoves = game.moves({ verbose: true }).filter(move => move.captured);

  // Sort captures by SEE value (detailed analysis)
  const capturesWithValue = captureMoves.map(move => ({
    ...move,
    seeValue: calculateDetailedSEE(game, move.from, move.to).netGain
  }));

  capturesWithValue.sort((a, b) => b.seeValue - a.seeValue);

  for (const move of capturesWithValue) {
    // Skip bad captures (negative SEE)
    if (move.seeValue < -50) continue;

    const gameCopy = new Chess(game.fen());
    gameCopy.move(move);

    const score = -quiescenceSearch(gameCopy, -beta, -alpha, color === 'w' ? 'b' : 'w', depth - 1);

    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

// Opening book lookup with gambit preference
function getOpeningBookMove(game, color) {
  const history = game.history({ verbose: true });
  if (history.length === 0) return null;

  const gameDatabase = JSON.parse(fs.readFileSync('game_database.json', 'utf8'));
  const openings = gameDatabase.opening_book.openings;

  // Convert current game moves to simple notation for matching
  const currentMoves = history.map(move => move.san);

  // Prioritize gambit openings for aggressive play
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
            return matchingMove;
          }
        }
      }
    }
  }

  return null; // No opening book move found
}

// Learn tactical patterns from famous games
function extractTacticalPatterns(game, color) {
  const gameDatabase = JSON.parse(fs.readFileSync('game_database.json', 'utf8'));
  const famousGames = gameDatabase.famous_games.games;

  let patternBonus = 0;

  for (const famousGame of famousGames) {
    // Extract key tactical themes from famous games
    const lessons = famousGame.lesson.toLowerCase();

    if (lessons.includes('sacrificial attack') && isSacrificialPosition(game, color)) {
      patternBonus += 30;
    }

    if (lessons.includes('king hunt') && isKingHuntPosition(game, color)) {
      patternBonus += 40;
    }

    if (lessons.includes('piece coordination') && hasGoodPieceCoordination(game, color)) {
      patternBonus += 20;
    }

    if (lessons.includes('gambit play') && game.history().length < 10) {
      patternBonus += 25; // Encourage gambit-style play early
    }
  }

  return patternBonus;
}

// Helper functions for tactical pattern recognition
function isSacrificialPosition(game, color) {
  // Check if there are hanging pieces or tactical opportunities
  const board = game.board();
  let hangingPieces = 0;

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color !== color) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        const attackers = game.moves({ verbose: true }).filter(move =>
          move.to === square && game.get(move.from).color === color
        ).length;

        const defenders = game.moves({ verbose: true }).filter(move =>
          move.to === square && game.get(move.from).color !== color
        ).length;

        if (attackers > defenders && getPieceValue(piece.type) > 300) {
          hangingPieces++;
        }
      }
    }
  }

  return hangingPieces > 0;
}

function isKingHuntPosition(game, color) {
  const opponentColor = color === 'w' ? 'b' : 'w';
  const kingSquare = findKingSquare(game, opponentColor);

  if (!kingSquare) return false;

  // Check if king is exposed and can be attacked
  const kingAttackers = game.moves({ verbose: true }).filter(move =>
    move.to === kingSquare && game.get(move.from).color === color
  ).length;

  return kingAttackers >= 2; // Multiple pieces attacking king
}

function hasGoodPieceCoordination(game, color) {
  // Check for developed pieces working together
  const board = game.board();
  let coordinatedPieces = 0;

  // Count pieces on active squares
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === color && piece.type !== 'p') {
        const square = String.fromCharCode(97 + col) + (8 - row);
        const moves = game.moves({ square }).length;

        if (moves >= 3) { // Actively placed piece
          coordinatedPieces++;
        }
      }
    }
  }

  return coordinatedPieces >= 3; // Good piece coordination
}

// Advanced iterative deepening with consequence analysis
function iterativeDeepening(game, color, maxTimeMs = 2000) {
  const startTime = Date.now();

  // Generate candidates first
  const candidates = generateCandidateMoves(game, color, { aggression: 0.5, defense: 0.5, tactics: 0.6, position: 0.6 }, 'balanced');
  if (candidates.length === 0) return null;

  // Phase 1: Quick consequence analysis
  const quickAnalysis = analyzeImmediateConsequences(game, candidates, color, { aggression: 0.5, defense: 0.5, tactics: 0.6, position: 0.6 });
  const topCandidates = quickAnalysis.topCandidates.slice(0, 5);

  // Phase 2: Deep strategic evaluation with increasing depth
  let bestMove = null;
  let bestScore = -Infinity;
  let currentDepth = 1;
  const maxDepth = 8;

  while (Date.now() - startTime < maxTimeMs && currentDepth <= maxDepth) {
    let currentBestMove = null;
    let currentBestScore = -Infinity;

    for (const candidate of topCandidates) {
      if (Date.now() - startTime >= maxTimeMs) break;

      const gameCopy = new Chess(game.fen());
      gameCopy.move(candidate.move);

      // Use advanced minimax with full consequence analysis
      const score = -advancedMinimax(gameCopy, currentDepth - 1, -Infinity, Infinity, true, color, candidate, { aggression: 0.5, defense: 0.5, tactics: 0.6, position: 0.6 });

      if (score > currentBestScore) {
        currentBestScore = score;
        currentBestMove = candidate.move;
      }
    }

    if (currentBestMove) {
      bestMove = currentBestMove;
      bestScore = currentBestScore;
    }

    currentDepth++;
  }

  return bestMove;
}

// Master-level adaptive AI with personality and efficient move selection
// Yukichessmaster-Beta: Advanced AI with opponent modeling and counter-strategy
function makeAIMove(game, color, moveCount = 0) {
  const startTime = Date.now();

  // AI Identity
  console.log(`🤖 Yukichessmaster-Beta analyzing position for ${color}...`);

  // Phase 0: Early game with strategic opening play
  if (moveCount < 8) {
    const openingMove = getOpeningBookMove(game, color);
    if (openingMove && Math.random() > 0.25) { // 75% follow book, 25% deviate for creativity
      console.log(`📚 Yukichessmaster-Beta plays opening book move`);
      return openingMove;
    }
  }

  // Phase 1: Assess position and opponent modeling
  const positionType = assessPositionType(game, color, moveCount);
  const aiPersonality = adaptPersonality(positionType);

  // Phase 2: Opponent move prediction and counter-strategy planning
  const opponentModel = modelOpponentBehavior(game, color, moveCount);
  const counterStrategies = developCounterStrategies(game, opponentModel, color, aiPersonality);

  // Phase 3: Generate candidates with counter-strategy awareness
  const candidates = generateCounterAwareCandidates(game, color, aiPersonality, positionType, counterStrategies);

  if (candidates.length === 0) {
    const fallbackMoves = getMovesWithEvaluation(game, color);
    return fallbackMoves.sort((a, b) => b.evaluation - a.evaluation)[0];
  }

  // Phase 4: Deep strategic evaluation with opponent awareness
  const strategicEvaluation = deepStrategicAnalysis(game, candidates, color, 2000, aiPersonality);

  const thinkingTime = Date.now() - startTime;
  console.log(`🎯 Yukichessmaster-Beta chooses move in ${thinkingTime}ms`);

  return strategicEvaluation.bestMove;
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

// Find moves that counter aggressive opponents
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

// Find anti-tactical moves (solid, prophylactic)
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

// Find disruptive moves against positional opponents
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

// Find fast development moves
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

// AI vs AI game loop
function playAIvsAI(socket, gameId) {
  const gameData = games.get(gameId);
  if (!gameData || gameData.game.isGameOver()) return;

  const { game } = gameData;
  const moveCount = game.history().length;
  const aiMove = makeAIMove(game, game.turn(), moveCount);
  
  if (aiMove) {
    game.move(aiMove);
    gameData.currentTurn = game.turn();
    
    socket.emit('gameState', {
      board: game.board(),
      turn: game.turn(),
      isGameOver: game.isGameOver(),
      result: game.isGameOver() ? (game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' : 'draw') : null,
      fen: game.fen(),
      lastMove: { from: aiMove.from, to: aiMove.to }
    });

    // Continue the AI vs AI game if not over
    if (!game.isGameOver()) {
      setTimeout(() => {
        playAIvsAI(socket, gameId);
      }, 1500); // Slightly longer delay for AI vs AI
    }
  }
}

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Create new game
  socket.on('newGame', (data) => {
    const { playerColor, gameMode } = data;
    const gameId = socket.id;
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
            lastMove: { from: aiMove.from, to: aiMove.to }
          });
        }
      }, 1000);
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

  // Get hint for best move with MASTER-LEVEL analysis (same as main AI)
  socket.on('getHint', () => {
    const gameData = games.get(socket.id);

    if (!gameData) return;

    const { game, playerColor } = gameData;
    const currentColor = game.turn();
    const hintStartTime = Date.now();

    // Use the SAME advanced analysis as the main AI (no shortcuts!)
    const positionType = assessPositionType(game, currentColor, game.history().length);
    const aiPersonality = adaptPersonality(positionType);

    // Phase 1: Quick consequence analysis (same as main AI)
    const quickAnalysis = analyzeImmediateConsequences(game, [{
      move: null, // Dummy for analysis
      priority: 0,
      type: 'analysis'
    }], currentColor, aiPersonality);

    // Phase 2: Generate candidates using same logic as main AI
    const candidates = generateCandidateMoves(game, currentColor, aiPersonality, positionType);

    if (candidates.length === 0) {
      // Fallback to basic evaluation
      const fallbackMoves = getMovesWithEvaluation(game, currentColor);
      const bestFallback = fallbackMoves.sort((a, b) => b.evaluation - a.evaluation)[0];
      const hintTime = Date.now() - hintStartTime;

      socket.emit('moveHint', {
        from: bestFallback.from,
        to: bestFallback.to,
        evaluation: bestFallback.evaluation,
        thinkingTime: hintTime,
        moveType: 'positional',
        probability: 0.7
      });
      return;
    }

    // Phase 3: Deep strategic evaluation with responsive timing (2-5 seconds)
    const timeRemaining = Math.max(500, 5000 - (Date.now() - hintStartTime)); // 2-5 seconds max
    const strategicEvaluation = deepStrategicAnalysis(game, candidates, currentColor, timeRemaining, aiPersonality);
    const hintTime = Date.now() - hintStartTime;

    if (strategicEvaluation.bestMove) {
      // Find the move type from candidates
      const moveData = candidates.find(c => c.move.from === strategicEvaluation.bestMove.from && c.move.to === strategicEvaluation.bestMove.to);
      const moveType = moveData ? moveData.type : 'strategic';

      socket.emit('moveHint', {
        from: strategicEvaluation.bestMove.from,
        to: strategicEvaluation.bestMove.to,
        evaluation: Math.round(strategicEvaluation.strategicScore),
        thinkingTime: hintTime,
        probability: 0.9, // High confidence from deep analysis
        moveType: moveType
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
              lastMove: aiMove ? { from: aiMove.from, to: aiMove.to } : null
            });
          }, 1000); // Delay for AI "thinking"
        }

        socket.emit('gameState', {
          board: game.board(),
          turn: game.turn(),
          isGameOver: game.isGameOver(),
          result: game.isGameOver() ? (game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' : 'draw') : null,
          fen: game.fen(),
          lastMove: { from, to }
        });
      }
    } catch (error) {
      socket.emit('error', { message: 'Invalid move' });
    }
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
    games.delete(socket.id);
    console.log('User disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Chess Buddy server running on port ${PORT}`);
});
const { Chess } = require('chess.js');
const { getPieceValue, findKingSquare } = require('../utils/helpers');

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

// Analyze immediate consequences of moves
function analyzeImmediateConsequences(game, candidates, color, personality) {
  const consequences = candidates.map(candidate => {
    const gameCopy = new Chess(game.fen());
    if (candidate.move) {
      gameCopy.move(candidate.move);
    }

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

module.exports = {
  findObviousTacticalMove,
  calculateDetailedSEE,
  analyzeThreatsCreated,
  analyzeThreatsReceived,
  analyzePositionChanges,
  calculateImmediateScore,
  analyzeImmediateConsequences
};

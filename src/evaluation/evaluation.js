const { Chess } = require('chess.js');
const { trainingData } = require('../utils/config');
const { getPieceValue, countPieces, findKingSquare, countAttackers } = require('../utils/helpers');

// Master-level evaluation function with sophisticated chess knowledge
function evaluatePosition(game, color) {
  const pieces = {
    'p': 100, 'n': 320, 'b': 330, 'r': 500, 'q': 900, 'k': 20000,
    'P': 100, 'N': 320, 'B': 330, 'R': 500, 'Q': 900, 'K': 20000
  };

  let evaluation = 0;
  const board = game.board();
  const weights = trainingData.learning_weights;

  // DEBUG: Track material for sanity check
  let whiteMaterial = 0, blackMaterial = 0;

  // Master-level evaluation components
  let materialScore = 0;
  let positionScore = 0;
  let safetyScore = 0;
  let pawnStructureScore = 0;
  let mobilityScore = 0;
  let pieceCoordinationScore = 0;
  let attackScore = 0;
  let threatScore = 0; // NEW: Immediate tactical threats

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

  // NEW: Evaluate immediate tactical threats (CRITICAL for tactical awareness)
  threatScore = evaluateThreatsMaster(game, color);

  // Piece coordination (master concept - knights on good squares, bishops on long diagonals)
  pieceCoordinationScore += evaluatePieceCoordination(board, color, totalPieces);

  // Rook evaluation (open files, 7th rank)
  const rookScore = evaluateRooks(game, color);
  pieceCoordinationScore += rookScore;

  // Combine all master-level factors with PRO ELO weights
  evaluation = materialScore * 1.0 +
               positionScore * 1.0 +     // Strong positional play
               safetyScore * 1.4 +       // King safety paramount
               pawnStructureScore * 1.2 + // Excellent pawn play
               mobilityScore * 0.7 +      // Active piece play
               pieceCoordinationScore * 1.0 + // Piece harmony
               attackScore * 0.8 +          // Aggressive when safe
               threatScore * 1.8;           // Tactical awareness

  // Phase-specific adjustments for MASTER LEVEL play
  const phase = totalPieces > 24 ? 'opening' : totalPieces > 12 ? 'middlegame' : 'endgame';

  if (phase === 'opening') {
    evaluation += positionScore * 0.4;    // Development focus
    evaluation += mobilityScore * 0.3;    // Active development
    evaluation += safetyScore * 0.2;      // Safe king
  } else if (phase === 'middlegame') {
    evaluation += attackScore * 0.4;      // Tactical aggression
    evaluation += threatScore * 0.3;      // Threat recognition
    evaluation += safetyScore * 0.3;      // King safety priority
  } else { // endgame
    evaluation += positionScore * 0.6;    // King centralization
    evaluation += pawnStructureScore * 0.5; // Pawn promotion
    evaluation += pieceCoordinationScore * 0.3; // Coordination key
  }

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

  const finalEval = color === 'w' ? evaluation : -evaluation;

  // DEBUG: Log evaluation summary occasionally
  if (Math.random() < 0.05) { // 5% of evaluations
    // Removed verbose logging for speed
  }

  return finalEval;
}

// Pawn shield evaluation for king safety (master concept)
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

// Master-level threat evaluation - detect immediate tactical dangers (DEFENSIVE FOCUS)
function evaluateThreatsMaster(game, color) {
  let threatScore = 0;
  const opponentColor = color === 'w' ? 'b' : 'w';
  const board = game.board();

  // PRIORITY: Check for hanging pieces (unprotected attacked pieces) - DEFENSIVE!
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === color) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        const isAttacked = game.isAttacked(square, opponentColor);
        const isProtected = game.isAttacked(square, color);

        if (isAttacked && !isProtected) {
          // Hanging piece! Major defensive threat - HEAVY PENALTY
          threatScore -= getPieceValue(piece.type) * 1.2; // Increased from 0.8
        } else if (isAttacked && isProtected) {
          // Protected but attacked - still a concern
          threatScore -= getPieceValue(piece.type) * 0.3;
        }
      }
    }
  }

  // SECONDARY: Check for safe captures (only if clearly winning)
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = board[row][col];
      if (piece && piece.color === opponentColor) {
        const square = String.fromCharCode(97 + col) + (8 - row);
        const isAttacked = game.isAttacked(square, color);
        const isProtected = game.isAttacked(square, opponentColor);

        if (isAttacked && !isProtected) {
          // We can capture unprotected piece - but be conservative
          const ourAttackerValue = getPieceValue(game.get(game.moves({ square, verbose: true }).find(m =>
            m.to === square && game.get(m.from).color === color)?.from)?.type || 'p');
          const enemyValue = getPieceValue(piece.type);

          if (ourAttackerValue <= enemyValue) {
            // Only bonus for clearly winning or equal exchanges
            threatScore += enemyValue * 0.4; // Reduced from 0.6
          }
        }
      }
    }
  }

  // BONUS: For defensive, safe positions
  const kingSafety = calculateKingSafety(game, color);
  threatScore += kingSafety * 5; // Reward king safety

  return threatScore;
}

// Calculate king safety score
function calculateKingSafety(game, color) {
  const kingSquare = findKingSquare(game, color);
  if (!kingSquare) return 0;

  let safety = 10; // Base safety
  const opponentColor = color === 'w' ? 'b' : 'w';

  // Count attackers on king
  const attackers = game.moves({ verbose: true }).filter(move =>
    move.to === kingSquare && game.get(move.from).color === opponentColor
  ).length;

  safety -= attackers * 3; // Each attacker reduces safety significantly

  // Add points for pawn shield
  const kingRank = color === 'w' ? 7 : 0;
  let pawnShield = 0;
  for (let file = Math.max(0, kingSquare.charCodeAt(0) - 97 - 1);
       file <= Math.min(7, kingSquare.charCodeAt(0) - 97 + 1); file++) {
    const square = String.fromCharCode(97 + file) + (8 - (kingRank + (color === 'w' ? -1 : 1)));
    const piece = game.get(square);
    if (piece && piece.color === color && piece.type === 'p') {
      pawnShield++;
    }
  }
  safety += pawnShield * 2;

  return Math.max(0, safety);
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

module.exports = {
  evaluatePosition,
  evaluateEndgameMaster
};
